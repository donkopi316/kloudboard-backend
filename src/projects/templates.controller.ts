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

@Controller('api/projects/:projectId/templates')
@UseGuards(SupabaseAuthGuard)
export class TemplatesController {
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
    if (!isOwner && !membership) throw new HttpException('Not a project member', HttpStatus.FORBIDDEN);
  }

  @Get()
  async getTemplates(
    @Param('projectId') projectId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: templates, error } = await service
      .from('video_templates')
      .select('*, checklist_items:template_stage_checklists(*)')
      .eq('project_id', projectId)
      .order('created_at', { ascending: false });
    if (error) return { templates: [] };
    return { templates: templates || [] };
  }

  @Post()
  async createTemplate(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { name?: string; description?: string; checklist_items?: Array<{ title?: string; description?: string; stage_name?: string; order_index?: number; is_required?: boolean }> },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const name = body.name?.trim();
    if (!name) throw new HttpException('Template name is required', HttpStatus.BAD_REQUEST);
    const service = this.supabaseService.getServiceClient();
    const { data: template, error: templateError } = await service
      .from('video_templates')
      .insert({
        project_id: projectId,
        name,
        description: body.description?.trim() || null,
        created_by: req.user.userId,
      })
      .select()
      .single();
    if (templateError) throw new HttpException(templateError.message || 'Failed to create template', HttpStatus.INTERNAL_SERVER_ERROR);
    const checklist_items = body.checklist_items || [];
    if (checklist_items.length > 0) {
      const items = checklist_items
        .filter((item: any) => item.title?.trim())
        .map((item: any, index: number) => ({
          template_id: template.id,
          title: item.title.trim(),
          description: item.description?.trim() || null,
          stage_name: item.stage_name || '',
          order_index: item.order_index ?? index + 1,
          ...(item.is_required !== undefined ? { is_required: item.is_required } : {}),
        }));
      if (items.length > 0) {
        await service.from('template_stage_checklists').insert(items);
      }
    }
    const { data: complete } = await service
      .from('video_templates')
      .select('*, checklist_items:template_stage_checklists(*)')
      .eq('id', template.id)
      .single();
    return { template: complete || template };
  }

  @Get(':templateId')
  async getTemplate(
    @Param('projectId') projectId: string,
    @Param('templateId') templateId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: template, error } = await service
      .from('video_templates')
      .select('*, checklist_items:template_stage_checklists(*)')
      .eq('id', templateId)
      .eq('project_id', projectId)
      .single();
    if (error || !template) throw new HttpException('Template not found', HttpStatus.NOT_FOUND);
    return { template };
  }

  @Put(':templateId')
  async updateTemplate(
    @Param('projectId') projectId: string,
    @Param('templateId') templateId: string,
    @Request() req: any,
    @Body() body: { name?: string; description?: string; checklist_items?: Array<{ title?: string; description?: string; stage_name?: string; order_index?: number; is_required?: boolean }> },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (body.name !== undefined) updates.name = body.name?.trim();
    if (body.description !== undefined) updates.description = body.description?.trim() || null;
    const { data: template, error: templateError } = await service
      .from('video_templates')
      .update(updates)
      .eq('id', templateId)
      .eq('project_id', projectId)
      .select()
      .single();
    if (templateError) throw new HttpException(templateError.message || 'Failed to update template', HttpStatus.INTERNAL_SERVER_ERROR);
    if (body.checklist_items !== undefined) {
      await service.from('template_stage_checklists').delete().eq('template_id', templateId);
      if (body.checklist_items.length > 0) {
        const items = body.checklist_items
          .filter((item: any) => item.title?.trim())
          .map((item: any, index: number) => ({
            template_id: templateId,
            title: item.title.trim(),
            description: item.description?.trim() || null,
            stage_name: item.stage_name || '',
            order_index: item.order_index ?? index + 1,
            ...(item.is_required !== undefined ? { is_required: item.is_required } : {}),
          }));
        if (items.length > 0) await service.from('template_stage_checklists').insert(items);
      }
    }
    const { data: complete } = await service
      .from('video_templates')
      .select('*, checklist_items:template_stage_checklists(*)')
      .eq('id', templateId)
      .single();
    return { template: complete || template };
  }

  @Delete(':templateId')
  async deleteTemplate(
    @Param('projectId') projectId: string,
    @Param('templateId') templateId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    await service.from('template_stage_checklists').delete().eq('template_id', templateId);
    const { error } = await service.from('video_templates').delete().eq('id', templateId).eq('project_id', projectId);
    if (error) throw new HttpException(error.message || 'Failed to delete template', HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true };
  }
}
