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
exports.InvitationsController = void 0;
const common_1 = require("@nestjs/common");
const passport_1 = require("@nestjs/passport");
const invitations_service_1 = require("./invitations.service");
let InvitationsController = class InvitationsController {
    constructor(invitationsService) {
        this.invitationsService = invitationsService;
    }
    async getPendingInvitations(req) {
        try {
            return await this.invitationsService.getPendingInvitations(req.user.userId);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            throw new common_1.HttpException(message || 'Failed to fetch invitations', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async acceptInvitation(invitationId, req) {
        try {
            return await this.invitationsService.acceptInvitation(invitationId, req.user.userId);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            if (message.includes('expired') || message.includes('already been')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.BAD_REQUEST);
            }
            throw new common_1.HttpException(message || 'Failed to accept invitation', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async declineInvitation(invitationId, req) {
        try {
            return await this.invitationsService.declineInvitation(invitationId, req.user.userId);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            if (message.includes('already been')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.BAD_REQUEST);
            }
            throw new common_1.HttpException(message || 'Failed to decline invitation', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
};
exports.InvitationsController = InvitationsController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], InvitationsController.prototype, "getPendingInvitations", null);
__decorate([
    (0, common_1.Post)(':invitationId/accept'),
    __param(0, (0, common_1.Param)('invitationId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], InvitationsController.prototype, "acceptInvitation", null);
__decorate([
    (0, common_1.Post)(':invitationId/decline'),
    __param(0, (0, common_1.Param)('invitationId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], InvitationsController.prototype, "declineInvitation", null);
exports.InvitationsController = InvitationsController = __decorate([
    (0, common_1.Controller)('api/invitations'),
    (0, common_1.UseGuards)((0, passport_1.AuthGuard)('jwt')),
    __metadata("design:paramtypes", [invitations_service_1.InvitationsService])
], InvitationsController);
//# sourceMappingURL=invitations.controller.js.map