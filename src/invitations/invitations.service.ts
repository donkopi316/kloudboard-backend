import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { StripeService } from '../stripe/stripe.service';

@Injectable()
export class InvitationsService {
  constructor(
    private supabaseService: SupabaseService,
    private stripeService: StripeService,
  ) { }


  /**
   * Public: get minimal invitation info by token (no auth).
   * Returns project name, role, status, expiresAt for the invite page.
   */
  async getInvitationByToken(token: string) {
    const supabase = this.supabaseService.getServiceClient();
    const { data: invitation, error: invError } = await supabase
      .from('project_invitations')
      .select('status, expires_at, role, role_tier, project:projects(id, name)')
      .eq('token', token)
      .maybeSingle();

    if (invError || !invitation) {
      throw new NotFoundException('Invitation not found');
    }

    const projectName = (invitation.project as { name?: string } | null)?.name ?? null;
    const role = invitation.role ?? null;
    const roleTier = invitation.role_tier ?? null;
    const status = invitation.status;
    const expiresAt = invitation.expires_at ?? null;

    if (status === 'pending' && expiresAt && new Date(expiresAt) < new Date()) {
      throw new BadRequestException('Invitation has expired');
    }

    return { projectName, inviterName: 'A team member', role, roleTier, status, expiresAt };
  }

  async getPendingInvitations(userId: string) {
    const supabase = this.supabaseService.getClient();

    const { data: invitations, error } = await supabase
      .from('project_invitations')
      .select(
        `
        *,
        project:projects(id, name)
      `,
      )
      .eq('email', userId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to fetch invitations: ${error.message}`);
    }

    return { invitations: invitations || [] };
  }


  async acceptInvitation(invitationToken: string, userId: string) {
    const supabase = this.supabaseService.getServiceClient();

    let { data: invitation, error: invError } = await supabase
      .from('project_invitations')
      .select('*')
      .eq('token', invitationToken)
      .eq('status', 'pending')
      .maybeSingle();

    if (invError) {
      throw new NotFoundException('Invitation not found');
    }

    if (!invitation) {
      const { data: anyStatus } = await supabase
        .from('project_invitations')
        .select('*')
        .eq('token', invitationToken)
        .maybeSingle();
      if (anyStatus?.status === 'accepted') {
        const { data: project } = await supabase
          .from('projects')
          .select('id, name')
          .eq('id', anyStatus.project_id)
          .maybeSingle();
        const { data: member } = await supabase
          .from('project_members')
          .select('id')
          .eq('project_id', anyStatus.project_id)
          .eq('user_id', userId)
          .maybeSingle();
        if (member) {
          return { success: true, project: project ? { id: project.id, name: project.name } : undefined };
        }
        throw new BadRequestException('This invitation was already accepted by another account.');
      }
      if (anyStatus?.status === 'declined') {
        throw new BadRequestException('This invitation was declined.');
      }
      throw new NotFoundException('Invitation not found');
    }

    if (
      invitation.expires_at &&
      new Date(invitation.expires_at) < new Date()
    ) {
      throw new BadRequestException('Invitation has expired');
    }

    const { data: existingMember, error: existingMemberError } = await supabase
      .from('project_members')
      .select('id')
      .eq('project_id', invitation.project_id)
      .eq('user_id', userId)
      .maybeSingle();

    if (existingMemberError) {
      throw new Error(`Failed to check existing membership: ${existingMemberError.message}`);
    }

    const { data, error } = await supabase
      .from('project_invitations')
      .update({
        status: 'accepted',
        accepted_at: new Date().toISOString(),
      })
      .eq('id', invitation.id)
      .select();

    if (error) {
      throw new Error(`Failed to accept invitation: ${error.message}`);
    }

    if (!existingMember) {
      const memberPayload: Record<string, unknown> = {
        project_id: invitation.project_id,
        user_id: userId,
        role: invitation.role || 'member',
        created_at: new Date().toISOString(),
      };
      if (invitation.role_tier != null) {
        memberPayload.role_tier = invitation.role_tier;
      }
      const invitePerms = invitation.permissions ?? invitation.custom_permissions;
      if (invitePerms != null && typeof invitePerms === 'object' && Object.keys(invitePerms).length > 0) {
        memberPayload.permissions = invitePerms;
      } else if ((memberPayload.role_tier || 'member') !== 'guest') {
        // Non-guest members without explicit permissions get full access defaults
        memberPayload.permissions = {
          page_dashboard: true, page_board: true, page_economy: true, page_wallet: true,
          page_chat: true, page_team: true, page_settings: true, page_calendar: true,
          page_drive: true, page_templates: true, page_memory: true,
          dashboard_view_stats: true, dashboard_view_analytics: true, dashboard_view_inbox: true,
          dashboard_view_platforms: true, dashboard_view_revenue: true, dashboard_export_reports: true,
          dashboard_manage_channels: true, dashboard_refresh_stats: true,
          board_view_all_videos: true, board_view_assigned_only: true, board_create_video: true,
          board_edit_video: true, board_delete_video: true, board_move_video: true,
          board_manage_stages: true, board_assign_members: true, board_manage_labels: true,
          board_view_analytics: true,
          chat_send_messages: true, chat_delete_own_messages: true, chat_delete_any_message: true,
          chat_create_channels: true, chat_manage_channels: true, chat_view_all_channels: true,
          chat_send_attachments: true, chat_mention_everyone: true, chat_start_threads: true,
          chat_pin_messages: true, chat_manage_permissions: true,
          team_view_members: true, team_view_roles: true, team_invite_members: true,
          team_remove_members: true, team_change_roles: true, team_create_roles: true,
          team_edit_roles: true, team_delete_roles: true, team_view_invitations: true,
          team_cancel_invitations: true, team_resend_invitations: true,
          settings_view_project: true, settings_edit_project: true, settings_manage_branding: true,
          settings_manage_integrations: true, settings_manage_billing: true, settings_manage_api: true,
          settings_export_project: true, settings_delete_project: true, settings_transfer_ownership: true,
          calendar_view_schedule: true, calendar_create_events: true, calendar_edit_events: true,
          calendar_delete_events: true, calendar_manage_publishing: true, calendar_view_subscriptions: true,
          calendar_view_expenses: true, calendar_view_deadlines: true,
          drive_view_files: true, drive_upload_files: true, drive_download_files: true,
          drive_delete_files: true, drive_create_folders: true, drive_manage_folders: true,
          drive_share_files: true,
          templates_view: true, templates_create: true, templates_edit: true,
          templates_delete: true, templates_apply: true,
          memory_view: true, memory_add: true, memory_edit: true, memory_delete: true,
          role_tier: 'member',
        };
      }

      const { error: teamError } = await supabase
        .from('project_members')
        .insert(memberPayload);

      if (teamError) {
        const code = (teamError as { code?: string }).code;
        if (code !== '23505') {
          throw new Error(`Failed to add team member: ${teamError.message}`);
        }
      }

      // Update Stripe seat count if project owner has PRO subscription
      const roleTier = (memberPayload.role_tier as string) || '';
      if (roleTier !== 'guest') {
        this.stripeService.syncSeatsForProjectOwner(invitation.project_id).catch((err) => {
          console.error('[Stripe] Failed to sync seats after invite accept:', err.message);
        });
      }
    }

    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('id, name')
      .eq('id', invitation.project_id)
      .maybeSingle();

    if (projectError) {
      console.error('Error fetching project:', projectError);
    }

    return {
      success: true,
      data: data?.[0],
      project: project ? { id: project.id, name: project.name } : undefined,
    };
  }


  async declineInvitation(invitationToken: string, userId: string) {
    const supabase = this.supabaseService.getServiceClient();

    const { data: invitation, error: invError } = await supabase
      .from('project_invitations')
      .select('*')
      .eq('token', invitationToken)
      .eq('status', 'pending')
      .maybeSingle();

    if (invError || !invitation) {
      throw new NotFoundException('Invitation not found');
    }

    const { data, error } = await supabase
      .from('project_invitations')
      .update({
        status: 'declined',
      })
      .eq('id', invitation.id)
      .select();

    if (error) {
      throw new Error(`Failed to decline invitation: ${error.message}`);
    }

    return { success: true, data: data?.[0] };
  }
}
