import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseService } from '../supabase/supabase.service';
import { EmailService } from '../email/email.service';
import { B2Service } from '../storage/b2.service';
import { StripeService } from '../stripe/stripe.service';
import { UpdateProjectDto } from './dto/update-project.dto';
import { AddTeamMemberDto } from './dto/add-team-member.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { InviteTeamMemberDto } from './dto/invite-team-member.dto';
import { randomUUID } from 'crypto';
import { response } from 'express';

/** Economy permission keys; guest must not have these set to true. */
const ECONOMY_PERMISSION_KEYS = [
  'page_economy',
  'economy_view_overview',
  'economy_view_income',
  'economy_view_expenses',
  'economy_add_income',
  'economy_add_expense',
  'economy_edit_entries',
  'economy_delete_entries',
  'economy_view_payouts',
  'economy_approve_payouts',
  'economy_reject_payouts',
  'economy_execute_payouts',
  'economy_view_wallet',
  'economy_request_payout',
  'economy_view_team_earnings',
  'economy_set_rates',
  'economy_export_data',
  'economy_view_upcoming',
] as const;

function sanitizeEconomyPermissionsForTier(
  permissions: Record<string, unknown>,
  roleTier: string,
): Record<string, unknown> {
  if (roleTier !== 'guest') {
    return permissions;
  }
  const out = { ...permissions };
  for (const key of ECONOMY_PERMISSION_KEYS) {
    out[key] = false;
  }
  return out;
}

/** Returns a deep copy with undefined removed and only JSON-serializable values (for jsonb columns). */
function jsonSafeObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
      out[k] = jsonSafeObject(v as Record<string, unknown>);
    } else if (Array.isArray(v)) {
      out[k] = v.map((item) =>
        item !== null && typeof item === 'object' && !(item instanceof Date)
          ? jsonSafeObject(item as Record<string, unknown>)
          : item,
      );
    } else if (typeof v === 'number' && (Number.isNaN(v) || !Number.isFinite(v))) {
      out[k] = null;
    } else {
      out[k] = v;
    }
  }
  return out;
}

@Injectable()
export class ProjectsService {
  private readonly logger = new Logger(ProjectsService.name);

  constructor(
    private supabaseService: SupabaseService,
    private emailService: EmailService,
    private config: ConfigService,
    private b2Service: B2Service,
    private stripeService: StripeService,
  ) { }


  async getProjects(userId: string, _accessToken?: string) {
    // Use service client so we can return projects where the user is owner OR member.
    // With the user's token, RLS on projects typically allows only rows where user_id = auth.uid(),
    // so freelancers (in project_members only) would get 0 projects and see the create-project modal.
    const supabase = this.supabaseService.getServiceClient();

    const { data: memberRows, error: memberError } = await supabase
      .from('project_members')
      .select('project_id')
      .eq('user_id', userId);

    if (memberError) {
      throw new Error(`Failed to fetch project memberships: ${memberError.message}`);
    }

    const memberProjectIds = (memberRows || []).map((r) => r.project_id);

    const { data: ownedRows, error: ownedError } = await supabase
      .from('projects')
      .select('id')
      .eq('user_id', userId);

    if (ownedError) {
      throw new Error(`Failed to fetch owned projects: ${ownedError.message}`);
    }

    const ownedProjectIds = (ownedRows || []).map((r) => r.id);
    const allProjectIds = [...new Set([...ownedProjectIds, ...memberProjectIds])];

    if (allProjectIds.length === 0) {
      return { projects: [] };
    }

    const { data: projects, error } = await supabase
      .from('projects')
      .select('*')
      .in('id', allProjectIds)
      .order('updated_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to fetch projects: ${error.message}`);
    }

    const enriched = await this.attachProjectOwners(
      supabase,
      (projects || []) as Record<string, unknown>[],
    );
    return { projects: enriched };
  }

  /**
   * Adds `owner` (full_name, avatar_url, email) for each project from `users` and,
   * when the profile row lacks a display name, from Supabase Auth user_metadata — same pattern as templates API.
   */
  private async attachProjectOwners(
    supabase: SupabaseClient,
    projects: Record<string, unknown>[],
  ): Promise<Record<string, unknown>[]> {
    type OwnerRow = {
      full_name: string | null;
      avatar_url: string | null;
      email: string | null;
    };

    const ownerIds = [
      ...new Set(
        projects
          .map((p) => p.user_id as string | undefined)
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    if (ownerIds.length === 0) {
      return projects.map((p) => ({ ...p, owner: undefined }));
    }

    const { data: userRows } = await supabase
      .from('users')
      .select('id, email, full_name, avatar_url')
      .in('id', ownerIds);

    const ownerMap = new Map<string, OwnerRow>();
    for (const row of userRows || []) {
      const r = row as {
        id: string;
        email?: string | null;
        full_name?: string | null;
        avatar_url?: string | null;
      };
      ownerMap.set(r.id, {
        full_name: r.full_name ?? null,
        avatar_url: r.avatar_url ?? null,
        email: r.email ?? null,
      });
    }

    for (const id of ownerIds) {
      if (!ownerMap.has(id)) {
        ownerMap.set(id, { full_name: null, avatar_url: null, email: null });
      }
    }

    const ownerIdsMissingDisplayName = ownerIds.filter(
      (id) => !ownerMap.get(id)!.full_name?.trim(),
    );

    for (const id of ownerIdsMissingDisplayName) {
      try {
        const { data: authData } = await supabase.auth.admin.getUserById(id);
        const user = authData?.user;
        if (!user) continue;
        const meta = user.user_metadata as
          | { full_name?: string; avatar_url?: string }
          | undefined;
        const prev = ownerMap.get(id)!;
        ownerMap.set(id, {
          full_name:
            meta?.full_name?.trim() || prev.full_name?.trim() || null,
          avatar_url: prev.avatar_url ?? null,
          email: prev.email || user.email || null,
        });
      } catch {
        // ignore per-user lookup failures
      }
    }

    return projects.map((p) => {
      const uid = p.user_id as string | undefined;
      const owner = uid ? ownerMap.get(uid) : undefined;
      return {
        ...p,
        owner: owner
          ? {
              full_name: owner.full_name || undefined,
              avatar_url: owner.avatar_url || undefined,
              email: owner.email || undefined,
            }
          : undefined,
      };
    });
  }

  async getProject(projectId: string, userId: string, accessToken?: string) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: project, error } = await supabase
      .from('projects')
      .select(
        `
        *,
        team_members:project_members(
          id, 
          user_id,
          role,
          created_at
        )
      `,
      )
      .eq('id', projectId)
      .single();

    if (error || !project) {
      throw new NotFoundException('Project not found');
    }

    return { project };
  }


  async updateProject(
    projectId: string,
    userId: string,
    updateProjectDto: UpdateProjectDto,
    accessToken?: string,
  ) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .single();

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    const isProjectOwner = project.user_id === userId;
    if (!isProjectOwner) {
      const { data: member, error: memberError } = await supabase
        .from('project_members')
        .select('role, role_tier')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .single();

      if (memberError || !member) {
        throw new ForbiddenException('You do not have access to this project');
      }

      const memberTier = (member.role_tier || '').toString().toLowerCase();
      if (memberTier !== 'owner' && memberTier !== 'member') {
        throw new ForbiddenException(
          'Only project owners and members can update project details',
        );
      }
    }

    const { data, error } = await supabase
      .from('projects')
      .update({
        ...updateProjectDto,
        updated_at: new Date().toISOString(),
      })
      .eq('id', projectId)
      .select();

    if (error) {
      throw new Error(`Failed to update project: ${error.message}`);
    }

    return { success: true, data: data?.[0] };
  }


  async addTeamMember(
    projectId: string,
    userId: string,
    addTeamMemberDto: AddTeamMemberDto,
    accessToken?: string,
  ) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: member, error: memberError } = await supabase
      .from('project_team_members')
      .select('role, role_tier')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .single();

    if (memberError || !member) {
      throw new ForbiddenException('You do not have access to this project');
    }

    const addMemberTier = (member.role_tier || '').toString().toLowerCase();
    if (addMemberTier !== 'owner' && addMemberTier !== 'member') {
      throw new ForbiddenException(
        'Only project owners and members can add team members',
      );
    }

    const { data: existingMember } = await supabase
      .from('project_members')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', addTeamMemberDto.userId)
      .single();

    if (existingMember) {
      throw new BadRequestException(
        'User is already a member of this project',
      );
    }

    const { data, error } = await supabase
      .from('project_members')
      .insert({
        project_id: projectId,
        user_id: addTeamMemberDto.userId,
        role: addTeamMemberDto.role || 'member',
        created_at: new Date().toISOString(),
      })
      .select();

    if (error) {
      throw new Error(`Failed to add team member: ${error.message}`);
    }

    return { success: true, data: data?.[0] };
  }


  async inviteTeamMember(
    projectId: string,
    userId: string,
    inviteTeamMemberDto: InviteTeamMemberDto,
    _accessToken?: string,
    inviterEmail?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('user_id, name')
      .eq('id', projectId)
      .single();

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;
    if (!isOwner) {
      const { data: member, error: memberError } = await supabase
        .from('project_members')
        .select('role, role_tier')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .single();

      if (memberError || !member) {
        throw new ForbiddenException('You do not have access to this project');
      }

      const roleTier = (member.role_tier || '').toString().toLowerCase();
      const canInvite = roleTier === 'owner' || roleTier === 'member';
      if (!canInvite) {
        throw new ForbiddenException(
          'Only project owners and members can invite team members',
        );
      }
    }

    const { data: existingInvite } = await supabase
      .from('project_invitations')
      .select('id, token')
      .eq('project_id', projectId)
      .eq('email', inviteTeamMemberDto.email)
      .eq('status', 'pending')
      .maybeSingle();

    if (existingInvite?.id) {
      return { success: true, invitation: { token: existingInvite.token } };
    }

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const token = randomUUID();

    const roleMapping: Record<string, { role: string; role_tier: string }> = {
      member: { role: 'Member', role_tier: 'member' },
      guest: { role: 'Guest', role_tier: 'guest' },
    };
    const roleInfo = roleMapping[inviteTeamMemberDto.user_type] || roleMapping.member;

    const insertPayload: Record<string, any> = {
      project_id: projectId,
      email: inviteTeamMemberDto.email.toLowerCase(),
      role: roleInfo.role,
      role_tier: roleInfo.role_tier,
      invited_by: userId,
      token,
      status: 'pending',
      expires_at: expiresAt.toISOString(),
    };

    if (inviteTeamMemberDto.permissions !== undefined) {
      insertPayload.custom_permissions = inviteTeamMemberDto.permissions;
      insertPayload.permissions = inviteTeamMemberDto.permissions;
    }

    const { data, error } = await supabase
      .from('project_invitations')
      .insert(insertPayload)
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to create invitation: ${error.message}`);
    }

    const appUrl =
      this.config.get<string>('APP_URL') ??
      this.config.get<string>('FRONTEND_URL') ??
      'http://localhost:3000';
    const inviteLink = `${appUrl.replace(/\/$/, '')}/invite/${token}`;

    const emailResult = await this.emailService.sendInvitationEmail({
      to: inviteTeamMemberDto.email,
      projectName: (project as { name?: string }).name ?? 'Project',
      inviterEmail: inviterEmail ?? 'A team member',
      role: roleInfo.role,
      inviteLink,
    });

    if (!emailResult.success) {
      console.error(
        '[ProjectsService] Failed to send invitation email:',
        emailResult.error,
      );
    }

    return {
      success: true,
      invitation: { token: data?.token || data?.id || token },
    };
  }


  async resendInvitation(
    projectId: string,
    userId: string,
    invitationId: string,
    inviterEmail?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    const { data: invitation, error } = await supabase
      .from('project_invitations')
      .select('*')
      .eq('id', invitationId)
      .eq('project_id', projectId)
      .single();

    if (error || !invitation) {
      throw new NotFoundException('Invitation not found');
    }

    // Reset expiry to 7 days from now
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const { data: updated, error: updateError } = await supabase
      .from('project_invitations')
      .update({ expires_at: expiresAt.toISOString() })
      .eq('id', invitationId)
      .select()
      .single();

    if (updateError) {
      throw new BadRequestException('Failed to update invitation');
    }

    // Re-send the email
    const { data: project } = await supabase
      .from('projects')
      .select('name')
      .eq('id', projectId)
      .maybeSingle();

    const appUrl =
      this.config.get<string>('APP_URL') ??
      this.config.get<string>('FRONTEND_URL') ??
      'http://localhost:3000';
    const inviteLink = `${appUrl.replace(/\/$/, '')}/invite/${invitation.token}`;

    await this.emailService.sendInvitationEmail({
      to: invitation.email,
      projectName: project?.name ?? 'Project',
      inviterEmail: inviterEmail ?? 'A team member',
      role: invitation.role,
      inviteLink,
    });

    return { success: true, invitation: updated };
  }

  async cancelInvitation(
    projectId: string,
    userId: string,
    invitationId: string,
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .single();

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;
    if (!isOwner) {
      const { data: member, error: memberError } = await supabase
        .from('project_members')
        .select('role, role_tier')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .single();

      if (memberError || !member) {
        throw new ForbiddenException('You do not have access to this project');
      }

      const cancelTier = (member.role_tier || '').toString().toLowerCase();
      if (cancelTier !== 'owner' && cancelTier !== 'member') {
        throw new ForbiddenException(
          'Only project owners and members can cancel invitations',
        );
      }
    }

    const { data: invitation, error: invitationError } = await supabase
      .from('project_invitations')
      .select('id, project_id')
      .eq('id', invitationId)
      .eq('project_id', projectId)
      .single();

    if (invitationError || !invitation) {
      throw new NotFoundException('Invitation not found');
    }

    const { error } = await supabase
      .from('project_invitations')
      .delete()
      .eq('id', invitationId)
      .eq('project_id', projectId);

    if (error) {
      throw new Error(`Failed to cancel invitation: ${error.message}`);
    }

    return { success: true };
  }


  async updateMemberRole(
    projectId: string,
    userId: string,
    memberId: string,
    updateMemberRoleDto: UpdateMemberRoleDto,
    accessToken?: string,
  ) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: admin, error: adminError } = await supabase
      .from('project_members')
      .select('role, role_tier')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .single();

    if (adminError || !admin) {
      throw new ForbiddenException('You do not have access to this project');
    }

    const updateRoleTier = (admin.role_tier || '').toString().toLowerCase();
    if (updateRoleTier !== 'owner' && updateRoleTier !== 'member') {
      throw new ForbiddenException(
        'Only project owners and members can update member roles',
      );
    }

    const { data, error } = await supabase
      .from('project_members')
      .update({ role: updateMemberRoleDto.role })
      .eq('id', memberId)
      .eq('project_id', projectId)
      .select();

    if (error) {
      throw new Error(`Failed to update member role: ${error.message}`);
    }

    if (!data || data.length === 0) {
      throw new NotFoundException('Team member not found');
    }

    return { success: true, data: data?.[0] };
  }

  async updateMember(
    projectId: string,
    userId: string,
    memberId: string,
    body: { role_tier?: string; permissions?: Record<string, unknown> },
    accessToken?: string,
  ) {
    const service = this.supabaseService.getServiceClient();

    const { data: project, error: projectError } = await service
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .single();

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;
    if (!isOwner) {
      const { data: admin, error: adminError } = await service
        .from('project_members')
        .select('role, role_tier')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .maybeSingle();

      if (adminError || !admin) {
        throw new ForbiddenException('You do not have access to this project');
      }

      const adminRoleTier = (admin.role_tier || '').toString().toLowerCase();
      const canUpdate = adminRoleTier === 'owner' || adminRoleTier === 'member';
      if (!canUpdate) {
        throw new ForbiddenException(
          'Only project owners and members can update member roles',
        );
      }
    }

    // Resolve the project_members row: frontend may send project_members.id or (for synthetic owner) user_id
    const { data: byId } = await service
      .from('project_members')
      .select('id, user_id')
      .eq('id', memberId)
      .eq('project_id', projectId)
      .maybeSingle();

    let rowId: string;
    if (byId) {
      rowId = byId.id;
    } else {
      const { data: byUserId } = await service
        .from('project_members')
        .select('id, user_id')
        .eq('user_id', memberId)
        .eq('project_id', projectId)
        .maybeSingle();
      if (byUserId) {
        rowId = byUserId.id;
      } else if (memberId === project.user_id) {
        throw new BadRequestException(
          'Project owner cannot be updated via team settings. The owner is not stored in project_members.',
        );
      } else {
        throw new NotFoundException('Team member not found');
      }
    }

    const roleMapping: Record<string, string> = {
      member: 'Member',
      guest: 'Guest',
    };
    const tier = (body.role_tier || '').toString().toLowerCase();
    const roleTier = ['member', 'guest'].includes(tier) ? tier : 'member';
    const role = roleMapping[roleTier] ?? roleMapping.member;

    let permissionsToSave: Record<string, unknown> | undefined = body.permissions;
    if (permissionsToSave != null && typeof permissionsToSave === 'object') {
      permissionsToSave = sanitizeEconomyPermissionsForTier(
        permissionsToSave as Record<string, unknown>,
        roleTier,
      );
      // Ensure JSON-serializable: strip undefined and non-serializable values for jsonb column
      permissionsToSave = jsonSafeObject(permissionsToSave);
    }

    // Only update role_tier and permissions; role column may not exist (add_project_members_role_column adds it)
    const updatePayload: Record<string, unknown> = {
      role_tier: roleTier,
      ...(permissionsToSave !== undefined && { permissions: permissionsToSave }),
    };

    const { data, error } = await service
      .from('project_members')
      .update(updatePayload)
      .eq('id', rowId)
      .eq('project_id', projectId)
      .select();

    if (error) {
      console.error('[updateMember] Supabase error:', error.message, error.details, error.hint);
      throw new Error(`Failed to update member: ${error.message}`);
    }

    if (!data || data.length === 0) {
      throw new NotFoundException('Team member not found');
    }

    return { success: true, data: data?.[0] };
  }

  async getVideosForCalendar(projectId: string) {
    const service = this.supabaseService.getServiceClient();
    const { data, error } = await service
      .from('videos')
      .select('id, title, due_date, status')
      .eq('project_id', projectId)
      .not('due_date', 'is', null);
    if (error) {
      throw new Error(`Failed to fetch video deadlines: ${error.message}`);
    }
    return { videos: data || [] };
  }

  async getVideos(
    projectId: string,
    userId: string,
    accessToken?: string,
    boardId?: string,
  ) {
    await this.ensureProjectAccess(projectId, userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    let query = service
      .from('videos')
      .select('*')
      .eq('project_id', projectId);

    // When a specific board is requested, only include videos explicitly
    // assigned to that board. Legacy items with NULL board_id are excluded.
    if (boardId) {
      query = query.eq('board_id', boardId);
    }

    const { data: videos, error } = await query
      .order('status')
      .order('order_index', { ascending: true })
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to fetch videos: ${error.message}`);
    }

    const list = videos || [];
    if (list.length === 0) return { videos: list };

    const videoIds = list.map((v: any) => v.id);

    const [
      { data: assigneesRows },
      { data: attachmentRows },
      { data: labelRows },
    ] = await Promise.all([
      service
        .from('video_assignees')
        .select('id, video_id, user_id')
        .in('video_id', videoIds),
      service
        .from('video_attachments')
        .select('id, video_id, name, storage_bucket, storage_key, file_type, is_cover, created_at')
        .in('video_id', videoIds)
        .order('created_at', { ascending: false }),
      service
        .from('video_labels')
        .select('id, video_id, label_id, created_at')
        .in('video_id', videoIds),
    ]);

    const assigneesByVideo = new Map<string, any[]>();
    const userIds = new Set<string>();
    for (const row of assigneesRows || []) {
      if (!assigneesByVideo.has(row.video_id)) assigneesByVideo.set(row.video_id, []);
      const arr = assigneesByVideo.get(row.video_id)!;
      arr.push({ id: row.id, user_id: row.user_id });
      userIds.add(row.user_id);
    }
    let userMap = new Map<string, any>();
    if (userIds.size > 0) {
      const { data: users } = await service
        .from('users')
        .select('id, email, full_name, avatar_url')
        .in('id', [...userIds]);
      userMap = new Map((users || []).map((u: any) => [u.id, u]));
    }
    const videosWithAssignees = list.map((v: any) => {
      const assignees = (assigneesByVideo.get(v.id) || []).map((a: any) => ({
        id: a.id,
        user_id: a.user_id,
        user: userMap.get(a.user_id) || null,
      }));
      return { ...v, assignees };
    });

    const SUPABASE_VIDEO_ATTACHMENTS_BUCKET = 'video-attachments';
    const attachmentSignedExpiry = 3600;
    const attachmentsWithUrls = await Promise.all(
      (attachmentRows || []).map(async (row: any) => {
        let fileUrl: string | null = null;
        if (row.storage_bucket && row.storage_key) {
          if (row.storage_bucket === SUPABASE_VIDEO_ATTACHMENTS_BUCKET) {
            const { data: signed } = await service.storage
              .from(SUPABASE_VIDEO_ATTACHMENTS_BUCKET)
              .createSignedUrl(row.storage_key, attachmentSignedExpiry);
            fileUrl = signed?.signedUrl ?? null;
          } else {
            try {
              fileUrl = await this.b2Service.getSignedDownloadUrl(
                row.storage_bucket as any,
                row.storage_key,
                attachmentSignedExpiry,
              );
            } catch {
              fileUrl = null;
            }
          }
        }
        return {
          video_id: row.video_id,
          attachment: {
            id: row.id,
            file_url: fileUrl,
            file_type: row.file_type,
            name: row.name,
            is_cover: row.is_cover ?? false,
          },
        };
      }),
    );

    const attachmentsByVideo = new Map<string, any[]>();
    for (const { video_id, attachment } of attachmentsWithUrls) {
      if (!attachmentsByVideo.has(video_id)) attachmentsByVideo.set(video_id, []);
      attachmentsByVideo.get(video_id)!.push(attachment);
    }
    const videosWithAttachments = videosWithAssignees.map((v: any) => {
      const att = attachmentsByVideo.get(v.id) || [];
      return {
        ...v,
        attachments: att,
        attachment_count: att.length,
      };
    });

    // Labels: join video_labels -> project_labels so the frontend can render label pills.
    const labelsByVideo = new Map<string, any[]>();
    if (labelRows && labelRows.length > 0) {
      const labelIds = [...new Set(labelRows.map((r: any) => r.label_id))].filter(Boolean);
      let projectLabels: any[] = [];
      if (labelIds.length > 0) {
        const { data } = await service
          .from('project_labels')
          .select('id, name, color')
          .in('id', labelIds);
        projectLabels = data || [];
      }

      const labelMap = new Map<string, any>();
      for (const l of projectLabels) {
        labelMap.set(l.id, l);
      }

      for (const row of labelRows || []) {
        if (!labelsByVideo.has(row.video_id)) labelsByVideo.set(row.video_id, []);
        labelsByVideo.get(row.video_id)!.push({
          id: row.id,
          video_id: row.video_id,
          label_id: row.label_id,
          created_at: row.created_at,
          label: labelMap.get(row.label_id) || null,
        });
      }
    }

    const videosWithLabels = videosWithAttachments.map((v: any) => ({
      ...v,
      labels: labelsByVideo.get(v.id) || [],
    }));

    const stageIds = [
      ...new Set(
        videosWithLabels
          .map((v: any) => v.kanban_stage_id as string | null | undefined)
          .filter((id: string | null | undefined): id is string => Boolean(id)),
      ),
    ];

    const stageById = new Map<string, { id: string; name: string }>();
    if (stageIds.length > 0) {
      const { data: stageRows } = await service
        .from('kanban_stages')
        .select('id, name')
        .in('id', stageIds);
      for (const s of stageRows || []) {
        stageById.set(String(s.id), {
          id: String(s.id),
          name: String(s.name),
        });
      }
    }

    const videosWithStage = videosWithLabels.map((v: any) => {
      const statusName =
        typeof v.status === 'string' && v.status.trim() ? v.status.trim() : '';
      const fromStageId =
        v.kanban_stage_id && stageById.get(String(v.kanban_stage_id))
          ? stageById.get(String(v.kanban_stage_id))!
          : undefined;
      const stage =
        fromStageId ?? (statusName ? { name: statusName } : undefined);
      return { ...v, ...(stage ? { stage } : {}) };
    });

    return { videos: videosWithStage };
  }

  async createVideo(
    projectId: string,
    userId: string,
    body: { title: string; description?: string; status?: string; template_id?: string; due_date?: string; board_id?: string },
    accessToken?: string,
  ) {
    await this.ensureProjectAccess(projectId, userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const boardId = body.board_id?.trim() || null;

    let status = body.status?.trim() || null;
    if (!status) {
      let stagesQuery = service
        .from('kanban_stages')
        .select('name')
        .eq('project_id', projectId);
      if (boardId) {
        stagesQuery = stagesQuery.eq('board_id', boardId);
      }
      const { data: stages } = await stagesQuery
        .order('order_index', { ascending: true })
        .limit(1);
      status = stages?.[0]?.name || 'add';
    }
    const finalStatus = status || 'add';

    let stagesForIdQuery = service
      .from('kanban_stages')
      .select('id')
      .eq('project_id', projectId)
      .eq('name', finalStatus)
      .order('order_index', { ascending: true });
    if (boardId) {
      stagesForIdQuery = stagesForIdQuery.eq('board_id', boardId);
    } else {
      stagesForIdQuery = stagesForIdQuery.is('board_id', null);
    }
    const { data: stageIdMatches } = await stagesForIdQuery;
    // Multiple columns may share the same title (e.g. two "Column 1"). Pick the first by
    // order_index so the card always gets a stable kanban_stage_id and appears on the board.
    const resolvedStageId =
      stageIdMatches && stageIdMatches.length > 0 ? stageIdMatches[0].id : null;

    let maxOrderQuery = service
      .from('videos')
      .select('order_index')
      .eq('project_id', projectId);
    if (boardId) {
      maxOrderQuery = maxOrderQuery.eq('board_id', boardId);
    }
    if (resolvedStageId) {
      maxOrderQuery = maxOrderQuery.eq('kanban_stage_id', resolvedStageId);
    } else {
      maxOrderQuery = maxOrderQuery.eq('status', finalStatus);
    }
    const { data: maxRow } = await maxOrderQuery
      .order('order_index', { ascending: false })
      .limit(1)
      .maybeSingle();
    const nextOrderIndex = (maxRow?.order_index != null && typeof maxRow.order_index === 'number')
      ? maxRow.order_index + 1
      : 0;

    const insertPayload: Record<string, unknown> = {
      project_id: projectId,
      title: body.title?.trim() || 'Untitled',
      description: body.description?.trim() || null,
      status: finalStatus,
      order_index: nextOrderIndex,
    };
    if (body.template_id) insertPayload.template_id = body.template_id;
    if (body.due_date) insertPayload.due_date = body.due_date;
    if (boardId) insertPayload.board_id = boardId;
    if (resolvedStageId) insertPayload.kanban_stage_id = resolvedStageId;

    let result = await service.from('videos').insert(insertPayload).select().single();
    if (result.error && boardId && result.error.message?.includes('board_id')) {
      delete insertPayload.board_id;
      result = await service.from('videos').insert(insertPayload).select().single();
    }
    if (result.error) throw new Error(`Failed to create video: ${result.error.message}`);
    return { video: result.data };
  }

  private projectAccessCache = new Map<string, { expiresAt: number }>();
  private static readonly ACCESS_CACHE_TTL = 30_000; // 30 seconds

  /**
   * Ensure the given user has access to the project as owner or member.
   * Uses the service client so RLS does not block valid project members.
   * Throws NotFoundException when the project does not exist and
   * ForbiddenException when the user is not a member/owner.
   *
   * Results are cached in-memory for 30 s so that concurrent requests
   * from the same user don't each hit the database.
   */
  async ensureProjectAccess(projectId: string, userId: string, _accessToken?: string) {
    const cacheKey = `${projectId}:${userId}`;
    const cached = this.projectAccessCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return;
    }

    const service = this.supabaseService.getServiceClient();

    const [{ data: project }, { data: membership }] = await Promise.all([
      service
        .from('projects')
        .select('user_id')
        .eq('id', projectId)
        .single(),
      service
        .from('project_members')
        .select('id')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .maybeSingle(),
    ]);

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;
    if (!isOwner && !membership) {
      throw new ForbiddenException('Not a project member');
    }

    this.projectAccessCache.set(cacheKey, {
      expiresAt: Date.now() + ProjectsService.ACCESS_CACHE_TTL,
    });
  }


  async getCompletedVideos(
    projectId: string,
    userId: string,
    accessToken?: string,
    allProjectsForUser?: boolean,
  ) {
    try {
      const service = this.supabaseService.getServiceClient();
      // Use service client for video_assignees so RLS doesn't block the user from seeing their own assignments
      const { data: assignees, error: assigneesError } = await service
        .from('video_assignees')
        .select('video_id')
        .eq('user_id', userId);

      if (assigneesError || !assignees || assignees.length === 0) {
        return { videos: [] };
      }

      const videoIds = assignees.map((a: any) => a.video_id);
      let projectIdsToQuery: string[] = [projectId];

      if (allProjectsForUser) {
        const [membershipsRes, ownedRes] = await Promise.all([
          service.from('project_members').select('project_id').eq('user_id', userId),
          service.from('projects').select('id').eq('user_id', userId),
        ]);
        const fromMembers = (membershipsRes?.data || []) as { project_id: string }[];
        const fromOwned = (ownedRes?.data || []) as { id: string }[];
        const allIds = [...fromMembers.map((m) => m.project_id), ...fromOwned.map((p) => p.id)];
        if (allIds.length > 0) {
          projectIdsToQuery = [...new Set(allIds)];
        }
      }

      const { data: videos, error: videosError } = await service
        .from('videos')
        .select(`
          id,
          title,
          status,
          completed_at,
          payout_lines(amount, status, freelancer_user_id)
        `)
        .in('project_id', projectIdsToQuery)
        .in('id', videoIds)
        .eq('status', 'Completed')
        .order('completed_at', { ascending: false })
        .limit(50);

      if (videosError) {
        return { videos: [] };
      }

      const transformedVideos = (videos || []).map((v: any) => {
        const userLine = (v.payout_lines || []).find(
          (pl: { freelancer_user_id?: string }) => pl.freelancer_user_id === userId,
        );
        return {
          id: v.id,
          title: v.title,
          completed_at: v.completed_at || new Date().toISOString(),
          payout_amount: userLine?.amount,
          payout_status: userLine?.status,
        };
      });

      return { videos: transformedVideos };
    } catch {
      return { videos: [] };
    }
  }


  async getTeam(projectId: string, userId: string, accessToken?: string) {
    try {
      await this.ensureProjectAccess(projectId, userId, accessToken);
      const supabase = this.supabaseService.getServiceClient();

      let members = [];
      try {
        // Fetch project owner info and member list in parallel
        const [{ data: project }, { data: membersData, error: membersError }] = await Promise.all([
          supabase
            .from('projects')
            .select('user_id, created_at')
            .eq('id', projectId)
            .single(),
          supabase
            .from('project_members')
            .select('id, project_id, user_id, role, role_tier, permissions, created_at, is_owner')
            .eq('project_id', projectId)
            .order('created_at', { ascending: true }),
        ]);

        if (membersError) {
          this.logger.warn(`[getTeam] project_members query error for project=${projectId} user=${userId}: ${membersError.message}`);
          return { members: [], invitations: [] };
        }

        const memberUserIds = (membersData || []).map((m: any) => m.user_id).filter(Boolean);
        const userIds = [...new Set([...memberUserIds, project?.user_id])].filter(Boolean);
        let userMap = new Map();

        if (userIds.length > 0) {
          const { data: users } = await supabase
            .from('users')
            .select('id, email, full_name, avatar_url')
            .in('id', userIds);

          userMap = new Map((users || []).map((u: any) => [u.id, u]));
        }

        const ownerUserId = project?.user_id ?? null;

        members = (membersData || []).map((member: any) => {
          const user = userMap.get(member.user_id);
          const isProjectOwner = ownerUserId != null && member.user_id === ownerUserId;
          return {
            ...member,
            email: user?.email ?? null,
            full_name: user?.full_name ?? null,
            avatar_url: user?.avatar_url ?? null,
            is_owner: isProjectOwner || !!member.is_owner,
            role_tier: isProjectOwner ? 'owner' : (member.role_tier ?? 'member'),
            joined_at: member.created_at ?? null,
          };
        });

        // Prepend project owner if not already in list so team dropdown always has accurate email/name
        const ownerInList = ownerUserId != null && members.some((m: any) => m.user_id === ownerUserId);
        if (!ownerInList && ownerUserId) {
          const ownerUser = userMap.get(ownerUserId);
          members.unshift({
            id: ownerUserId,
            user_id: ownerUserId,
            project_id: projectId,
            email: ownerUser?.email ?? null,
            full_name: ownerUser?.full_name ?? null,
            avatar_url: ownerUser?.avatar_url ?? null,
            is_owner: true,
            role_tier: 'owner',
            joined_at: (project as { created_at?: string } | null)?.created_at ?? null,
          });
        }
      } catch (membersError: any) {
        this.logger.warn(`[getTeam] members block exception for project=${projectId} user=${userId}: ${membersError?.message}`);
        return { members: [], invitations: [] };
      }

      let invitations: any[] = [];
      try {
        const { data: invs, error: invError } = await supabase
          .from('project_invitations')
          .select('*')
          .eq('project_id', projectId)
          .eq('status', 'pending');

        if (invError) {
          this.logger.warn(`[getTeam] invitations query error for project=${projectId}: ${invError.message}`);
        } else {
          invitations = invs || [];
        }
      } catch (invEx: any) {
        this.logger.warn(`[getTeam] invitations block exception for project=${projectId}: ${invEx?.message}`);
      }

      return { members, invitations };
    } catch (error: any) {
      if (error instanceof NotFoundException || error instanceof ForbiddenException) {
        throw error;
      }
      this.logger.warn(`[getTeam] outer exception for project=${projectId} user=${userId}: ${error?.message}`);
      return { members: [], invitations: [] };
    }
  }


  async getUserDisplayName(
    projectId: string,
    requesterUserId: string,
    targetUserId: string,
    _accessToken?: string,
  ): Promise<{ displayName: string }> {
    const supabase = this.supabaseService.getServiceClient();

    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .maybeSingle();

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === requesterUserId;
    if (!isOwner) {
      const { data: member } = await supabase
        .from('project_members')
        .select('id')
        .eq('project_id', projectId)
        .eq('user_id', requesterUserId)
        .maybeSingle();

      if (!member) {
        throw new ForbiddenException('You do not have access to this project');
      }
    }

    const { data: targetMember } = await supabase
      .from('project_members')
      .select('user_id')
      .eq('project_id', projectId)
      .eq('user_id', targetUserId)
      .maybeSingle();

    if (!targetMember) {
      return { displayName: 'Someone' };
    }

    const { data: user } = await supabase
      .from('users')
      .select('full_name, email')
      .eq('id', targetUserId)
      .maybeSingle();

    const displayName =
      (user?.full_name as string) || (user?.email as string)?.split('@')[0] || 'Someone';
    return { displayName };
  }

  async getTeamWithNames(projectId: string, userId: string, accessToken?: string) {
    try {
      const supabase = this.supabaseService.getServiceClient();

      const { data: project, error: projectError } = await supabase
        .from('projects')
        .select('user_id')
        .eq('id', projectId)
        .maybeSingle();

      if (projectError || !project) {
        throw new NotFoundException('Project not found');
      }

      const isOwner = project.user_id === userId;
      if (!isOwner) {
        const { data: member, error: memberError } = await supabase
          .from('project_members')
          .select('id')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle();

        if (memberError || !member) {
          throw new ForbiddenException('You do not have access to this project');
        }
      }

      const { data: members, error: membersError } = await supabase
        .from('project_members')
        .select('id, project_id, user_id, role, role_tier, permissions, created_at, is_owner')
        .eq('project_id', projectId)
        .order('created_at', { ascending: true });

      if (membersError) {
        return { members: [] };
      }

      if (!members || members.length === 0) {
        return { members: [] };
      }

      const userIds = members.map((m: any) => m.user_id).filter(Boolean);
      const { data: users } = userIds.length > 0
        ? await supabase
          .from('users')
          .select('id, email, full_name, avatar_url')
          .in('id', userIds)
        : { data: [] };

      const userMap = new Map(users?.map((u: any) => [u.id, u]) || []);

      const membersWithNames = members.map((member: any) => {
        const user = userMap.get(member.user_id);
        return {
          ...member,
          email: user?.email || null,
          full_name: user?.full_name || null,
          avatar_url: user?.avatar_url || null,
        };
      });

      return { members: membersWithNames };
    } catch (error: any) {
      if (error instanceof NotFoundException || error instanceof ForbiddenException) {
        throw error;
      }
      return { members: [] };
    }
  }


  async removeTeamMember(
    projectId: string,
    memberId: string,
    userId: string,
    accessToken?: string,
  ) {
    const serviceClient = this.supabaseService.getServiceClient();

    const { data: project, error: projectError } = await serviceClient
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .single();

    if (projectError || !project) {
      throw new ForbiddenException('You do not have access to this project');
    }

    const isOwner = project.user_id === userId;
    if (!isOwner) {
      const supabase = accessToken
        ? await this.supabaseService.getAuthenticatedClient(accessToken)
        : this.supabaseService.getClient();

      const { data: admin, error: adminError } = await supabase
        .from('project_members')
        .select('role, role_tier')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .single();

      if (adminError || !admin) {
        throw new ForbiddenException('You do not have access to this project');
      }

      const removeTier = (admin.role_tier || '').toString().toLowerCase();
      if (removeTier !== 'owner' && removeTier !== 'member') {
        throw new ForbiddenException('Only project owners and members can remove team members');
      }
    }

    const { error } = await serviceClient
      .from('project_members')
      .delete()
      .eq('id', memberId)
      .eq('project_id', projectId);

    if (error) {
      throw new Error(`Failed to remove team member: ${error.message}`);
    }

    // Update Stripe seat count — credit prorated amount on next invoice
    this.stripeService.syncSeatsForProjectOwner(projectId, true).catch((err) => {
      console.error('[Stripe] Failed to sync seats after member removal:', err.message);
    });

    return { success: true };
  }


  async getPermissions(projectId: string, userId: string, accessToken?: string) {
    try {
      const supabase = accessToken
        ? await this.supabaseService.getAuthenticatedClient(accessToken)
        : this.supabaseService.getClient();

      const { data: project } = await supabase
        .from('projects')
        .select('user_id')
        .eq('id', projectId)
        .single();

      if (!project) {
        throw new NotFoundException('Project not found');
      }

      const isOwner = project.user_id === userId;
      if (!isOwner) {
        const { data: member } = await supabase
          .from('project_members')
          .select('id')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .single();

        if (!member) {
          throw new ForbiddenException('You do not have access to this project');
        }
      }

      const roles = [
        { id: 'owner', name: 'Owner', description: 'Full project access' },
        { id: 'member', name: 'Member', description: 'Standard project access' },
        { id: 'guest', name: 'Guest', description: 'Limited access' },
      ];

      return { roles };
    } catch (error: any) {
      if (error instanceof NotFoundException || error instanceof ForbiddenException) {
        throw error;
      }
      return {
        roles: [
          { id: 'owner', name: 'Owner', description: 'Full project access' },
          { id: 'member', name: 'Member', description: 'Standard project access' },
          { id: 'guest', name: 'Guest', description: 'Limited access' },
        ]
      };
    }
  }

  async createPermission(
    projectId: string,
    userId: string,
    body: { role?: string; role_tier?: string; permissions?: Record<string, unknown> },
    accessToken?: string,
  ) {
    await this.ensureProjectAccess(projectId, userId, accessToken);
    const role = (body.role || '').trim();
    if (!role) throw new BadRequestException('Role name is required');
    const reserved = ['owner', 'member', 'guest'];
    if (reserved.includes(role.toLowerCase())) {
      throw new BadRequestException(`Cannot use '${role}' as a role name. Create custom roles instead.`);
    }
    const service = this.supabaseService.getServiceClient();
    const { data: project } = await service.from('projects').select('user_id').eq('id', projectId).single();
    if (!project || project.user_id !== userId) {
      throw new ForbiddenException('Only project owners can create roles');
    }
    const roleTier = (body.role_tier || 'member').toString().toLowerCase();
    const finalRoleTier = ['member', 'guest'].includes(roleTier) ? roleTier : 'member';
    const permissions = body.permissions || {};
    const { data: newRole, error } = await service
      .from('project_permissions')
      .insert({
        project_id: projectId,
        role,
        role_tier: finalRoleTier,
        is_protected: false,
        is_template: true,
        ...permissions,
      })
      .select()
      .single();
    if (error) throw new Error(`Failed to create role: ${error.message}`);
    return { success: true, role: newRole };
  }
}
