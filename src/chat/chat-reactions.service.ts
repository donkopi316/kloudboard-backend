import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { ChatAccessService } from './chat-access.service';
import { AddReactionDto } from './dto/add-reaction.dto';
import {
  getOrCreateBroadcastChannel,
  removeBroadcastChannelFromCache,
} from './chat-broadcast.helper';

@Injectable()
export class ChatReactionsService {
  constructor(
    private supabaseService: SupabaseService,
    private chatAccessService: ChatAccessService,
  ) {}

  async getReactionsForMessage(
    projectId: string,
    channelId: string,
    messageId: string,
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

    const { data: member } = await supabase
      .from('channel_members')
      .select('id')
      .eq('channel_id', channelId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!member) {
      throw new ForbiddenException(
        'You are not a member of this channel',
      );
    }

    const { data: message, error: messageError } = await supabase
      .from('channel_messages')
      .select('id, channel_id, is_deleted')
      .eq('id', messageId)
      .maybeSingle();

    if (
      messageError ||
      !message ||
      message.channel_id !== channelId ||
      message.is_deleted
    ) {
      throw new NotFoundException('Message not found in this channel');
    }

    const { data: reactions, error: reactionsError } = await supabase
      .from('message_reactions')
      .select('emoji, user_id')
      .eq('message_id', messageId);

    if (reactionsError) {
      throw new Error(
        `Failed to fetch reactions: ${reactionsError.message}`,
      );
    }

    const groupedMap: Record<
      string,
      { emoji: string; count: number; users: string[]; hasReacted: boolean }
    > = {};

    if (reactions) {
      for (const reaction of reactions) {
        if (!groupedMap[reaction.emoji]) {
          groupedMap[reaction.emoji] = {
            emoji: reaction.emoji,
            count: 0,
            users: [],
            hasReacted: false,
          };
        }

        const group = groupedMap[reaction.emoji];
        group.count++;
        group.users.push(reaction.user_id);
        if (reaction.user_id === userId) {
          group.hasReacted = true;
        }
      }
    }

    const grouped = Object.values(groupedMap);

    return { grouped };
  }

  async addReaction(
    projectId: string,
    channelId: string,
    messageId: string,
    userId: string,
    addReactionDto: AddReactionDto,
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

    const { data: member } = await supabase
      .from('channel_members')
      .select('id')
      .eq('channel_id', channelId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!member) {
      throw new ForbiddenException(
        'You are not a member of this channel',
      );
    }

    const { data: message, error: messageError } = await supabase
      .from('channel_messages')
      .select('id, channel_id, is_deleted')
      .eq('id', messageId)
      .maybeSingle();

    if (
      messageError ||
      !message ||
      message.channel_id !== channelId ||
      message.is_deleted
    ) {
      throw new NotFoundException('Message not found in this channel');
    }

    const emoji = addReactionDto.emoji;

    const { data: existing } = await supabase
      .from('message_reactions')
      .select('id')
      .eq('message_id', messageId)
      .eq('user_id', userId)
      .eq('emoji', emoji)
      .maybeSingle();

    if (existing) {
      return { success: true };
    }

    const { error } = await supabase.from('message_reactions').insert({
      message_id: messageId,
      user_id: userId,
      emoji,
    });

    if (error) {
      throw new Error(`Failed to add reaction: ${error.message}`);
    }

    // Broadcast immediately so receivers see the reaction without delay
    try {
      const broadcastChannel = await getOrCreateBroadcastChannel(
        supabase,
        channelId,
      );
      await broadcastChannel.send({
        type: 'broadcast',
        event: 'reaction_added',
        payload: {
          message_id: messageId,
          channel_id: channelId,
          user_id: userId,
          emoji,
        },
      });
    } catch {
      removeBroadcastChannelFromCache(channelId);
    }

    return { success: true };
  }

  async removeReaction(
    projectId: string,
    channelId: string,
    messageId: string,
    userId: string,
    emoji: string,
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

    const { data: member } = await supabase
      .from('channel_members')
      .select('id')
      .eq('channel_id', channelId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!member) {
      throw new ForbiddenException(
        'You are not a member of this channel',
      );
    }

    const { data: message, error: messageError } = await supabase
      .from('channel_messages')
      .select('id, channel_id, is_deleted')
      .eq('id', messageId)
      .maybeSingle();

    if (
      messageError ||
      !message ||
      message.channel_id !== channelId ||
      message.is_deleted
    ) {
      throw new NotFoundException('Message not found in this channel');
    }

    const { error } = await supabase
      .from('message_reactions')
      .delete()
      .eq('message_id', messageId)
      .eq('user_id', userId)
      .eq('emoji', emoji);

    if (error) {
      throw new Error(`Failed to remove reaction: ${error.message}`);
    }

    // Broadcast immediately so receivers see the removal without delay
    try {
      const broadcastChannel = await getOrCreateBroadcastChannel(
        supabase,
        channelId,
      );
      await broadcastChannel.send({
        type: 'broadcast',
        event: 'reaction_removed',
        payload: {
          message_id: messageId,
          channel_id: channelId,
          user_id: userId,
          emoji,
        },
      });
    } catch {
      removeBroadcastChannelFromCache(channelId);
    }

    return { success: true };
  }
}
