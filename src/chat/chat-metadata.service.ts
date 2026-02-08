import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { ChatAccessService } from './chat-access.service';

@Injectable()
export class ChatMetadataService {
  constructor(
    private supabaseService: SupabaseService,
    private chatAccessService: ChatAccessService,
  ) { }

  async getBulkMetadata(
    projectId: string,
    channelId: string,
    messageIds: string[],
    userId: string,
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    if (messageIds.length === 0) {
      return { threads: {}, reactions: {} };
    }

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

    const { data: replies } = await supabase
      .from('channel_messages')
      .select('parent_id, id, created_at, user_id')
      .in('parent_id', messageIds)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false });

    const threadMap: Record<string, any> = {};
    if (replies && replies.length > 0) {
      const userIds = [...new Set(replies.map((r) => r.user_id))];

      const { data: members } = await supabase
        .from('project_members')
        .select('user_id, full_name')
        .eq('project_id', projectId)
        .in('user_id', userIds);

      const memberMap = new Map(
        members?.map((m) => [m.user_id, m.full_name]) || [],
      );

      const replyGroups = new Map<string, typeof replies>();
      for (const reply of replies) {
        if (!reply.parent_id) continue;
        if (!replyGroups.has(reply.parent_id)) {
          replyGroups.set(reply.parent_id, []);
        }
        replyGroups.get(reply.parent_id)!.push(reply);
      }

      for (const [parentId, groupReplies] of replyGroups) {
        const lastReply = groupReplies[0];
        threadMap[parentId] = {
          reply_count: groupReplies.length,
          last_reply_at: lastReply.created_at,
          last_replier_name: memberMap.get(lastReply.user_id) || null,
        };
      }
    }

    const { data: reactions } = await supabase
      .from('message_reactions')
      .select('message_id, emoji, user_id')
      .in('message_id', messageIds);

    const reactionsMap: Record<string, any[]> = {};
    if (reactions) {
      for (const reaction of reactions) {
        if (!reactionsMap[reaction.message_id]) {
          reactionsMap[reaction.message_id] = [];
        }

        const existingGroup = reactionsMap[reaction.message_id].find(
          (g) => g.emoji === reaction.emoji,
        );

        if (existingGroup) {
          existingGroup.count++;
          if (reaction.user_id === userId) {
            existingGroup.hasReacted = true;
          }
        } else {
          reactionsMap[reaction.message_id].push({
            emoji: reaction.emoji,
            count: 1,
            hasReacted: reaction.user_id === userId,
          });
        }
      }
    }

    return {
      threads: threadMap,
      reactions: reactionsMap,
    };
  }
}
