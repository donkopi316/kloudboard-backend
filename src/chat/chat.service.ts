import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { CreateMessageDto } from './dto/create-message.dto';
import { MarkInboxReadDto } from './dto/mark-inbox-read.dto';

@Injectable()
export class ChatService {
  constructor(private supabaseService: SupabaseService) { }


  async getInbox(userId: string) {
    const supabase = this.supabaseService.getClient();

    const { data: inboxItems, error } = await supabase
      .from('chat_inbox')
      .select(
        `
        *,
        message:chat_messages(*),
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
      .from('chat_messages')
      .insert({
        channel_id: createMessageDto.channelId,
        user_id: userId,
        content: createMessageDto.content,
        attachments: createMessageDto.attachments,
        created_at: new Date().toISOString(),
      })
      .select();

    if (error) {
      throw new Error(`Failed to create message: ${error.message}`);
    }

    return { success: true, data: data?.[0] };
  }
}
