import {
  Controller,
  Get,
  Post,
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

@Controller('api/projects/:projectId/payment-profiles')
@UseGuards(SupabaseAuthGuard)
export class PaymentProfilesController {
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
  async getProfiles(
    @Param('projectId') projectId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: configs, error } = await service
      .from('member_payout_configs')
      .select('amount, project_members!inner(user_id)')
      .eq('project_id', projectId)
      .eq('payout_type', 'per_item');
    if (error || !configs?.length) return { profiles: [] };
    const getUserId = (c: any) => {
      const pm = c.project_members;
      return Array.isArray(pm) ? pm[0]?.user_id : pm?.user_id;
    };
    const profiles = configs
      .filter((c: any) => getUserId(c))
      .map((c: any) => ({ user_id: getUserId(c), default_rate_per_video: Number(c.amount) || 0 }));
    return { profiles };
  }

  @Post()
  async createOrUpdateProfile(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { user_id: string; default_rate_per_video?: number },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    if (!body.user_id) throw new HttpException('user_id is required', HttpStatus.BAD_REQUEST);
    const service = this.supabaseService.getServiceClient();
    const { data: member } = await service
      .from('project_members')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', body.user_id)
      .maybeSingle();
    if (!member) throw new HttpException('Team member not found', HttpStatus.NOT_FOUND);
    const amount = Number(body.default_rate_per_video) || 0;
    const { data: existing } = await service
      .from('member_payout_configs')
      .select('id')
      .eq('project_id', projectId)
      .eq('member_id', member.id)
      .eq('payout_type', 'per_item')
      .maybeSingle();
    if (existing) {
      await service.from('member_payout_configs').update({ amount }).eq('id', existing.id);
    } else {
      await service.from('member_payout_configs').insert({
        project_id: projectId,
        member_id: member.id,
        payout_type: 'per_item',
        amount,
      });
    }
    return { user_id: body.user_id, default_rate_per_video: amount };
  }
}
