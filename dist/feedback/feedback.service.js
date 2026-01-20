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
exports.FeedbackService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../supabase/supabase.service");
let FeedbackService = class FeedbackService {
    constructor(supabaseService) {
        this.supabaseService = supabaseService;
    }
    async createFeedback(params) {
        const serviceClient = this.supabaseService.getServiceClient();
        const { data, error } = await serviceClient
            .from('feedback')
            .insert({
            user_id: params.userId,
            message: params.message,
            page_url: params.pageUrl || '',
            user_agent: params.userAgent || '',
        })
            .select()
            .single();
        if (error) {
            throw error;
        }
        return data;
    }
};
exports.FeedbackService = FeedbackService;
exports.FeedbackService = FeedbackService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService])
], FeedbackService);
//# sourceMappingURL=feedback.service.js.map