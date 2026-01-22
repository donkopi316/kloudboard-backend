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


  async acceptInvitation(invitationId: string, userId: string) {
    const supabase = this.supabaseService.getClient();

    const { data: invitation, error: invError } = await supabase
      .from('project_invitations')
      .select('*')
      .eq('id', invitationId)
      .single();

    if (invError || !invitation) {
      throw new NotFoundException('Invitation not found');
    }

    if (
      invitation.expires_at &&
      new Date(invitation.expires_at) < new Date()
    ) {
      throw new BadRequestException('Invitation has expired');
    }

    if (invitation.status !== 'pending') {
      throw new BadRequestException('Invitation has already been processed');
    }

    const { data, error } = await supabase
      .from('project_invitations')
      .update({
        status: 'accepted',
        responded_at: new Date().toISOString(),
      })
      .eq('id', invitationId)
      .select();

    if (error) {
      throw new Error(`Failed to accept invitation: ${error.message}`);
    }

    const { error: teamError } = await supabase
      .from('project_team_members')
      .insert({
        project_id: invitation.project_id,
        user_id: userId,
        role: invitation.role || 'member',
        created_at: new Date().toISOString(),
      });

    if (teamError) {
      throw new Error(`Failed to add team member: ${teamError.message}`);
    }

    return { success: true, data: data?.[0] };
  }


  async declineInvitation(invitationId: string, userId: string) {
    const supabase = this.supabaseService.getClient();

    const { data: invitation, error: invError } = await supabase
      .from('project_invitations')
      .select('*')
      .eq('id', invitationId)
      .single();

    if (invError || !invitation) {
      throw new NotFoundException('Invitation not found');
    }

    if (invitation.status !== 'pending') {
      throw new BadRequestException('Invitation has already been processed');
    }

    const { data, error } = await supabase
      .from('project_invitations')
      .update({
        status: 'declined',
        responded_at: new Date().toISOString(),
      })
      .eq('id', invitationId)
      .select();

    if (error) {
      throw new Error(`Failed to decline invitation: ${error.message}`);
    }

    return { success: true, data: data?.[0] };
  }
}
