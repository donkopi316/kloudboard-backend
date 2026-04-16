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

  private async enrichCommentsWithUsers<T extends { user_id?: string; replies?: Array<{ user_id?: string }> }>(
    serviceClient: ReturnType<SupabaseService['getServiceClient']>,
    items: T[],
  ): Promise<T[]> {
    const userIds = new Set<string>();
    for (const c of items) {
      if (c.user_id) userIds.add(c.user_id);
      for (const r of c.replies || []) {
        if (r.user_id) userIds.add(r.user_id);
      }
    }
    if (userIds.size === 0) return items;
    const { data: users } = await serviceClient
      .from('users')
      .select('id, full_name, avatar_url')
      .in('id', Array.from(userIds));
    const userMap = new Map<string, { user_id: string; full_name?: string; avatar_url?: string }>();
    for (const u of users || []) {
      userMap.set(u.id, { user_id: u.id, full_name: u.full_name ?? undefined, avatar_url: u.avatar_url ?? undefined });
    }
    return items.map((c) => {
      const user = c.user_id ? userMap.get(c.user_id) : undefined;
      const commentWithUser = { ...c, user: user ?? { user_id: c.user_id ?? '', full_name: undefined, avatar_url: undefined } };
      const replies = (c.replies || []).map((r) => {
        const replyUser = r.user_id ? userMap.get(r.user_id) : undefined;
        return { ...r, user: replyUser ?? { user_id: r.user_id ?? '', full_name: undefined, avatar_url: undefined } };
      });
      return { ...commentWithUser, replies };
    }) as T[];
  }

  async getComments(documentId: string, markId?: string) {
    const serviceClient = this.supabaseService.getServiceClient();
    const supabase = this.supabaseService.getClient();

    const { data: document, error: docError } = await serviceClient
      .from('drive_files')
      .select('id, project_id')
      .eq('id', documentId)
      .single();

    if (docError || !document) {
      throw new NotFoundException('Document not found');
    }

    if (markId) {
      const { data: comment, error } = await serviceClient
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

      const [enrichedComment] = await this.enrichCommentsWithUsers(serviceClient, [comment]);
      return { comment: enrichedComment };
    } else {
      const { data: comments, error } = await serviceClient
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

      const enriched = await this.enrichCommentsWithUsers(serviceClient, comments || []);
      return { comments: enriched };
    }
  }


  async createComment(
    userId: string,
    documentId: string,
    createCommentDto: CreateCommentDto,
  ) {
    const serviceClient = this.supabaseService.getServiceClient();

    const { data: document, error: docError } = await serviceClient
      .from('drive_files')
      .select('id, project_id')
      .eq('id', documentId)
      .single();

    if (docError || !document) {
      throw new NotFoundException('Document not found');
    }

    const { data, error } = await serviceClient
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

    const row = data?.[0];
    if (!row) return { success: true, data: undefined };
    const { data: userRow } = await serviceClient
      .from('users')
      .select('id, full_name, avatar_url')
      .eq('id', userId)
      .single();
    const user = userRow
      ? { user_id: userRow.id, full_name: userRow.full_name ?? undefined, avatar_url: userRow.avatar_url ?? undefined }
      : { user_id: userId, full_name: undefined as string | undefined, avatar_url: undefined as string | undefined };
    return { success: true, data: { ...row, user } };
  }


  async createCommentReply(
    userId: string,
    documentId: string,
    commentId: string,
    createReplyDto: CreateCommentReplyDto,
  ) {
    const serviceClient = this.supabaseService.getServiceClient();

    const { data: comment, error: commentError } = await serviceClient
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

    const { data, error } = await serviceClient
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

    const row = data?.[0];
    if (!row) return { success: true, data: undefined };
    const { data: userRow } = await serviceClient
      .from('users')
      .select('id, full_name, avatar_url')
      .eq('id', userId)
      .single();
    const user = userRow
      ? { user_id: userRow.id, full_name: userRow.full_name ?? undefined, avatar_url: userRow.avatar_url ?? undefined }
      : { user_id: userId, full_name: undefined as string | undefined, avatar_url: undefined as string | undefined };
    return { success: true, data: { ...row, user } };
  }

  async deleteComment(documentId: string, commentId: string) {
    const serviceClient = this.supabaseService.getServiceClient();
    const { data: comment, error: commentError } = await serviceClient
      .from('document_comments')
      .select('id, document_id')
      .eq('id', commentId)
      .eq('document_id', documentId)
      .single();

    if (commentError || !comment) {
      throw new NotFoundException('Comment not found');
    }

    const { error: repliesError } = await serviceClient
      .from('document_comment_replies')
      .delete()
      .eq('comment_id', commentId);
    if (repliesError) {
      throw new Error(`Failed to delete comment replies: ${repliesError.message}`);
    }
    const { error: deleteError } = await serviceClient
      .from('document_comments')
      .delete()
      .eq('id', commentId)
      .eq('document_id', documentId);

    if (deleteError) {
      throw new Error(`Failed to delete comment: ${deleteError.message}`);
    }
    return { success: true };
  }

  async updateComment(
    documentId: string,
    commentId: string,
    updates: { content: string },
  ) {
    const serviceClient = this.supabaseService.getServiceClient();
    const { data, error } = await serviceClient
      .from('document_comments')
      .update({ content: updates.content })
      .eq('id', commentId)
      .eq('document_id', documentId)
      .select()
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        throw new NotFoundException('Comment not found');
      }
      throw new Error(`Failed to update comment: ${error.message}`);
    }
    return { success: true, data };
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

    // Return a signed URL so the browser can load the image without sending auth headers
    const signedUrl = await this.b2Service.getSignedDownloadUrl(
      B2_BUCKETS.DOCUMENT_IMAGES,
      result.key,
      604800, // 7 days
    );

    return {
      success: true,
      url: signedUrl,
      key: result.key,
    };
  }

  /** Stream a document image from B2 (used when signed URL has expired or for legacy content). */
  async getImage(documentId: string, key: string, userId: string): Promise<{ buffer: Buffer; contentType: string }> {
    if (!key.startsWith(`documents/${documentId}/`)) {
      throw new BadRequestException('Invalid image key for document');
    }

    const serviceClient = this.supabaseService.getServiceClient();
    const { data: document, error: docError } = await serviceClient
      .from('drive_files')
      .select('id')
      .eq('id', documentId)
      .single();

    if (docError || !document) {
      throw new NotFoundException('Document not found');
    }

    const { buffer, contentType } = await this.b2Service.getObjectBuffer(
      B2_BUCKETS.DOCUMENT_IMAGES,
      key,
    );

    return {
      buffer,
      contentType: contentType || 'image/png',
    };
  }
}
