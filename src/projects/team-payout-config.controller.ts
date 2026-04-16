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
  ForbiddenException,
} from '@nestjs/common';
import { UpdateTeamPayoutConfigDto } from './dto/update-team-payout-config.dto';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SupabaseService } from '../supabase/supabase.service';
import { extractAccessToken } from '../common/utils/request.util';
import { ProjectsService } from './projects.service';

@Controller('api/projects/:projectId/team/:memberId/payout-config')
@UseGuards(SupabaseAuthGuard)
export class TeamPayoutConfigController {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly projectsService: ProjectsService,
  ) { }

  private async assertCanAccessMemberConfig(
    projectId: string,
    memberId: string,
    userId: string,
  ): Promise<void> {
    const service = this.supabaseService.getServiceClient();
    const [{ data: project }, { data: callerMembership }, { data: targetMembership }] =
      await Promise.all([
        service.from('projects').select('user_id').eq('id', projectId).single(),
        service
          .from('project_members')
          .select('user_id, role_tier')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
        service
          .from('project_members')
          .select('user_id')
          .eq('project_id', projectId)
          .eq('id', memberId)
          .maybeSingle(),
      ]);

    const isOwner = !!project && project.user_id === userId;
    const callerTier = (callerMembership?.role_tier || '').toString().toLowerCase();
    const isTrustedMember = callerTier === 'owner' || callerTier === 'member';
    const isSelf = !!targetMembership && targetMembership.user_id === userId;

    if (!isOwner && !isTrustedMember && !isSelf) {
      throw new ForbiddenException(
        'You do not have permission to access this payout config',
      );
    }
  }

  @Get()
  async getConfig(
    @Param('projectId') projectId: string,
    @Param('memberId') memberId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    await this.assertCanAccessMemberConfig(projectId, memberId, req.user.userId);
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
    @Body() body: UpdateTeamPayoutConfigDto,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    await this.assertCanAccessMemberConfig(projectId, memberId, req.user.userId);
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
