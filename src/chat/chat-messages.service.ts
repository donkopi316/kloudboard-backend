import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { ChatAccessService } from './chat-access.service';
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

    const [channelResult, , memberResult] = await Promise.all([
      supabase
        .from('chat_channels')
        .select('id, project_id')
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
      })
      .select();

    if (error) {
      throw new Error(`Failed to create message: ${error.message}`);
    }

    const messageData = data[0];

    Promise.resolve().then(async () => {
      try {
        const broadcastChannel = supabase.channel(
          `channel:${createMessageDto.channelId}`,
          {
            config: {
              broadcast: { self: true },
            },
          },
        );

        broadcastChannel.subscribe();
        broadcastChannel
          .send({
            type: 'broadcast',
            event: 'message',
            payload: {
              message_id: messageData.id,
              channel_id: createMessageDto.channelId,
              user_id: userId,
              content: messageData.content,
              created_at: messageData.created_at,
              parent_id: messageData.parent_id,
              is_deleted: messageData.is_deleted,
              is_edited: messageData.is_edited,
            },
          })
          .catch(() => { });

        setTimeout(() => {
          supabase.removeChannel(broadcastChannel).catch(() => { });
        }, 100);
      } catch {
        // Silently handle - message was already created
      }
    });

    return { success: true, data: messageData };
  }

  async getMessagesForChannel(
    projectId: string,
    channelId: string,
    userId: string,
    _accessToken?: string,
  ) {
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
      .select('id, user_id, channel_id')
      .eq('channel_id', channelId)
      .eq('user_id', userId)
      .maybeSingle();

    if (memberCheckError) {
      throw new Error(
        `Failed to verify channel membership: ${memberCheckError.message}`,
      );
    }

    if (!member) {
      const { data: channelData } = await supabase
        .from('chat_channels')
        .select('created_by')
        .eq('id', channelId)
        .single();

      if (channelData && channelData.created_by === userId) {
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

    const { data: messages, error } = await supabase
      .from('channel_messages')
      .select('*')
      .eq('channel_id', channelId)
      .eq('is_deleted', false)
      .is('parent_id', null)
      .order('created_at', { ascending: true });

    if (error) {
      throw new Error(`Failed to fetch messages: ${error.message}`);
    }

    await supabase
      .from('channel_members')
      .update({ last_read_at: new Date().toISOString() })
      .eq('channel_id', channelId)
      .eq('user_id', userId);

    await supabase
      .from('chat_inbox')
      .update({ read: true })
      .eq('channel_id', channelId)
      .eq('user_id', userId)
      .eq('read', false);

    return { messages: messages || [] };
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

    // Fetch all replies for this message
    const { data: replies, error: repliesError } = await supabase
      .from('channel_messages')
      .select('*')
      .eq('parent_id', messageId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: true });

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
    Promise.resolve().then(async () => {
      try {
        const broadcastChannel = supabase.channel(`channel:${channelId}`, {
          config: { broadcast: { self: true } },
        });
        broadcastChannel.subscribe();
        broadcastChannel
          .send({
            type: 'broadcast',
            event: 'message_updated',
            payload: {
              message_id: messageId,
              channel_id: channelId,
              content: updateMessageDto.content,
              is_edited: true,
              updated_at: data?.[0]?.updated_at ?? new Date().toISOString(),
            },
          })
          .catch(() => { });
        setTimeout(() => {
          supabase.removeChannel(broadcastChannel).catch(() => { });
        }, 100);
      } catch {
        // Silently handle - message was already updated
      }
    });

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
    Promise.resolve().then(async () => {
      try {
        const broadcastChannel = supabase.channel(`channel:${channelId}`, {
          config: { broadcast: { self: true } },
        });
        broadcastChannel.subscribe();
        broadcastChannel
          .send({
            type: 'broadcast',
            event: 'message_deleted',
            payload: {
              message_id: messageId,
              channel_id: channelId,
            },
          })
          .catch(() => { });
        setTimeout(() => {
          supabase.removeChannel(broadcastChannel).catch(() => { });
        }, 100);
      } catch {
        // Silently handle - message was already deleted
      }
    });

    return { success: true, data: data?.[0] };
  }
}
