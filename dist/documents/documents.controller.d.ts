import { DocumentsService } from './documents.service';
import { CreateCommentDto } from './dto/create-comment.dto';
import { CreateCommentReplyDto } from './dto/create-comment-reply.dto';
export declare class DocumentsController {
    private documentsService;
    constructor(documentsService: DocumentsService);
    getComments(documentId: string, markId?: string): Promise<{
        comment: any;
        comments?: undefined;
    } | {
        comments: any[];
        comment?: undefined;
    }>;
    createComment(req: any, documentId: string, createCommentDto: CreateCommentDto): Promise<{
        success: boolean;
        data: any;
    }>;
    createCommentReply(req: any, documentId: string, commentId: string, createReplyDto: CreateCommentReplyDto): Promise<{
        success: boolean;
        data: any;
    }>;
    uploadImage(req: any, file: any, documentId: string): Promise<{
        success: boolean;
        url: string;
        key: string;
    }>;
}
//# sourceMappingURL=documents.controller.d.ts.map