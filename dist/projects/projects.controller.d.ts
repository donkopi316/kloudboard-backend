import { ProjectsService } from './projects.service';
import { UpdateProjectDto } from './dto/update-project.dto';
import { AddTeamMemberDto } from './dto/add-team-member.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { InviteTeamMemberDto } from './dto/invite-team-member.dto';
export declare class ProjectsController {
    private projectsService;
    constructor(projectsService: ProjectsService);
    getCompletedVideos(projectId: string, userId: string, req: any): Promise<{
        videos: {
            id: any;
            title: any;
            completed_at: any;
            payout_amount: any;
            payout_status: any;
        }[];
    }>;
    getProjects(req: any): Promise<{
        projects: any[];
    }>;
    getVideos(projectId: string, req: any): Promise<{
        videos: any[];
    }>;
    getProject(projectId: string, req: any): Promise<{
        project: any;
    }>;
    updateProject(projectId: string, req: any, updateProjectDto: UpdateProjectDto): Promise<{
        success: boolean;
        data: any;
    }>;
    addTeamMember(projectId: string, req: any, addTeamMemberDto: AddTeamMemberDto): Promise<{
        success: boolean;
        data: any;
    }>;
    updateMemberRole(projectId: string, memberId: string, req: any, updateMemberRoleDto: UpdateMemberRoleDto): Promise<{
        success: boolean;
        data: any;
    }>;
    getTeamWithNames(projectId: string, req: any): Promise<{
        members: any[];
    }>;
    getTeam(projectId: string, req: any): Promise<{
        members: any[];
        invitations: any[];
    }>;
    removeTeamMember(projectId: string, memberId: string, req: any): Promise<{
        success: boolean;
    }>;
    getPermissions(projectId: string, req: any): Promise<{
        roles: {
            id: string;
            name: string;
            description: string;
        }[];
    }>;
    inviteTeamMember(projectId: string, req: any, inviteTeamMemberDto: InviteTeamMemberDto): Promise<{
        success: boolean;
        invitation: {
            token: any;
        };
    }>;
    cancelInvitation(projectId: string, invitationId: string, req: any): Promise<{
        success: boolean;
    }>;
}
//# sourceMappingURL=projects.controller.d.ts.map