import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { ChatAccessService } from './chat-access.service';
import { MarkInboxReadDto } from './dto/mark-inbox-read.dto';
import { MarkInboxReadBulkDto } from './dto/mark-inbox-read-bulk.dto';

@Injectable()
export class ChatInboxService {
  constructor(
    private supabaseService: SupabaseService,
    private chatAccessService: ChatAccessService,
  ) {}

  async getInbox(userId: string) {
    const supabase = this.supabaseService.getClient();

    const { data: inboxItems, error } = await supabase
      .from('chat_inbox')
      .select(
        `
        *,
        message:channel_messages(*),
        channel:chat_channels(id, name),
        project:projects(id, name)
      `,
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to fetch chat inbox: ${error.message}`);
    }

    return { items: inboxItems || [] };
  }

  async markAsRead(userId: string, markAsReadDto: MarkInboxReadDto) {
    const supabase = this.supabaseService.getClient();

    const { data: inboxItem, error: fetchError } = await supabase
      .from('chat_inbox')
      .select('user_id')
      .eq('id', markAsReadDto.inboxId)
      .single();

    if (fetchError || !inboxItem) {
      throw new NotFoundException('Inbox item not found');
    }

    if (inboxItem.user_id !== userId) {
      throw new ForbiddenException(
        'You do not have access to this inbox item',
      );
    }

    const { data, error } = await supabase
      .from('chat_inbox')
      .update({ read: true, updated_at: new Date().toISOString() })
      .eq('id', markAsReadDto.inboxId)
      .select();

    if (error) {
      throw new Error(`Failed to update inbox: ${error.message}`);
    }

    return { success: true, data: data?.[0] };
  }

  async getInboxForProject(
    projectId: string,
    userId: string,
    status?: 'read' | 'unread',
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    let query = supabase
      .from('chat_inbox')
      .select(`
        *,
        message:channel_messages(*),
        channel:chat_channels(id, name, type),
        project:projects(id, name)
      `)
      .eq('user_id', userId)
      .eq('project_id', projectId);

    if (status === 'unread') {
      query = query.eq('read', false);
    } else if (status === 'read') {
      query = query.eq('read', true);
    }

    const { data: inboxItems, error } = await query.order('created_at', {
      ascending: false,
    });

    if (error) {
      throw new Error(`Failed to fetch inbox: ${error.message}`);
    }

    return { items: inboxItems || [] };
  }

  async markInboxReadBulk(
    projectId: string,
    userId: string,
    markInboxReadBulkDto: MarkInboxReadBulkDto,
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    const { data, error } = await supabase
      .from('chat_inbox')
      .update({ read: true, updated_at: new Date().toISOString() })
      .in('id', markInboxReadBulkDto.item_ids)
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .select();

    if (error) {
      throw new Error(`Failed to update inbox items: ${error.message}`);
    }

    return { success: true, updated: data?.length || 0 };
  }
}
