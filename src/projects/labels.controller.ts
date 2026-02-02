import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SupabaseService } from '../supabase/supabase.service';
import { extractAccessToken } from '../common/utils/request.util';

@Controller('api/projects/:projectId/labels')
@UseGuards(SupabaseAuthGuard)
export class LabelsController {
  constructor(private readonly supabaseService: SupabaseService) {}

  private async ensureProjectAccess(projectId: string, userId: string, accessToken?: string) {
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
  async getLabels(
    @Param('projectId') projectId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: rows, error } = await service
      .from('project_labels')
      .select('id, name, color')
      .eq('project_id', projectId)
      .order('name');
    if (error) return [];
    return rows ?? [];
  }

  @Post()
  async createLabel(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { name?: string; color?: string },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const color = typeof body.color === 'string' ? body.color.trim() : '#6b7280';
    if (!name) throw new HttpException('Name is required', HttpStatus.BAD_REQUEST);
    const service = this.supabaseService.getServiceClient();
    const { data: label, error } = await service
      .from('project_labels')
      .insert({ project_id: projectId, name, color })
      .select('id, name, color')
      .single();
    if (error) throw new HttpException(error.message || 'Failed to create label', HttpStatus.INTERNAL_SERVER_ERROR);
    return label;
  }

  @Put(':labelId')
  async updateLabel(
    @Param('projectId') projectId: string,
    @Param('labelId') labelId: string,
    @Request() req: any,
    @Body() body: { name?: string; color?: string },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const updates: Record<string, string> = {};
    if (typeof body.name === 'string') updates.name = body.name.trim();
    if (typeof body.color === 'string') updates.color = body.color.trim();
    if (Object.keys(updates).length === 0) throw new HttpException('No valid fields to update', HttpStatus.BAD_REQUEST);
    const service = this.supabaseService.getServiceClient();
    const { data: label, error } = await service
      .from('project_labels')
      .update(updates)
      .eq('id', labelId)
      .eq('project_id', projectId)
      .select('id, name, color')
      .single();
    if (error) throw new HttpException(error.message || 'Failed to update label', HttpStatus.INTERNAL_SERVER_ERROR);
    return label;
  }

  @Delete(':labelId')
  async deleteLabel(
    @Param('projectId') projectId: string,
    @Param('labelId') labelId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { error } = await service.from('project_labels').delete().eq('id', labelId).eq('project_id', projectId);
    if (error) throw new HttpException(error.message || 'Failed to delete label', HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true };
  }
}
