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
Object.defineProperty(exports, "__esModule", { value: true });
exports.SupabaseAuthGuard = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../../supabase/supabase.service");
let SupabaseAuthGuard = class SupabaseAuthGuard {
    constructor(supabaseService) {
        this.supabaseService = supabaseService;
    }
    async canActivate(context) {
        const request = context.switchToHttp().getRequest();
        const authHeader = request.headers?.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            throw new common_1.UnauthorizedException('No authorization token provided');
        }
        const token = authHeader.replace('Bearer ', '').trim();
        if (!token) {
            throw new common_1.UnauthorizedException('Invalid authorization token');
        }
        const maxRetries = 2;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                const supabase = await this.supabaseService.getAuthenticatedClient(token);
                const getUserPromise = supabase.auth.getUser(token);
                const timeoutPromise = new Promise((_, reject) => {
                    setTimeout(() => reject(new Error('Authentication timeout')), 45000);
                });
                const result = await Promise.race([
                    getUserPromise,
                    timeoutPromise,
                ]);
                const { data: { user }, error } = result;
                if (error || !user) {
                    throw new common_1.UnauthorizedException('Invalid or expired token');
                }
                request.user = {
                    ...user,
                    userId: user.id,
                    email: user.email,
                };
                return true;
            }
            catch (error) {
                if (error instanceof common_1.UnauthorizedException) {
                    throw error;
                }
                const isNetworkError = error?.message?.includes('timeout') ||
                    error?.message?.includes('fetch failed') ||
                    error?.message?.includes('Authentication timeout') ||
                    error?.message?.includes('getaddrinfo') ||
                    error?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                    error?.code === 'TIMEOUT' ||
                    error?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                    error?.cause?.code === 'EAI_AGAIN' ||
                    error?.cause?.code === 'ENOTFOUND' ||
                    error?.cause?.syscall === 'getaddrinfo';
                if (attempt < maxRetries && isNetworkError) {
                    await new Promise(resolve => setTimeout(resolve, 2000 * Math.pow(2, attempt)));
                    continue;
                }
                if (!isNetworkError && process.env.NODE_ENV === 'development') {
                    console.warn(`[SupabaseAuthGuard] Non-network auth error (attempt ${attempt + 1}/${maxRetries + 1}):`, error?.message || error);
                }
                throw new common_1.UnauthorizedException('Authentication failed: Unable to verify token');
            }
        }
        throw new common_1.UnauthorizedException('Authentication failed');
    }
};
exports.SupabaseAuthGuard = SupabaseAuthGuard;
exports.SupabaseAuthGuard = SupabaseAuthGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService])
], SupabaseAuthGuard);
//# sourceMappingURL=supabase-auth.guard.js.map