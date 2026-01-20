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
exports.EventsController = void 0;
const common_1 = require("@nestjs/common");
const supabase_auth_guard_1 = require("../auth/guards/supabase-auth.guard");
const events_service_1 = require("./events.service");
const create_event_dto_1 = require("./dto/create-event.dto");
const update_event_dto_1 = require("./dto/update-event.dto");
const request_util_1 = require("../common/utils/request.util");
let EventsController = class EventsController {
    constructor(eventsService) {
        this.eventsService = eventsService;
    }
    async getEvents(projectId, req) {
        if (!projectId) {
            throw new common_1.HttpException('projectId query parameter is required', common_1.HttpStatus.BAD_REQUEST);
        }
        if (!req.user?.userId) {
            return { events: [] };
        }
        const accessToken = (0, request_util_1.extractAccessToken)(req);
        return await this.eventsService.getEvents(projectId, req.user.userId, accessToken);
    }
    async createEvent(projectId, req, createEventDto) {
        if (!projectId) {
            throw new common_1.HttpException('projectId query parameter is required', common_1.HttpStatus.BAD_REQUEST);
        }
        if (!req.user?.userId) {
            throw new common_1.HttpException('User not authenticated', common_1.HttpStatus.UNAUTHORIZED);
        }
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.eventsService.createEvent(projectId, req.user.userId, createEventDto, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not have access') || message.includes('do not have access')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.FORBIDDEN);
            }
            if (error instanceof common_1.HttpException) {
                throw error;
            }
            throw new common_1.HttpException(message || 'Failed to create event', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async updateEvent(eventId, req, updateEventDto) {
        if (!req.user?.userId) {
            throw new common_1.HttpException('User not authenticated', common_1.HttpStatus.UNAUTHORIZED);
        }
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.eventsService.updateEvent(eventId, req.user.userId, updateEventDto, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            if (message.includes('only update')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.FORBIDDEN);
            }
            if (error instanceof common_1.HttpException) {
                throw error;
            }
            throw new common_1.HttpException(message || 'Failed to update event', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async deleteEvent(eventId, req) {
        if (!req.user?.userId) {
            throw new common_1.HttpException('User not authenticated', common_1.HttpStatus.UNAUTHORIZED);
        }
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.eventsService.deleteEvent(eventId, req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            if (message.includes('only delete')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.FORBIDDEN);
            }
            if (error instanceof common_1.HttpException) {
                throw error;
            }
            throw new common_1.HttpException(message || 'Failed to delete event', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
};
exports.EventsController = EventsController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Query)('projectId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], EventsController.prototype, "getEvents", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, common_1.Query)('projectId')),
    __param(1, (0, common_1.Request)()),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, create_event_dto_1.CreateEventDto]),
    __metadata("design:returntype", Promise)
], EventsController.prototype, "createEvent", null);
__decorate([
    (0, common_1.Put)(':eventId'),
    __param(0, (0, common_1.Param)('eventId')),
    __param(1, (0, common_1.Request)()),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, update_event_dto_1.UpdateEventDto]),
    __metadata("design:returntype", Promise)
], EventsController.prototype, "updateEvent", null);
__decorate([
    (0, common_1.Delete)(':eventId'),
    __param(0, (0, common_1.Param)('eventId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], EventsController.prototype, "deleteEvent", null);
exports.EventsController = EventsController = __decorate([
    (0, common_1.Controller)('api/events'),
    (0, common_1.UseGuards)(supabase_auth_guard_1.SupabaseAuthGuard),
    __metadata("design:paramtypes", [events_service_1.EventsService])
], EventsController);
//# sourceMappingURL=events.controller.js.map