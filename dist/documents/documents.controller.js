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
exports.DocumentsController = void 0;
const common_1 = require("@nestjs/common");
const platform_express_1 = require("@nestjs/platform-express");
const passport_1 = require("@nestjs/passport");
const documents_service_1 = require("./documents.service");
const create_comment_dto_1 = require("./dto/create-comment.dto");
const create_comment_reply_dto_1 = require("./dto/create-comment-reply.dto");
let DocumentsController = class DocumentsController {
    constructor(documentsService) {
        this.documentsService = documentsService;
    }
    async getComments(documentId, markId) {
        try {
            return await this.documentsService.getComments(documentId, markId);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            throw new common_1.HttpException(message || 'Failed to fetch comments', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async createComment(req, documentId, createCommentDto) {
        try {
            return await this.documentsService.createComment(req.user.userId, documentId, createCommentDto);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            throw new common_1.HttpException(message || 'Failed to create comment', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async createCommentReply(req, documentId, commentId, createReplyDto) {
        try {
            return await this.documentsService.createCommentReply(req.user.userId, documentId, commentId, createReplyDto);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            throw new common_1.HttpException(message || 'Failed to create reply', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async uploadImage(req, file, documentId) {
        if (!documentId) {
            throw new common_1.BadRequestException('documentId query parameter is required');
        }
        try {
            return await this.documentsService.uploadImage(req.user.userId, file, documentId);
        }
        catch (error) {
            if (error instanceof common_1.BadRequestException) {
                throw error;
            }
            const message = error instanceof Error ? error.message : 'Failed to upload image';
            throw new common_1.HttpException(message, common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
};
exports.DocumentsController = DocumentsController;
__decorate([
    (0, common_1.Get)(':documentId/comments'),
    __param(0, (0, common_1.Param)('documentId')),
    __param(1, (0, common_1.Query)('markId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], DocumentsController.prototype, "getComments", null);
__decorate([
    (0, common_1.Post)(':documentId/comments'),
    __param(0, (0, common_1.Request)()),
    __param(1, (0, common_1.Param)('documentId')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, create_comment_dto_1.CreateCommentDto]),
    __metadata("design:returntype", Promise)
], DocumentsController.prototype, "createComment", null);
__decorate([
    (0, common_1.Post)(':documentId/comments/:commentId/replies'),
    __param(0, (0, common_1.Request)()),
    __param(1, (0, common_1.Param)('documentId')),
    __param(2, (0, common_1.Param)('commentId')),
    __param(3, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, create_comment_reply_dto_1.CreateCommentReplyDto]),
    __metadata("design:returntype", Promise)
], DocumentsController.prototype, "createCommentReply", null);
__decorate([
    (0, common_1.Post)('images'),
    (0, common_1.UseInterceptors)((0, platform_express_1.FileInterceptor)('file')),
    __param(0, (0, common_1.Request)()),
    __param(1, (0, common_1.UploadedFile)()),
    __param(2, (0, common_1.Query)('documentId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, String]),
    __metadata("design:returntype", Promise)
], DocumentsController.prototype, "uploadImage", null);
exports.DocumentsController = DocumentsController = __decorate([
    (0, common_1.Controller)('api/documents'),
    (0, common_1.UseGuards)((0, passport_1.AuthGuard)('jwt')),
    __metadata("design:paramtypes", [documents_service_1.DocumentsService])
], DocumentsController);
//# sourceMappingURL=documents.controller.js.map