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
exports.ChatController = void 0;
const common_1 = require("@nestjs/common");
const passport_1 = require("@nestjs/passport");
const chat_service_1 = require("./chat.service");
const create_message_dto_1 = require("./dto/create-message.dto");
const mark_inbox_read_dto_1 = require("./dto/mark-inbox-read.dto");
let ChatController = class ChatController {
    constructor(chatService) {
        this.chatService = chatService;
    }
    async getInbox(req) {
        try {
            return await this.chatService.getInbox(req.user.userId);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to fetch inbox';
            throw new common_1.HttpException(message, common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async markAsRead(req, markAsReadDto) {
        try {
            return await this.chatService.markAsRead(req.user.userId, markAsReadDto);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            if (message.includes('not have access')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.FORBIDDEN);
            }
            throw new common_1.HttpException(message || 'Failed to update inbox', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async createMessage(req, createMessageDto) {
        try {
            return await this.chatService.createMessage(req.user.userId, createMessageDto);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            throw new common_1.HttpException(message || 'Failed to create message', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
};
exports.ChatController = ChatController;
__decorate([
    (0, common_1.Get)('inbox'),
    __param(0, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], ChatController.prototype, "getInbox", null);
__decorate([
    (0, common_1.Post)('inbox/mark-read'),
    __param(0, (0, common_1.Request)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, mark_inbox_read_dto_1.MarkInboxReadDto]),
    __metadata("design:returntype", Promise)
], ChatController.prototype, "markAsRead", null);
__decorate([
    (0, common_1.Post)('messages'),
    __param(0, (0, common_1.Request)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, create_message_dto_1.CreateMessageDto]),
    __metadata("design:returntype", Promise)
], ChatController.prototype, "createMessage", null);
exports.ChatController = ChatController = __decorate([
    (0, common_1.Controller)('api/chat'),
    (0, common_1.UseGuards)((0, passport_1.AuthGuard)('jwt')),
    __metadata("design:paramtypes", [chat_service_1.ChatService])
], ChatController);
//# sourceMappingURL=chat.controller.js.map