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
exports.DocumentsService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../supabase/supabase.service");
const b2_service_1 = require("../storage/b2.service");
const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
];
let DocumentsService = class DocumentsService {
    constructor(supabaseService, b2Service) {
        this.supabaseService = supabaseService;
        this.b2Service = b2Service;
    }
    async getComments(documentId, markId) {
        const supabase = this.supabaseService.getClient();
        const { data: document, error: docError } = await supabase
            .from('drive_files')
            .select('id, project_id')
            .eq('id', documentId)
            .single();
        if (docError || !document) {
            throw new common_1.NotFoundException('Document not found');
        }
        if (markId) {
            const { data: comment, error } = await supabase
                .from('document_comments')
                .select(`
          *,
          replies:document_comment_replies(
            id,
            user_id,
            content,
            is_edited,
            edited_at,
            created_at
          )
        `)
                .eq('document_id', documentId)
                .eq('mark_id', markId)
                .maybeSingle();
            if (error) {
                throw new Error(`Failed to fetch comment: ${error.message}`);
            }
            if (!comment) {
                throw new common_1.NotFoundException('Comment not found');
            }
            return { comment };
        }
        else {
            const { data: comments, error } = await supabase
                .from('document_comments')
                .select(`
          *,
          replies:document_comment_replies(
            id,
            user_id,
            content,
            is_edited,
            edited_at,
            created_at
          )
        `)
                .eq('document_id', documentId)
                .order('created_at', { ascending: false });
            if (error) {
                throw new Error(`Failed to fetch comments: ${error.message}`);
            }
            return { comments: comments || [] };
        }
    }
    async createComment(userId, documentId, createCommentDto) {
        const supabase = this.supabaseService.getClient();
        const { data: document, error: docError } = await supabase
            .from('drive_files')
            .select('id, project_id')
            .eq('id', documentId)
            .single();
        if (docError || !document) {
            throw new common_1.NotFoundException('Document not found');
        }
        const { data, error } = await supabase
            .from('document_comments')
            .insert({
            document_id: documentId,
            user_id: userId,
            mark_id: createCommentDto.markId,
            content: createCommentDto.content,
            created_at: new Date().toISOString(),
        })
            .select();
        if (error) {
            throw new Error(`Failed to create comment: ${error.message}`);
        }
        return { success: true, data: data?.[0] };
    }
    async createCommentReply(userId, documentId, commentId, createReplyDto) {
        const supabase = this.supabaseService.getClient();
        const { data: comment, error: commentError } = await supabase
            .from('document_comments')
            .select('id, document_id')
            .eq('id', commentId)
            .single();
        if (commentError || !comment) {
            throw new common_1.NotFoundException('Comment not found');
        }
        if (comment.document_id !== documentId) {
            throw new common_1.BadRequestException('Comment does not belong to this document');
        }
        const { data, error } = await supabase
            .from('document_comment_replies')
            .insert({
            comment_id: commentId,
            user_id: userId,
            content: createReplyDto.content,
            created_at: new Date().toISOString(),
        })
            .select();
        if (error) {
            throw new Error(`Failed to create reply: ${error.message}`);
        }
        return { success: true, data: data?.[0] };
    }
    async uploadImage(userId, file, documentId) {
        if (!file) {
            throw new common_1.BadRequestException('No file provided');
        }
        if (!ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
            throw new common_1.BadRequestException('Invalid file type. Only JPEG, PNG, WebP, and GIF are allowed.');
        }
        if (file.size > MAX_IMAGE_SIZE) {
            throw new common_1.BadRequestException('File too large. Maximum size is 10MB.');
        }
        const fileName = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}.${file.originalname.split('.').pop()}`;
        const storagePath = `documents/${documentId}/${fileName}`;
        const result = await this.b2Service.uploadFile(b2_service_1.B2_BUCKETS.DOCUMENT_IMAGES, storagePath, file.buffer, file.mimetype);
        return {
            success: true,
            url: result.url,
            key: result.key,
        };
    }
};
exports.DocumentsService = DocumentsService;
exports.DocumentsService = DocumentsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService,
        b2_service_1.B2Service])
], DocumentsService);
//# sourceMappingURL=documents.service.js.map