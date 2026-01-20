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
exports.StagesController = void 0;
const common_1 = require("@nestjs/common");
const supabase_auth_guard_1 = require("../auth/guards/supabase-auth.guard");
const stages_service_1 = require("./stages.service");
const create_stage_dto_1 = require("./dto/create-stage.dto");
const update_stage_dto_1 = require("./dto/update-stage.dto");
let StagesController = class StagesController {
    constructor(stagesService) {
        this.stagesService = stagesService;
    }
    async getStages(projectId, req) {
        try {
            if (!req.user?.userId) {
                throw new common_1.HttpException('Unauthorized', common_1.HttpStatus.UNAUTHORIZED);
            }
            return await this.stagesService.getStages(projectId, req.user.userId);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            if (error instanceof common_1.HttpException) {
                throw error;
            }
            throw new common_1.HttpException(message || 'Failed to fetch stages', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async createStage(projectId, req, createStageDto) {
        try {
            if (!req.user?.userId) {
                throw new common_1.HttpException('Unauthorized', common_1.HttpStatus.UNAUTHORIZED);
            }
            return await this.stagesService.createStage(projectId, req.user.userId, createStageDto);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not have access')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.FORBIDDEN);
            }
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            throw new common_1.HttpException(message || 'Failed to create stage', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async updateStage(projectId, stageId, req, updateStageDto) {
        try {
            if (!req.user?.userId) {
                throw new common_1.HttpException('Unauthorized', common_1.HttpStatus.UNAUTHORIZED);
            }
            return await this.stagesService.updateStage(projectId, stageId, req.user.userId, updateStageDto);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not have access')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.FORBIDDEN);
            }
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            throw new common_1.HttpException(message || 'Failed to update stage', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
    async deleteStage(projectId, stageId, req) {
        try {
            if (!req.user?.userId) {
                throw new common_1.HttpException('Unauthorized', common_1.HttpStatus.UNAUTHORIZED);
            }
            return await this.stagesService.deleteStage(projectId, stageId, req.user.userId);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (message.includes('not have access')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.FORBIDDEN);
            }
            if (message.includes('not found')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.NOT_FOUND);
            }
            if (message.includes('has videos')) {
                throw new common_1.HttpException(message, common_1.HttpStatus.BAD_REQUEST);
            }
            throw new common_1.HttpException(message || 'Failed to delete stage', common_1.HttpStatus.INTERNAL_SERVER_ERROR);
        }
    }
};
exports.StagesController = StagesController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], StagesController.prototype, "getStages", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, create_stage_dto_1.CreateStageDto]),
    __metadata("design:returntype", Promise)
], StagesController.prototype, "createStage", null);
__decorate([
    (0, common_1.Patch)(':stageId'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Param)('stageId')),
    __param(2, (0, common_1.Request)()),
    __param(3, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object, update_stage_dto_1.UpdateStageDto]),
    __metadata("design:returntype", Promise)
], StagesController.prototype, "updateStage", null);
__decorate([
    (0, common_1.Delete)(':stageId'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Param)('stageId')),
    __param(2, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], StagesController.prototype, "deleteStage", null);
exports.StagesController = StagesController = __decorate([
    (0, common_1.Controller)('api/projects/:projectId/stages'),
    (0, common_1.UseGuards)(supabase_auth_guard_1.SupabaseAuthGuard),
    __metadata("design:paramtypes", [stages_service_1.StagesService])
], StagesController);
//# sourceMappingURL=stages.controller.js.map