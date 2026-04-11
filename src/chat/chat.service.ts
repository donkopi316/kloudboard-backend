import { Injectable } from '@nestjs/common';
import { ChatInboxService } from './chat-inbox.service';
import { ChatChannelsService } from './chat-channels.service';
import { ChatCategoriesService } from './chat-categories.service';
import { ChatMessagesService } from './chat-messages.service';
import { ChatPinsService } from './chat-pins.service';
import { ChatReactionsService } from './chat-reactions.service';
import { ChatMetadataService } from './chat-metadata.service';
import { CreateMessageDto } from './dto/create-message.dto';
import { MarkInboxReadDto } from './dto/mark-inbox-read.dto';
import { CreateDmDto } from './dto/create-dm.dto';
import { CreateChannelDto } from './dto/create-channel.dto';
import { UpdateChannelDto } from './dto/update-channel.dto';
import { UpdateMessageDto } from './dto/update-message.dto';
import { MarkInboxReadBulkDto } from './dto/mark-inbox-read-bulk.dto';
import { MarkInboxChannelReadDto } from './dto/mark-inbox-channel-read.dto';
import { AddReactionDto } from './dto/add-reaction.dto';
import { CreateChannelCategoryDto } from './dto/create-channel-category.dto';
import { UpdateChannelCategoryDto } from './dto/update-channel-category.dto';
import { ReorderChannelCategoriesDto } from './dto/reorder-channel-categories.dto';
import { ReorderChannelsSidebarDto } from './dto/reorder-channels-sidebar.dto';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';

/**
 * Facade over chat sub-services. Keeps the same public API as before
 * so controllers remain unchanged. Implementation is split into:
 * - ChatAccessService: project access verification
 * - ChatInboxService: inbox, mark-read, bulk
 * - ChatChannelsService: DMs, channels, getChannels
 * - ChatMessagesService: message CRUD, createMessage
 * - ChatPinsService: pinned messages
 * - ChatReactionsService: reactions
 * - ChatMetadataService: bulk metadata (threads + reactions)
 */
@Injectable()
export class ChatService {
  constructor(
    private readonly chatInboxService: ChatInboxService,
    private readonly chatCategoriesService: ChatCategoriesService,
    private readonly chatChannelsService: ChatChannelsService,
    private readonly chatMessagesService: ChatMessagesService,
    private readonly chatPinsService: ChatPinsService,
    private readonly chatReactionsService: ChatReactionsService,
    private readonly chatMetadataService: ChatMetadataService,
    private readonly configService: ConfigService,
  ) { }

  private readonly logger = new Logger(ChatService.name);

  async getInbox(userId: string) {
    return this.chatInboxService.getInbox(userId);
  }

  async markAsRead(userId: string, markAsReadDto: MarkInboxReadDto) {
    return this.chatInboxService.markAsRead(userId, markAsReadDto);
  }

  async createMessage(userId: string, createMessageDto: CreateMessageDto) {
    return this.chatMessagesService.createMessage(
      userId,
      createMessageDto,
    );
  }

  async createOrGetDm(
    projectId: string,
    userId: string,
    createDmDto: CreateDmDto,
    accessToken?: string,
  ) {
    return this.chatChannelsService.createOrGetDm(
      projectId,
      userId,
      createDmDto,
      accessToken,
    );
  }

  async createChannel(
    projectId: string,
    userId: string,
    createChannelDto: CreateChannelDto,
    accessToken?: string,
  ) {
    return this.chatChannelsService.createChannel(
      projectId,
      userId,
      createChannelDto,
      accessToken,
    );
  }

  async getChannels(
    projectId: string,
    userId: string,
    accessToken?: string,
  ) {
    return this.chatChannelsService.getChannels(
      projectId,
      userId,
      accessToken,
    );
  }

  async updateChannel(
    projectId: string,
    channelId: string,
    userId: string,
    updateChannelDto: UpdateChannelDto,
    accessToken?: string,
  ) {
    return this.chatChannelsService.updateChannel(
      projectId,
      channelId,
      userId,
      updateChannelDto,
      accessToken,
    );
  }

  async deleteChannel(
    projectId: string,
    channelId: string,
    userId: string,
    accessToken?: string,
  ) {
    return this.chatChannelsService.deleteChannel(
      projectId,
      channelId,
      userId,
      accessToken,
    );
  }

  async listChannelCategories(projectId: string, userId: string) {
    return this.chatCategoriesService.listCategories(projectId, userId);
  }

  async createChannelCategory(
    projectId: string,
    userId: string,
    dto: CreateChannelCategoryDto,
  ) {
    return this.chatCategoriesService.createCategory(projectId, userId, dto);
  }

  async updateChannelCategory(
    projectId: string,
    categoryId: string,
    userId: string,
    dto: UpdateChannelCategoryDto,
  ) {
    return this.chatCategoriesService.updateCategory(
      projectId,
      categoryId,
      userId,
      dto,
    );
  }

  async deleteChannelCategory(
    projectId: string,
    categoryId: string,
    userId: string,
  ) {
    return this.chatCategoriesService.deleteCategory(
      projectId,
      categoryId,
      userId,
    );
  }

  async reorderChannelCategories(
    projectId: string,
    userId: string,
    dto: ReorderChannelCategoriesDto,
  ) {
    return this.chatCategoriesService.reorderCategories(projectId, userId, dto);
  }

  async reorderChannelsSidebar(
    projectId: string,
    userId: string,
    dto: ReorderChannelsSidebarDto,
  ) {
    return this.chatCategoriesService.reorderChannelsSidebar(
      projectId,
      userId,
      dto,
    );
  }

  async getInboxForProject(
    projectId: string,
    userId: string,
    status?: 'read' | 'unread',
    accessToken?: string,
    minimal = false,
  ) {
    return this.chatInboxService.getInboxForProject(
      projectId,
      userId,
      status,
      accessToken,
      minimal,
    );
  }

  async markInboxReadBulk(
    projectId: string,
    userId: string,
    markInboxReadBulkDto: MarkInboxReadBulkDto,
    accessToken?: string,
  ) {
    return this.chatInboxService.markInboxReadBulk(
      projectId,
      userId,
      markInboxReadBulkDto,
      accessToken,
    );
  }

  async markInboxChannelRead(
    projectId: string,
    userId: string,
    dto: MarkInboxChannelReadDto,
    accessToken?: string,
  ) {
    return this.chatInboxService.markChannelAsRead(
      projectId,
      userId,
      dto,
      accessToken,
    );
  }

  async createMessageForProject(
    projectId: string,
    userId: string,
    createMessageDto: CreateMessageDto,
    accessToken?: string,
  ) {
    return this.chatMessagesService.createMessageForProject(
      projectId,
      userId,
      createMessageDto,
      accessToken,
    );
  }

  async getMessagesForChannel(
    projectId: string,
    channelId: string,
    userId: string,
    accessToken?: string,
    options?: {
      limit?: number;
      before_id?: string;
      anchor_message_id?: string;
    },
  ) {
    return this.chatMessagesService.getMessagesForChannel(
      projectId,
      channelId,
      userId,
      accessToken,
      options,
    );
  }

  async getAttachmentsForChannel(
    projectId: string,
    channelId: string,
    userId: string,
    accessToken?: string,
  ) {
    return this.chatMessagesService.getAttachmentsForChannel(
      projectId,
      channelId,
      userId,
      accessToken,
    );
  }

  async getMessageAttachmentUrl(
    projectId: string,
    channelId: string,
    messageId: string,
    userId: string,
  ): Promise<string | null> {
    return this.chatMessagesService.getMessageAttachmentUrl(
      projectId,
      channelId,
      messageId,
      userId,
    );
  }

  async getRepliesForMessage(
    projectId: string,
    channelId: string,
    messageId: string,
    userId: string,
    accessToken?: string,
  ) {
    return this.chatMessagesService.getRepliesForMessage(
      projectId,
      channelId,
      messageId,
      userId,
      accessToken,
    );
  }

  async updateMessage(
    projectId: string,
    messageId: string,
    userId: string,
    updateMessageDto: UpdateMessageDto,
    accessToken?: string,
  ) {
    return this.chatMessagesService.updateMessage(
      projectId,
      messageId,
      userId,
      updateMessageDto,
      accessToken,
    );
  }

  async deleteMessage(
    projectId: string,
    messageId: string,
    userId: string,
    accessToken?: string,
  ) {
    return this.chatMessagesService.deleteMessage(
      projectId,
      messageId,
      userId,
      accessToken,
    );
  }

  async getPinnedMessages(
    projectId: string,
    channelId: string,
    userId: string,
    accessToken?: string,
  ) {
    return this.chatPinsService.getPinnedMessages(
      projectId,
      channelId,
      userId,
      accessToken,
    );
  }

  async pinMessage(
    projectId: string,
    channelId: string,
    messageId: string,
    userId: string,
    accessToken?: string,
  ) {
    return this.chatPinsService.pinMessage(
      projectId,
      channelId,
      messageId,
      userId,
      accessToken,
    );
  }

  async unpinMessage(
    projectId: string,
    channelId: string,
    messageId: string,
    userId: string,
    accessToken?: string,
  ) {
    return this.chatPinsService.unpinMessage(
      projectId,
      channelId,
      messageId,
      userId,
      accessToken,
    );
  }

  async getBulkMetadata(
    projectId: string,
    channelId: string,
    messageIds: string[],
    userId: string,
    accessToken?: string,
  ) {
    return this.chatMetadataService.getBulkMetadata(
      projectId,
      channelId,
      messageIds,
      userId,
      accessToken,
    );
  }

  async getReactionsForMessage(
    projectId: string,
    channelId: string,
    messageId: string,
    userId: string,
    accessToken?: string,
  ) {
    return this.chatReactionsService.getReactionsForMessage(
      projectId,
      channelId,
      messageId,
      userId,
      accessToken,
    );
  }

  async addReaction(
    projectId: string,
    channelId: string,
    messageId: string,
    userId: string,
    addReactionDto: AddReactionDto,
    accessToken?: string,
  ) {
    return this.chatReactionsService.addReaction(
      projectId,
      channelId,
      messageId,
      userId,
      addReactionDto,
      accessToken,
    );
  }

  async removeReaction(
    projectId: string,
    channelId: string,
    messageId: string,
    userId: string,
    emoji: string,
    accessToken?: string,
  ) {
    return this.chatReactionsService.removeReaction(
      projectId,
      channelId,
      messageId,
      userId,
      emoji,
      accessToken,
    );
  }

  /**
   * Search GIFs via an external provider (currently Giphy) and normalize the
   * response into a compact payload for the frontend. When GIPHY_API_KEY is
   * not configured, returns an empty list so the UI can show a friendly
   * message without failing.
   */
  async searchGifs(query: string | undefined, limit = 24) {
    const apiKey = this.configService.get<string>('GIPHY_API_KEY');
    if (!apiKey) {
      this.logger.warn(
        'GIPHY_API_KEY is not set; returning empty GIF search results.',
      );
      return { gifs: [] };
    }

    const safeLimit = Math.min(Math.max(limit || 1, 1), 50);
    const trimmed = query?.trim() ?? '';
    const baseUrl = 'https://api.giphy.com/v1/gifs';
    const params = new URLSearchParams({
      api_key: apiKey,
      limit: String(safeLimit),
      rating: 'pg',
    });

    const endpoint = trimmed ? 'search' : 'trending';
    if (trimmed) {
      params.set('q', trimmed);
    }

    const url = `${baseUrl}/${endpoint}?${params.toString()}`;
    const controller = new AbortController();
    const timeoutMs = 8000;
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
      });
    } catch (err: any) {
      clearTimeout(timeoutId);
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`GIF search failed: ${msg}`);
      return { gifs: [] };
    }
    clearTimeout(timeoutId);

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      this.logger.warn(
        `GIF search failed with status ${response.status}: ${text}`,
      );
      return { gifs: [] };
    }

    const json: any = await response
      .json()
      .catch(() => ({ data: [] as any[] }));
    const items: any[] = Array.isArray(json?.data) ? json.data : [];

    const gifs = items.map((item) => {
      const images = item.images ?? {};
      const original = images.original ?? {};
      const preview =
        images.preview_gif ??
        images.fixed_height_small ??
        images.fixed_width_small ??
        original;
      const url: string =
        typeof original.url === 'string'
          ? original.url
          : typeof item.url === 'string'
            ? item.url
            : '';
      const previewUrl: string =
        typeof preview.url === 'string'
          ? preview.url
          : url;
      const width = Number(original.width ?? preview.width);
      const height = Number(original.height ?? preview.height);

      return {
        id: String(item.id ?? ''),
        url,
        width: Number.isFinite(width) ? width : undefined,
        height: Number.isFinite(height) ? height : undefined,
        previewUrl,
        provider: 'giphy',
        title:
          typeof item.title === 'string' && item.title.trim()
            ? item.title.trim()
            : null,
      };
    });

    return { gifs };
  }
}
