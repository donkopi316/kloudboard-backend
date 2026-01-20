import { SupabaseService } from '../supabase/supabase.service';
import { B2Service } from '../storage/b2.service';
import { CreateCommentDto } from './dto/create-comment.dto';
import { CreateCommentReplyDto } from './dto/create-comment-reply.dto';
export declare class DocumentsService {
    private supabaseService;
    private b2Service;
    constructor(supabaseService: SupabaseService, b2Service: B2Service);
    getComments(documentId: string, markId?: string): Promise<{
        comment: any;
        comments?: undefined;
    } | {
        comments: any[];
        comment?: undefined;
    }>;
    createComment(userId: string, documentId: string, createCommentDto: CreateCommentDto): Promise<{
        success: boolean;
        data: any;
    }>;
    createCommentReply(userId: string, documentId: string, commentId: string, createReplyDto: CreateCommentReplyDto): Promise<{
        success: boolean;
        data: any;
    }>;
    uploadImage(userId: string, file: any, documentId: string): Promise<{
        success: boolean;
        url: string;
        key: string;
    }>;
}
//# sourceMappingURL=documents.service.d.ts.map