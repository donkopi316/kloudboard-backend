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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProjectsController = void 0;
const common_1 = require("@nestjs/common");
const supabase_auth_guard_1 = require("../auth/guards/supabase-auth.guard");
const projects_service_1 = require("./projects.service");
const update_project_dto_1 = require("./dto/update-project.dto");
const add_team_member_dto_1 = require("./dto/add-team-member.dto");
const update_member_role_dto_1 = require("./dto/update-member-role.dto");
const invite_team_member_dto_1 = require("./dto/invite-team-member.dto");
const request_util_1 = require("../common/utils/request.util");
let ProjectsController = class ProjectsController {
    constructor(projectsService) {
        this.projectsService = projectsService;
    }
    async getCompletedVideos(projectId, userId, req) {
        try {
            if (!req.user || !req.user.userId) {
                throw new common_1.HttpException('User not authenticated', common_1.HttpStatus.UNAUTHORIZED);
            }
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            const targetUserId = userId || req.user.userId;
            const result = await this.projectsService.getCompletedVideos(projectId, targetUserId, accessToken || undefined);
            return result;
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            throw new common_1.HttpException(message || 'Failed to fetch completed videos', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async getProjects(req) {
        try {
            if (!req.user || !req.user.userId) {
                throw new common_1.HttpException('User not authenticated', common_1.HttpStatus.UNAUTHORIZED);
            }
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            if (!accessToken) {
                throw new common_1.HttpException('No access token provided', common_1.HttpStatus.UNAUTHORIZED);
            }
            return await this.projectsService.getProjects(req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message || 'Failed to fetch projects', status);
        }
    }
    async getVideos(projectId, req) {
        const url = req.url || req.path || '';
        if (url.includes('/videos/completed')) {
            throw new common_1.HttpException('Route not found', common_1.HttpStatus.NOT_FOUND);
        }
        try {
            if (!req.user || !req.user.userId) {
                throw new common_1.HttpException('User not authenticated', common_1.HttpStatus.UNAUTHORIZED);
            }
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.projectsService.getVideos(projectId, req.user.userId, accessToken || undefined);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            throw new common_1.HttpException(message || 'Failed to fetch videos', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async getProject(projectId, req) {
        const url = req.url || req.path || '';
        if (url.includes('/videos/completed')) {
            throw new common_1.HttpException('Route not found', common_1.HttpStatus.NOT_FOUND);
        }
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.projectsService.getProject(projectId, req.user.userId, accessToken || undefined);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            throw new common_1.HttpException(message || 'Failed to fetch project', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async updateProject(projectId, req, updateProjectDto) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.projectsService.updateProject(projectId, req.user.userId, updateProjectDto, accessToken || undefined);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not have access')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.FORBIDDEN);
            }
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            throw new common_1.HttpException(message || 'Failed to update project', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async addTeamMember(projectId, req, addTeamMemberDto) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.projectsService.addTeamMember(projectId, req.user.userId, addTeamMemberDto, accessToken || undefined);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not have access') || message.includes('admin')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.FORBIDDEN);
            }
            if (message.includes('already')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.BAD_REQUEST);
            }
            throw new common_1.HttpException(message || 'Failed to add team member', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async updateMemberRole(projectId, memberId, req, updateMemberRoleDto) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.projectsService.updateMemberRole(projectId, req.user.userId, memberId, updateMemberRoleDto, accessToken || undefined);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not have access') || message.includes('admin')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.FORBIDDEN);
            }
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            throw new common_1.HttpException(message || 'Failed to update member role', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async getTeamWithNames(projectId, req) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.projectsService.getTeamWithNames(projectId, req.user.userId, accessToken || undefined);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message || 'Failed to fetch team with names', status);
        }
    }
    async getTeam(projectId, req) {
        try {
            if (!req.user || !req.user.userId) {
                throw new common_1.HttpException('Authentication required', common_1.HttpStatus.UNAUTHORIZED);
            }
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            const result = await this.projectsService.getTeam(projectId, req.user.userId, accessToken || undefined);
            return result || { members: [], invitations: [] };
        }
        catch (error) {
            if (error instanceof common_1.HttpException) {
                throw error;
            }
            return { members: [], invitations: [] };
        }
    }
    async removeTeamMember(projectId, memberId, req) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.projectsService.removeTeamMember(projectId, memberId, req.user.userId, accessToken || undefined);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message || 'Failed to remove team member', status);
        }
    }
    async getPermissions(projectId, req) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.projectsService.getPermissions(projectId, req.user.userId, accessToken || undefined);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message || 'Failed to fetch permissions', status);
        }
    }
    async inviteTeamMember(projectId, req, inviteTeamMemberDto) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.projectsService.inviteTeamMember(projectId, req.user.userId, inviteTeamMemberDto, accessToken || undefined);
        }
        catch (error) {
            console.error('[ProjectsController] inviteTeamMember failed:', error);
            const message = error instanceof Error ? error.message : '';
            const status = error instanceof common_1.HttpException
                ? error.getStatus()
                : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException({ error: message || 'Failed to invite team member' }, status);
        }
    }
    async cancelInvitation(projectId, invitationId, req) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.projectsService.cancelInvitation(projectId, req.user.userId, invitationId, accessToken || undefined);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            const status = error instanceof common_1.HttpException
                ? error.getStatus()
                : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message || 'Failed to cancel invitation', status);
        }
    }
};
exports.ProjectsController = ProjectsController;
__decorate([
    (0, common_1.Get)(':projectId/videos/completed'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Query)('userId')),
    __param(2, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], ProjectsController.prototype, "getCompletedVideos", null);
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], ProjectsController.prototype, "getProjects", null);
__decorate([
    (0, common_1.Get)(':projectId/videos'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], ProjectsController.prototype, "getVideos", null);
__decorate([
    (0, common_1.Get)(':projectId'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], ProjectsController.prototype, "getProject", null);
__decorate([
    (0, common_1.Put)(':projectId'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, update_project_dto_1.UpdateProjectDto]),
    __metadata("design:returntype", Promise)
], ProjectsController.prototype, "updateProject", null);
__decorate([
    (0, common_1.Post)(':projectId/team-members'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, add_team_member_dto_1.AddTeamMemberDto]),
    __metadata("design:returntype", Promise)
], ProjectsController.prototype, "addTeamMember", null);
__decorate([
    (0, common_1.Put)(':projectId/team-members/:memberId/role'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Param)('memberId')),
    __param(2, (0, common_1.Request)()),
    __param(3, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object, update_member_role_dto_1.UpdateMemberRoleDto]),
    __metadata("design:returntype", Promise)
], ProjectsController.prototype, "updateMemberRole", null);
__decorate([
    (0, common_1.Get)(':projectId/team-with-names'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], ProjectsController.prototype, "getTeamWithNames", null);
__decorate([
    (0, common_1.Get)(':projectId/team'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], ProjectsController.prototype, "getTeam", null);
__decorate([
    (0, common_1.Delete)(':projectId/team/:memberId'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Param)('memberId')),
    __param(2, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], ProjectsController.prototype, "removeTeamMember", null);
__decorate([
    (0, common_1.Get)(':projectId/permissions'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], ProjectsController.prototype, "getPermissions", null);
__decorate([
    (0, common_1.Post)(':projectId/team/invite'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, invite_team_member_dto_1.InviteTeamMemberDto]),
    __metadata("design:returntype", Promise)
], ProjectsController.prototype, "inviteTeamMember", null);
__decorate([
    (0, common_1.Delete)(':projectId/invitations/:invitationId'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Param)('invitationId')),
    __param(2, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], ProjectsController.prototype, "cancelInvitation", null);
exports.ProjectsController = ProjectsController = __decorate([
    (0, common_1.Controller)('api/projects'),
    (0, common_1.UseGuards)(supabase_auth_guard_1.SupabaseAuthGuard),
    __metadata("design:paramtypes", [projects_service_1.ProjectsService])
], ProjectsController);
//# sourceMappingURL=projects.controller.js.map