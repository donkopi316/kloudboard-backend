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
exports.UploadsService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../supabase/supabase.service");
const b2_service_1 = require("../storage/b2.service");
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
let UploadsService = class UploadsService {
    constructor(supabaseService, b2Service) {
        this.supabaseService = supabaseService;
        this.b2Service = b2Service;
    }
    async uploadAvatar(userId, file) {
        if (!file) {
            throw new common_1.BadRequestException('No file provided');
        }
        if (!ALLOWED_TYPES.includes(file.mimetype)) {
            throw new common_1.BadRequestException('Invalid file type. Only JPEG, PNG, WebP, and GIF are allowed.');
        }
        if (file.size > MAX_FILE_SIZE) {
            throw new common_1.BadRequestException('File too large. Maximum size is 5MB.');
        }
        const supabase = this.supabaseService.getClient();
        const { data: userData } = await supabase
            .from('users')
            .select('avatar_url')
            .eq('id', userId)
            .single();
        if (userData?.avatar_url?.includes('kloudboard-user-avatars')) {
            const storagePath = `${userId}/${userData.avatar_url.split('/').pop()}`;
            await this.b2Service
                .deleteFile(b2_service_1.B2_BUCKETS.USER_AVATARS, storagePath)
                .catch(() => { });
        }
        const fileExt = file.originalname.split('.').pop();
        const fileName = `${Date.now()}.${fileExt}`;
        const storagePath = `${userId}/${fileName}`;
        const result = await this.b2Service.uploadFile(b2_service_1.B2_BUCKETS.USER_AVATARS, storagePath, file.buffer, file.mimetype, { cacheControl: 'max-age=31536000' });
        const { data, error } = await supabase
            .from('users')
            .update({
            avatar_url: result.url,
            updated_at: new Date().toISOString(),
        })
            .eq('id', userId)
            .select();
        if (error) {
            throw new Error(`Failed to update user profile: ${error.message}`);
        }
        return {
            success: true,
            url: result.url,
            key: result.key,
        };
    }
};
exports.UploadsService = UploadsService;
exports.UploadsService = UploadsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService,
        b2_service_1.B2Service])
], UploadsService);
//# sourceMappingURL=uploads.service.js.map