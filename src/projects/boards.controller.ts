import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
  Header,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SupabaseService } from '../supabase/supabase.service';
import { StagesService } from './stages.service';
import { ProjectsService } from './projects.service';
import { CreateStageDto } from './dto/create-stage.dto';
import { UpdateStageDto } from './dto/update-stage.dto';
import { extractAccessToken } from '../common/utils/request.util';

@Controller('api/projects/:projectId/boards')
@UseGuards(SupabaseAuthGuard)
export class BoardsController {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly stagesService: StagesService,
    private readonly projectsService: ProjectsService,
  ) { }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async getBoards(
    @Param('projectId') projectId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: boards, error } = await service
      .from('boards')
      .select('id, project_id, name, description, color, image_url, emoji, order_index, created_at, updated_at')
      .eq('project_id', projectId)
      .order('order_index', { ascending: true });
    if (error) return { boards: [] };
    return { boards: boards || [] };
  }

  @Get('summary')
  @Header('Cache-Control', 'private, no-store')
  async getBoardsSummary(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Query('limit') limitParam?: string,
    @Query('action') actionFilter?: string,
    @Query('user_id') userFilter?: string,
    @Query('board_id') boardFilter?: string,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    const activityLimit = Math.min(parseInt(limitParam || '50', 10) || 50, 200);

    // Parallel fetch: boards, videos, stages, project members, board members
    const [boardsResult, videosResult, stagesResult, membersResult] = await Promise.all([
      service.from('boards').select('id, name, color').eq('project_id', projectId).order('order_index', { ascending: true }),
      service.from('videos').select('id, title, status, board_id, due_date, is_archived, completed_at, created_at, updated_at').eq('project_id', projectId),
      service.from('kanban_stages').select('id, name, color, board_id, order_index').eq('project_id', projectId).order('order_index', { ascending: true }),
      service.from('project_members').select('user_id, role, role_tier, created_at').eq('project_id', projectId),
    ]);

    const boards = boardsResult.data || [];
    const allVideos = videosResult.data || [];
    const allStages = stagesResult.data || [];
    const members = membersResult.data || [];

    if (boards.length === 0) {
      return { boards: [], stats: [], recentActivity: [], teamActivity: [], boardMembers: [], unassignedCount: 0 };
    }

    const boardIds = boards.map((b: any) => b.id);

    const [allBoardMembers, projectResult] = await Promise.all([
      (async () => {
        try {
          const { data: bm } = await service
            .from('board_members')
            .select('board_id, user_id')
            .in('board_id', boardIds);
          return bm || [];
        } catch {
          return [];
        }
      })(),
      service.from('projects').select('user_id').eq('id', projectId).single(),
    ]);
    const ownerUserId = projectResult.data?.user_id;

    // Map video IDs for activity lookup
    const videoIds = allVideos.map((v: any) => v.id);
    const videoById = new Map(allVideos.map((v: any) => [v.id, v]));

    // Build stage lookups
    const stageNameById = new Map(allStages.map((s: any) => [s.id, s.name]));
    const stagesByBoard = new Map<string, any[]>();
    for (const s of allStages) {
      const bid = s.board_id || '';
      if (!stagesByBoard.has(bid)) stagesByBoard.set(bid, []);
      stagesByBoard.get(bid)!.push(s);
    }

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

    // ── Board stats (with stageBreakdown from remote, completed_at/is_archived awareness) ──
    const videosByBoard = new Map<string, any[]>();
    let unassignedCount = 0;
    for (const v of allVideos) {
      if (!v.board_id) { unassignedCount++; continue; }
      if (!videosByBoard.has(v.board_id)) videosByBoard.set(v.board_id, []);
      videosByBoard.get(v.board_id)!.push(v);
    }

    const stats = boards.map((board: any) => {
      const boardVideos = videosByBoard.get(board.id) || [];
      const total = boardVideos.length;
      const completedCount = boardVideos.filter((v: any) =>
        v.is_archived || v.completed_at ||
        (typeof v.status === 'string' && v.status.toLowerCase() === 'completed'),
      ).length;
      const activeCount = total - completedCount;
      const overdueCount = boardVideos.filter((v: any) =>
        v.due_date && new Date(v.due_date) < now && !(v.is_archived || v.completed_at),
      ).length;
      const completionPercent = total > 0 ? Math.round((completedCount / total) * 100) : 0;

      // Stage breakdown
      const boardStages = stagesByBoard.get(board.id) || stagesByBoard.get('') || [];
      const stageCounts = new Map<string, number>();
      for (const v of boardVideos) {
        if (v.status && !(v.is_archived || v.completed_at)) {
          stageCounts.set(v.status, (stageCounts.get(v.status) || 0) + 1);
        }
      }
      const stageBreakdown = boardStages
        .filter((s: any) => stageCounts.has(s.name))
        .map((s: any) => ({ name: s.name, color: s.color, count: stageCounts.get(s.name) || 0 }));

      let lastActivity: string | null = null;
      for (const v of boardVideos) {
        for (const d of [v.updated_at, v.completed_at].filter(Boolean) as string[]) {
          if (!lastActivity || d > lastActivity) lastActivity = d;
        }
      }

      return {
        boardId: board.id,
        boardName: board.name,
        boardColor: board.color || '#9ca3af',
        total,
        active: activeCount,
        completed: completedCount,
        overdue: overdueCount,
        completionPercent,
        stageBreakdown,
        lastActivity,
      };
    });

    const allTeamUserIds = [
      ...new Set([
        ...(ownerUserId ? [ownerUserId] : []),
        ...members.map((m: any) => m.user_id),
      ]),
    ];

    // ── Recent activity, team directory, and team activity counts in parallel (4 round-trips → 1 wave) ──
    let activityQueryPromise = Promise.resolve({ data: [] as any[] | null });
    if (videoIds.length > 0) {
      let q = service
        .from('video_activity')
        .select('id, video_id, user_id, action_type, entity_type, details, created_at')
        .in('video_id', videoIds)
        .order('created_at', { ascending: false })
        .limit(activityLimit);
      if (actionFilter) q = q.eq('action_type', actionFilter);
      if (userFilter) q = q.eq('user_id', userFilter);
      activityQueryPromise = Promise.resolve(q);
    }

    const teamUsersPromise =
      allTeamUserIds.length > 0
        ? Promise.resolve(
            service
              .from('users')
              .select('id, email, full_name, avatar_url')
              .in('id', allTeamUserIds),
          )
        : Promise.resolve({ data: [] as any[] | null });

    const todayActivityPromise =
      videoIds.length > 0 && allTeamUserIds.length > 0
        ? Promise.resolve(
            service
              .from('video_activity')
              .select('user_id, action_type, created_at')
              .in('video_id', videoIds)
              .gte('created_at', todayStart)
              .in('user_id', allTeamUserIds),
          )
        : Promise.resolve({ data: [] as any[] | null });

    const lastTeamActivityLimit = Math.max(allTeamUserIds.length * 2, 20);
    const lastActionsPromise =
      videoIds.length > 0 && allTeamUserIds.length > 0
        ? Promise.resolve(
            service
              .from('video_activity')
              .select('user_id, created_at')
              .in('video_id', videoIds)
              .in('user_id', allTeamUserIds)
              .order('created_at', { ascending: false })
              .limit(lastTeamActivityLimit),
          )
        : Promise.resolve({ data: [] as any[] | null });

    const [
      { data: activityRows },
      { data: teamUsers },
      { data: todayActivity },
      { data: lastActions },
    ] = await Promise.all([
      activityQueryPromise,
      teamUsersPromise,
      todayActivityPromise,
      lastActionsPromise,
    ]);

    const rawActivity = activityRows || [];
    const teamUserMap = new Map((teamUsers || []).map((u: any) => [u.id, u]));

    const activityUserIds = [...new Set(rawActivity.map((a: any) => a.user_id).filter(Boolean))];
    const missingActivityUserIds = activityUserIds.filter((id) => !teamUserMap.has(id));
    let userMap = new Map<string, any>(teamUserMap);
    if (missingActivityUserIds.length > 0) {
      const { data: extraUsers } = await service
        .from('users')
        .select('id, email, full_name, avatar_url')
        .in('id', missingActivityUserIds);
      for (const u of extraUsers || []) {
        userMap.set(u.id, u);
      }
    }

    let recentActivity: any[] = [];
    if (rawActivity.length > 0) {
      recentActivity = rawActivity
        .filter((a: any) => {
          if (!boardFilter) return true;
          const video = videoById.get(a.video_id);
          return video?.board_id === boardFilter;
        })
        .map((a: any) => {
          const video = videoById.get(a.video_id);
          const board = video ? boards.find((b: any) => b.id === video.board_id) : null;
          const user = userMap.get(a.user_id);
          const details = a.details || {};
          return {
            id: a.id,
            action: a.action_type,
            title: video?.title || 'Unknown card',
            videoId: a.video_id,
            user: user ? { id: user.id, name: user.full_name || user.email, avatar_url: user.avatar_url } : null,
            details: this.formatActivityDetails(a.action_type, details, stageNameById),
            metadata: details,
            boardName: board?.name || 'Unassigned',
            boardColor: board?.color || '#9ca3af',
            boardId: video?.board_id || null,
            date: a.created_at,
          };
        });
    }

    let teamActivity: any[] = [];
    if (allTeamUserIds.length > 0) {
      const todayActionCounts = new Map<string, number>();
      const todayCompletedCounts = new Map<string, number>();
      const lastActivityByUser = new Map<string, string>();

      for (const row of todayActivity || []) {
        todayActionCounts.set(row.user_id, (todayActionCounts.get(row.user_id) || 0) + 1);
        if (row.action_type === 'update_status') {
          todayCompletedCounts.set(row.user_id, (todayCompletedCounts.get(row.user_id) || 0) + 1);
        }
      }

      for (const row of lastActions || []) {
        if (!lastActivityByUser.has(row.user_id)) {
          lastActivityByUser.set(row.user_id, row.created_at);
        }
      }

      teamActivity = (teamUsers || [])
        .map((u: any) => {
          const member = members.find((m: any) => m.user_id === u.id);
          const isOwner = u.id === ownerUserId;
          return {
            userId: u.id,
            name: u.full_name || u.email,
            avatar_url: u.avatar_url,
            role: isOwner ? 'Owner' : member?.role || 'Member',
            roleTier: isOwner ? 'owner' : member?.role_tier || 'member',
            lastActiveAt: lastActivityByUser.get(u.id) || null,
            actionsToday: todayActionCounts.get(u.id) || 0,
            cardMovesToday: todayCompletedCounts.get(u.id) || 0,
          };
        })
        .sort((a: any, b: any) => b.actionsToday - a.actionsToday);
    }

    return { boards, stats, recentActivity, teamActivity, boardMembers: allBoardMembers, unassignedCount };
  }

  private formatActivityDetails(
    actionType: string,
    details: Record<string, any>,
    stageNameById: Map<string, string>,
  ): string {
    switch (actionType) {
      case 'update_status': {
        const from = stageNameById.get(details.from) || details.from || '?';
        const to = stageNameById.get(details.to) || details.to || '?';
        return `moved card from ${from} to ${to}`;
      }
      case 'update_description': return 'updated description';
      case 'update_due_date': return 'changed due date';
      case 'add_member': return `added ${details.name || 'a member'}`;
      case 'remove_member': return `removed ${details.name || 'a member'}`;
      case 'add_checklist_item': return `added checklist item "${details.title || ''}"`;
      case 'complete_checklist_item': return `completed "${details.title || ''}"`;
      case 'incomplete_checklist_item': return `unchecked "${details.title || ''}"`;
      case 'delete_checklist_item': return `deleted checklist item "${details.title || ''}"`;
      case 'add_comment': return 'added a comment';
      case 'add_attachment': return `attached ${details.file_name || 'a file'}`;
      case 'add_label': return `added label "${details.label_name || ''}"`;
      case 'remove_label': return `removed label "${details.label_name || ''}"`;
      default: return actionType.replace(/_/g, ' ');
    }
  }

  @Post()
  async createBoard(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { name?: string; description?: string; color?: string; image_url?: string; emoji?: string },
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: maxOrder } = await service.from('boards').select('order_index').eq('project_id', projectId).order('order_index', { ascending: false }).limit(1).maybeSingle();
    const order_index = (maxOrder?.order_index ?? -1) + 1;
    const insertData: Record<string, unknown> = {
      project_id: projectId,
      name: body.name?.trim() || 'New Board',
      order_index,
    };
    if (typeof body.description === 'string' && body.description.trim()) {
      insertData.description = body.description.trim();
    }
    if (typeof body.color === 'string' && body.color.trim()) {
      insertData.color = body.color.trim();
    }
    if (typeof body.image_url === 'string' && body.image_url.trim()) {
      insertData.image_url = body.image_url.trim();
    }
    if (typeof body.emoji === 'string' && body.emoji.trim()) {
      insertData.emoji = body.emoji.trim();
    }
    const { data: board, error } = await service
      .from('boards')
      .insert(insertData)
      .select()
      .single();
    if (error) throw new HttpException(error.message || 'Failed to create board', HttpStatus.INTERNAL_SERVER_ERROR);
    return { board };
  }

  @Get(':boardId/kanban')
  // Board data must not be cached by clients: new cards/columns disappeared until full refresh.
  @Header('Cache-Control', 'private, no-store')
  async getBoardKanban(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    // Single access check covers all sub-queries; getStages/getVideos will
    // hit the in-memory cache on their own ensureProjectAccess calls.
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    // Verify board + fetch stages + fetch videos in parallel instead of sequentially.
    const [boardResult, stagesResult, videosResult] = await Promise.all([
      service
        .from('boards')
        .select('id')
        .eq('id', boardId)
        .eq('project_id', projectId)
        .maybeSingle(),
      this.stagesService.getStages(projectId, req.user.userId, accessToken, boardId),
      this.projectsService.getVideos(projectId, req.user.userId, accessToken, boardId),
    ]);

    if (boardResult.error || !boardResult.data) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }

    return {
      stages: stagesResult.stages,
      videos: videosResult.videos,
    };
  }

  @Get(':boardId/stages')
  async getBoardStages(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }
    return this.stagesService.getStages(projectId, req.user.userId, accessToken);
  }

  @Post(':boardId/stages')
  async createBoardStage(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
    @Body() createStageDto: CreateStageDto,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }
    return this.stagesService.createStage(projectId, req.user.userId, createStageDto);
  }

  @Patch(':boardId/stages/:stageId')
  async updateBoardStage(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Param('stageId') stageId: string,
    @Request() req: any,
    @Body() updateStageDto: UpdateStageDto,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }
    return this.stagesService.updateStage(projectId, stageId, req.user.userId, updateStageDto);
  }

  @Delete(':boardId/stages/:stageId')
  async deleteBoardStage(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Param('stageId') stageId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }
    return this.stagesService.deleteStage(projectId, stageId, req.user.userId);
  }

  @Get(':boardId/videos')
  async getBoardVideos(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }
    return this.projectsService.getVideos(projectId, req.user.userId, accessToken, boardId);
  }

  @Patch(':boardId')
  async updateBoard(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
    @Body() body: { name?: string; order_index?: number; color?: string | null; image_url?: string | null; emoji?: string | null },
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const updates: Record<string, unknown> = {};
    if (typeof body.name === 'string') updates.name = body.name.trim();
    if (typeof body.order_index === 'number') updates.order_index = body.order_index;
    if (body && 'color' in body) {
      if (typeof body.color === 'string' && body.color.trim()) {
        updates.color = body.color.trim();
      } else if (body.color === null) {
        updates.color = null;
      }
    }
    if (body && 'image_url' in body) {
      if (typeof body.image_url === 'string' && body.image_url.trim()) {
        updates.image_url = body.image_url.trim();
      } else if (body.image_url === null) {
        updates.image_url = null;
      }
    }
    if (body && 'emoji' in body) {
      if (typeof body.emoji === 'string' && body.emoji.trim()) {
        updates.emoji = body.emoji.trim();
      } else if (body.emoji === null) {
        updates.emoji = null;
      }
    }
    if (Object.keys(updates).length === 0) throw new HttpException('No valid fields to update', HttpStatus.BAD_REQUEST);
    const { data: board, error } = await service
      .from('boards')
      .update(updates)
      .eq('id', boardId)
      .eq('project_id', projectId)
      .select()
      .single();
    if (error) throw new HttpException(error.message || 'Failed to update board', HttpStatus.INTERNAL_SERVER_ERROR);
    return { board };
  }

  @Delete(':boardId')
  async deleteBoard(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    // Clean up related data first to avoid foreign key issues on older schemas
    // where ON DELETE CASCADE / SET NULL may not be fully configured.
    const { error: stagesError } = await service
      .from('kanban_stages')
      .delete()
      .eq('project_id', projectId)
      .eq('board_id', boardId);
    if (stagesError) {
      // Log the underlying error for easier debugging while returning a generic message
      // eslint-disable-next-line no-console
      console.error('[BoardsController] Failed to delete kanban_stages for board', {
        projectId,
        boardId,
        error: stagesError,
      });
      throw new HttpException(
        stagesError.message || 'Failed to delete board stages. Ensure kanban migrations are applied.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const { error: checklistError } = await service
      .from('video_checklist_items')
      .delete()
      .eq('video_id', boardId as any)
      .limit(0); // no-op for schemas without this relation; avoid scan
    if (checklistError && checklistError.code !== '42P01') {
      // 42P01 = relation does not exist – safe to ignore if table is missing
      // eslint-disable-next-line no-console
      console.error('[BoardsController] Failed to delete checklist items for board', {
        projectId,
        boardId,
        error: checklistError,
      });
    }

    // Unlink videos from this board instead of deleting them
    const { error: videosError } = await service
      .from('videos')
      .update({ board_id: null })
      .eq('project_id', projectId)
      .eq('board_id', boardId);
    if (videosError) {
      // eslint-disable-next-line no-console
      console.error('[BoardsController] Failed to unlink videos for board', {
        projectId,
        boardId,
        error: videosError,
      });
      throw new HttpException(
        videosError.message || 'Failed to unlink cards from board before deletion.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    // Remove board members explicitly (even though FK is ON DELETE CASCADE in latest schema)
    const { error: membersError } = await service
      .from('board_members')
      .delete()
      .eq('board_id', boardId);
    if (membersError && membersError.code !== '42P01') {
      // 42P01 = relation does not exist – indicates board_members migration not applied
      // eslint-disable-next-line no-console
      console.error('[BoardsController] Failed to delete board_members for board', {
        projectId,
        boardId,
        error: membersError,
      });
      throw new HttpException(
        membersError.message ||
        'Failed to delete board members. Run kloudboard-backend/supabase/migrations/create_board_members.sql in Supabase.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const { error } = await service
      .from('boards')
      .delete()
      .eq('id', boardId)
      .eq('project_id', projectId);
    if (error) {
      // eslint-disable-next-line no-console
      console.error('[BoardsController] Failed to delete board', {
        projectId,
        boardId,
        error,
      });
      throw new HttpException(error.message || 'Failed to delete board', HttpStatus.INTERNAL_SERVER_ERROR);
    }
    return { success: true };
  }

  @Get(':boardId/members')
  async getBoardMembers(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id, project_id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }

    const { data: members, error } = await service
      .from('board_members')
      .select('user_id')
      .eq('board_id', boardId);

    if (error) {
      const code = (error as any).code;
      const message = (error as any).message || '';
      if (code === '42P01' || /relation ["']?board_members["']? does not exist/i.test(message)) {
        throw new HttpException(
          'Board members feature requires database migration. Run kloudboard-backend/supabase/migrations/create_board_members.sql in Supabase SQL Editor.',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new HttpException(error.message || 'Failed to fetch board members', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return { members: members || [] };
  }

  @Post(':boardId/members')
  async addBoardMember(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
    @Body() body: { user_id?: string },
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id, project_id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }

    const userId = typeof body.user_id === 'string' ? body.user_id : '';
    if (!userId) {
      throw new HttpException('user_id is required', HttpStatus.BAD_REQUEST);
    }

    const { data: member, error: memberError } = await service
      .from('project_members')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (memberError) {
      throw new HttpException(memberError.message || 'Failed to validate project member', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    if (!member) {
      throw new HttpException('User is not a member of this project', HttpStatus.BAD_REQUEST);
    }

    const { data: row, error } = await service
      .from('board_members')
      .insert({ board_id: boardId, user_id: userId })
      .select()
      .single();

    if (error) {
      const code = (error as any).code;
      const message = (error as any).message || '';
      if (code === '42P01' || /relation ["']?board_members["']? does not exist/i.test(message)) {
        throw new HttpException(
          'Board members feature requires database migration. Run kloudboard-backend/supabase/migrations/create_board_members.sql in Supabase SQL Editor.',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      if (code === '23505' || /unique constraint|duplicate key/i.test(message)) {
        throw new HttpException('User is already a member of this board.', HttpStatus.CONFLICT);
      }
      if (code === '23503' || /foreign key|violates foreign key/i.test(message)) {
        throw new HttpException('User or board not found. Ensure the user is a project member.', HttpStatus.BAD_REQUEST);
      }
      throw new HttpException(error.message || 'Failed to add board member', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return { member: row };
  }

  @Delete(':boardId/members/:userId')
  async removeBoardMember(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Param('userId') userId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id, project_id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }

    const { error } = await service
      .from('board_members')
      .delete()
      .eq('board_id', boardId)
      .eq('user_id', userId);

    if (error) {
      const code = (error as any).code;
      const message = (error as any).message || '';
      if (code === '42P01' || /relation ["']?board_members["']? does not exist/i.test(message)) {
        throw new HttpException(
          'Board members feature requires database migration. Run kloudboard-backend/supabase/migrations/create_board_members.sql in Supabase SQL Editor.',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new HttpException(error.message || 'Failed to remove board member', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return { success: true };
  }

  @Post(':boardId/duplicate')
  async duplicateBoard(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
    @Body()
    body: {
      name?: string;
      include_columns?: boolean;
      include_cards?: boolean;
      include_labels?: boolean;
      include_checklists?: boolean;
      include_completed_cards?: boolean;
      include_members?: boolean;
    },
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    const { data: sourceBoard, error: boardError } = await service
      .from('boards')
      .select('*')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();

    if (boardError || !sourceBoard) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }

    const { data: maxOrder } = await service
      .from('boards')
      .select('order_index')
      .eq('project_id', projectId)
      .order('order_index', { ascending: false })
      .limit(1)
      .maybeSingle();

    const order_index = (maxOrder?.order_index ?? -1) + 1;
    const name =
      (body.name ?? '').trim() ||
      (typeof sourceBoard.name === 'string' && sourceBoard.name.trim()
        ? `${sourceBoard.name.trim()} (Copy)`
        : 'New Board');

    const insertData: Record<string, unknown> = {
      project_id: projectId,
      name,
      order_index,
    };

    if (typeof sourceBoard.description === 'string' && sourceBoard.description.trim()) {
      insertData.description = sourceBoard.description.trim();
    }

    if (typeof sourceBoard.color === 'string' && sourceBoard.color.trim()) {
      insertData.color = sourceBoard.color.trim();
    }

    if (typeof sourceBoard.image_url === 'string' && sourceBoard.image_url.trim()) {
      insertData.image_url = sourceBoard.image_url.trim();
    }

    if (typeof sourceBoard.emoji === 'string' && sourceBoard.emoji.trim()) {
      insertData.emoji = sourceBoard.emoji.trim();
    }

    const { data: newBoard, error: insertError } = await service
      .from('boards')
      .insert(insertData)
      .select()
      .single();

    if (insertError) {
      throw new HttpException(insertError.message || 'Failed to duplicate board', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return { board: newBoard };
  }
}
