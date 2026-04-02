import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
  Logger,
  Patch,
  Delete,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import * as multer from 'multer';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SupabaseService } from '../supabase/supabase.service';
import { B2Service } from '../storage/b2.service';
import { extractAccessToken } from '../common/utils/request.util';
import { getMaxUploadBytes } from '../common/upload-limits';
import {
  fileExtensionForAudioMime,
  normalizeReviewVoiceMimeType,
  parseOptionalVoiceDurationSec,
  uploadReviewVoiceToB2,
} from '../common/review-voice-upload';
import { ReviewPresenceService } from './review-presence.service';

@Controller('api/projects/:projectId/drive/files/:fileId/reviews')
@UseGuards(SupabaseAuthGuard)
export class DriveFileReviewsController {
  private readonly logger = new Logger(DriveFileReviewsController.name);

  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly b2Service: B2Service,
    private readonly reviewPresenceService: ReviewPresenceService,
  ) {}

  private async ensureFileAccess(projectId: string, fileId: string, userId: string, accessToken?: string) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();
    const { data: project } = await supabase.from('projects').select('user_id').eq('id', projectId).single();
    if (!project) throw new HttpException('Project not found', HttpStatus.NOT_FOUND);
    const isOwner = project.user_id === userId;
    const { data: membership } = await supabase
      .from('project_members')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!isOwner && !membership) throw new HttpException('Forbidden', HttpStatus.FORBIDDEN);
  }

  /** Join users row for reviewer display (browser client cannot bulk-read users due to RLS). */
  private async enrichFileReviewsWithReviewer(service: any, rows: any[]): Promise<any[]> {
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

  /** Who else is viewing this file review (in-memory; best-effort per server instance). */
  @Get('presence')
  async getReviewPresence(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureFileAccess(projectId, fileId, req.user.userId, accessToken);
    const viewers = this.reviewPresenceService.getViewers(
      projectId,
      fileId,
      req.user.userId,
    );
    return { viewers };
  }

  @Post('presence')
  async postReviewPresence(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureFileAccess(projectId, fileId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: u } = await service
      .from('users')
      .select('full_name, avatar_url')
      .eq('id', req.user.userId)
      .maybeSingle();
    const fullName =
      typeof u?.full_name === 'string' && u.full_name.trim()
        ? u.full_name.trim()
        : 'User';
    const avatarUrl =
      typeof u?.avatar_url === 'string' && u.avatar_url.trim()
        ? u.avatar_url.trim()
        : undefined;
    this.reviewPresenceService.heartbeat(projectId, fileId, req.user.userId, {
      fullName,
      avatarUrl,
    });
    return { ok: true };
  }

  @Post('presence/leave')
  async leaveReviewPresence(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureFileAccess(projectId, fileId, req.user.userId, accessToken);
    this.reviewPresenceService.leave(projectId, fileId, req.user.userId);
    return { ok: true };
  }

  @Get()
  async getReviews(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureFileAccess(projectId, fileId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: reviews, error } = await service
      .from('file_reviews')
      .select('*')
      .eq('file_id', fileId)
      .order('created_at', { ascending: false });
    if (error) return { reviews: [] };
    const enriched = await this.enrichFileReviewsWithReviewer(service, reviews || []);
    return { reviews: enriched };
  }

  @Post('voice')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: multer.memoryStorage(),
      limits: { fileSize: getMaxUploadBytes() },
    }),
  )
  async uploadReviewVoice(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
    @Request() req: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureFileAccess(projectId, fileId, req.user.userId, accessToken);
    if (!file?.buffer || !Buffer.isBuffer(file.buffer)) {
      throw new BadRequestException('No file provided');
    }
    const service = this.supabaseService.getServiceClient();
    const { data: driveFile } = await service
      .from('drive_files')
      .select('id')
      .eq('id', fileId)
      .eq('project_id', projectId)
      .single();
    if (!driveFile) throw new HttpException('File not found', HttpStatus.NOT_FOUND);

    const mime = file.mimetype || 'application/octet-stream';
    const normalized = normalizeReviewVoiceMimeType(mime);
    const ext = fileExtensionForAudioMime(normalized);
    const userId = req.user.userId;
    const key = `file-review-voice/${projectId}/${fileId}/${userId}/${Date.now()}.${ext}`;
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

  @Post()
  async createReview(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
    @Request() req: any,
    @Body() body: {
      content?: string;
      parent_id?: string;
      timestamp_seconds?: number;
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
    await this.ensureFileAccess(projectId, fileId, req.user.userId, accessToken);
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    const voiceUrl = typeof body.voice_note_url === 'string' ? body.voice_note_url.trim() : '';
    const hasVoice = voiceUrl.length > 0;
    if (!content && !hasVoice) {
      throw new HttpException('Content or voice note is required', HttpStatus.BAD_REQUEST);
    }
    const service = this.supabaseService.getServiceClient();
    const { data: file } = await service.from('drive_files').select('id').eq('id', fileId).eq('project_id', projectId).single();
    if (!file) throw new HttpException('File not found', HttpStatus.NOT_FOUND);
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
    const insertPayload: Record<string, unknown> = {
      file_id: fileId,
      user_id: req.user.userId,
      content,
      parent_id: body.parent_id || null,
      timestamp_seconds: body.timestamp_seconds || null,
      position_x: body.position_x || null,
      position_y: body.position_y || null,
      marker_width: body.marker_width || null,
      marker_height: body.marker_height || null,
      annotations: body.annotations || null,
      resolved: false,
      voice_note_url: hasVoice ? voiceUrl : null,
      voice_note_mime_type: hasVoice ? voiceMime : null,
      voice_note_duration_sec: hasVoice ? voiceDur : null,
    };
    const { data: review, error } = await service.from('file_reviews').insert(insertPayload).select().single();
    if (error) {
      const errDetail = typeof error.details === 'string' ? error.details : JSON.stringify(error);
      this.logger.error(`Failed to create file review: ${error.message}`, errDetail);
      throw new HttpException(
        error.message || 'Failed to create review',
        HttpStatus.INTERNAL_SERVER_ERROR,
        { cause: error },
      );
    }
    const [withReviewer] = await this.enrichFileReviewsWithReviewer(service, [review]);
    return { review: withReviewer ?? review };
  }

  @Patch(':reviewId')
  async updateReview(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
    @Param('reviewId') reviewId: string,
    @Request() req: any,
    @Body() body: { resolved?: boolean; content?: string },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureFileAccess(projectId, fileId, req.user.userId, accessToken);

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
      throw new HttpException('No valid fields to update', HttpStatus.BAD_REQUEST);
    }

    const service = this.supabaseService.getServiceClient();
    const { data: review, error } = await service
      .from('file_reviews')
      .update(updates)
      .eq('id', reviewId)
      .eq('file_id', fileId)
      .select()
      .maybeSingle();

    if (error) {
      const errDetail = typeof error.details === 'string' ? error.details : JSON.stringify(error);
      this.logger.error(`Failed to update file review: ${error.message}`, errDetail);
      throw new HttpException(
        error.message || 'Failed to update review',
        HttpStatus.INTERNAL_SERVER_ERROR,
        { cause: error },
      );
    }

    if (!review) {
      throw new HttpException('Review not found', HttpStatus.NOT_FOUND);
    }

    const [withReviewer] = await this.enrichFileReviewsWithReviewer(service, [review]);
    return { review: withReviewer ?? review };
  }

  @Delete(':reviewId')
  async deleteReview(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
    @Param('reviewId') reviewId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureFileAccess(projectId, fileId, req.user.userId, accessToken);

    const service = this.supabaseService.getServiceClient();
    const { error } = await service
      .from('file_reviews')
      .delete()
      .eq('id', reviewId)
      .eq('file_id', fileId);

    if (error) {
      const errDetail = typeof error.details === 'string' ? error.details : JSON.stringify(error);
      this.logger.error(`Failed to delete file review: ${error.message}`, errDetail);
      throw new HttpException(
        error.message || 'Failed to delete review',
        HttpStatus.INTERNAL_SERVER_ERROR,
        { cause: error },
      );
    }

    return { success: true };
  }
}
