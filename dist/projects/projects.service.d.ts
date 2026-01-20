import { SupabaseService } from '../supabase/supabase.service';
import { UpdateProjectDto } from './dto/update-project.dto';
import { AddTeamMemberDto } from './dto/add-team-member.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { InviteTeamMemberDto } from './dto/invite-team-member.dto';
export declare class ProjectsService {
    private supabaseService;
    constructor(supabaseService: SupabaseService);
    getProjects(userId: string, accessToken?: string): Promise<{
        projects: any[];
    }>;
    getProject(projectId: string, userId: string, accessToken?: string): Promise<{
        project: any;
    }>;
    updateProject(projectId: string, userId: string, updateProjectDto: UpdateProjectDto, accessToken?: string): Promise<{
        success: boolean;
        data: any;
    }>;
    addTeamMember(projectId: string, userId: string, addTeamMemberDto: AddTeamMemberDto, accessToken?: string): Promise<{
        success: boolean;
        data: any;
    }>;
    inviteTeamMember(projectId: string, userId: string, inviteTeamMemberDto: InviteTeamMemberDto, accessToken?: string): Promise<{
        success: boolean;
        invitation: {
            token: any;
        };
    }>;
    cancelInvitation(projectId: string, userId: string, invitationId: string, accessToken?: string): Promise<{
        success: boolean;
    }>;
    updateMemberRole(projectId: string, userId: string, memberId: string, updateMemberRoleDto: UpdateMemberRoleDto, accessToken?: string): Promise<{
        success: boolean;
        data: any;
    }>;
    getVideos(projectId: string, userId: string, accessToken?: string): Promise<{
        videos: any[];
    }>;
    getCompletedVideos(projectId: string, userId: string, accessToken?: string): Promise<{
        videos: {
            id: any;
            title: any;
            completed_at: any;
            payout_amount: any;
            payout_status: any;
        }[];
    }>;
    getTeam(projectId: string, userId: string, accessToken?: string): Promise<{
        members: any[];
        invitations: any[];
    }>;
    getTeamWithNames(projectId: string, userId: string, accessToken?: string): Promise<{
        members: any[];
    }>;
    removeTeamMember(projectId: string, memberId: string, userId: string, accessToken?: string): Promise<{
        success: boolean;
    }>;
    getPermissions(projectId: string, userId: string, accessToken?: string): Promise<{
        roles: {
            id: string;
            name: string;
            description: string;
        }[];
    }>;
}
//# sourceMappingURL=projects.service.d.ts.map