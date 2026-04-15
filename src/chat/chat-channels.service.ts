import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { ChatAccessService } from './chat-access.service';
import { ChatCategoriesService } from './chat-categories.service';
import {
  getOrCreateBroadcastChannel,
  removeBroadcastChannelFromCache,
} from './chat-broadcast.helper';
import { CreateDmDto } from './dto/create-dm.dto';
import { CreateChannelDto } from './dto/create-channel.dto';
import { UpdateChannelDto } from './dto/update-channel.dto';

@Injectable()
export class ChatChannelsService {
  private readonly logger = new Logger(ChatChannelsService.name);

  constructor(
    private supabaseService: SupabaseService,
    private chatAccessService: ChatAccessService,
    private chatCategoriesService: ChatCategoriesService,
  ) {}

  async createOrGetDm(
    projectId: string,
    userId: string,
    createDmDto: CreateDmDto,
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    const otherUserId = createDmDto.user_id;

    if (otherUserId === userId) {
      throw new ForbiddenException('Cannot create DM with yourself');
    }

    const { data: project } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .maybeSingle();

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const isOtherUserOwner = project.user_id === otherUserId;
    if (!isOtherUserOwner) {
      const { data: otherMember } = await supabase
        .from('project_members')
        .select('id')
        .eq('project_id', projectId)
        .eq('user_id', otherUserId)
        .maybeSingle();

      if (!otherMember) {
        throw new ForbiddenException(
          'The other user is not a member of this project',
        );
      }
    }

    const { data: existingChannels } = await supabase
      .from('chat_channels')
      .select(
        `
        *,
        channel_members!inner(user_id)
      `,
      )
      .eq('project_id', projectId)
      .eq('type', 'dm');

    if (existingChannels) {
      for (const channel of existingChannels) {
        const memberUserIds = (channel.channel_members || []).map(
          (m: any) => m.user_id,
        );
        if (
          memberUserIds.length === 2 &&
          memberUserIds.includes(userId) &&
          memberUserIds.includes(otherUserId)
        ) {
          return { channel };
        }
      }
    }

    const { data: newChannel, error: channelError } = await supabase
      .from('chat_channels')
      .insert({
        project_id: projectId,
        type: 'dm',
        name: null,
        description: null,
        created_by: userId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (channelError || !newChannel) {
      throw new Error(
        `Failed to create DM channel: ${channelError?.message || 'Unknown error'}`,
      );
    }

    const { error: membersError } = await supabase
      .from('channel_members')
      .insert([
        {
          channel_id: newChannel.id,
          user_id: userId,
          joined_at: new Date().toISOString(),
        },
        {
          channel_id: newChannel.id,
          user_id: otherUserId,
          joined_at: new Date().toISOString(),
        },
      ]);

    if (membersError) {
      throw new Error(
        `Failed to add members to DM channel: ${membersError.message}`,
      );
    }

    return { channel: newChannel };
  }

  async createChannel(
    projectId: string,
    userId: string,
    createChannelDto: CreateChannelDto,
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    const { isOwner } =
      await this.chatAccessService.verifyProjectAccess(projectId, userId);

    if (!isOwner) {
      throw new ForbiddenException('Only project owners can create channels');
    }

    const categoryId = await this.chatCategoriesService.assertCategoryInProject(
      projectId,
      createChannelDto.category_id,
    );
    const sidebarPosition =
      await this.chatCategoriesService.nextSidebarPosition(
        projectId,
        categoryId,
      );

    const { data: channel, error: channelError } = await supabase
      .from('chat_channels')
      .insert({
        project_id: projectId,
        type: createChannelDto.type || 'channel',
        name: createChannelDto.name,
        description: createChannelDto.description || null,
        created_by: userId,
        category_id: categoryId,
        sidebar_position: sidebarPosition,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (channelError || !channel) {
      throw new Error(
        `Failed to create channel: ${channelError?.message || 'Unknown error'}`,
      );
    }

    const uniqueMemberIds = [
      ...new Set([userId, ...createChannelDto.member_ids]),
    ];

    const membersToAdd = uniqueMemberIds.map((memberId) => ({
      channel_id: channel.id,
      user_id: memberId,
      joined_at: new Date().toISOString(),
    }));

    const { data: insertedMembers, error: membersError } = await supabase
      .from('channel_members')
      .insert(membersToAdd)
      .select();

    if (membersError) {
      await supabase.from('chat_channels').delete().eq('id', channel.id);
      throw new Error(
        `Failed to add members to channel: ${membersError.message}`,
      );
    }

    if (!insertedMembers || insertedMembers.length === 0) {
      await supabase.from('chat_channels').delete().eq('id', channel.id);
      throw new Error(
        'Failed to add members to channel: No members were inserted',
      );
    }

    const creatorIsMember = insertedMembers.some((m) => m.user_id === userId);
    if (!creatorIsMember) {
      await supabase.from('chat_channels').delete().eq('id', channel.id);
      throw new Error('Channel creator must be a member');
    }

    return { channel };
  }

  async getChannels(
    projectId: string,
    userId: string,
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    const { data: allChannels, error: channelsError } = await supabase
      .from('chat_channels')
      .select('*')
      .eq('project_id', projectId)
      .order('created_at', { ascending: true });

    if (channelsError) {
      throw new Error(`Failed to fetch channels: ${channelsError.message}`);
    }

    if (!allChannels || allChannels.length === 0) {
      return { channels: [] };
    }

    const channelIds = allChannels.map((c) => c.id);
    const { data: allMembers, error: membersError } = await supabase
      .from('channel_members')
      .select('id, channel_id, user_id, last_read_at, joined_at, is_starred')
      .in('channel_id', channelIds);

    if (membersError) {
      throw new Error(
        `Failed to fetch channel members: ${membersError.message}`,
      );
    }

    const userMemberChannelIds = new Set(
      (allMembers || [])
        .filter((m) => m.user_id === userId)
        .map((m) => m.channel_id),
    );

    const membersByChannel = new Map<string, typeof allMembers>();
    (allMembers || []).forEach((member) => {
      if (!membersByChannel.has(member.channel_id)) {
        membersByChannel.set(member.channel_id, []);
      }
      membersByChannel.get(member.channel_id)!.push(member);
    });

    let channels = allChannels
      .filter(
        (channel) =>
          userMemberChannelIds.has(channel.id) || channel.type === 'voice',
      )
      .map((channel) => ({
        ...channel,
        members: membersByChannel.get(channel.id) || [],
      }));

    const { data: categoryRows } = await supabase
      .from('channel_categories')
      .select('id, position')
      .eq('project_id', projectId);

    channels = this.sortChannelsForSidebar(
      channels,
      categoryRows || [],
    );

    return { channels };
  }

  private sortChannelsForSidebar(
    channels: Array<Record<string, unknown>>,
    categoryRows: Array<{ id: string; position: number }>,
  ) {
    const catPos = new Map(categoryRows.map((c) => [c.id, c.position]));
    const positions = categoryRows.map((c) => c.position);
    const maxCatPos = positions.length ? Math.max(...positions) : -1;
    const uncategorizedOrder = maxCatPos + 1;

    const rank = (ch: Record<string, unknown>): [number, number, number, string] => {
      if (ch.type === 'dm') {
        return [2, 0, 0, String(ch.created_at ?? '')];
      }
      const catKey = ch.category_id
        ? (catPos.get(String(ch.category_id)) ?? 1_000_000)
        : uncategorizedOrder;
      const sp = Number(ch.sidebar_position) || 0;
      return [0, catKey, sp, String(ch.created_at ?? '')];
    };

    return [...channels].sort((a, b) => {
      const ka = rank(a);
      const kb = rank(b);
      for (let i = 0; i < 3; i++) {
        const na = ka[i] as number;
        const nb = kb[i] as number;
        if (na !== nb) return na - nb;
      }
      return ka[3].localeCompare(kb[3]);
    });
  }

  /**
   * Resolves whether a user has the `chat_manage_channels` grant for a
   * specific channel, mirroring the frontend's `resolveChannelPermission` in
   * `lib/permissions/chat-channel-permissions.ts`. Owner check is intentionally
   * NOT done here — callers should short-circuit on owner first.
   *
   * Layer order:
   *  1. per-channel, per-user override (channel_member_permissions)
   *  2. channel default (chat_channels.default_permissions)
   *  3. project-level fallback (project_members.permissions)
   */
  private async hasManageChannelGrant(
    projectId: string,
    channelId: string,
    userId: string,
  ): Promise<boolean> {
    const supabase = this.supabaseService.getServiceClient();

    const { data: override } = await supabase
      .from('channel_member_permissions')
      .select('permissions')
      .eq('channel_id', channelId)
      .eq('user_id', userId)
      .maybeSingle();
    const overridePerms = (override?.permissions ?? null) as Record<
      string,
      boolean
    > | null;
    if (overridePerms && 'chat_manage_channels' in overridePerms) {
      return overridePerms.chat_manage_channels === true;
    }

    // Channel-level defaults. The `default_permissions` column may not exist
    // in every environment yet, so tolerate select errors and fall through.
    try {
      const { data: channel, error: defaultsError } = await supabase
        .from('chat_channels')
        .select('default_permissions')
        .eq('id', channelId)
        .maybeSingle();
      if (!defaultsError) {
        const defaults = (channel?.default_permissions ?? null) as Record<
          string,
          boolean
        > | null;
        if (defaults && 'chat_manage_channels' in defaults) {
          return defaults.chat_manage_channels === true;
        }
      }
    } catch (err) {
      this.logger.debug(
        `[hasManageChannelGrant] default_permissions lookup skipped: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const { data: member } = await supabase
      .from('project_members')
      .select('permissions')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();
    const memberPerms = (member?.permissions ?? null) as Record<
      string,
      boolean
    > | null;
    return memberPerms?.chat_manage_channels === true;
  }

  async updateChannel(
    projectId: string,
    channelId: string,
    userId: string,
    updateChannelDto: UpdateChannelDto,
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    const { isOwner } =
      await this.chatAccessService.verifyProjectAccess(projectId, userId);

    const { data: channel, error: fetchError } = await supabase
      .from('chat_channels')
      .select('id, project_id, type, created_by')
      .eq('id', channelId)
      .eq('project_id', projectId)
      .maybeSingle();

    if (fetchError || !channel) {
      throw new NotFoundException('Channel not found');
    }

    if (channel.type === 'dm') {
      throw new ForbiddenException('DM channels cannot be updated');
    }

    const isCreator = channel.created_by === userId;
    const canManage =
      isOwner ||
      isCreator ||
      (await this.hasManageChannelGrant(projectId, channelId, userId));
    if (!canManage) {
      throw new ForbiddenException(
        'You do not have permission to update this channel',
      );
    }

    const categoryOrOrderChange =
      updateChannelDto.category_id !== undefined ||
      updateChannelDto.sidebar_position !== undefined;
    if (categoryOrOrderChange && !isOwner) {
      throw new ForbiddenException(
        'Only project owners can change channel category or sidebar order',
      );
    }

    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (updateChannelDto.name !== undefined) {
      payload.name = updateChannelDto.name.trim() || null;
    }
    if (updateChannelDto.description !== undefined) {
      payload.description =
        updateChannelDto.description === ''
          ? null
          : (updateChannelDto.description?.trim() ?? null);
    }
    if (updateChannelDto.category_id !== undefined) {
      const cid =
        updateChannelDto.category_id === null
          ? null
          : await this.chatCategoriesService.assertCategoryInProject(
              projectId,
              updateChannelDto.category_id,
            );
      payload.category_id = cid;
    }
    if (updateChannelDto.sidebar_position !== undefined) {
      payload.sidebar_position = updateChannelDto.sidebar_position;
    }

    const { data: updated, error: updateError } = await supabase
      .from('chat_channels')
      .update(payload)
      .eq('id', channelId)
      .select()
      .single();

    if (updateError) {
      throw new Error(`Failed to update channel: ${updateError.message}`);
    }

    return { channel: updated };
  }

  async deleteChannel(
    projectId: string,
    channelId: string,
    userId: string,
    _accessToken?: string,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    const { isOwner } =
      await this.chatAccessService.verifyProjectAccess(projectId, userId);

    const { data: channel, error: fetchError } = await supabase
      .from('chat_channels')
      .select('id, project_id, type, name')
      .eq('id', channelId)
      .eq('project_id', projectId)
      .maybeSingle();

    if (fetchError || !channel) {
      throw new NotFoundException('Channel not found');
    }

    // The general channel can never be deleted, even by owners with the
    // permission. This must be checked before the permission gate so that
    // grantees who try to delete general get the same 400 owners do.
    if (channel.type === 'general') {
      throw new BadRequestException('The general channel cannot be deleted');
    }

    const canManage =
      isOwner ||
      (await this.hasManageChannelGrant(projectId, channelId, userId));
    if (!canManage) {
      throw new ForbiddenException(
        'You do not have permission to delete this channel',
      );
    }

    if (channel.type === 'dm') {
      throw new BadRequestException(
        'DM channels cannot be deleted through this endpoint',
      );
    }

    // Collect message ids for cleaning up dependent rows that may not have
    // ON DELETE CASCADE FKs yet.
    const { data: messageRows } = await supabase
      .from('channel_messages')
      .select('id')
      .eq('channel_id', channelId);
    const messageIds = (messageRows || []).map((m: { id: string }) => m.id);

    if (messageIds.length > 0) {
      await supabase
        .from('message_reactions')
        .delete()
        .in('message_id', messageIds);
      await supabase
        .from('pinned_messages')
        .delete()
        .in('message_id', messageIds);
    }

    await supabase
      .from('channel_messages')
      .delete()
      .eq('channel_id', channelId);

    await supabase
      .from('channel_members')
      .delete()
      .eq('channel_id', channelId);

    const { error: deleteError } = await supabase
      .from('chat_channels')
      .delete()
      .eq('id', channelId)
      .eq('project_id', projectId);

    if (deleteError) {
      throw new Error(`Failed to delete channel: ${deleteError.message}`);
    }

    try {
      const broadcastChannel = await getOrCreateBroadcastChannel(
        supabase,
        channelId,
      );
      await broadcastChannel.send({
        type: 'broadcast',
        event: 'channel_deleted',
        payload: {
          channel_id: channelId,
          project_id: projectId,
        },
      });
    } catch (err) {
      this.logger.warn(
        `[deleteChannel] broadcast failed for channel ${channelId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      removeBroadcastChannelFromCache(channelId);
    }

    return { success: true };
  }
}
