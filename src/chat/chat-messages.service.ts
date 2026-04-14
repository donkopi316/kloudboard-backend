import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { ChatAccessService } from './chat-access.service';
import {
  getOrCreateBroadcastChannel,
  removeBroadcastChannelFromCache,
} from './chat-broadcast.helper';
import { CreateMessageDto } from './dto/create-message.dto';
import { UpdateMessageDto } from './dto/update-message.dto';

@Injectable()
export class ChatMessagesService {
  constructor(
    private supabaseService: SupabaseService,
    private chatAccessService: ChatAccessService,
  ) { }

  async createMessage(userId: string, createMessageDto: CreateMessageDto) {
    const supabase = this.supabaseService.getClient();

    const { data: channel, error: channelError } = await supabase
      .from('chat_channels')
      .select('id, project_id')
      .eq('id', createMessageDto.channelId)
      .single();

    if (channelError || !channel) {
      throw new NotFoundException('Channel not found');
    }

    const { data, error } = await supabase
      .from('channel_messages')
      .insert({
        channel_id: createMessageDto.channelId,
        user_id: userId,
        content: createMessageDto.content,
        attachments: createMessageDto.attachments,
        parent_id: createMessageDto.parent_id || null,
        created_at: new Date().toISOString(),
      })
      .select();

    if (error) {
      throw new Error(`Failed to create message: ${error.message}`);
    }

    return { success: true, data: data?.[0] };
  }

  async createMessageForProject(
    projectId: string,
    userId: string,
    createMessageDto: CreateMessageDto,
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    const [channelResult, , memberResult, recipientsResult] = await Promise.all([
      supabase
        .from('chat_channels')
        .select('id, project_id, type')
        .eq('id', createMessageDto.channelId)
        .eq('project_id', projectId)
        .maybeSingle(),
      this.chatAccessService.verifyProjectAccess(projectId, userId),
      supabase
        .from('channel_members')
        .select('id')
        .eq('channel_id', createMessageDto.channelId)
        .eq('user_id', userId)
        .maybeSingle(),
      supabase
        .from('channel_members')
        .select('user_id')
        .eq('channel_id', createMessageDto.channelId)
        .neq('user_id', userId),
    ]);

    const { data: channel, error: channelError } = channelResult;
    if (channelError || !channel) {
      throw new NotFoundException('Channel not found in this project');
    }

    const { data: member } = memberResult;
    if (!member) {
      throw new ForbiddenException('You are not a member of this channel');
    }

    const { data, error } = await supabase
      .from('channel_messages')
      .insert({
        channel_id: createMessageDto.channelId,
        user_id: userId,
        content: createMessageDto.content,
        attachments: createMessageDto.attachments,
        parent_id: createMessageDto.parent_id || null,
        created_at: new Date().toISOString(),
        client_id: createMessageDto.client_id || null,
        type: createMessageDto.type || 'text',
        voice_metadata: createMessageDto.voice_metadata || null,
      })
      .select();

    if (error) {
      throw new Error(`Failed to create message: ${error.message}`);
    }

    const messageData = data[0];
    const channelId = createMessageDto.channelId;

    // Broadcast message immediately so receivers see it without delay
    try {
      const broadcastChannel = await getOrCreateBroadcastChannel(
        supabase,
        channelId,
      );
      await broadcastChannel.send({
        type: 'broadcast',
        event: 'message',
        payload: {
          message_id: messageData.id,
          channel_id: channelId,
          user_id: userId,
          content: messageData.content,
          created_at: messageData.created_at,
          parent_id: messageData.parent_id,
          is_deleted: messageData.is_deleted,
          is_edited: messageData.is_edited,
          attachments: Array.isArray(messageData.attachments)
            ? messageData.attachments
            : undefined,
          type: messageData.type || 'text',
          voice_metadata: messageData.voice_metadata || undefined,
        },
      });
    } catch {
      removeBroadcastChannelFromCache(channelId);
    }

    // If this is a thread reply, broadcast thread update immediately (receiver resolves replier name from teamMembers)
    if (messageData.parent_id) {
      try {
        const broadcastChannel = await getOrCreateBroadcastChannel(
          supabase,
          channelId,
        );
        await broadcastChannel.send({
          type: 'broadcast',
          event: 'thread_reply_added',
          payload: {
            parent_message_id: messageData.parent_id,
            channel_id: channelId,
            reply_id: messageData.id,
            user_id: userId,
            created_at: messageData.created_at,
          },
        });
      } catch {
        removeBroadcastChannelFromCache(channelId);
      }
    }

    // Insert chat_inbox rows for recipients so unread counts and badges work when they're on another channel
    const recipients = (recipientsResult?.data ?? []) as { user_id: string }[];
    if (recipients.length > 0) {
      const channelType = (channel as { type?: string }).type;
      const inboxType =
        channelType === 'dm'
          ? 'dm'
          : messageData.parent_id
            ? 'thread_reply'
            : 'message';
      const now = new Date().toISOString();
      const rows = recipients.map((r) => ({
        user_id: r.user_id,
        channel_id: channelId,
        message_id: messageData.id,
        project_id: projectId,
        type: inboxType,
        read: false,
        created_at: now,
        updated_at: now,
      }));
      try {
        const { error: inboxErr } = await supabase.from('chat_inbox').insert(rows);
        if (inboxErr) {
          console.error('[Chat] chat_inbox insert failed:', inboxErr);
        } else {
          console.log('[Chat] chat_inbox: inserted', rows.length, 'unread row(s) for message', messageData.id);
        }
      } catch (e) {
        console.error('[Chat] chat_inbox insert error:', e);
      }
    }

    return { success: true, data: messageData };
  }

  private static readonly DEFAULT_MESSAGE_LIMIT = 50;
  private static readonly MAX_MESSAGE_LIMIT = 100;
  private static readonly MESSAGE_LIST_COLUMNS =
    'id, channel_id, user_id, content, parent_id, is_edited, is_deleted, created_at, updated_at, attachments, sort_index, client_id, type, voice_metadata' as const;

  async getMessagesForChannel(
    projectId: string,
    channelId: string,
    userId: string,
    _accessToken?: string,
    options?: {
      limit?: number;
      before_id?: string;
      /** When set, returns a chronological window around this root message; ignores before_id. */
      anchor_message_id?: string;
    },
  ) {
    const supabase = this.supabaseService.getServiceClient();

    const [channelResult, , memberResult] = await Promise.all([
      supabase
        .from('chat_channels')
        .select('id, project_id, created_by')
        .eq('id', channelId)
        .eq('project_id', projectId)
        .maybeSingle(),
      this.chatAccessService.verifyProjectAccess(projectId, userId),
      supabase
        .from('channel_members')
        .select('id, user_id, channel_id')
        .eq('channel_id', channelId)
        .eq('user_id', userId)
        .maybeSingle(),
    ]);

    const { data: channel, error: channelError } = channelResult;
    if (channelError || !channel) {
      throw new NotFoundException('Channel not found in this project');
    }

    const { data: member, error: memberCheckError } = memberResult;
    if (memberCheckError) {
      throw new Error(
        `Failed to verify channel membership: ${memberCheckError.message}`,
      );
    }

    if (!member) {
      if (channel.created_by === userId) {
        const { error: addMemberError } = await supabase
          .from('channel_members')
          .insert({
            channel_id: channelId,
            user_id: userId,
            joined_at: new Date().toISOString(),
          });

        if (addMemberError) {
          throw new ForbiddenException(
            'You are not a member of this channel',
          );
        }
      } else {
        throw new ForbiddenException(
          'You are not a member of this channel',
        );
      }
    }

    const limit = Math.min(
      Math.max(1, options?.limit ?? ChatMessagesService.DEFAULT_MESSAGE_LIMIT),
      ChatMessagesService.MAX_MESSAGE_LIMIT,
    );

    // Jump-to-message / search: window around a root message (mutually exclusive with before_id).
    if (options?.anchor_message_id) {
      const anchorId = options.anchor_message_id;
      const { data: anchorRow, error: anchorErr } = await supabase
        .from('channel_messages')
        .select('sort_index')
        .eq('id', anchorId)
        .eq('channel_id', channelId)
        .eq('is_deleted', false)
        .is('parent_id', null)
        .maybeSingle();

      if (anchorErr || !anchorRow || anchorRow.sort_index == null) {
        return { messages: [], hasMore: false };
      }

      const anchorSort = anchorRow.sort_index as number;
      const leftCount = Math.ceil(limit / 2);
      const rightCount = limit - leftCount;

      const { data: leftRaw, error: leftErr } = await supabase
        .from('channel_messages')
        .select(ChatMessagesService.MESSAGE_LIST_COLUMNS)
        .eq('channel_id', channelId)
        .eq('is_deleted', false)
        .is('parent_id', null)
        .lte('sort_index', anchorSort)
        .order('sort_index', { ascending: false })
        .limit(leftCount);

      const { data: rightRaw, error: rightErr } = await supabase
        .from('channel_messages')
        .select(ChatMessagesService.MESSAGE_LIST_COLUMNS)
        .eq('channel_id', channelId)
        .eq('is_deleted', false)
        .is('parent_id', null)
        .gt('sort_index', anchorSort)
        .order('sort_index', { ascending: true })
        .limit(rightCount);

      if (leftErr || rightErr) {
        throw new Error(
          `Failed to fetch messages: ${leftErr?.message || rightErr?.message}`,
        );
      }

      const leftChrono = [...(leftRaw ?? [])].reverse();
      const rightChrono = rightRaw ?? [];
      const messages = [...leftChrono, ...rightChrono];

      const hasMore =
        (leftRaw?.length ?? 0) >= leftCount ||
        (rightRaw?.length ?? 0) >= rightCount;

      this.markChannelMessagesRead(supabase, channelId, userId).catch(() => {});
      return { messages, hasMore };
    }

    const fetchLimit = limit + 1;

    let query = supabase
      .from('channel_messages')
      .select(ChatMessagesService.MESSAGE_LIST_COLUMNS)
      .eq('channel_id', channelId)
      .eq('is_deleted', false)
      .is('parent_id', null)
      .order('sort_index', { ascending: false })
      .limit(fetchLimit);

    if (options?.before_id) {
      const { data: cursorMsg, error: cursorError } = await supabase
        .from('channel_messages')
        .select('sort_index')
        .eq('id', options.before_id)
        .eq('channel_id', channelId)
        .maybeSingle();

      if (cursorError || !cursorMsg || cursorMsg.sort_index == null) {
        return { messages: [], hasMore: false };
      }
      query = query.lt('sort_index', cursorMsg.sort_index);
    }

    const { data: rawMessages, error } = await query;

    if (error) {
      throw new Error(`Failed to fetch messages: ${error.message}`);
    }

    const hasMore = (rawMessages?.length ?? 0) > limit;
    const messages = (rawMessages ?? []).slice(0, limit).reverse();

    this.markChannelMessagesRead(supabase, channelId, userId).catch(() => {});

    return { messages, hasMore };
  }

  private async markChannelMessagesRead(
    supabase: ReturnType<SupabaseService['getServiceClient']>,
    channelId: string,
    userId: string,
  ) {
    try {
      await supabase
        .from('channel_members')
        .update({ last_read_at: new Date().toISOString() })
        .eq('channel_id', channelId)
        .eq('user_id', userId);
    } catch {
      /* channel_members may be missing */
    }
    try {
      await supabase
        .from('chat_inbox')
        .update({ read: true })
        .eq('channel_id', channelId)
        .eq('user_id', userId)
        .eq('read', false);
    } catch {
      /* chat_inbox may be missing */
    }
  }

  async getAttachmentsForChannel(
    projectId: string,
    channelId: string,
    userId: string,
    _accessToken?: string,
  ): Promise<{ attachments: Array<{ message_id: string; url: string }> }> {
    const supabase = this.supabaseService.getServiceClient();

    const { data: channel, error: channelError } = await supabase
      .from('chat_channels')
      .select('id, project_id')
      .eq('id', channelId)
      .eq('project_id', projectId)
      .maybeSingle();

    if (channelError || !channel) {
      throw new NotFoundException('Channel not found in this project');
    }

    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    const { data: member, error: memberCheckError } = await supabase
      .from('channel_members')
      .select('id')
      .eq('channel_id', channelId)
      .eq('user_id', userId)
      .maybeSingle();

    if (memberCheckError || !member) {
      throw new ForbiddenException('You are not a member of this channel');
    }

    const { data: messages, error } = await supabase
      .from('channel_messages')
      .select('id, attachments')
      .eq('channel_id', channelId)
      .eq('is_deleted', false)
      .not('attachments', 'is', null);

    if (error) {
      throw new Error(`Failed to fetch attachments: ${error.message}`);
    }

    const attachments: Array<{ message_id: string; url: string }> = [];
    for (const m of messages || []) {
      const urls = Array.isArray(m.attachments) ? m.attachments : [];
      for (const url of urls) {
        if (typeof url === 'string' && url) {
          attachments.push({ message_id: m.id, url });
        }
      }
    }
    return { attachments };
  }

  /** Returns the first attachment URL for a message if the user has access. Used for serving attachment images. */
  async getMessageAttachmentUrl(
    projectId: string,
    channelId: string,
    messageId: string,
    userId: string,
  ): Promise<string | null> {
    const supabase = this.supabaseService.getServiceClient();

    const { data: channel, error: channelError } = await supabase
      .from('chat_channels')
      .select('id, project_id')
      .eq('id', channelId)
      .eq('project_id', projectId)
      .maybeSingle();

    if (channelError || !channel) {
      throw new NotFoundException('Channel not found in this project');
    }

    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    const { data: member, error: memberCheckError } = await supabase
      .from('channel_members')
      .select('id')
      .eq('channel_id', channelId)
      .eq('user_id', userId)
      .maybeSingle();

    if (memberCheckError || !member) {
      throw new ForbiddenException('You are not a member of this channel');
    }

    const { data: message, error } = await supabase
      .from('channel_messages')
      .select('id, attachments')
      .eq('id', messageId)
      .eq('channel_id', channelId)
      .eq('is_deleted', false)
      .maybeSingle();

    if (error || !message) {
      return null;
    }

    const urls = Array.isArray(message.attachments) ? message.attachments : [];
    const first = urls[0];
    return typeof first === 'string' && first ? first : null;
  }

  async getRepliesForMessage(
    projectId: string,
    channelId: string,
    messageId: string,
    userId: string,
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    // Verify channel exists and user has access
    const { data: channel, error: channelError } = await supabase
      .from('chat_channels')
      .select('id, project_id')
      .eq('id', channelId)
      .eq('project_id', projectId)
      .maybeSingle();

    if (channelError || !channel) {
      throw new NotFoundException('Channel not found in this project');
    }

    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    // Verify user is a channel member
    const { data: member, error: memberCheckError } = await supabase
      .from('channel_members')
      .select('id')
      .eq('channel_id', channelId)
      .eq('user_id', userId)
      .maybeSingle();

    if (memberCheckError || !member) {
      throw new ForbiddenException('You are not a member of this channel');
    }

    // Verify parent message exists and belongs to the channel
    const { data: parentMessage, error: messageError } = await supabase
      .from('channel_messages')
      .select('id, channel_id, is_deleted')
      .eq('id', messageId)
      .eq('channel_id', channelId)
      .maybeSingle();

    if (messageError || !parentMessage || parentMessage.is_deleted) {
      throw new NotFoundException('Parent message not found');
    }

    // Fetch replies with a limit for fast initial load (most recent first in sort; we take first N)
    const REPLIES_PAGE_SIZE = 150;
    const { data: replies, error: repliesError } = await supabase
      .from('channel_messages')
      .select('*')
      .eq('parent_id', messageId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: true })
      .limit(REPLIES_PAGE_SIZE);

    if (repliesError) {
      throw new Error(`Failed to fetch replies: ${repliesError.message}`);
    }

    // Enrich replies with user information
    if (replies && replies.length > 0) {
      const userIds = [...new Set(replies.map((r) => r.user_id))];

      // Fetch user information from project_members
      const { data: members } = await supabase
        .from('project_members')
        .select('user_id, full_name, role')
        .eq('project_id', projectId)
        .in('user_id', userIds);

      // Fetch email from profiles
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, email')
        .in('id', userIds);

      const memberMap = new Map(members?.map((m) => [m.user_id, m]) || []);
      const profileMap = new Map(profiles?.map((p) => [p.id, p]) || []);

      const enrichedReplies = replies.map((reply) => {
        const member = memberMap.get(reply.user_id);
        const profile = profileMap.get(reply.user_id);
        return {
          ...reply,
          user_name: member?.full_name || profile?.email?.split('@')[0] || 'Unknown User',
          user_email: profile?.email || null,
          user_role: member?.role || null,
        };
      });

      return { replies: enrichedReplies };
    }

    return { replies: [] };
  }

  async updateMessage(
    projectId: string,
    messageId: string,
    userId: string,
    updateMessageDto: UpdateMessageDto,
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    const { data: message, error: messageError } = await supabase
      .from('channel_messages')
      .select(
        `
        *,
        channel:chat_channels!inner(project_id)
      `,
      )
      .eq('id', messageId)
      .single();

    if (messageError || !message) {
      throw new NotFoundException('Message not found');
    }

    if (message.channel.project_id !== projectId) {
      throw new ForbiddenException('Message does not belong to this project');
    }

    if (message.user_id !== userId) {
      throw new ForbiddenException('You can only edit your own messages');
    }

    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    const { data, error } = await supabase
      .from('channel_messages')
      .update({
        content: updateMessageDto.content,
        is_edited: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', messageId)
      .select();

    if (error) {
      throw new Error(`Failed to update message: ${error.message}`);
    }

    const channelId = (message as { channel_id: string }).channel_id;
    try {
      const broadcastChannel = await getOrCreateBroadcastChannel(
        supabase,
        channelId,
      );
      await broadcastChannel.send({
        type: 'broadcast',
        event: 'message_updated',
        payload: {
          message_id: messageId,
          channel_id: channelId,
          content: updateMessageDto.content,
          is_edited: true,
          updated_at: data?.[0]?.updated_at ?? new Date().toISOString(),
        },
      });
    } catch {
      removeBroadcastChannelFromCache(channelId);
    }

    return { success: true, data: data?.[0] };
  }

  async deleteMessage(
    projectId: string,
    messageId: string,
    userId: string,
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    const { data: message, error: messageError } = await supabase
      .from('channel_messages')
      .select(
        `
        *,
        channel:chat_channels!inner(project_id)
      `,
      )
      .eq('id', messageId)
      .single();

    if (messageError || !message) {
      throw new NotFoundException('Message not found');
    }

    if (message.channel.project_id !== projectId) {
      throw new ForbiddenException('Message does not belong to this project');
    }

    const { isOwner } =
      await this.chatAccessService.verifyProjectAccess(projectId, userId);

    if (message.user_id !== userId && !isOwner) {
      throw new ForbiddenException(
        'You can only delete your own messages',
      );
    }

    const { data, error } = await supabase
      .from('channel_messages')
      .update({
        is_deleted: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', messageId)
      .select();

    if (error) {
      throw new Error(`Failed to delete message: ${error.message}`);
    }

    const channelId = (message as { channel_id: string }).channel_id;
    try {
      const broadcastChannel = await getOrCreateBroadcastChannel(
        supabase,
        channelId,
      );
      await broadcastChannel.send({
        type: 'broadcast',
        event: 'message_deleted',
        payload: {
          message_id: messageId,
          channel_id: channelId,
        },
      });
    } catch {
      removeBroadcastChannelFromCache(channelId);
    }

    return { success: true, data: data?.[0] };
  }
}
