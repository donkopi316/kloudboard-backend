import { Injectable } from '@nestjs/common';
import { ChatInboxService } from './chat-inbox.service';
import { ChatChannelsService } from './chat-channels.service';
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
    private readonly chatChannelsService: ChatChannelsService,
    private readonly chatMessagesService: ChatMessagesService,
    private readonly chatPinsService: ChatPinsService,
    private readonly chatReactionsService: ChatReactionsService,
    private readonly chatMetadataService: ChatMetadataService,
  ) { }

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
    options?: { limit?: number; before_id?: string },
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
}
