import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Res,
  UseGuards,
  Request,
  Logger,
  HttpException,
  HttpStatus,
  UseInterceptors,
  BadRequestException,
  UploadedFile,
  StreamableFile,
  Header,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import * as multer from 'multer';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SupabaseService } from '../supabase/supabase.service';
import { B2Service, B2_BUCKETS } from '../storage/b2.service';
import { extractAccessToken } from '../common/utils/request.util';
import { EconomyService } from '../economy/economy.service';
import { getMaxUploadBytes } from '../common/upload-limits';
import {
  fileExtensionForAudioMime,
  normalizeReviewVoiceMimeType,
  parseOptionalVoiceDurationSec,
  uploadReviewVoiceToB2,
} from '../common/review-voice-upload';
import { NotificationsService } from '../notifications/notifications.service';
import { ProjectsService } from './projects.service';
import type { Response } from 'express';
import { pipeline } from 'stream/promises';
import { extractVideoPosterJpeg } from '../common/video-poster.util';

const SUPABASE_VIDEO_ATTACHMENTS_BUCKET = 'video-attachments';

const ATTACHMENT_IMAGE_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const ATTACHMENT_IMAGE_CACHE_MAX = 30;

@Controller('api/projects/:projectId/videos/:videoId')
@UseGuards(SupabaseAuthGuard)
export class VideosController {
  private readonly logger = new Logger(VideosController.name);

  private static attachmentImageCache = new Map<
    string,
    { buffer: Buffer; contentType: string; ts: number }
  >();
  private static attachmentImageCacheKeys: string[] = [];

  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly b2Service: B2Service,
    private readonly economyService: EconomyService,
    private readonly notificationsService: NotificationsService,
    private readonly projectsService: ProjectsService,
  ) { }

  private async ensureVideoAccess(
    projectId: string,
    videoId: string,
    userId: string,
    accessToken?: string,
    selectFields: string = '*',
  ) {
    // Reuse centralized project permission checks
    await this.projectsService.ensureProjectAccess(projectId, userId, accessToken);

    const service = this.supabaseService.getServiceClient();
    const { data: videoData, error: videoError } = (await service
      .from('videos')
      .select(selectFields)
      .eq('id', videoId)
      .eq('project_id', projectId)
      .single()) as any;

    const video = videoData as any;
    const error = videoError as any;

    if (error || !video) {
      throw new HttpException('Video not found', HttpStatus.NOT_FOUND);
    }

    return { service, video };
  }

  private async insertActivity(
    service: any,
    videoId: string,
    userId: string,
    actionType: string,
    entityType: string,
    entityId: string | null,
    details: Record<string, unknown>,
  ): Promise<void> {
    await service.from('video_activity').insert({
      video_id: videoId,
      user_id: userId,
      action_type: actionType,
      entity_type: entityType,
      entity_id: entityId || null,
      details: details || {},
    });
  }

  /** Activity log for new checklist rows; must not block HTTP response. */
  private scheduleAddChecklistItemActivity(
    videoId: string,
    userId: string,
    entityId: string | null,
    details: Record<string, unknown>,
  ): void {
    void (async () => {
      try {
        const service = this.supabaseService.getServiceClient();
        await this.insertActivity(
          service,
          videoId,
          userId,
          'add_checklist_item',
          'video_checklist_items',
          entityId,
          details,
        );
      } catch (err) {
        this.logger.warn(
          `[createChecklistItem] activity insert failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    })();
  }

  /** Activity row for assignee insert (awaited so GET /activity can include it immediately). */
  private async insertAddMemberActivity(
    videoId: string,
    actorUserId: string,
    assignedUserId: string,
    assigneeRowId: string | null,
  ): Promise<void> {
    const service = this.supabaseService.getServiceClient();
    const { data: addedUser } = await service.from('users').select('full_name').eq('id', assignedUserId).maybeSingle();
    await this.insertActivity(service, videoId, actorUserId, 'add_member', 'video_assignees', assigneeRowId, {
      member_name: (addedUser as any)?.full_name ?? null,
      user_id: assignedUserId,
    });
  }

  /** Notification after assignee insert; fire-and-forget so HTTP latency stays low. */
  private notifyAssigneeTaskAssigned(videoId: string, assignedUserId: string): void {
    void (async () => {
      try {
        const service = this.supabaseService.getServiceClient();
        const { data: video } = await service.from('videos').select('title').eq('id', videoId).maybeSingle();
        const videoTitle = (video?.title && String(video.title).trim()) || 'a task';
        await this.notificationsService.createNotification({
          userId: assignedUserId,
          type: 'task_assigned',
          title: 'Task assigned to you',
          message: `You were assigned to "${videoTitle}"`,
          link: `/dashboard/board?video=${videoId}`,
        });
      } catch (err) {
        this.logger.warn(
          `[addAssignee] notification failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    })();
  }

  @Get()
  async getVideo(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    const { service, video } = await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const { data: checklistItems } = await service
      .from('video_checklist_items')
      .select('*')
      .eq('video_id', videoId)
      .order('order_index');
    return { video: { ...video, checklist_items: checklistItems || [] } };
  }

  /**
   * Aggregated video details endpoint used by the card modal.
   * Returns the video along with checklist items, attachments, labels,
   * assignees, and a lightweight comment count in a single round-trip.
   */
  @Get('details')
  async getVideoDetails(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Query('includeComments') includeComments?: string,
    @Query('includeActivity') includeActivity?: string,
    @Query('fast') fast?: string,
  ) {
    const timingEnabled = process.env.NEXT_PUBLIC_API_TIMING === '1';
    const shouldFast =
      fast === '1' || fast === 'true' || fast === 'yes';
    const shouldIncludeComments =
      includeComments === '1' || includeComments === 'true' || includeComments === 'yes';
    const shouldIncludeActivity =
      includeActivity === '1' || includeActivity === 'true' || includeActivity === 'yes';
    const timed = async (label: string, promise: any) => {
      const start = Date.now();
      const result = await promise;
      if (timingEnabled) {
        // eslint-disable-next-line no-console
        console.debug('[Perf][getVideoDetails]', { videoId, label, ms: Date.now() - start });
      }
      return result;
    };
    const overallStart = timingEnabled ? Date.now() : 0;

    const accessToken = extractAccessToken(req);
    // In fast mode we only need the base `videos` fields to render the modal instantly.
    const selectFields = shouldFast
      ? 'id, project_id, board_id, title, description, status, due_date, is_archived, archived_at, completed_at, created_at, updated_at, order_index'
      : '*';
    const { service, video } = await this.ensureVideoAccess(
      projectId,
      videoId,
      req.user.userId,
      accessToken,
      selectFields,
    );

    // `fast=1` still uses a lean `videos` row select, but loads the same checklist / attachments /
    // labels / assignees fan-out as the default path (without comments/activity) so the modal avoids
    // extra round-trips and does not wipe prefilled labels after fetch.
    const [
      checklistResult,
      attachmentsResult,
      labelsResult,
      assigneesResult,
      commentsResult,
      activityResult,
    ] =
      await Promise.all([
        timed(
          'checklist',
          service
            .from('video_checklist_items')
            .select('*')
            .eq('video_id', videoId)
            .order('order_index'),
        ),
        timed(
          'attachments',
          service
            .from('video_attachments')
            .select('*')
            .eq('video_id', videoId)
            .order('created_at', { ascending: false }),
        ),
        timed(
          'labels',
          service
            .from('video_labels')
            .select('id, video_id, label_id, created_at')
            .eq('video_id', videoId),
        ),
        timed(
          'assignees',
          service
            .from('video_assignees')
            .select('id, video_id, user_id, created_at')
            .eq('video_id', videoId),
        ),
        shouldIncludeComments
          ? timed(
            'comments',
            // Limit initial modal load. Chat tab can fetch more if needed.
            service
              .from('video_comments')
              .select('*')
              .eq('video_id', videoId)
              .order('created_at', { ascending: false })
              .limit(50),
          )
          : Promise.resolve({ data: null, error: null } as any),
        timed(
          'activity',
          shouldIncludeActivity
            ? service
              .from('video_activity')
              .select('*')
              .eq('video_id', videoId)
              .order('created_at', { ascending: false })
              .limit(50)
            : Promise.resolve({ data: null, error: null } as any),
        ),
      ]);

    const checklistItems = checklistResult.data || [];

    const attachments = await Promise.all(
      (attachmentsResult.data || []).map(async (row: any) => ({
        ...row,
        file_url:
          row.storage_bucket && row.storage_key
            ? await this.b2Service.getSignedDownloadUrl(
              row.storage_bucket as any,
              row.storage_key,
              3600,
            )
            : null,
      })),
    );

    // Labels with joined project_labels
    const labelRows = labelsResult.data || [];
    let labels: any[] = [];
    if (labelRows.length > 0) {
      const labelIds = [...new Set(labelRows.map((r: any) => r.label_id))];
      const { data: projectLabels } = await service
        .from('project_labels')
        .select('id, name, color')
        .in('id', labelIds);
      const labelMap = new Map<string, any>();
      (projectLabels || []).forEach((l: any) => labelMap.set(l.id, l));
      labels = labelRows.map((row: any) => ({
        ...row,
        label: labelMap.get(row.label_id) || null,
      }));
    }

    // Assignees / comments / activity with shared user lookup
    const assigneeRows = assigneesResult.data || [];
    const commentRows = commentsResult.data || [];
    const activityRows = activityResult.data || [];

    const userIdSet = new Set<string>();
    for (const row of assigneeRows) {
      if (row.user_id) userIdSet.add(row.user_id);
    }
    for (const row of commentRows) {
      if (row.user_id) userIdSet.add(row.user_id);
    }
    for (const row of activityRows) {
      if (row.user_id) userIdSet.add(row.user_id);
    }

    let users: any[] = [];
    if (userIdSet.size > 0) {
      const { data: userRows } = await service
        .from('users')
        .select('id, email, full_name, avatar_url')
        .in('id', Array.from(userIdSet));
      users = userRows || [];
    }
    const userMap = new Map<string, any>();
    (users || []).forEach((u: any) => userMap.set(u.id, u));

    const assignees =
      assigneeRows.map((row: any) => ({
        ...row,
        user: userMap.get(row.user_id) || null,
      })) || [];

    const activity =
      activityRows.map((row: any) => ({
        ...row,
        user: userMap.get(row.user_id) || null,
      })) || [];

    const comments = shouldIncludeComments
      ? commentRows.map((row: any) => ({
        ...row,
        user: userMap.get(row.user_id) || null,
      })) || []
      : undefined;

    const commentCount = shouldIncludeComments ? comments?.length ?? 0 : undefined;

    if (timingEnabled) {
      // eslint-disable-next-line no-console
      console.debug('[Perf][getVideoDetails] total', { videoId, ms: Date.now() - overallStart });
    }

    return {
      video: {
        ...video,
        checklist_items: checklistItems,
        attachments,
        labels,
        assignees,
        ...(shouldIncludeComments
          ? { comments, comment_count: commentCount }
          : {}),
        ...(shouldIncludeActivity ? { activity } : {}),
      },
    };
  }

  @Patch()
  async updateVideo(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Body() body: Record<string, unknown>,
  ) {
    const accessToken = extractAccessToken(req);
    const { service, video: currentVideo } = await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };

    const stageIdRaw =
      typeof body.kanban_stage_id === 'string' ? body.kanban_stage_id.trim() : '';
    const scalarKeys = ['title', 'description', 'due_date', 'template_id', 'updated_at', 'order_index'] as const;

    if (stageIdRaw) {
      const { data: st, error: stErr } = await service
        .from('kanban_stages')
        .select('id, name, board_id')
        .eq('id', stageIdRaw)
        .eq('project_id', projectId)
        .maybeSingle();
      if (stErr || !st) {
        throw new BadRequestException('Stage not found');
      }
      if (
        currentVideo.board_id &&
        st.board_id &&
        String(st.board_id) !== String(currentVideo.board_id)
      ) {
        throw new BadRequestException('Stage does not belong to this card’s board');
      }
      updates.kanban_stage_id = st.id;
      updates.status = st.name;
    } else if (body.status !== undefined) {
      updates.status = body.status;
      if (currentVideo.board_id) {
        const { data: nameMatches } = await service
          .from('kanban_stages')
          .select('id')
          .eq('project_id', projectId)
          .eq('board_id', currentVideo.board_id)
          .eq('name', String(body.status));
        if (nameMatches?.length === 1) {
          updates.kanban_stage_id = nameMatches[0].id;
        }
      } else {
        const { data: nameMatches } = await service
          .from('kanban_stages')
          .select('id')
          .eq('project_id', projectId)
          .is('board_id', null)
          .eq('name', String(body.status));
        if (nameMatches?.length === 1) {
          updates.kanban_stage_id = nameMatches[0].id;
        }
      }
    }

    for (const key of scalarKeys) {
      if (body[key] !== undefined) updates[key] = body[key];
    }

    const userId = req.user.userId;
    if (updates.status !== undefined && String(updates.status) !== String(currentVideo?.status)) {
      await this.insertActivity(service, videoId, userId, 'update_status', 'video', null, {
        from: currentVideo?.status ?? '',
        to: updates.status,
      });
    }
    if (updates.description !== undefined && String(updates.description) !== String(currentVideo?.description ?? '')) {
      await this.insertActivity(service, videoId, userId, 'update_description', 'video', null, {});
    }
    if (updates.due_date !== undefined) {
      const oldDate = currentVideo?.due_date ? new Date(currentVideo.due_date).toISOString() : null;
      const newDate = updates.due_date ? new Date(updates.due_date as string).toISOString() : null;
      if (oldDate !== newDate) {
        await this.insertActivity(service, videoId, userId, 'update_due_date', 'video', null, {});
      }
    }
    const { data: video, error } = await service.from('videos').update(updates).eq('id', videoId).eq('project_id', projectId).select().single();
    if (error) throw new HttpException(error.message || 'Failed to update video', HttpStatus.INTERNAL_SERVER_ERROR);
    return { video };
  }

  @Delete()
  async deleteVideo(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { error } = await service.from('videos').delete().eq('id', videoId).eq('project_id', projectId);
    if (error) throw new HttpException(error.message || 'Failed to delete video', HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true };
  }

  @Get('assignees')
  async getAssignees(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: rows, error } = await service.from('video_assignees').select('*').eq('video_id', videoId);
    if (error) return { assignees: [] };
    const userIds = [...new Set((rows || []).map((r: any) => r.user_id))];
    let users: any[] = [];
    if (userIds.length > 0) {
      const { data: u } = await service.from('users').select('id, email, full_name, avatar_url').in('id', userIds);
      users = u || [];
    }
    const userMap = new Map(users.map((u: any) => [u.id, u]));
    const assignees = (rows || []).map((r: any) => ({ ...r, user: userMap.get(r.user_id) || null }));
    return { assignees };
  }

  @Post('assignees')
  async addAssignee(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Body() body: { userId: string },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    if (!body.userId) throw new HttpException('userId is required', HttpStatus.BAD_REQUEST);
    const service = this.supabaseService.getServiceClient();
    const { data: row, error } = await service.from('video_assignees').insert({ video_id: videoId, user_id: body.userId }).select().single();
    if (error) {
      const code = (error as any).code;
      const message = (error as any).message || '';
      if (code === '42P01' || /relation ["']?video_assignees["']? does not exist/i.test(message)) {
        throw new HttpException(
          'Assignees feature requires database migration. Run supabase-migrations/apply-assignees.sql in Supabase SQL Editor.',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      if (code === '23505' || /unique constraint|duplicate key/i.test(message)) {
        throw new HttpException('User is already assigned to this item.', HttpStatus.CONFLICT);
      }
      if (code === '23503' || /foreign key|violates foreign key/i.test(message)) {
        throw new HttpException('User or video not found. Ensure the user is a project member.', HttpStatus.BAD_REQUEST);
      }
      throw new HttpException(error.message || 'Failed to add assignee', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    try {
      await this.insertAddMemberActivity(videoId, req.user.userId, body.userId, row?.id ?? null);
    } catch (err) {
      this.logger.warn(
        `[addAssignee] activity insert failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    this.notifyAssigneeTaskAssigned(videoId, body.userId);
    return { assignee: row };
  }

  @Delete('assignees')
  async removeAssignee(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Query('userId') userId: string,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    if (!userId) throw new HttpException('userId is required', HttpStatus.BAD_REQUEST);
    const service = this.supabaseService.getServiceClient();
    const { data: removedUser } = await service.from('users').select('full_name').eq('id', userId).single();
    const { error } = await service.from('video_assignees').delete().eq('video_id', videoId).eq('user_id', userId);
    if (error) throw new HttpException(error.message || 'Failed to remove assignee', HttpStatus.INTERNAL_SERVER_ERROR);
    await this.insertActivity(service, videoId, req.user.userId, 'remove_member', 'video_assignees', null, {
      member_name: (removedUser as any)?.full_name ?? null,
      user_id: userId,
    });
    return { success: true };
  }

  @Get('checklist')
  async getChecklist(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: items, error } = await service.from('video_checklist_items').select('*').eq('video_id', videoId).order('order_index');
    if (error) return { items: [] };
    return { items: items || [] };
  }

  @Post('checklist')
  async createChecklistItem(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Body()
    body: {
      title?: string;
      description?: string;
      order_index?: number;
      stage_name?: string;
      is_header?: boolean;
      after_header_id?: string;
    },
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    const title = body.title?.trim() || 'Item';
    const isHeader = body.is_header === true;
    const afterHeaderId =
      typeof body.after_header_id === 'string' ? body.after_header_id.trim() : undefined;

    const { data: videoData, error: videoError } = await service
      .from('videos')
      .select('id, status')
      .eq('id', videoId)
      .eq('project_id', projectId)
      .single();

    if (videoError || !videoData) {
      throw new HttpException('Video not found', HttpStatus.NOT_FOUND);
    }

    const video = videoData as { id: string; status?: string | null };
    const stageName = (body.stage_name?.trim() || video?.status || 'default') as string;

    let orderIndex: number;

    if (afterHeaderId && !isHeader) {
      const { data: stageRows, error: listErr } = await service
        .from('video_checklist_items')
        .select('id, order_index, is_header, created_at')
        .eq('video_id', videoId)
        .eq('stage_name', stageName)
        .order('order_index', { ascending: true })
        .order('created_at', { ascending: true });

      if (listErr) {
        console.error('[VideosController] createChecklistItem list for section:', listErr);
        throw new HttpException('Failed to load checklist', HttpStatus.INTERNAL_SERVER_ERROR);
      }

      const rows = (stageRows || []) as {
        id: string;
        order_index: number;
        is_header: boolean;
        created_at?: string;
      }[];
      const headerIdx = rows.findIndex((r) => r.id === afterHeaderId);
      if (headerIdx === -1) {
        throw new HttpException('Invalid after_header_id: checklist header not found', HttpStatus.BAD_REQUEST);
      }
      const headerRow = rows[headerIdx];
      if (!headerRow.is_header) {
        throw new HttpException('Invalid after_header_id: not a checklist header', HttpStatus.BAD_REQUEST);
      }

      let maxInSection = headerRow.order_index;
      for (let j = headerIdx + 1; j < rows.length; j++) {
        if (rows[j].is_header) break;
        maxInSection = Math.max(maxInSection, rows[j].order_index);
      }
      const targetOrder = maxInSection + 1;

      const { error: rpcErr } = await service.rpc('shift_video_checklist_orders', {
        p_video_id: videoId,
        p_stage_name: stageName,
        p_from_index: targetOrder,
      });

      if (rpcErr) {
        console.warn(
          '[VideosController] shift_video_checklist_orders RPC failed, using per-row fallback:',
          rpcErr,
        );
        const { data: toShift, error: shiftListErr } = await service
          .from('video_checklist_items')
          .select('id, order_index')
          .eq('video_id', videoId)
          .eq('stage_name', stageName)
          .gte('order_index', targetOrder)
          .order('order_index', { ascending: false });

        if (shiftListErr) {
          console.error('[VideosController] createChecklistItem shift list:', shiftListErr);
          throw new HttpException('Failed to prepare checklist order', HttpStatus.INTERNAL_SERVER_ERROR);
        }

        for (const row of toShift || []) {
          const { error: upErr } = await service
            .from('video_checklist_items')
            .update({ order_index: row.order_index + 1 })
            .eq('id', row.id);
          if (upErr) {
            console.error('[VideosController] createChecklistItem shift update:', upErr);
            throw new HttpException('Failed to update checklist order', HttpStatus.INTERNAL_SERVER_ERROR);
          }
        }
      }

      orderIndex = targetOrder;
    } else {
      const needsOrder = body.order_index === undefined || body.order_index === null;
      let orderResult: { data: any; error: any } = { data: null, error: null };
      if (needsOrder) {
        orderResult = await service
          .from('video_checklist_items')
          .select('order_index')
          .eq('video_id', videoId)
          .order('order_index', { ascending: false })
          .limit(1);
      }
      if (needsOrder) {
        const rows = orderResult?.data as { order_index?: number }[] | null;
        const maxOrder =
          rows && rows[0] && typeof rows[0].order_index === 'number' ? rows[0].order_index : -1;
        orderIndex = maxOrder + 1;
      } else {
        orderIndex = body.order_index as number;
      }
    }

    const fullPayload: Record<string, unknown> = {
      video_id: videoId,
      title,
      order_index: orderIndex,
      stage_name: stageName,
      is_header: body.is_header ?? false,
    };
    let result = await service.from('video_checklist_items').insert(fullPayload).select().single();

    if (result.error) {
      const err = result.error as { code?: string; message?: string; details?: string };
      const code = err.code;
      const msg = err.message || '';
      const missingTable = code === '42P01' || /relation ["']?video_checklist_items["']? does not exist/i.test(msg);

      if (missingTable) {
        throw new HttpException(
          'Checklist feature requires video_checklist_items table. Run supabase/migrations/create_video_checklist_items.sql in Supabase SQL Editor.',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }

      if (code === '23505' || /unique constraint|duplicate key/i.test(msg)) {
        throw new HttpException(
          'An item at this position already exists. Try again.',
          HttpStatus.CONFLICT,
        );
      }

      console.error('[VideosController] createChecklistItem full insert failed:', code, msg, err.details);

      const minimalPayload = { video_id: videoId, title, order_index: orderIndex };
      result = await service.from('video_checklist_items').insert(minimalPayload).select().single();

      if (result.error) {
        const fallbackErr = result.error as { code?: string; message?: string };
        if (fallbackErr.code === '23505' || /unique constraint|duplicate key/i.test(fallbackErr.message || '')) {
          throw new HttpException(
            'An item at this position already exists. Try again.',
            HttpStatus.CONFLICT,
          );
        }
        console.error('[VideosController] createChecklistItem minimal insert failed:', fallbackErr);
        throw new HttpException(
          fallbackErr.message || 'Failed to create checklist item',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
    }

    if (result.data) {
      this.scheduleAddChecklistItemActivity(videoId, req.user.userId, (result.data as any)?.id ?? null, {
        title: (result.data as any)?.title ?? title,
      });
    }
    return { item: result.data };
  }

  @Patch('checklist/:itemId')
  async updateChecklistItem(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('itemId') itemId: string,
    @Request() req: any,
    @Body() body: { title?: string; description?: string; completed?: boolean; is_completed?: boolean; order_index?: number },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const completed = body.is_completed ?? body.completed;
    const { data: oldItem } = await service.from('video_checklist_items').select('title, is_completed').eq('id', itemId).eq('video_id', videoId).single();
    const updates: Record<string, unknown> = {};
    if (body.title !== undefined) updates.title = body.title;
    if (body.description !== undefined) updates.description = body.description;
    if (completed !== undefined) updates.is_completed = completed;
    if (body.order_index !== undefined) updates.order_index = body.order_index;
    if (Object.keys(updates).length === 0) throw new HttpException('No valid fields to update', HttpStatus.BAD_REQUEST);
    const { data: item, error } = await service
      .from('video_checklist_items')
      .update(updates)
      .eq('id', itemId)
      .eq('video_id', videoId)
      .select()
      .single();
    if (error) throw new HttpException(error.message || 'Failed to update checklist item', HttpStatus.INTERNAL_SERVER_ERROR);
    const titleForActivity = (item as any)?.title ?? (oldItem as any)?.title ?? 'Item';
    if (completed === true && (oldItem as any)?.is_completed !== true) {
      await this.insertActivity(service, videoId, req.user.userId, 'complete_checklist_item', 'video_checklist_items', itemId, { title: titleForActivity });
    } else if (completed === false && (oldItem as any)?.is_completed === true) {
      await this.insertActivity(service, videoId, req.user.userId, 'incomplete_checklist_item', 'video_checklist_items', itemId, { title: titleForActivity });
    }
    return { item };
  }

  @Delete('checklist/:itemId')
  async deleteChecklistItem(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('itemId') itemId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: oldItem } = await service.from('video_checklist_items').select('title').eq('id', itemId).eq('video_id', videoId).single();
    const { error } = await service.from('video_checklist_items').delete().eq('id', itemId).eq('video_id', videoId);
    if (error) throw new HttpException(error.message || 'Failed to delete checklist item', HttpStatus.INTERNAL_SERVER_ERROR);
    await this.insertActivity(service, videoId, req.user.userId, 'delete_checklist_item', 'video_checklist_items', itemId, {
      title: (oldItem as any)?.title ?? 'Item',
    });
    return { success: true };
  }

  @Get('comments')
  async getComments(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: rows, error } = await service.from('video_comments').select('*').eq('video_id', videoId).order('created_at', { ascending: true });
    if (error) return { comments: [] };
    const comments = rows || [];
    const userIds = [...new Set(comments.map((c: any) => c.user_id).filter(Boolean))];
    let users: any[] = [];
    if (userIds.length > 0) {
      const { data: u } = await service.from('users').select('id, email, full_name, avatar_url').in('id', userIds);
      users = u || [];
    }
    const userMap = new Map(users.map((u: any) => [u.id, u]));
    const commentsWithUser = comments.map((c: any) => ({ ...c, user: userMap.get(c.user_id) || null }));
    return { comments: commentsWithUser };
  }

  @Post('comments')
  async createComment(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Body() body: { content?: string; parent_id?: string | null },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const content = body.content?.trim();
    if (!content) throw new HttpException('content is required', HttpStatus.BAD_REQUEST);
    const service = this.supabaseService.getServiceClient();
    let parentId: string | null = null;
    if (body.parent_id != null && body.parent_id !== '') {
      const pid = String(body.parent_id).trim();
      if (!pid) {
        throw new HttpException('Invalid parent_id', HttpStatus.BAD_REQUEST);
      }
      const { data: parent, error: parentErr } = await service
        .from('video_comments')
        .select('id, video_id, parent_id')
        .eq('id', pid)
        .eq('video_id', videoId)
        .maybeSingle();
      if (parentErr || !parent) {
        throw new HttpException('Parent comment not found', HttpStatus.NOT_FOUND);
      }
      if ((parent as { parent_id?: string | null }).parent_id) {
        throw new HttpException('Cannot reply to a reply', HttpStatus.BAD_REQUEST);
      }
      parentId = pid;
    }
    const { data: comment, error } = await service
      .from('video_comments')
      .insert({ video_id: videoId, user_id: req.user.userId, content, parent_id: parentId })
      .select()
      .single();
    if (error) throw new HttpException(error.message || 'Failed to create comment', HttpStatus.INTERNAL_SERVER_ERROR);
    await this.insertActivity(service, videoId, req.user.userId, 'add_comment', 'video_comments', comment?.id ?? null, {});
    return { comment };
  }

  @Put('comments/:commentId')
  async updateComment(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('commentId') commentId: string,
    @Request() req: any,
    @Body() body: { content?: string },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const content = body.content?.trim();
    if (!content) throw new HttpException('content is required', HttpStatus.BAD_REQUEST);
    const service = this.supabaseService.getServiceClient();
    const { data: comment, error } = await service
      .from('video_comments')
      .update({ content, updated_at: new Date().toISOString() })
      .eq('id', commentId)
      .eq('video_id', videoId)
      .select()
      .single();
    if (error) throw new HttpException(error.message || 'Failed to update comment', HttpStatus.INTERNAL_SERVER_ERROR);
    return { comment };
  }

  @Patch('comments/:commentId')
  async patchComment(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('commentId') commentId: string,
    @Request() req: any,
    @Body() body: { content?: string },
  ) {
    return this.updateComment(projectId, videoId, commentId, req, body);
  }

  @Delete('comments/:commentId')
  async deleteComment(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('commentId') commentId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { error } = await service.from('video_comments').delete().eq('id', commentId).eq('video_id', videoId);
    if (error) throw new HttpException(error.message || 'Failed to delete comment', HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true };
  }

  @Get('activity')
  async getActivity(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Query('limit') limitStr?: string,
    @Query('before') before?: string,
  ) {
    const accessToken = extractAccessToken(req);
    // Activity is shown in a tight UI loop; keep the access check lightweight.
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken, 'id');
    const service = this.supabaseService.getServiceClient();
    const parsed = parseInt(String(limitStr || '50'), 10);
    const limit = Number.isFinite(parsed) ? Math.min(100, Math.max(1, parsed)) : 50;
    let q = service
      .from('video_activity')
      .select('id, video_id, user_id, action_type, entity_type, entity_id, details, created_at')
      .eq('video_id', videoId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (before && typeof before === 'string' && before.trim().length > 0) {
      q = q.lt('created_at', before.trim());
    }
    const { data: activity, error } = await q;
    if (error) return { activity: [] };
    // UI can resolve user info from `teamMembers` on the client. Avoid an extra round-trip.
    return { activity: activity || [] };
  }

  @Get('attachments')
  async getAttachments(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: rows, error } = await service.from('video_attachments').select('*').eq('video_id', videoId).order('created_at', { ascending: false });
    if (error) return { attachments: [] };
    const attachments = await Promise.all(
      (rows || []).map(async (row: any) => ({
        ...row,
        file_url:
          row.storage_bucket && row.storage_key
            ? await this.b2Service.getSignedDownloadUrl(
              row.storage_bucket as any,
              row.storage_key,
              3600,
            )
            : null,
      })),
    );
    return { attachments };
  }

  @Post('attachments/from-url')
  async createAttachmentFromUrl(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Body() body: { file_url: string; name: string; file_type?: string },
  ) {
    let fileUrl = body?.file_url;
    const name = body?.name?.trim() || 'file';
    const fileType = body?.file_type || 'application/octet-stream';
    if (!fileUrl || typeof fileUrl !== 'string') {
      throw new BadRequestException('file_url is required');
    }
    fileUrl = fileUrl.trim();
    // Node fetch requires an absolute URL. Resolve relative paths against the **app** origin (Next),
    // not the API host — when the browser hits Next and the rewrite proxies to Nest, Host is often
    // the backend (e.g. localhost:5000), which would 404 for /api/chat/proxy-attachment.
    if (fileUrl.startsWith('/')) {
      const forwardedHost = (req.headers?.['x-forwarded-host'] as string)?.split(',')[0]?.trim();
      const forwardedProtoRaw = (req.headers?.['x-forwarded-proto'] as string)?.split(',')[0]?.trim();
      const proto =
        forwardedProtoRaw === 'https' || forwardedProtoRaw === 'http'
          ? forwardedProtoRaw
          : req.headers?.['x-forwarded-proto'] === 'https'
            ? 'https'
            : 'http';

      if (forwardedHost) {
        fileUrl = `${proto}://${forwardedHost}${fileUrl}`;
      } else {
        const envBase = process.env.FRONTEND_URL || process.env.APP_URL;
        if (envBase) {
          try {
            const base = envBase.match(/^https?:\/\//) ? envBase : `http://${envBase}`;
            const u = new URL(base);
            fileUrl = `${u.origin}${fileUrl}`;
          } catch {
            const host = req.headers?.host || 'localhost:5000';
            fileUrl = `${proto}://${host}${fileUrl}`;
          }
        } else {
          const host = req.headers?.host || 'localhost:5000';
          fileUrl = `${proto}://${host}${fileUrl}`;
        }
      }
    }
    try {
      const accessToken = extractAccessToken(req);
      await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
      const userId = req.user.userId;

      let buffer: Buffer;
      let rawContentType: string | null = null;

      // If URL is our B2 chat-attachments bucket, use getObjectBuffer (avoids 401/CORS from direct fetch).
      try {
        const parsed = new URL(fileUrl);
        const pathParts = parsed.pathname.replace(/^\//, '').split('/').filter(Boolean);
        const isOurB2Chat =
          (parsed.hostname.includes('backblazeb2.com') || parsed.hostname.includes('amazonaws.com')) &&
          (pathParts[0] === B2_BUCKETS.CHAT_ATTACHMENTS || (pathParts[0] === 'file' && pathParts[1] === B2_BUCKETS.CHAT_ATTACHMENTS));
        if (isOurB2Chat) {
          const bucket = B2_BUCKETS.CHAT_ATTACHMENTS;
          const key = pathParts[0] === 'file' ? pathParts.slice(2).join('/') : pathParts.slice(1).join('/');
          const obj = await this.b2Service.getObjectBuffer(bucket, key);
          buffer = obj.buffer;
          rawContentType = obj.contentType ?? null;
        } else {
          throw new Error('not-b2-chat');
        }
      } catch (b2Err: any) {
        if (b2Err instanceof BadRequestException) throw b2Err;
        // Only fetch when URL was not our B2 (we threw 'not-b2-chat'). Otherwise getObjectBuffer failed — rethrow.
        if (b2Err?.message !== 'not-b2-chat') throw b2Err;
        const headers: Record<string, string> = {};
        if (accessToken) {
          headers['Authorization'] = `Bearer ${accessToken}`;
        }
        const res = await fetch(fileUrl, { headers });
        if (!res.ok) {
          throw new BadRequestException(
            `Failed to fetch file: ${res.status} ${res.statusText}`,
          );
        }
        buffer = Buffer.from(await res.arrayBuffer());
        rawContentType = res.headers.get('content-type')?.split(';')[0]?.trim() ?? null;
      }

      if (!buffer.length) {
        throw new BadRequestException('File is empty');
      }
      const normalizedFileType =
        fileType === 'image' ? 'image/png' : fileType === 'file' ? 'application/octet-stream' : fileType;
      const contentType =
        rawContentType || (normalizedFileType !== 'application/octet-stream' ? normalizedFileType : null) || 'application/octet-stream';
      const safeName = name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const key = `video-attachments/${projectId}/${videoId}/${userId}/${Date.now()}-${safeName}`;
      const bucket = B2_BUCKETS.DRIVE_FILES;
      const result = await this.b2Service.uploadFile(
        bucket,
        key,
        buffer,
        contentType,
        { skipTypeValidation: true },
      );
      const service = this.supabaseService.getServiceClient();
      const { data: row, error } = await service
        .from('video_attachments')
        .insert({
          video_id: videoId,
          uploaded_by: userId,
          name: name,
          storage_bucket: bucket,
          storage_key: result.key,
          file_url: result.url,
          file_type: contentType,
          file_size: buffer.length,
          is_cover: false,
        })
        .select()
        .single();
      if (error) {
        console.error('[VideosController] createAttachmentFromUrl insert error:', error);
        throw new HttpException(
          error.message || 'Failed to save attachment',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
      await this.insertActivity(service, videoId, userId, 'add_attachment', 'video_attachments', (row as any)?.id ?? null, {
        name: (row as any)?.name ?? name,
      });
      return { ...row, file_url: result.url };
    } catch (err: any) {
      if (err instanceof BadRequestException || err instanceof HttpException) {
        throw err;
      }
      const msg = err?.message || String(err);
      console.error('[VideosController] createAttachmentFromUrl error:', msg, err?.stack);
      if (msg.includes('Missing B2') || msg.includes('not configured')) {
        throw new HttpException('Storage not configured', HttpStatus.SERVICE_UNAVAILABLE);
      }
      if (msg.includes('File type not allowed') || msg.includes('not allowed')) {
        throw new BadRequestException(msg);
      }
      throw new HttpException(
        msg || 'Failed to add attachment from URL',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('attachments/from-drive')
  async createAttachmentFromDrive(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Body() body: {
      storagePath: string;
      fileName: string;
      fileSize: number;
      contentType?: string;
    },
  ) {
    const storagePath = body?.storagePath?.trim();
    const fileName = body?.fileName?.trim();
    const fileSize = body?.fileSize;
    const contentType = body?.contentType;

    if (!storagePath) throw new BadRequestException('storagePath is required');
    if (!fileName) throw new BadRequestException('fileName is required');
    if (typeof fileSize !== 'number' || Number.isNaN(fileSize)) {
      throw new BadRequestException('fileSize is required');
    }
    if (storagePath.includes('..') || storagePath.startsWith('/')) {
      throw new BadRequestException('Invalid storagePath');
    }

    const normalizedContentType =
      typeof contentType === 'string' && contentType.trim()
        ? contentType.split(';')[0].trim()
        : 'application/octet-stream';

    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const userId = req.user.userId;

    const bucket = B2_BUCKETS.DRIVE_FILES;
    const fileUrl = await this.b2Service.getSignedDownloadUrl(
      bucket as any,
      storagePath,
      3600,
    );

    const service = this.supabaseService.getServiceClient();
    const { data: row, error } = await service
      .from('video_attachments')
      .insert({
        video_id: videoId,
        uploaded_by: userId,
        name: fileName,
        storage_bucket: bucket,
        storage_key: storagePath,
        file_url: fileUrl,
        file_type: normalizedContentType || null,
        file_size: fileSize ?? null,
        is_cover: false,
      })
      .select()
      .single();

    if (error) {
      console.error('[VideosController] createAttachmentFromDrive insert error:', error);
      throw new HttpException(
        error.message || 'Failed to save attachment',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    await this.insertActivity(
      service,
      videoId,
      userId,
      'add_attachment',
      'video_attachments',
      (row as any)?.id ?? null,
      { name: (row as any)?.name ?? fileName },
    );

    return { ...row, file_url: fileUrl };
  }

  @Post('attachments/from-drive/finalize')
  async createAttachmentFromDriveFinalize(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Body() body: {
      storagePath: string;
      fileName: string;
      fileSize: number;
      contentType?: string;
    },
  ) {
    // Delegate to the existing handler for `/attachments/from-drive`.
    return this.createAttachmentFromDrive(projectId, videoId, req, body);
  }

  @Get('attachments/:attachmentId/image')
  @Header('Cache-Control', 'private, max-age=300')
  async getAttachmentImage(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('attachmentId') attachmentId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const cacheKey = `${projectId}:${videoId}:${attachmentId}`;
    const now = Date.now();
    const cached = VideosController.attachmentImageCache.get(cacheKey);
    if (cached && now - cached.ts < ATTACHMENT_IMAGE_CACHE_TTL_MS) {
      return new StreamableFile(cached.buffer, {
        type: cached.contentType,
        disposition: 'inline',
      });
    }
    const service = this.supabaseService.getServiceClient();
    const { data: row, error } = await service
      .from('video_attachments')
      .select('storage_bucket, storage_key, file_type')
      .eq('id', attachmentId)
      .eq('video_id', videoId)
      .single();
    if (error || !row || !row.storage_bucket || !row.storage_key) {
      throw new HttpException('Attachment not found', HttpStatus.NOT_FOUND);
    }

    const fileTypeLower = (row.file_type || '').toLowerCase();
    const isVideo =
      fileTypeLower.startsWith('video/') ||
      (!row.file_type &&
        /\.(mp4|webm|mov|mkv|avi|m4v)$/i.test(row.storage_key));

    if (isVideo) {
      let signedUrl: string;
      try {
        if (row.storage_bucket === SUPABASE_VIDEO_ATTACHMENTS_BUCKET) {
          const { data: signed, error: signErr } = await service.storage
            .from(SUPABASE_VIDEO_ATTACHMENTS_BUCKET)
            .createSignedUrl(row.storage_key, 3600);
          if (signErr || !signed?.signedUrl) {
            throw new Error(signErr?.message || 'Supabase signed URL failed');
          }
          signedUrl = signed.signedUrl;
        } else {
          signedUrl = await this.b2Service.getSignedDownloadUrl(
            row.storage_bucket as any,
            row.storage_key,
            3600,
          );
        }
      } catch (e) {
        this.logger.warn(
          `getAttachmentImage signed URL for video attachment=${attachmentId}: ${e}`,
        );
        throw new HttpException(
          'Failed to prepare video preview',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }

      let buffer: Buffer;
      try {
        buffer = await extractVideoPosterJpeg(signedUrl);
      } catch (e) {
        this.logger.warn(
          `getAttachmentImage ffmpeg poster attachment=${attachmentId}: ${e}`,
        );
        throw new HttpException(
          'Video preview unavailable (ffmpeg)',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }

      const type = 'image/jpeg';
      while (VideosController.attachmentImageCacheKeys.length >= ATTACHMENT_IMAGE_CACHE_MAX) {
        const evictKey = VideosController.attachmentImageCacheKeys.shift();
        if (evictKey) VideosController.attachmentImageCache.delete(evictKey);
      }
      VideosController.attachmentImageCache.set(cacheKey, {
        buffer,
        contentType: type,
        ts: now,
      });
      VideosController.attachmentImageCacheKeys.push(cacheKey);
      return new StreamableFile(buffer, {
        type,
        disposition: 'inline',
      });
    }

    const { buffer, contentType } = await this.b2Service.getObjectBuffer(
      row.storage_bucket as any,
      row.storage_key,
    );
    const type = contentType || row.file_type || 'image/png';
    while (VideosController.attachmentImageCacheKeys.length >= ATTACHMENT_IMAGE_CACHE_MAX) {
      const evictKey = VideosController.attachmentImageCacheKeys.shift();
      if (evictKey) VideosController.attachmentImageCache.delete(evictKey);
    }
    VideosController.attachmentImageCache.set(cacheKey, { buffer, contentType: type, ts: now });
    VideosController.attachmentImageCacheKeys.push(cacheKey);
    return new StreamableFile(buffer, {
      type,
      disposition: 'inline',
    });
  }

  @Get('attachments/:attachmentId/file')
  async getAttachmentFile(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('attachmentId') attachmentId: string,
    @Request() req: any,
    @Res({ passthrough: false }) res: Response,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);

    const service = this.supabaseService.getServiceClient();
    const { data: row, error } = await service
      .from('video_attachments')
      .select('storage_bucket, storage_key, file_type')
      .eq('id', attachmentId)
      .eq('video_id', videoId)
      .single();

    if (error || !row || !row.storage_bucket || !row.storage_key) {
      throw new HttpException('Attachment not found', HttpStatus.NOT_FOUND);
    }

    const rangeHeader =
      typeof req.headers?.range === 'string' ? req.headers.range : undefined;

    let obj: Awaited<ReturnType<B2Service['getObjectStream']>>;
    try {
      obj = await this.b2Service.getObjectStream(
        row.storage_bucket as any,
        row.storage_key,
        rangeHeader,
      );
    } catch (e: unknown) {
      if (e instanceof HttpException) {
        throw e;
      }
      this.logger.warn(
        `getAttachmentFile stream error attachment=${attachmentId}: ${e}`,
      );
      throw new HttpException(
        'Failed to load attachment',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const type = obj.contentType || row.file_type || 'application/octet-stream';
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Disposition', 'inline');
    if (obj.contentLength !== undefined) {
      res.setHeader('Content-Length', String(obj.contentLength));
    }
    if (obj.contentRange) {
      res.setHeader('Content-Range', obj.contentRange);
    }
    if (obj.etag) {
      res.setHeader('ETag', obj.etag);
    }
    res.status(obj.statusCode);

    try {
      await pipeline(obj.body, res);
    } catch (pipeErr) {
      if (!res.headersSent) {
        throw new HttpException(
          'Failed to stream attachment',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
      try {
        res.destroy(pipeErr as Error);
      } catch {
        /* ignore */
      }
    }
  }

  /** Ensure attachment belongs to this video (for review routes). */
  private async assertAttachmentOnVideo(
    videoId: string,
    attachmentId: string,
  ): Promise<void> {
    const service = this.supabaseService.getServiceClient();
    const { data, error } = await service
      .from('video_attachments')
      .select('id')
      .eq('id', attachmentId)
      .eq('video_id', videoId)
      .maybeSingle();
    if (error || !data) {
      throw new HttpException('Attachment not found', HttpStatus.NOT_FOUND);
    }
  }

  /** Attach reviewer profile (service role) — browser Supabase client cannot read other users' rows. */
  private async enrichAttachmentReviewsWithReviewer(service: any, rows: any[]): Promise<any[]> {
    const list = rows || [];
    const userIds = [...new Set(list.map((r: any) => r.user_id).filter(Boolean))];
    let users: any[] = [];
    if (userIds.length > 0) {
      const { data: u } = await service
        .from('users')
        .select('id, email, full_name, avatar_url')
        .in('id', userIds);
      users = u || [];
    }
    const userMap = new Map(users.map((u: any) => [u.id, u]));
    return list.map((r: any) => {
      const u = r.user_id ? userMap.get(r.user_id) : null;
      const reviewer = u
        ? {
          user_id: u.id,
          full_name: u.full_name ?? undefined,
          email: u.email ?? undefined,
          avatar_url: u.avatar_url ?? undefined,
        }
        : r.guest_name || r.guest_email
          ? {
            user_id: r.user_id || '',
            full_name: (r.guest_name as string)?.trim() || undefined,
            email: (r.guest_email as string)?.trim() || undefined,
            avatar_url: undefined,
          }
          : undefined;
      return { ...r, reviewer };
    });
  }

  @Get('attachments/:attachmentId/reviews')
  async getAttachmentReviews(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('attachmentId') attachmentId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    await this.assertAttachmentOnVideo(videoId, attachmentId);
    const service = this.supabaseService.getServiceClient();
    const { data: reviews, error } = await service
      .from('video_attachment_reviews')
      .select('*')
      .eq('video_attachment_id', attachmentId)
      .order('created_at', { ascending: false });
    if (error) {
      this.logger.warn(`getAttachmentReviews: ${error.message}`);
      return { reviews: [] };
    }
    const enriched = await this.enrichAttachmentReviewsWithReviewer(service, reviews || []);
    return { reviews: enriched };
  }

  @Post('attachments/:attachmentId/reviews/voice')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: multer.memoryStorage(),
      limits: { fileSize: getMaxUploadBytes() },
    }),
  )
  async uploadAttachmentReviewVoice(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('attachmentId') attachmentId: string,
    @Request() req: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    await this.assertAttachmentOnVideo(videoId, attachmentId);
    if (!file?.buffer || !Buffer.isBuffer(file.buffer)) {
      throw new BadRequestException('No file provided');
    }
    const mime = file.mimetype || 'application/octet-stream';
    const normalized = normalizeReviewVoiceMimeType(mime);
    const ext = fileExtensionForAudioMime(normalized);
    const userId = req.user.userId;
    const key = `video-attachment-review-voice/${projectId}/${videoId}/${attachmentId}/${userId}/${Date.now()}.${ext}`;
    const uploaded = await uploadReviewVoiceToB2({
      b2: this.b2Service,
      buffer: file.buffer,
      mimeType: mime,
      storageKey: key,
    });
    const duration = parseOptionalVoiceDurationSec(req.body as Record<string, unknown>);
    return {
      voice_note_url: uploaded.voice_note_url,
      voice_note_mime_type: uploaded.voice_note_mime_type,
      ...(duration != null ? { voice_note_duration_sec: duration } : {}),
    };
  }

  @Post('attachments/:attachmentId/reviews')
  async createAttachmentReview(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('attachmentId') attachmentId: string,
    @Request() req: any,
    @Body()
    body: {
      content?: string;
      parent_id?: string;
      timestamp_seconds?: number | null;
      position_x?: number;
      position_y?: number;
      marker_width?: number;
      marker_height?: number;
      annotations?: unknown;
      voice_note_url?: string;
      voice_note_mime_type?: string;
      voice_note_duration_sec?: number | null;
    },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    await this.assertAttachmentOnVideo(videoId, attachmentId);
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    const voiceUrl = typeof body.voice_note_url === 'string' ? body.voice_note_url.trim() : '';
    const hasVoice = voiceUrl.length > 0;
    if (!content && !hasVoice) {
      throw new BadRequestException('Content or voice note is required');
    }
    let voiceMime: string | null = null;
    if (hasVoice) {
      const rawMime = typeof body.voice_note_mime_type === 'string' ? body.voice_note_mime_type.trim() : '';
      try {
        voiceMime = rawMime ? normalizeReviewVoiceMimeType(rawMime) : null;
      } catch {
        voiceMime = null;
      }
    }
    let voiceDur: number | null = null;
    if (body.voice_note_duration_sec != null) {
      const n = Number(body.voice_note_duration_sec);
      if (Number.isFinite(n) && n >= 0 && n <= 4 * 3600) {
        voiceDur = Math.round(n * 1000) / 1000;
      }
    }
    const service = this.supabaseService.getServiceClient();
    const insertPayload: Record<string, unknown> = {
      video_id: videoId,
      video_attachment_id: attachmentId,
      user_id: req.user.userId,
      content,
      parent_id: body.parent_id || null,
      timestamp_seconds: body.timestamp_seconds ?? null,
      position_x: body.position_x ?? null,
      position_y: body.position_y ?? null,
      marker_width: body.marker_width ?? null,
      marker_height: body.marker_height ?? null,
      annotations: body.annotations ?? null,
      resolved: false,
      voice_note_url: hasVoice ? voiceUrl : null,
      voice_note_mime_type: hasVoice ? voiceMime : null,
      voice_note_duration_sec: hasVoice ? voiceDur : null,
    };
    const { data: review, error } = await service
      .from('video_attachment_reviews')
      .insert(insertPayload)
      .select()
      .single();
    if (error) {
      this.logger.error(`createAttachmentReview: ${error.message}`);
      throw new HttpException(
        error.message || 'Failed to create review',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    const [withReviewer] = await this.enrichAttachmentReviewsWithReviewer(service, [review]);
    return { review: withReviewer ?? review };
  }

  @Patch('attachments/:attachmentId/reviews/:reviewId')
  async updateAttachmentReview(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('attachmentId') attachmentId: string,
    @Param('reviewId') reviewId: string,
    @Request() req: any,
    @Body() body: { resolved?: boolean; content?: string },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    await this.assertAttachmentOnVideo(videoId, attachmentId);
    const updates: Record<string, unknown> = {};
    if (typeof body.resolved === 'boolean') {
      updates.resolved = body.resolved;
    }
    if (typeof body.content === 'string') {
      const trimmed = body.content.trim();
      if (trimmed) {
        updates.content = trimmed;
      }
    }
    if (Object.keys(updates).length === 0) {
      throw new BadRequestException('No valid fields to update');
    }
    const service = this.supabaseService.getServiceClient();
    const { data: review, error } = await service
      .from('video_attachment_reviews')
      .update(updates)
      .eq('id', reviewId)
      .eq('video_attachment_id', attachmentId)
      .select()
      .maybeSingle();
    if (error) {
      this.logger.error(`updateAttachmentReview: ${error.message}`);
      throw new HttpException(
        error.message || 'Failed to update review',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    if (!review) {
      throw new HttpException('Review not found', HttpStatus.NOT_FOUND);
    }
    const [withReviewer] = await this.enrichAttachmentReviewsWithReviewer(service, [review]);
    return { review: withReviewer ?? review };
  }

  @Delete('attachments/:attachmentId/reviews/:reviewId')
  async deleteAttachmentReview(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('attachmentId') attachmentId: string,
    @Param('reviewId') reviewId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    await this.assertAttachmentOnVideo(videoId, attachmentId);
    const service = this.supabaseService.getServiceClient();
    const { error } = await service
      .from('video_attachment_reviews')
      .delete()
      .eq('id', reviewId)
      .eq('video_attachment_id', attachmentId);
    if (error) {
      this.logger.error(`deleteAttachmentReview: ${error.message}`);
      throw new HttpException(
        error.message || 'Failed to delete review',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    return { success: true };
  }

  @Post('attachments')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: multer.memoryStorage(),
      limits: { fileSize: getMaxUploadBytes() },
    }),
  )
  async createAttachment(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('No file provided');
    }
    const buffer = file.buffer;
    if (!buffer || !Buffer.isBuffer(buffer)) {
      throw new BadRequestException('File data not received. Try again.');
    }
    try {
      const accessToken = extractAccessToken(req);
      await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
      const userId = req.user.userId;
      const name = (file.originalname || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
      const key = `video-attachments/${projectId}/${videoId}/${userId}/${Date.now()}-${name}`;
      const bucket = B2_BUCKETS.DRIVE_FILES;
      const result = await this.b2Service.uploadFile(
        bucket,
        key,
        buffer,
        file.mimetype || 'application/octet-stream',
        { skipTypeValidation: true },
      );
      const service = this.supabaseService.getServiceClient();
      const { data: row, error } = await service
        .from('video_attachments')
        .insert({
          video_id: videoId,
          uploaded_by: userId,
          name: file.originalname || name,
          storage_bucket: bucket,
          storage_key: result.key,
          file_url: result.url,
          file_type: file.mimetype || null,
          file_size: file.size ?? null,
          is_cover: false,
        })
        .select()
        .single();
      if (error) {
        console.error('[VideosController] createAttachment insert error:', error);
        throw new HttpException(
          error.message || 'Failed to save attachment',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
      await this.insertActivity(service, videoId, userId, 'add_attachment', 'video_attachments', (row as any)?.id ?? null, {
        name: (row as any)?.name ?? file.originalname ?? name,
      });
      const attachment = { ...row, file_url: result.url };
      return attachment;
    } catch (err: any) {
      if (err instanceof BadRequestException || err instanceof HttpException) {
        throw err;
      }
      const msg = err?.message || String(err);
      console.error('[VideosController] createAttachment error:', msg, err?.stack);
      if (msg.includes('Missing B2') || msg.includes('not configured')) {
        throw new HttpException('Storage not configured', HttpStatus.SERVICE_UNAVAILABLE);
      }
      if (msg.includes('File type not allowed') || msg.includes('not allowed')) {
        throw new BadRequestException(msg);
      }
      throw new HttpException(
        msg || 'Failed to upload attachment',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Delete('attachments/:attachmentId')
  async deleteAttachment(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('attachmentId') attachmentId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { error } = await service.from('video_attachments').delete().eq('id', attachmentId).eq('video_id', videoId);
    if (error) throw new HttpException(error.message || 'Failed to delete attachment', HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true };
  }

  @Get('labels')
  async getLabels(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: videoLabels, error } = await service.from('video_labels').select('*, label:project_labels(*)').eq('video_id', videoId);
    if (error) return { labels: [] };
    return { labels: (videoLabels || []).map((vl: any) => vl.label || vl) };
  }

  @Post('labels')
  async addLabel(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Body() body: { labelId: string },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    if (!body.labelId) throw new HttpException('labelId is required', HttpStatus.BAD_REQUEST);
    const service = this.supabaseService.getServiceClient();
    const { data: row, error } = await service.from('video_labels').insert({ video_id: videoId, label_id: body.labelId }).select().single();
    if (error) {
      const anyErr = error as any;
      const message: string = anyErr?.message || '';
      const code: string | undefined = anyErr?.code;
      const missingVideoLabels = /video_labels/i.test(message) || code === '42P01';
      const missingProjectLabels = /project_labels/i.test(message);

      if (missingVideoLabels || missingProjectLabels) {
        throw new HttpException(
          {
            error: 'Labels feature requires database migration. Run supabase-migrations/apply-labels.sql in Supabase SQL Editor.',
          },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }

      throw new HttpException(anyErr?.message || 'Failed to add label', HttpStatus.INTERNAL_SERVER_ERROR);
    }
    const { data: labelRow } = await service.from('project_labels').select('name').eq('id', body.labelId).single();
    await this.insertActivity(service, videoId, req.user.userId, 'add_label', 'video_labels', (row as any)?.id ?? null, {
      label_name: (labelRow as any)?.name ?? null,
      label_id: body.labelId,
    });
    return { label: row };
  }

  @Delete('labels')
  async removeLabel(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Query('labelId') labelId: string,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    if (!labelId) throw new HttpException('labelId is required', HttpStatus.BAD_REQUEST);
    const service = this.supabaseService.getServiceClient();
    const { data: labelRow } = await service.from('project_labels').select('name').eq('id', labelId).single();
    const { error } = await service.from('video_labels').delete().eq('video_id', videoId).eq('label_id', labelId);
    if (error) {
      const anyErr = error as any;
      const message: string = anyErr?.message || '';
      const code: string | undefined = anyErr?.code;
      const missingVideoLabels = /video_labels/i.test(message) || code === '42P01';
      const missingProjectLabels = /project_labels/i.test(message);

      if (missingVideoLabels || missingProjectLabels) {
        throw new HttpException(
          {
            error: 'Labels feature requires database migration. Run supabase-migrations/apply-labels.sql in Supabase SQL Editor.',
          },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }

      throw new HttpException(anyErr?.message || 'Failed to remove label', HttpStatus.INTERNAL_SERVER_ERROR);
    }
    await this.insertActivity(service, videoId, req.user.userId, 'remove_label', 'video_labels', null, {
      label_name: (labelRow as any)?.name ?? null,
      label_id: labelId,
    });
    return { success: true };
  }

  @Post('complete')
  async completeVideo(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Body() body: { contributors?: Array<{ user_id: string; amount?: number }> },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    const { error } = await service
      .from('videos')
      .update({
        status: 'Completed',
        // Mark as completed/archived so the Kanban board moves the card
        // from active columns into the "Completed" archive column.
        is_completed: true,
        is_archived: true,
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', videoId)
      .eq('project_id', projectId);

    if (error) {
      throw new HttpException(
        error.message || 'Failed to complete video',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const contributors = body.contributors || [];
    if (contributors.length > 0) {
      const upsertPromises = contributors
        .filter((c) => c.user_id)
        .map((c) =>
          service
            .from('video_payout_contributors')
            .upsert(
              {
                video_id: videoId,
                user_id: c.user_id!,
                amount: c.amount ?? 0,
              },
              { onConflict: 'video_id,user_id' },
            )
            .select(),
        );

      if (upsertPromises.length > 0) {
        await Promise.all(upsertPromises);
      }
    }

    const { data: video } = await service.from('videos').select('*').eq('id', videoId).single();
    const contributorsWithAmount = contributors.filter(
      (c) => c.user_id && typeof c.amount === 'number' && c.amount > 0,
    );
    const { payout_lines } = await this.economyService.createPayoutLinesForVideoCompletion(
      projectId,
      req.user.userId,
      videoId,
      (video as { title?: string } | null)?.title ?? null,
      contributorsWithAmount.map((c) => ({ user_id: c.user_id!, amount: c.amount! })),
      accessToken,
    );
    return { video: video || {}, payout_lines };
  }

  @Get('stage-checklist/:itemId')
  async getStageChecklistItem(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('itemId') itemId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: item, error } = await service.from('video_stage_checklist').select('*').eq('id', itemId).eq('video_id', videoId).single();
    if (error || !item) throw new HttpException('Item not found', HttpStatus.NOT_FOUND);
    return { item };
  }

  @Post('stage-checklist')
  async createStageChecklistItem(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Request() req: any,
    @Body() body: Record<string, unknown>,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: item, error } = await service.from('video_stage_checklist').insert({ video_id: videoId, ...body }).select().single();
    if (error) throw new HttpException(error.message || 'Failed to create item', HttpStatus.INTERNAL_SERVER_ERROR);
    return { item };
  }

  @Patch('stage-checklist/:itemId')
  async updateStageChecklistItem(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('itemId') itemId: string,
    @Request() req: any,
    @Body() body: Record<string, unknown>,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: item, error } = await service.from('video_stage_checklist').update(body).eq('id', itemId).eq('video_id', videoId).select().single();
    if (error) throw new HttpException(error.message || 'Failed to update item', HttpStatus.INTERNAL_SERVER_ERROR);
    return { item };
  }

  @Delete('stage-checklist/:itemId')
  async deleteStageChecklistItem(
    @Param('projectId') projectId: string,
    @Param('videoId') videoId: string,
    @Param('itemId') itemId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureVideoAccess(projectId, videoId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { error } = await service.from('video_stage_checklist').delete().eq('id', itemId).eq('video_id', videoId);
    if (error) throw new HttpException(error.message || 'Failed to delete item', HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true };
  }
}
