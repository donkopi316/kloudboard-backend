import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { B2Service, B2_BUCKETS } from '../storage/b2.service';
import { CreateCommentDto } from './dto/create-comment.dto';
import { CreateCommentReplyDto } from './dto/create-comment-reply.dto';

const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
];

@Injectable()
export class DocumentsService {
  constructor(
    private supabaseService: SupabaseService,
    private b2Service: B2Service,
  ) { }


  async getComments(documentId: string, markId?: string) {
    const supabase = this.supabaseService.getClient();

    const { data: document, error: docError } = await supabase
      .from('drive_files')
      .select('id, project_id')
      .eq('id', documentId)
      .single();

    if (docError || !document) {
      throw new NotFoundException('Document not found');
    }

    if (markId) {
      const { data: comment, error } = await supabase
        .from('document_comments')
        .select(
          `
          *,
          replies:document_comment_replies(
            id,
            user_id,
            content,
            is_edited,
            edited_at,
            created_at
          )
        `,
        )
        .eq('document_id', documentId)
        .eq('mark_id', markId)
        .maybeSingle();

      if (error) {
        throw new Error(`Failed to fetch comment: ${error.message}`);
      }

      if (!comment) {
        throw new NotFoundException('Comment not found');
      }

      return { comment };
    } else {
      const { data: comments, error } = await supabase
        .from('document_comments')
        .select(
          `
          *,
          replies:document_comment_replies(
            id,
            user_id,
            content,
            is_edited,
            edited_at,
            created_at
          )
        `,
        )
        .eq('document_id', documentId)
        .order('created_at', { ascending: false });

      if (error) {
        throw new Error(`Failed to fetch comments: ${error.message}`);
      }

      return { comments: comments || [] };
    }
  }


  async createComment(
    userId: string,
    documentId: string,
    createCommentDto: CreateCommentDto,
  ) {
    const supabase = this.supabaseService.getClient();

    const { data: document, error: docError } = await supabase
      .from('drive_files')
      .select('id, project_id')
      .eq('id', documentId)
      .single();

    if (docError || !document) {
      throw new NotFoundException('Document not found');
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


  async createCommentReply(
    userId: string,
    documentId: string,
    commentId: string,
    createReplyDto: CreateCommentReplyDto,
  ) {
    const supabase = this.supabaseService.getClient();

    const { data: comment, error: commentError } = await supabase
      .from('document_comments')
      .select('id, document_id')
      .eq('id', commentId)
      .single();

    if (commentError || !comment) {
      throw new NotFoundException('Comment not found');
    }

    if (comment.document_id !== documentId) {
      throw new BadRequestException(
        'Comment does not belong to this document',
      );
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


  async uploadImage(userId: string, file: any, documentId: string) {
    if (!file) {
      throw new BadRequestException('No file provided');
    }

    if (!ALLOWED_IMAGE_TYPES.includes(file.mimetype)) {
      throw new BadRequestException(
        'Invalid file type. Only JPEG, PNG, WebP, and GIF are allowed.',
      );
    }

    if (file.size > MAX_IMAGE_SIZE) {
      throw new BadRequestException('File too large. Maximum size is 10MB.');
    }

    const fileName = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}.${file.originalname.split('.').pop()}`;
    const storagePath = `documents/${documentId}/${fileName}`;

    const result = await this.b2Service.uploadFile(
      B2_BUCKETS.DOCUMENT_IMAGES,
      storagePath,
      file.buffer,
      file.mimetype,
    );

    return {
      success: true,
      url: result.url,
      key: result.key,
    };
  }
}
