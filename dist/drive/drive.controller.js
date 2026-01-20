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
exports.DriveController = void 0;
const common_1 = require("@nestjs/common");
const supabase_auth_guard_1 = require("../auth/guards/supabase-auth.guard");
const drive_service_1 = require("./drive.service");
const multer = require('multer');
let DriveController = class DriveController {
    constructor(driveService) {
        this.driveService = driveService;
    }
    async getFiles(projectId, parentId, searchQuery, req) {
        try {
            if (!req.user || !req.user.userId) {
                throw new common_1.HttpException('Unauthorized', common_1.HttpStatus.UNAUTHORIZED);
            }
            const authHeader = req.headers.authorization;
            const accessToken = authHeader && authHeader.startsWith('Bearer ')
                ? authHeader.slice(7)
                : null;
            return await this.driveService.getFiles(projectId, req.user.userId, accessToken, parentId, searchQuery);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message || 'Failed to fetch files', status);
        }
    }
    async getFile(projectId, fileId, req) {
        try {
            if (!req.user || !req.user.userId) {
                throw new common_1.HttpException('Unauthorized', common_1.HttpStatus.UNAUTHORIZED);
            }
            const authHeader = req.headers.authorization;
            const accessToken = authHeader && authHeader.startsWith('Bearer ')
                ? authHeader.slice(7)
                : null;
            return await this.driveService.getFile(projectId, fileId, req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message || 'Failed to fetch file', status);
        }
    }
    async createFolderOrUpload(projectId, body, req) {
        if (!req.user?.userId) {
            throw new common_1.HttpException('Unauthorized', common_1.HttpStatus.UNAUTHORIZED);
        }
        const authHeader = req.headers.authorization;
        const accessToken = authHeader && authHeader.startsWith('Bearer ')
            ? authHeader.slice(7)
            : null;
        const contentType = req.headers?.['content-type'] || '';
        if (contentType.includes('multipart/form-data')) {
            const upload = multer({ storage: multer.memoryStorage() }).single('file');
            const { file, fields } = await new Promise((resolve, reject) => {
                upload(req, {}, (err) => {
                    if (err)
                        return reject(err);
                    resolve({ file: req.file, fields: req.body || {} });
                });
            });
            if (!file) {
                throw new common_1.HttpException('No file provided', common_1.HttpStatus.BAD_REQUEST);
            }
            const parentId = typeof fields?.parent_id === 'string' ? fields.parent_id : null;
            const result = await this.driveService.uploadFile({
                projectId,
                userId: req.user.userId,
                accessToken,
                file,
                parentId,
            });
            if (result?.code === 'STORAGE_LIMIT_EXCEEDED') {
                throw new common_1.HttpException(result, common_1.HttpStatus.PAYLOAD_TOO_LARGE);
            }
            return result;
        }
        return this.driveService.createFolder(projectId, body, req.user.userId, accessToken);
    }
    async updateFile(projectId, fileId, body, req) {
        try {
            if (!req.user || !req.user.userId) {
                throw new common_1.HttpException('Unauthorized', common_1.HttpStatus.UNAUTHORIZED);
            }
            const authHeader = req.headers.authorization;
            const accessToken = authHeader && authHeader.startsWith('Bearer ')
                ? authHeader.slice(7)
                : null;
            return await this.driveService.updateFile(projectId, fileId, body, req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message || 'Failed to update file', status);
        }
    }
    async deleteFile(projectId, fileId, req) {
        try {
            if (!req.user || !req.user.userId) {
                throw new common_1.HttpException('Unauthorized', common_1.HttpStatus.UNAUTHORIZED);
            }
            const authHeader = req.headers.authorization;
            const accessToken = authHeader && authHeader.startsWith('Bearer ')
                ? authHeader.slice(7)
                : null;
            return await this.driveService.deleteFile(projectId, fileId, req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message || 'Failed to delete file', status);
        }
    }
};
exports.DriveController = DriveController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Query)('parent_id')),
    __param(2, (0, common_1.Query)('q')),
    __param(3, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object, Object]),
    __metadata("design:returntype", Promise)
], DriveController.prototype, "getFiles", null);
__decorate([
    (0, common_1.Get)(':fileId'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Param)('fileId')),
    __param(2, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], DriveController.prototype, "getFile", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], DriveController.prototype, "createFolderOrUpload", null);
__decorate([
    (0, common_1.Patch)(':fileId'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Param)('fileId')),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object, Object]),
    __metadata("design:returntype", Promise)
], DriveController.prototype, "updateFile", null);
__decorate([
    (0, common_1.Delete)(':fileId'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Param)('fileId')),
    __param(2, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], DriveController.prototype, "deleteFile", null);
exports.DriveController = DriveController = __decorate([
    (0, common_1.Controller)('api/projects/:projectId/drive/files'),
    (0, common_1.UseGuards)(supabase_auth_guard_1.SupabaseAuthGuard),
    __metadata("design:paramtypes", [drive_service_1.DriveService])
], DriveController);
//# sourceMappingURL=drive.controller.js.map