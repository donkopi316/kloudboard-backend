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
exports.BetaService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../supabase/supabase.service");
let BetaService = class BetaService {
    constructor(supabaseService) {
        this.supabaseService = supabaseService;
    }
    async signup(betaSignupDto) {
        try {
            const supabase = this.supabaseService.getServiceClient();
            const { error } = await supabase.from('beta_signups').insert({
                email: betaSignupDto.email,
                website: betaSignupDto.website,
                team_size: betaSignupDto.teamSize,
                reason: betaSignupDto.reason,
                creator_type: betaSignupDto.creatorType,
                notified: false,
                added_to_resend_general: false,
                created_at: new Date().toISOString(),
            });
            if (error) {
                console.error('Supabase insert error:', error);
                throw new common_1.InternalServerErrorException('Failed to save signup');
            }
            return {
                success: true,
                message: 'Thank you for signing up! Check your email for confirmation.',
            };
        }
        catch (error) {
            if (error instanceof common_1.BadRequestException ||
                error instanceof common_1.InternalServerErrorException) {
                throw error;
            }
            throw new common_1.InternalServerErrorException('Internal server error');
        }
    }
    async checkBetaStatus(email) {
        try {
            const supabase = this.supabaseService.getServiceClient();
            const { data, error } = await supabase
                .from('beta_signups')
                .select('notified')
                .eq('email', email)
                .maybeSingle();
            if (error) {
                console.error('Error checking beta status:', error);
                throw new common_1.InternalServerErrorException('Failed to check beta status');
            }
            if (!data) {
                return { status: 'not_listed' };
            }
            if (data.notified === true) {
                return { status: 'allowed' };
            }
            return { status: 'pending_approval' };
        }
        catch (error) {
            if (error instanceof common_1.InternalServerErrorException) {
                throw error;
            }
            throw new common_1.InternalServerErrorException('Failed to check beta status');
        }
    }
};
exports.BetaService = BetaService;
exports.BetaService = BetaService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService])
], BetaService);
//# sourceMappingURL=beta.service.js.map