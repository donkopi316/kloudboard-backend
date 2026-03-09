import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { ChatAccessService } from './chat-access.service';
import { MarkInboxReadDto } from './dto/mark-inbox-read.dto';
import { MarkInboxReadBulkDto } from './dto/mark-inbox-read-bulk.dto';
import { MarkInboxChannelReadDto } from './dto/mark-inbox-channel-read.dto';

@Injectable()
export class ChatInboxService {
  constructor(
    private supabaseService: SupabaseService,
    private chatAccessService: ChatAccessService,
  ) { }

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
      .update({ read: true })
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
    minimal = false,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    try {
      await this.chatAccessService.verifyProjectAccess(projectId, userId);
    } catch (e) {
      throw e;
    }

    try {
      if (minimal) {
        let minimalQuery = supabase
          .from('chat_inbox')
          .select('channel_id, type')
          .eq('user_id', userId)
          .eq('project_id', projectId);
        if (status === 'unread') minimalQuery = minimalQuery.eq('read', false);
        else if (status === 'read') minimalQuery = minimalQuery.eq('read', true);
        const { data, error } = await minimalQuery.order('created_at', { ascending: false });

        if (!error && data && data.length > 0) {
          return { items: data as { channel_id: string; type: string }[] };
        }
        if (error) {
          console.warn('[ChatInbox] getInboxForProject (minimal) query failed:', error.message);
        }
        if (status === 'unread') {
          const fallback = await this.getUnreadFromMessages(supabase, projectId, userId);
          if (fallback.length > 0) {
            return { items: fallback };
          }
        }
        return { items: (data ?? []) as { channel_id: string; type: string }[] };
      }

      // Try single query with JOINs for better performance
      let query = supabase
        .from('chat_inbox')
        .select(`
          id, message_id, channel_id, type, read, created_at, user_id, project_id,
          channel:chat_channels(id, name, type),
          message:channel_messages(id, content, user_id, created_at)
        `)
        .eq('user_id', userId)
        .eq('project_id', projectId)
        .order('created_at', { ascending: false })
        .limit(100);

      if (status === 'unread') {
        query = query.eq('read', false);
      } else if (status === 'read') {
        query = query.eq('read', true);
      }

      const { data: rows, error } = await query;

      // If nested query fails, fall back to separate queries
      if (error) {
        console.warn('[ChatInbox] getInboxForProject nested query failed, using fallback:', error.message);
        return this.getInboxForProjectFallback(supabase, projectId, userId, status);
      }

      if (!rows?.length) {
        return { items: [] };
      }

      // Normalize nested results (Supabase returns nested objects or arrays)
      const items = rows.map((r: any) => ({
        ...r,
        channel: Array.isArray(r.channel) ? r.channel[0] : r.channel ?? { id: r.channel_id, name: 'Channel', type: 'channel' },
        message: Array.isArray(r.message) ? r.message[0] : r.message ?? {
          id: r.message_id,
          content: '',
          user_id: '',
          created_at: r.created_at,
        },
      }));

      return { items };
    } catch (e) {
      console.warn('[ChatInbox] getInboxForProject error:', e instanceof Error ? e.message : e);
      return { items: [] };
    }
  }

  private async getInboxForProjectFallback(
    supabase: ReturnType<typeof this.supabaseService.getServiceClient>,
    projectId: string,
    userId: string,
    status?: 'read' | 'unread',
  ) {
    let query = supabase
      .from('chat_inbox')
      .select('id, message_id, channel_id, type, read, created_at, user_id, project_id')
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (status === 'unread') {
      query = query.eq('read', false);
    } else if (status === 'read') {
      query = query.eq('read', true);
    }

    const { data: rows, error } = await query;

    if (error) {
      console.warn('[ChatInbox] getInboxForProject fallback query failed:', error.message);
      return { items: [] };
    }

    if (!rows?.length) {
      return { items: [] };
    }

    const channelIds = [...new Set(rows.map((r) => r.channel_id).filter(Boolean))];
    const messageIds = [...new Set(rows.map((r) => r.message_id).filter(Boolean))];

    const [channelRes, messageRes] = await Promise.all([
      channelIds.length
        ? supabase.from('chat_channels').select('id, name, type').in('id', channelIds)
        : { data: [] },
      messageIds.length
        ? supabase.from('channel_messages').select('id, content, user_id, created_at').in('id', messageIds)
        : { data: [] },
    ]);

    const channelMap = new Map((channelRes.data ?? []).map((c: { id: string; name: string; type?: string }) => [c.id, c]));
    const messageMap = new Map(
      (messageRes.data ?? []).map((m: { id: string; content: string | null; user_id: string; created_at: string }) => [m.id, m]),
    );

    const items = rows.map((r) => ({
      ...r,
      channel: channelMap.get(r.channel_id) ?? { id: r.channel_id, name: 'Channel', type: 'channel' },
      message: messageMap.get(r.message_id) ?? {
        id: r.message_id,
        content: '',
        user_id: '',
        created_at: r.created_at,
      },
    }));

    return { items };
  }

  private async getUnreadFromMessages(
    supabase: ReturnType<typeof this.supabaseService.getServiceClient>,
    projectId: string,
    userId: string,
  ): Promise<{ channel_id: string; type: string }[]> {
    const { data: channels, error: chError } = await supabase
      .from('chat_channels')
      .select('id')
      .eq('project_id', projectId);

    if (chError || !channels?.length) return [];

    const channelIds = channels.map((c) => c.id);
    const { data: members, error: memError } = await supabase
      .from('channel_members')
      .select('channel_id, last_read_at')
      .in('channel_id', channelIds)
      .eq('user_id', userId);

    if (memError || !members?.length) return [];

    const items: { channel_id: string; type: string }[] = [];
    for (const m of members) {
      const lastRead = m.last_read_at ? new Date(m.last_read_at).toISOString() : '1970-01-01T00:00:00Z';
      const { data: messages, error: msgError } = await supabase
        .from('channel_messages')
        .select('id')
        .eq('channel_id', m.channel_id)
        .eq('is_deleted', false)
        .is('parent_id', null)
        .neq('user_id', userId)
        .gt('created_at', lastRead);

      if (!msgError && messages?.length) {
        messages.forEach(() => items.push({ channel_id: m.channel_id, type: 'message' }));
      }
    }
    return items;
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
      .update({ read: true })
      .in('id', markInboxReadBulkDto.item_ids)
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .select();

    if (error) {
      // In some dev environments the chat_inbox table may not exist yet.
      // Instead of surfacing a 500 to the client, log and treat as a no-op.
      const msg = error.message || '';
      if (msg.includes('does not exist') || msg.includes('relation') || msg.includes('chat_inbox')) {
        console.warn(
          '[ChatInbox] markInboxReadBulk: chat_inbox table unavailable, treating as no-op:',
          msg,
        );
        return { success: true, updated: 0 };
      }
      throw new Error(`Failed to update inbox items: ${error.message}`);
    }

    return { success: true, updated: data?.length || 0 };
  }

  async markChannelAsRead(
    projectId: string,
    userId: string,
    dto: MarkInboxChannelReadDto,
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();
    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    const { data, error } = await supabase
      .from('chat_inbox')
      .update({ read: true })
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .eq('channel_id', dto.channel_id)
      .select();

    if (error) {
      throw new Error(`Failed to mark channel inbox as read: ${error.message}`);
    }
    return { success: true, updated: data?.length || 0 };
  }
}
