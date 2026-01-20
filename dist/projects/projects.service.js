"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProjectsService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../supabase/supabase.service");
const crypto_1 = require("crypto");
let ProjectsService = class ProjectsService {
    constructor(supabaseService) {
        this.supabaseService = supabaseService;
    }
    async getProjects(userId, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: projects, error } = await supabase
            .from('projects')
            .select('*')
            .order('updated_at', { ascending: false });
        if (error) {
            throw new Error(`Failed to fetch projects: ${error.message}`);
        }
        return { projects: projects || [] };
    }
    async getProject(projectId, userId, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: project, error } = await supabase
            .from('projects')
            .select(`
        *,
        team_members:project_members(
          id, 
          user_id,
          role,
          created_at
        )
      `)
            .eq('id', projectId)
            .single();
        if (error || !project) {
            throw new common_1.NotFoundException('Project not found');
        }
        return { project };
    }
    async updateProject(projectId, userId, updateProjectDto, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: member, error: memberError } = await supabase
            .from('project_members')
            .select('role')
            .eq('project_id', projectId)
            .eq('user_id', userId)
            .single();
        if (memberError || !member) {
            throw new common_1.ForbiddenException('You do not have access to this project');
        }
        if (member.role !== 'admin' && member.role !== 'owner') {
            throw new common_1.ForbiddenException('Only project admins can update project details');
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
    async addTeamMember(projectId, userId, addTeamMemberDto, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: member, error: memberError } = await supabase
            .from('project_team_members')
            .select('role')
            .eq('project_id', projectId)
            .eq('user_id', userId)
            .single();
        if (memberError || !member) {
            throw new common_1.ForbiddenException('You do not have access to this project');
        }
        if (member.role !== 'admin' && member.role !== 'owner') {
            throw new common_1.ForbiddenException('Only project admins can add team members');
        }
        const { data: existingMember } = await supabase
            .from('project_members')
            .select('id')
            .eq('project_id', projectId)
            .eq('user_id', addTeamMemberDto.userId)
            .single();
        if (existingMember) {
            throw new common_1.BadRequestException('User is already a member of this project');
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
    async inviteTeamMember(projectId, userId, inviteTeamMemberDto, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: project, error: projectError } = await supabase
            .from('projects')
            .select('user_id')
            .eq('id', projectId)
            .single();
        if (projectError || !project) {
            throw new common_1.NotFoundException('Project not found');
        }
        const isOwner = project.user_id === userId;
        if (!isOwner) {
            const { data: member, error: memberError } = await supabase
                .from('project_members')
                .select('role')
                .eq('project_id', projectId)
                .eq('user_id', userId)
                .single();
            if (memberError || !member) {
                throw new common_1.ForbiddenException('You do not have access to this project');
            }
            const role = (member.role || '').toString().toLowerCase();
            if (role !== 'admin' && role !== 'owner') {
                throw new common_1.ForbiddenException('Only project admins can invite team members');
            }
        }
        const { data: existingInvite } = await supabase
            .from('project_invitations')
            .select('id')
            .eq('project_id', projectId)
            .eq('email', inviteTeamMemberDto.email)
            .eq('status', 'pending')
            .maybeSingle();
        if (existingInvite?.id) {
            return { success: true, invitation: { token: existingInvite.id } };
        }
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + 7);
        const token = (0, crypto_1.randomUUID)();
        const roleMapping = {
            admin: { role: 'Team Member', role_tier: 'admin' },
            freelancer: { role: 'Freelancer', role_tier: 'freelancer' },
            guest: { role: 'Guest', role_tier: 'guest' },
        };
        const roleInfo = roleMapping[inviteTeamMemberDto.user_type] || roleMapping.freelancer;
        const insertPayload = {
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
        return {
            success: true,
            invitation: { token: data?.token || data?.id || token },
        };
    }
    async cancelInvitation(projectId, userId, invitationId, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: project, error: projectError } = await supabase
            .from('projects')
            .select('user_id')
            .eq('id', projectId)
            .single();
        if (projectError || !project) {
            throw new common_1.NotFoundException('Project not found');
        }
        const isOwner = project.user_id === userId;
        if (!isOwner) {
            const { data: member, error: memberError } = await supabase
                .from('project_members')
                .select('role')
                .eq('project_id', projectId)
                .eq('user_id', userId)
                .single();
            if (memberError || !member) {
                throw new common_1.ForbiddenException('You do not have access to this project');
            }
            const role = (member.role || '').toString().toLowerCase();
            if (role !== 'admin' && role !== 'owner') {
                throw new common_1.ForbiddenException('Only project admins can cancel invitations');
            }
        }
        const { data: invitation, error: invitationError } = await supabase
            .from('project_invitations')
            .select('id, project_id, status')
            .eq('id', invitationId)
            .eq('project_id', projectId)
            .single();
        if (invitationError || !invitation) {
            throw new common_1.NotFoundException('Invitation not found');
        }
        if (invitation.status !== 'pending') {
            throw new common_1.BadRequestException('Invitation has already been processed and cannot be cancelled');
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
    async updateMemberRole(projectId, userId, memberId, updateMemberRoleDto, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: admin, error: adminError } = await supabase
            .from('project_members')
            .select('role')
            .eq('project_id', projectId)
            .eq('user_id', userId)
            .single();
        if (adminError || !admin) {
            throw new common_1.ForbiddenException('You do not have access to this project');
        }
        if (admin.role !== 'admin' && admin.role !== 'owner') {
            throw new common_1.ForbiddenException('Only project admins can update member roles');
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
            throw new common_1.NotFoundException('Team member not found');
        }
        return { success: true, data: data?.[0] };
    }
    async getVideos(projectId, userId, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: videos, error } = await supabase
            .from('videos')
            .select('*')
            .eq('project_id', projectId)
            .order('created_at', { ascending: false });
        if (error) {
            throw new Error(`Failed to fetch videos: ${error.message}`);
        }
        return { videos: videos || [] };
    }
    async getCompletedVideos(projectId, userId, accessToken) {
        try {
            const supabase = accessToken
                ? await this.supabaseService.getAuthenticatedClient(accessToken)
                : this.supabaseService.getClient();
            const { data: assignees, error: assigneesError } = await supabase
                .from('video_assignees')
                .select('video_id')
                .eq('user_id', userId);
            if (assigneesError || !assignees || assignees.length === 0) {
                return { videos: [] };
            }
            const videoIds = assignees.map((a) => a.video_id);
            const { data: videos, error: videosError } = await supabase
                .from('videos')
                .select(`
          id,
          title,
          status,
          completed_at,
          payout_lines(amount, status)
        `)
                .eq('project_id', projectId)
                .in('id', videoIds)
                .eq('status', 'Completed')
                .order('completed_at', { ascending: false })
                .limit(10);
            if (videosError) {
                return { videos: [] };
            }
            const transformedVideos = (videos || []).map((v) => ({
                id: v.id,
                title: v.title,
                completed_at: v.completed_at || new Date().toISOString(),
                payout_amount: v.payout_lines?.[0]?.amount,
                payout_status: v.payout_lines?.[0]?.status,
            }));
            return { videos: transformedVideos };
        }
        catch {
            return { videos: [] };
        }
    }
    async getTeam(projectId, userId, accessToken) {
        try {
            let supabase;
            try {
                supabase = accessToken
                    ? await this.supabaseService.getAuthenticatedClient(accessToken)
                    : this.supabaseService.getClient();
            }
            catch (networkError) {
                const isNetworkError = networkError?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                    networkError?.code === 'TIMEOUT' ||
                    networkError?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                    networkError?.cause?.code === 'EAI_AGAIN' ||
                    networkError?.cause?.code === 'ENOTFOUND' ||
                    networkError?.message?.includes('timeout') ||
                    networkError?.message?.includes('fetch failed') ||
                    networkError?.message?.includes('getaddrinfo') ||
                    networkError?.cause?.syscall === 'getaddrinfo';
                if (isNetworkError) {
                    return { members: [], invitations: [] };
                }
                throw networkError;
            }
            let project;
            try {
                const projectResult = await supabase
                    .from('projects')
                    .select('user_id')
                    .eq('id', projectId)
                    .single();
                project = projectResult.data;
                if (projectResult.error) {
                    const isNetworkError = projectResult.error.message?.includes('timeout') ||
                        projectResult.error.message?.includes('fetch failed');
                    if (isNetworkError) {
                        return { members: [], invitations: [] };
                    }
                }
            }
            catch (queryError) {
                const isNetworkError = queryError?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                    queryError?.cause?.code === 'EAI_AGAIN' ||
                    queryError?.message?.includes('timeout') ||
                    queryError?.message?.includes('fetch failed');
                if (isNetworkError) {
                    return { members: [], invitations: [] };
                }
                throw queryError;
            }
            if (!project) {
                throw new common_1.NotFoundException('Project not found');
            }
            const isOwner = project.user_id === userId;
            if (!isOwner) {
                try {
                    const { data: member, error: memberError } = await supabase
                        .from('project_members')
                        .select('id')
                        .eq('project_id', projectId)
                        .eq('user_id', userId)
                        .single();
                    if (memberError) {
                        const isNetworkError = memberError.message?.includes('timeout') ||
                            memberError.message?.includes('fetch failed');
                        if (isNetworkError) {
                            return { members: [], invitations: [] };
                        }
                    }
                    if (!member) {
                        throw new common_1.ForbiddenException('You do not have access to this project');
                    }
                }
                catch (memberError) {
                    if (memberError instanceof common_1.ForbiddenException) {
                        throw memberError;
                    }
                    const isNetworkError = memberError?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                        memberError?.message?.includes('timeout') ||
                        memberError?.message?.includes('fetch failed');
                    if (isNetworkError) {
                        return { members: [], invitations: [] };
                    }
                    throw memberError;
                }
            }
            let members = [];
            try {
                const { data: membersData, error: membersError } = await supabase
                    .from('project_members')
                    .select('*')
                    .eq('project_id', projectId)
                    .order('created_at', { ascending: true });
                if (membersError) {
                    const isNetworkError = membersError.message?.includes('timeout') ||
                        membersError.message?.includes('fetch failed');
                    if (isNetworkError) {
                        return { members: [], invitations: [] };
                    }
                    return { members: [], invitations: [] };
                }
                members = membersData || [];
            }
            catch (membersError) {
                const isNetworkError = membersError?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                    membersError?.message?.includes('timeout') ||
                    membersError?.message?.includes('fetch failed');
                if (isNetworkError) {
                    return { members: [], invitations: [] };
                }
                return { members: [], invitations: [] };
            }
            let invitations = [];
            try {
                const { data: invs, error: invError } = await supabase
                    .from('project_invitations')
                    .select('*')
                    .eq('project_id', projectId)
                    .eq('status', 'pending');
                if (!invError) {
                    invitations = invs || [];
                }
            }
            catch {
            }
            return { members, invitations };
        }
        catch (error) {
            if (error instanceof common_1.NotFoundException || error instanceof common_1.ForbiddenException) {
                throw error;
            }
            return { members: [], invitations: [] };
        }
    }
    async getTeamWithNames(projectId, userId, accessToken) {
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
                throw new common_1.NotFoundException('Project not found');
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
                    throw new common_1.ForbiddenException('You do not have access to this project');
                }
            }
            const { data: members, error: membersError } = await supabase
                .from('project_members')
                .select('*')
                .eq('project_id', projectId)
                .order('created_at', { ascending: true });
            if (membersError) {
                return { members: [] };
            }
            if (!members || members.length === 0) {
                return { members: [] };
            }
            const userIds = members.map((m) => m.user_id).filter(Boolean);
            const { data: users } = userIds.length > 0
                ? await supabase
                    .from('users')
                    .select('id, email, full_name, avatar_url')
                    .in('id', userIds)
                : { data: [] };
            const userMap = new Map(users?.map((u) => [u.id, u]) || []);
            const membersWithNames = members.map((member) => {
                const user = userMap.get(member.user_id);
                return {
                    ...member,
                    email: user?.email || null,
                    full_name: user?.full_name || null,
                    avatar_url: user?.avatar_url || null,
                };
            });
            return { members: membersWithNames };
        }
        catch (error) {
            if (error instanceof common_1.NotFoundException || error instanceof common_1.ForbiddenException) {
                throw error;
            }
            return { members: [] };
        }
    }
    async removeTeamMember(projectId, memberId, userId, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: admin, error: adminError } = await supabase
            .from('project_members')
            .select('role')
            .eq('project_id', projectId)
            .eq('user_id', userId)
            .single();
        if (adminError || !admin) {
            throw new common_1.ForbiddenException('You do not have access to this project');
        }
        if (admin.role !== 'admin' && admin.role !== 'owner') {
            throw new common_1.ForbiddenException('Only project admins can remove team members');
        }
        const { error } = await supabase
            .from('project_members')
            .delete()
            .eq('id', memberId)
            .eq('project_id', projectId);
        if (error) {
            throw new Error(`Failed to remove team member: ${error.message}`);
        }
        return { success: true };
    }
    async getPermissions(projectId, userId, accessToken) {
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
                throw new common_1.NotFoundException('Project not found');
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
                    throw new common_1.ForbiddenException('You do not have access to this project');
                }
            }
            const roles = [
                { id: 'owner', name: 'Owner', description: 'Full project access' },
                { id: 'admin', name: 'Admin', description: 'Manage team and settings' },
                { id: 'member', name: 'Member', description: 'Standard project access' },
                { id: 'viewer', name: 'Viewer', description: 'Read-only access' },
            ];
            return { roles };
        }
        catch (error) {
            if (error instanceof common_1.NotFoundException || error instanceof common_1.ForbiddenException) {
                throw error;
            }
            return {
                roles: [
                    { id: 'owner', name: 'Owner', description: 'Full project access' },
                    { id: 'admin', name: 'Admin', description: 'Manage team and settings' },
                    { id: 'member', name: 'Member', description: 'Standard project access' },
                    { id: 'viewer', name: 'Viewer', description: 'Read-only access' },
                ]
            };
        }
    }
};
exports.ProjectsService = ProjectsService;
exports.ProjectsService = ProjectsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService])
], ProjectsService);
//# sourceMappingURL=projects.service.js.map