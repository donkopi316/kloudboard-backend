import {
  Controller,
  Get,
  Put,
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

@Controller('api/projects/:projectId/team/:memberId/payout-config')
@UseGuards(SupabaseAuthGuard)
export class TeamPayoutConfigController {
  constructor(private readonly supabaseService: SupabaseService) { }

  private async ensureProjectAccess(projectId: string, userId: string, _accessToken?: string) {
    const service = this.supabaseService.getServiceClient();
    const { data: project } = await service.from('projects').select('user_id').eq('id', projectId).single();
    if (!project) throw new HttpException('Project not found', HttpStatus.NOT_FOUND);
    const isOwner = project.user_id === userId;
    const { data: membership } = await service
      .from('project_members')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!isOwner && !membership) throw new HttpException('Forbidden', HttpStatus.FORBIDDEN);
  }

  @Get()
  async getConfig(
    @Param('projectId') projectId: string,
    @Param('memberId') memberId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: config, error } = await service
      .from('payout_config')
      .select('*')
      .eq('project_id', projectId)
      .eq('member_id', memberId)
      .maybeSingle();
    if (error) return { config: null };
    return { config: config || null };
  }

  @Put()
  async updateConfig(
    @Param('projectId') projectId: string,
    @Param('memberId') memberId: string,
    @Request() req: any,
    @Body() body: Record<string, unknown>,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: existing } = await service
      .from('payout_config')
      .select('id')
      .eq('project_id', projectId)
      .eq('member_id', memberId)
      .maybeSingle();
    const payload = {
      config: body.config ?? null,
      configs: body.configs ?? null,
      updated_at: new Date().toISOString(),
    };

    if (existing) {
      const { data: config, error } = await service
        .from('payout_config')
        .update(payload)
        .eq('id', existing.id)
        .select()
        .single();
      if (error) throw new HttpException(error.message || 'Failed to update config', HttpStatus.INTERNAL_SERVER_ERROR);
      return { config };
    }
    const { data: config, error } = await service
      .from('payout_config')
      .insert({
        project_id: projectId,
        member_id: memberId,
        config: payload.config,
        configs: payload.configs,
      })
      .select()
      .single();
    if (error) throw new HttpException(error.message || 'Failed to create config', HttpStatus.INTERNAL_SERVER_ERROR);
    return { config };
  }
}
