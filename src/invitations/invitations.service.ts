import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable()
export class InvitationsService {
  constructor(private supabaseService: SupabaseService) { }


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

    const { data: invitation, error: invError } = await supabase
      .from('project_invitations')
      .select('*')
      .eq('token', invitationToken)
      .eq('status', 'pending')
      .maybeSingle();

    if (invError || !invitation) {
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
      console.error('Error checking existing member:', existingMemberError);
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
      }

      const { error: teamError } = await supabase
        .from('project_members')
        .insert(memberPayload);

      if (teamError) {
        throw new Error(`Failed to add team member: ${teamError.message}`);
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
