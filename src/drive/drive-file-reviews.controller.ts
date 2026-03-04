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
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SupabaseService } from '../supabase/supabase.service';
import { extractAccessToken } from '../common/utils/request.util';

@Controller('api/projects/:projectId/drive/files/:fileId/reviews')
@UseGuards(SupabaseAuthGuard)
export class DriveFileReviewsController {
  private readonly logger = new Logger(DriveFileReviewsController.name);

  constructor(private readonly supabaseService: SupabaseService) {}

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
    return { reviews: reviews || [] };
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
    },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureFileAccess(projectId, fileId, req.user.userId, accessToken);
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    if (!content) throw new HttpException('Content is required', HttpStatus.BAD_REQUEST);
    const service = this.supabaseService.getServiceClient();
    const { data: file } = await service.from('drive_files').select('id').eq('id', fileId).eq('project_id', projectId).single();
    if (!file) throw new HttpException('File not found', HttpStatus.NOT_FOUND);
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
    return { review };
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

    return { review };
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
