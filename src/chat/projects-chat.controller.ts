import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { ChatService } from './chat.service';
import { CreateDmDto } from './dto/create-dm.dto';
import { CreateChannelDto } from './dto/create-channel.dto';
import { CreateMessageDto } from './dto/create-message.dto';
import { UpdateMessageDto } from './dto/update-message.dto';
import { MarkInboxReadBulkDto } from './dto/mark-inbox-read-bulk.dto';
import { AddReactionDto } from './dto/add-reaction.dto';
import { extractAccessToken } from '../common/utils/request.util';
import { SupabaseService } from '../supabase/supabase.service';

@Controller('api/projects/:projectId/chat')
@UseGuards(SupabaseAuthGuard)
export class ProjectsChatController {
  constructor(
    private chatService: ChatService,
    private supabaseService: SupabaseService,
  ) { }

  @Post('dms')
  async createOrGetDm(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() createDmDto: CreateDmDto,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.createOrGetDm(
        projectId,
        req.user.userId,
        createDmDto,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('not a member')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to create or get DM',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('channels')
  async createChannel(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() createChannelDto: CreateChannelDto,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.createChannel(
        projectId,
        req.user.userId,
        createChannelDto,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('Only project owners')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to create channel',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('channels')
  async getChannels(
    @Param('projectId') projectId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.getChannels(
        projectId,
        req.user.userId,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to fetch channels',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('inbox')
  async getInbox(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Query('status') status?: 'read' | 'unread',
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.getInboxForProject(
        projectId,
        req.user.userId,
        status,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to fetch inbox',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('inbox/mark-read-bulk')
  async markInboxReadBulk(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() markInboxReadBulkDto: MarkInboxReadBulkDto,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.markInboxReadBulk(
        projectId,
        req.user.userId,
        markInboxReadBulkDto,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to mark inbox items as read',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('channels/:channelId/messages')
  async getMessages(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.getMessagesForChannel(
        projectId,
        channelId,
        req.user.userId,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('not a member')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to fetch messages',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('messages')
  async createMessage(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() createMessageDto: CreateMessageDto,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.createMessageForProject(
        projectId,
        req.user.userId,
        createMessageDto,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('not a member')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to create message',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('channels/:channelId/messages/:messageId/replies')
  async getReplies(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Param('messageId') messageId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.getRepliesForMessage(
        projectId,
        channelId,
        messageId,
        req.user.userId,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('not a member')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to fetch replies',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('channels/:channelId/messages/:messageId/reply')
  async replyToMessage(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Param('messageId') messageId: string,
    @Request() req: any,
    @Body() body: { content: string },
  ) {
    try {
      const accessToken = extractAccessToken(req);
      
      // Verify the parent message exists and belongs to the channel
      const supabase = this.supabaseService.getServiceClient();
      const { data: parentMessage, error: messageError } = await supabase
        .from('channel_messages')
        .select('id, channel_id, is_deleted')
        .eq('id', messageId)
        .eq('channel_id', channelId)
        .maybeSingle();

      if (messageError || !parentMessage || parentMessage.is_deleted) {
        throw new HttpException('Parent message not found', HttpStatus.NOT_FOUND);
      }

      // Create reply using the existing createMessageForProject method
      const createMessageDto: CreateMessageDto = {
        channelId,
        content: body.content,
        parent_id: messageId,
      };

      return await this.chatService.createMessageForProject(
        projectId,
        req.user.userId,
        createMessageDto,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('not a member')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to send reply',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Patch('messages/:messageId')
  async updateMessage(
    @Param('projectId') projectId: string,
    @Param('messageId') messageId: string,
    @Request() req: any,
    @Body() updateMessageDto: UpdateMessageDto,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.updateMessage(
        projectId,
        messageId,
        req.user.userId,
        updateMessageDto,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('can only edit')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to update message',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Delete('messages/:messageId')
  async deleteMessage(
    @Param('projectId') projectId: string,
    @Param('messageId') messageId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.deleteMessage(
        projectId,
        messageId,
        req.user.userId,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('can only delete')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to delete message',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('channels/:channelId/messages/:messageId/reactions')
  async getReactionsForMessage(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Param('messageId') messageId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.getReactionsForMessage(
        projectId,
        channelId,
        messageId,
        req.user.userId,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (
        message.includes('not have access') ||
        message.includes('not a member') ||
        message.includes('does not belong')
      ) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to fetch reactions',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('channels/:channelId/messages/:messageId/reactions')
  async addReaction(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Param('messageId') messageId: string,
    @Request() req: any,
    @Body() addReactionDto: AddReactionDto,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.addReaction(
        projectId,
        channelId,
        messageId,
        req.user.userId,
        addReactionDto,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (
        message.includes('not have access') ||
        message.includes('not a member') ||
        message.includes('does not belong')
      ) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to add reaction',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Delete('channels/:channelId/messages/:messageId/reactions')
  async removeReaction(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Param('messageId') messageId: string,
    @Query('emoji') emoji: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.removeReaction(
        projectId,
        channelId,
        messageId,
        req.user.userId,
        emoji,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (
        message.includes('not have access') ||
        message.includes('not a member') ||
        message.includes('does not belong')
      ) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to remove reaction',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('channels/:channelId/pins')
  async getPinnedMessages(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.getPinnedMessages(
        projectId,
        channelId,
        req.user.userId,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('not a member')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to fetch pinned messages',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('channels/:channelId/messages/bulk-metadata')
  async getBulkMetadata(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Query('message_ids') messageIds: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      const messageIdsArray = messageIds ? messageIds.split(',') : [];
      return await this.chatService.getBulkMetadata(
        projectId,
        channelId,
        messageIdsArray,
        req.user.userId,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('not a member')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to fetch bulk metadata',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
