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
exports.MeetingsController = void 0;
const common_1 = require("@nestjs/common");
const supabase_auth_guard_1 = require("../auth/guards/supabase-auth.guard");
const meetings_service_1 = require("./meetings.service");
const create_meeting_dto_1 = require("./dto/create-meeting.dto");
let MeetingsController = class MeetingsController {
    constructor(meetingsService) {
        this.meetingsService = meetingsService;
    }
    async getMeetings(projectId, req) {
        if (!projectId) {
            throw new common_1.HttpException('projectId query parameter is required', common_1.HttpStatus.BAD_REQUEST);
        }
        try {
            if (!req.user || !req.user.userId) {
                return { meetings: [] };
            }
            const authHeader = req.headers.authorization;
            const accessToken = authHeader && authHeader.startsWith('Bearer ')
                ? authHeader.slice(7)
                : null;
            return await this.meetingsService.getMeetings(projectId, req.user.userId, accessToken);
        }
        catch {
            return { meetings: [] };
        }
    }
    async createMeeting(projectId, req, createMeetingDto) {
        if (!projectId) {
            throw new common_1.HttpException('projectId query parameter is required', common_1.HttpStatus.BAD_REQUEST);
        }
        try {
            return await this.meetingsService.createMeeting(projectId, req.user.userId, createMeetingDto);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not have access')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.FORBIDDEN);
            }
            throw new common_1.HttpException(message || 'Failed to create meeting', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async getMeeting(meetingId) {
        try {
            return await this.meetingsService.getMeeting(meetingId);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            throw new common_1.HttpException(message || 'Failed to fetch meeting', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
};
exports.MeetingsController = MeetingsController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Query)('projectId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], MeetingsController.prototype, "getMeetings", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, common_1.Query)('projectId')),
    __param(1, (0, common_1.Request)()),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, create_meeting_dto_1.CreateMeetingDto]),
    __metadata("design:returntype", Promise)
], MeetingsController.prototype, "createMeeting", null);
__decorate([
    (0, common_1.Get)(':meetingId'),
    __param(0, (0, common_1.Param)('meetingId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], MeetingsController.prototype, "getMeeting", null);
exports.MeetingsController = MeetingsController = __decorate([
    (0, common_1.Controller)('api/meetings'),
    (0, common_1.UseGuards)(supabase_auth_guard_1.SupabaseAuthGuard),
    __metadata("design:paramtypes", [meetings_service_1.MeetingsService])
], MeetingsController);
//# sourceMappingURL=meetings.controller.js.map