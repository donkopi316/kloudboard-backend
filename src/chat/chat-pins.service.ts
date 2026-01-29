import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { ChatAccessService } from './chat-access.service';

@Injectable()
export class ChatPinsService {
  constructor(
    private supabaseService: SupabaseService,
    private chatAccessService: ChatAccessService,
  ) {}

  async getPinnedMessages(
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

    const { data: pins, error } = await supabase
      .from('pinned_messages')
      .select(
        `
        id,
        pinned_at,
        pinned_by,
        message:channel_messages(
          id,
          content,
          user_id,
          created_at
        )
      `,
      )
      .eq('channel_id', channelId)
      .order('pinned_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to fetch pinned messages: ${error.message}`);
    }

    return { pins: pins || [] };
  }

  async pinMessage(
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

    const { data: message } = await supabase
      .from('channel_messages')
      .select('id, channel_id')
      .eq('id', messageId)
      .eq('channel_id', channelId)
      .maybeSingle();

    if (!message) {
      throw new NotFoundException('Message not found in this channel');
    }

    const { data: existing } = await supabase
      .from('pinned_messages')
      .select('id')
      .eq('channel_id', channelId)
      .eq('message_id', messageId)
      .maybeSingle();

    if (existing) {
      return { pinned: true };
    }

    const { error } = await supabase.from('pinned_messages').insert({
      channel_id: channelId,
      message_id: messageId,
      pinned_by: userId,
    });

    if (error) {
      throw new Error(`Failed to pin message: ${error.message}`);
    }

    return { pinned: true };
  }

  async unpinMessage(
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

    const { error } = await supabase
      .from('pinned_messages')
      .delete()
      .eq('channel_id', channelId)
      .eq('message_id', messageId);

    if (error) {
      throw new Error(`Failed to unpin message: ${error.message}`);
    }

    return { unpinned: true };
  }
}
