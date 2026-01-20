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
exports.MemoryController = void 0;
const common_1 = require("@nestjs/common");
const passport_1 = require("@nestjs/passport");
const memory_service_1 = require("./memory.service");
const approve_memory_dto_1 = require("./dto/approve-memory.dto");
let MemoryController = class MemoryController {
    constructor(memoryService) {
        this.memoryService = memoryService;
    }
    async getActiveMemories(req) {
        try {
            const authHeader = req.headers.authorization;
            const accessToken = authHeader && authHeader.startsWith('Bearer ')
                ? authHeader.slice(7)
                : null;
            return await this.memoryService.getActiveMemories(req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to fetch active memories';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async getPendingMemories(req) {
        try {
            const authHeader = req.headers.authorization;
            const accessToken = authHeader && authHeader.startsWith('Bearer ')
                ? authHeader.slice(7)
                : null;
            return await this.memoryService.getPendingMemories(req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to fetch pending memories';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async deleteMemory(id, req) {
        try {
            const authHeader = req.headers.authorization;
            const accessToken = authHeader && authHeader.startsWith('Bearer ')
                ? authHeader.slice(7)
                : null;
            return await this.memoryService.deleteMemory(id, req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to delete memory';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async approveMemory(approveMemoryDto, req) {
        try {
            const authHeader = req.headers.authorization;
            const accessToken = authHeader && authHeader.startsWith('Bearer ')
                ? authHeader.slice(7)
                : null;
            if (approveMemoryDto.action === 'approve') {
                return await this.memoryService.approveMemory(approveMemoryDto.memoryId, req.user.userId, accessToken);
            }
            else {
                return await this.memoryService.rejectMemory(approveMemoryDto.memoryId, req.user.userId, accessToken);
            }
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to process memory';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async approveAllMemories(body, req) {
        try {
            const authHeader = req.headers.authorization;
            const accessToken = authHeader && authHeader.startsWith('Bearer ')
                ? authHeader.slice(7)
                : null;
            return await this.memoryService.approveAllMemories(body.projectId, req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to approve all memories';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
};
exports.MemoryController = MemoryController;
__decorate([
    (0, common_1.Get)('active'),
    __param(0, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], MemoryController.prototype, "getActiveMemories", null);
__decorate([
    (0, common_1.Get)('pending'),
    __param(0, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], MemoryController.prototype, "getPendingMemories", null);
__decorate([
    (0, common_1.Delete)('active/:id'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], MemoryController.prototype, "deleteMemory", null);
__decorate([
    (0, common_1.Post)('pending/approve'),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [approve_memory_dto_1.ApproveMemoryDto, Object]),
    __metadata("design:returntype", Promise)
], MemoryController.prototype, "approveMemory", null);
__decorate([
    (0, common_1.Post)('pending/approve-all'),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], MemoryController.prototype, "approveAllMemories", null);
exports.MemoryController = MemoryController = __decorate([
    (0, common_1.Controller)('api/memory'),
    (0, common_1.UseGuards)((0, passport_1.AuthGuard)('jwt')),
    __metadata("design:paramtypes", [memory_service_1.MemoryService])
], MemoryController);
//# sourceMappingURL=memory.controller.js.map