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
exports.BetaController = void 0;
const common_1 = require("@nestjs/common");
const common_2 = require("@nestjs/common");
const beta_service_1 = require("./beta.service");
const beta_signup_dto_1 = require("./dto/beta-signup.dto");
const supabase_service_1 = require("../supabase/supabase.service");
let BetaController = class BetaController {
    constructor(betaService, supabaseService) {
        this.betaService = betaService;
        this.supabaseService = supabaseService;
    }
    async signup(betaSignupDto) {
        try {
            return await this.betaService.signup(betaSignupDto);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Failed to sign up';
            const status = error instanceof common_1.HttpException
                ? error.getStatus()
                : common_1.HttpStatus.INTERNAL_SERVER_ERROR;
            throw new common_1.HttpException(message, status);
        }
    }
    async checkStatus(emailParam, req) {
        let email = null;
        if (emailParam && typeof emailParam === 'string') {
            try {
                email = decodeURIComponent(emailParam.trim());
                if (email.includes('@') && email.length > 5) {
                    return await this.betaService.checkBetaStatus(email);
                }
            }
            catch { }
        }
        if (!email && req?.query?.email) {
            const q = Array.isArray(req.query.email)
                ? req.query.email[0]
                : req.query.email;
            if (q && typeof q === 'string') {
                try {
                    email = decodeURIComponent(String(q).trim());
                    if (email.includes('@') && email.length > 5) {
                        return await this.betaService.checkBetaStatus(email);
                    }
                }
                catch { }
            }
        }
        if (!email) {
            try {
                const rawUrl = req?.originalUrl || req?.url || '';
                if (rawUrl.includes('email=')) {
                    const match = rawUrl.match(/[?&]email=([^&]+)/);
                    if (match && match[1]) {
                        email = decodeURIComponent(match[1].trim());
                        if (email.includes('@') && email.length > 5) {
                            return await this.betaService.checkBetaStatus(email);
                        }
                    }
                }
            }
            catch { }
        }
        if (req.user?.email) {
            return await this.betaService.checkBetaStatus(req.user.email);
        }
        throw new common_1.HttpException('Email is required in query parameter', common_1.HttpStatus.BAD_REQUEST);
    }
};
exports.BetaController = BetaController;
__decorate([
    (0, common_1.Post)('signup'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [beta_signup_dto_1.BetaSignupDto]),
    __metadata("design:returntype", Promise)
], BetaController.prototype, "signup", null);
__decorate([
    (0, common_1.Get)('status'),
    (0, common_1.UsePipes)(new common_2.ValidationPipe({
        whitelist: false,
        forbidNonWhitelisted: false,
        transform: false,
    })),
    __param(0, (0, common_1.Query)('email')),
    __param(1, (0, common_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], BetaController.prototype, "checkStatus", null);
exports.BetaController = BetaController = __decorate([
    (0, common_1.Controller)('api/beta'),
    __metadata("design:paramtypes", [beta_service_1.BetaService,
        supabase_service_1.SupabaseService])
], BetaController);
//# sourceMappingURL=beta.controller.js.map