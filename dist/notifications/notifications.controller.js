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
exports.NotificationsController = void 0;
const common_1 = require("@nestjs/common");
const supabase_auth_guard_1 = require("../auth/guards/supabase-auth.guard");
const notifications_service_1 = require("./notifications.service");
const update_notification_preferences_dto_1 = require("./dto/update-notification-preferences.dto");
let NotificationsController = class NotificationsController {
    constructor(notificationsService) {
        this.notificationsService = notificationsService;
    }
    async getNotifications(req, limit, offset, bypassRLS) {
        try {
            const limitNum = limit ? parseInt(limit, 10) : 20;
            const offsetNum = offset ? parseInt(offset, 10) : 0;
            const bypass = bypassRLS === 'true';
            return await this.notificationsService.getNotifications(req.user.userId, limitNum, offsetNum, bypass);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            throw new common_1.HttpException(message || 'Failed to fetch notifications', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async getUnreadCount(req, bypassRLS) {
        try {
            const bypass = bypassRLS === 'true';
            return await this.notificationsService.getUnreadCount(req.user.userId, bypass);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            throw new common_1.HttpException(message || 'Failed to fetch unread count', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async markAsRead(notificationId, req, bypassRLS) {
        try {
            const bypass = bypassRLS === 'true';
            return await this.notificationsService.markAsRead(req.user.userId, notificationId, bypass);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            if (message.includes('Unauthorized')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.FORBIDDEN);
            }
            throw new common_1.HttpException(message || 'Failed to update notification', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async markAllAsRead(req, bypassRLS) {
        try {
            const bypass = bypassRLS === 'true';
            return await this.notificationsService.markAllAsRead(req.user.userId, bypass);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            throw new common_1.HttpException(message || 'Failed to update notifications', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async getPreferences(req, bypassRLS) {
        try {
            if (!req.user || !req.user.userId) {
                return {
                    preferences: {
                        user_id: req.user?.userId || null,
                        chat_audio_all_messages: false,
                        chat_audio_replies: true,
                        chat_audio_mentions: true,
                        chat_audio_starred_channels: true,
                        chat_audio_direct_messages: true,
                        chat_desktop_enabled: true,
                        notif_chat_mentions: true,
                        notif_payment_requests: true,
                        notif_added_to_card: true,
                        notif_deadline_reminders: true,
                        notif_system_messages: true,
                        notif_payment_confirmations: true,
                        notif_meeting_invitations: true,
                        notif_task_assignments: true,
                        notif_project_updates: true,
                        email_high_priority: true,
                        email_medium_priority: true,
                        email_low_priority: false,
                        email_digest_frequency: 'daily',
                        audio_enabled: true,
                        audio_volume: 0.25,
                    }
                };
            }
            const authHeader = req.headers.authorization;
            const accessToken = authHeader && authHeader.startsWith('Bearer ')
                ? authHeader.slice(7)
                : null;
            const bypass = bypassRLS === 'true';
            try {
                return await this.notificationsService.getPreferences(req.user.userId, accessToken, bypass);
            }
            catch {
                return {
                    preferences: {
                        user_id: req.user.userId,
                        chat_audio_all_messages: false,
                        chat_audio_replies: true,
                        chat_audio_mentions: true,
                        chat_audio_starred_channels: true,
                        chat_audio_direct_messages: true,
                        chat_desktop_enabled: true,
                        notif_chat_mentions: true,
                        notif_payment_requests: true,
                        notif_added_to_card: true,
                        notif_deadline_reminders: true,
                        notif_system_messages: true,
                        notif_payment_confirmations: true,
                        notif_meeting_invitations: true,
                        notif_task_assignments: true,
                        notif_project_updates: true,
                        email_high_priority: true,
                        email_medium_priority: true,
                        email_low_priority: false,
                        email_digest_frequency: 'daily',
                        audio_enabled: true,
                        audio_volume: 0.25,
                    }
                };
            }
        }
        catch {
            return {
                preferences: {
                    user_id: req.user?.userId || null,
                    chat_audio_all_messages: false,
                    chat_audio_replies: true,
                    chat_audio_mentions: true,
                    chat_audio_starred_channels: true,
                    chat_audio_direct_messages: true,
                    chat_desktop_enabled: true,
                    notif_chat_mentions: true,
                    notif_payment_requests: true,
                    notif_added_to_card: true,
                    notif_deadline_reminders: true,
                    notif_system_messages: true,
                    notif_payment_confirmations: true,
                    notif_meeting_invitations: true,
                    notif_task_assignments: true,
                    notif_project_updates: true,
                    email_high_priority: true,
                    email_medium_priority: true,
                    email_low_priority: false,
                    email_digest_frequency: 'daily',
                    audio_enabled: true,
                    audio_volume: 0.25,
                }
            };
        }
    }
    async updatePreferences(req, updatePreferencesDto, bypassRLS) {
        try {
            const bypass = bypassRLS === 'true';
            return await this.notificationsService.updatePreferences(req.user.userId, updatePreferencesDto, bypass);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            throw new common_1.HttpException(message || 'Failed to update preferences', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
};
exports.NotificationsController = NotificationsController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Request)()),
    __param(1, (0, common_1.Query)('limit')),
    __param(2, (0, common_1.Query)('offset')),
    __param(3, (0, common_1.Query)('bypassRLS')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, String]),
    __metadata("design:returntype", Promise)
], NotificationsController.prototype, "getNotifications", null);
__decorate([
    (0, common_1.Get)('unread-count'),
    __param(0, (0, common_1.Request)()),
    __param(1, (0, common_1.Query)('bypassRLS')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], NotificationsController.prototype, "getUnreadCount", null);
__decorate([
    (0, common_1.Post)(':notificationId/mark-read'),
    __param(0, (0, common_1.Param)('notificationId')),
    __param(1, (0, common_1.Request)()),
    __param(2, (0, common_1.Query)('bypassRLS')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, String]),
    __metadata("design:returntype", Promise)
], NotificationsController.prototype, "markAsRead", null);
__decorate([
    (0, common_1.Post)('mark-all-read'),
    __param(0, (0, common_1.Request)()),
    __param(1, (0, common_1.Query)('bypassRLS')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], NotificationsController.prototype, "markAllAsRead", null);
__decorate([
    (0, common_1.Get)('preferences'),
    __param(0, (0, common_1.Request)()),
    __param(1, (0, common_1.Query)('bypassRLS')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], NotificationsController.prototype, "getPreferences", null);
__decorate([
    (0, common_1.Put)('preferences'),
    __param(0, (0, common_1.Request)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Query)('bypassRLS')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, update_notification_preferences_dto_1.UpdateNotificationPreferencesDto, String]),
    __metadata("design:returntype", Promise)
], NotificationsController.prototype, "updatePreferences", null);
exports.NotificationsController = NotificationsController = __decorate([
    (0, common_1.Controller)('api/notifications'),
    (0, common_1.UseGuards)(supabase_auth_guard_1.SupabaseAuthGuard),
    __metadata("design:paramtypes", [notifications_service_1.NotificationsService])
], NotificationsController);
//# sourceMappingURL=notifications.controller.js.map