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
exports.EconomyController = void 0;
const common_1 = require("@nestjs/common");
const supabase_auth_guard_1 = require("../auth/guards/supabase-auth.guard");
const economy_service_1 = require("./economy.service");
const request_util_1 = require("../common/utils/request.util");
let EconomyController = class EconomyController {
    constructor(economyService) {
        this.economyService = economyService;
    }
    async getIncome(projectId, req) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.economyService.getIncome(projectId, req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to fetch income';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async getExpenses(projectId, req) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.economyService.getExpenses(projectId, req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to fetch expenses';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async getRecurringCosts(projectId, req) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.economyService.getRecurringCosts(projectId, req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to fetch recurring costs';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async deleteIncome(projectId, incomeId, req) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.economyService.deleteIncome(incomeId, req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to delete income';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async deleteExpense(projectId, expenseId, req) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.economyService.deleteExpense(expenseId, req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to delete expense';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async getOverview(projectId, req) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.economyService.getOverview(projectId, req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to fetch overview';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async getGenerateRecurring(projectId, days, req) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            const daysNum = days ? parseInt(days, 10) : 30;
            return await this.economyService.getGenerateRecurring(projectId, req.user.userId, accessToken, daysNum);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to fetch recurring payouts';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async postGenerateRecurring(projectId, req) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.economyService.postGenerateRecurring(projectId, req.user.userId, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to generate recurring payouts';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async getPayoutLines(projectId, req, status, freelancerUserId, limit) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            const limitNum = limit ? parseInt(limit, 10) : 100;
            return await this.economyService.getPayoutLines(projectId, req.user.userId, accessToken, status, freelancerUserId, limitNum);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to fetch payout lines';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async approvePayoutLines(projectId, req, body) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.economyService.approvePayoutLines(projectId, req.user.userId, body.payout_line_ids, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to approve payout lines';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async denyPayoutLines(projectId, req, body) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.economyService.denyPayoutLines(projectId, req.user.userId, body.payout_line_ids, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to deny payout lines';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async executePayoutLines(projectId, req, body) {
        try {
            const accessToken = (0, request_util_1.extractAccessToken)(req);
            return await this.economyService.executePayoutLines(projectId, req.user.userId, body.payout_line_ids, accessToken);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to execute payouts';
            const status = error instanceof common_1.HttpException ? error.getStatus() : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
};
exports.EconomyController = EconomyController;
__decorate([
    (0, common_1.Get)('income'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], EconomyController.prototype, "getIncome", null);
__decorate([
    (0, common_1.Get)('expenses'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], EconomyController.prototype, "getExpenses", null);
__decorate([
    (0, common_1.Get)('recurring-costs'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], EconomyController.prototype, "getRecurringCosts", null);
__decorate([
    (0, common_1.Delete)('income/:incomeId'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Param)('incomeId')),
    __param(2, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], EconomyController.prototype, "deleteIncome", null);
__decorate([
    (0, common_1.Delete)('expenses/:expenseId'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Param)('expenseId')),
    __param(2, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], EconomyController.prototype, "deleteExpense", null);
__decorate([
    (0, common_1.Get)('overview'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], EconomyController.prototype, "getOverview", null);
__decorate([
    (0, common_1.Get)('generate-recurring'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Query)('days')),
    __param(2, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Object]),
    __metadata("design:returntype", Promise)
], EconomyController.prototype, "getGenerateRecurring", null);
__decorate([
    (0, common_1.Post)('generate-recurring'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], EconomyController.prototype, "postGenerateRecurring", null);
__decorate([
    (0, common_1.Get)('payout-lines'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __param(2, (0, common_1.Query)('status')),
    __param(3, (0, common_1.Query)('freelancer_user_id')),
    __param(4, (0, common_1.Query)('limit')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, String, String, String]),
    __metadata("design:returntype", Promise)
], EconomyController.prototype, "getPayoutLines", null);
__decorate([
    (0, common_1.Post)('payout-lines/approve'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], EconomyController.prototype, "approvePayoutLines", null);
__decorate([
    (0, common_1.Post)('payout-lines/deny'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], EconomyController.prototype, "denyPayoutLines", null);
__decorate([
    (0, common_1.Post)('payout-lines/payout'),
    __param(0, (0, common_1.Param)('projectId')),
    __param(1, (0, common_1.Request)()),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], EconomyController.prototype, "executePayoutLines", null);
exports.EconomyController = EconomyController = __decorate([
    (0, common_1.Controller)('api/projects/:projectId/economy'),
    (0, common_1.UseGuards)(supabase_auth_guard_1.SupabaseAuthGuard),
    __metadata("design:paramtypes", [economy_service_1.EconomyService])
], EconomyController);
//# sourceMappingURL=economy.controller.js.map