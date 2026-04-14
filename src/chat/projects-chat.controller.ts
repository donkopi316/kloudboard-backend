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
  UseInterceptors,
  BadRequestException,
  UploadedFile,
  StreamableFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { ChatService } from './chat.service';
import { ChatAccessService } from './chat-access.service';
import { CreateDmDto } from './dto/create-dm.dto';
import { CreateChannelDto } from './dto/create-channel.dto';
import { UpdateChannelDto } from './dto/update-channel.dto';
import { CreateChannelCategoryDto } from './dto/create-channel-category.dto';
import { UpdateChannelCategoryDto } from './dto/update-channel-category.dto';
import { ReorderChannelCategoriesDto } from './dto/reorder-channel-categories.dto';
import { ReorderChannelsSidebarDto } from './dto/reorder-channels-sidebar.dto';
import { CreateMessageDto } from './dto/create-message.dto';
import { UpdateMessageDto } from './dto/update-message.dto';
import { MarkInboxReadBulkDto } from './dto/mark-inbox-read-bulk.dto';
import { MarkInboxChannelReadDto } from './dto/mark-inbox-channel-read.dto';
import { AddReactionDto } from './dto/add-reaction.dto';
import { extractAccessToken } from '../common/utils/request.util';
import { SupabaseService } from '../supabase/supabase.service';
import { B2Service, B2Bucket, B2_BUCKETS } from '../storage/b2.service';

@Controller('api/projects/:projectId/chat')
@UseGuards(SupabaseAuthGuard)
export class ProjectsChatController {
  constructor(
    private chatService: ChatService,
    private supabaseService: SupabaseService,
    private b2Service: B2Service,
    private chatAccessService: ChatAccessService,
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

  @Post('channels/reorder')
  async reorderChannelsSidebar(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() dto: ReorderChannelsSidebarDto,
  ) {
    try {
      extractAccessToken(req);
      return await this.chatService.reorderChannelsSidebar(
        projectId,
        req.user.userId,
        dto,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (
        message.includes('not have access') ||
        message.includes('Only project owners')
      ) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to reorder channels',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('categories')
  async listChannelCategories(
    @Param('projectId') projectId: string,
    @Request() req: any,
  ) {
    try {
      extractAccessToken(req);
      return await this.chatService.listChannelCategories(
        projectId,
        req.user.userId,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not have access')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to list categories',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('categories/reorder')
  async reorderChannelCategories(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() dto: ReorderChannelCategoriesDto,
  ) {
    try {
      extractAccessToken(req);
      return await this.chatService.reorderChannelCategories(
        projectId,
        req.user.userId,
        dto,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('Only project owners')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to reorder categories',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('categories')
  async createChannelCategory(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() dto: CreateChannelCategoryDto,
  ) {
    try {
      extractAccessToken(req);
      return await this.chatService.createChannelCategory(
        projectId,
        req.user.userId,
        dto,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('Only project owners')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to create category',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Patch('categories/:categoryId')
  async updateChannelCategory(
    @Param('projectId') projectId: string,
    @Param('categoryId') categoryId: string,
    @Request() req: any,
    @Body() dto: UpdateChannelCategoryDto,
  ) {
    try {
      extractAccessToken(req);
      return await this.chatService.updateChannelCategory(
        projectId,
        categoryId,
        req.user.userId,
        dto,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('Only project owners')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to update category',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Delete('categories/:categoryId')
  async deleteChannelCategory(
    @Param('projectId') projectId: string,
    @Param('categoryId') categoryId: string,
    @Request() req: any,
  ) {
    try {
      extractAccessToken(req);
      return await this.chatService.deleteChannelCategory(
        projectId,
        categoryId,
        req.user.userId,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('Only project owners')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to delete category',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Patch('channels/:channelId')
  async updateChannel(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Request() req: any,
    @Body() updateChannelDto: UpdateChannelDto,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.updateChannel(
        projectId,
        channelId,
        req.user.userId,
        updateChannelDto,
        accessToken || undefined,
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (
        message.includes('not have access') ||
        message.includes('Only project owner') ||
        message.includes('Only project owners') ||
        message.includes('cannot be updated')
      ) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to update channel',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Delete('channels/:channelId')
  async deleteChannel(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.deleteChannel(
        projectId,
        channelId,
        req.user.userId,
        accessToken || undefined,
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const message = error instanceof Error ? error.message : '';
      throw new HttpException(
        message || 'Failed to delete channel',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('inbox')
  async getInbox(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Query('status') status?: 'read' | 'unread',
    @Query('minimal') minimal?: string,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      const minimalFlag = minimal === '1' || minimal === 'true';
      return await this.chatService.getInboxForProject(
        projectId,
        req.user.userId,
        status,
        accessToken || undefined,
        minimalFlag,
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

  @Post('inbox/mark-channel-read')
  async markInboxChannelRead(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() dto: MarkInboxChannelReadDto,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.markInboxChannelRead(
        projectId,
        req.user.userId,
        dto,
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
        message || 'Failed to mark channel as read',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('channels/:channelId/messages')
  async getMessages(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Request() req: any,
    @Query('limit') limit?: string,
    @Query('before_id') beforeId?: string,
    @Query('anchor_message_id') anchorMessageId?: string,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      const options: {
        limit?: number;
        before_id?: string;
        anchor_message_id?: string;
      } = {};
      if (limit != null && limit !== '') {
        const n = parseInt(limit, 10);
        if (!Number.isNaN(n)) options.limit = n;
      }
      if (anchorMessageId != null && anchorMessageId !== '') {
        options.anchor_message_id = anchorMessageId;
      } else if (beforeId != null && beforeId !== '') {
        options.before_id = beforeId;
      }
      return await this.chatService.getMessagesForChannel(
        projectId,
        channelId,
        req.user.userId,
        accessToken || undefined,
        Object.keys(options).length > 0 ? options : undefined,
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

  @Get('channels/:channelId/attachments')
  async getAttachments(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      const result = await this.chatService.getAttachmentsForChannel(
        projectId,
        channelId,
        req.user.userId,
        accessToken || undefined,
      );

      // Convert raw B2 URLs to presigned download URLs
      const bucket = B2_BUCKETS.CHAT_ATTACHMENTS;
      const signed = await Promise.all(
        result.attachments.map(async (att) => {
          try {
            const parsed = new URL(att.url.trim());
            const pathParts = parsed.pathname.replace(/^\//, '').split('/').filter(Boolean);
            let key: string | null = null;
            if (pathParts[0] === 'file' && pathParts[1] === bucket && pathParts.length >= 3) {
              key = pathParts.slice(2).join('/');
            } else if (pathParts[0] === bucket && pathParts.length >= 2) {
              key = pathParts.slice(1).join('/');
            }
            if (key) {
              const signedUrl = await this.b2Service.getSignedDownloadUrl(bucket, key);
              return { ...att, url: signedUrl };
            }
          } catch {
            // If URL parsing or signing fails, return as-is
          }
          return att;
        }),
      );

      return { attachments: signed };
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('not a member')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to fetch attachments',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('channels/:channelId/attachments/:messageId/image')
  async getMessageAttachmentImage(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Param('messageId') messageId: string,
    @Request() req: any,
  ) {
    try {
      const attachmentUrl = await this.chatService.getMessageAttachmentUrl(
        projectId,
        channelId,
        messageId,
        req.user.userId,
      );
      if (!attachmentUrl) {
        throw new HttpException('Attachment not found', HttpStatus.NOT_FOUND);
      }
      let parsed: URL;
      try {
        parsed = new URL(attachmentUrl.trim());
      } catch {
        throw new BadRequestException('Invalid attachment URL');
      }
      const pathParts = parsed.pathname.replace(/^\//, '').split('/').filter(Boolean);
      // B2 URL can be /bucket/key or /file/bucket/key (native B2 style)
      const bucket = B2_BUCKETS.CHAT_ATTACHMENTS;
      let key: string;
      if (pathParts[0] === 'file' && pathParts[1] === bucket && pathParts.length >= 3) {
        key = pathParts.slice(2).join('/');
      } else if (pathParts[0] === bucket && pathParts.length >= 2) {
        key = pathParts.slice(1).join('/');
      } else {
        throw new BadRequestException('Invalid attachment path');
      }
      const { buffer, contentType } = await this.b2Service.getObjectBuffer(bucket, key);
      return new StreamableFile(buffer, {
        type: contentType || 'image/jpeg',
        disposition: 'inline',
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof BadRequestException) throw error;
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found') || (error as any)?.status === 404) {
        throw new HttpException(message || 'Not found', HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('not a member')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to load attachment image',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('channels/:channelId/attachments/:messageId/download')
  async downloadMessageAttachment(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Param('messageId') messageId: string,
    @Request() req: any,
  ) {
    try {
      const attachmentUrl = await this.chatService.getMessageAttachmentUrl(
        projectId,
        channelId,
        messageId,
        req.user.userId,
      );
      if (!attachmentUrl) {
        throw new HttpException('Attachment not found', HttpStatus.NOT_FOUND);
      }
      let parsed: URL;
      try {
        parsed = new URL(attachmentUrl.trim());
      } catch {
        throw new BadRequestException('Invalid attachment URL');
      }
      const pathParts = parsed.pathname.replace(/^\//, '').split('/').filter(Boolean);
      const bucket = B2_BUCKETS.CHAT_ATTACHMENTS;
      let key: string;
      if (pathParts[0] === 'file' && pathParts[1] === bucket && pathParts.length >= 3) {
        key = pathParts.slice(2).join('/');
      } else if (pathParts[0] === bucket && pathParts.length >= 2) {
        key = pathParts.slice(1).join('/');
      } else {
        throw new BadRequestException('Invalid attachment path');
      }
      const { buffer, contentType } = await this.b2Service.getObjectBuffer(bucket, key);
      return new StreamableFile(buffer, {
        type: contentType || 'application/octet-stream',
        disposition: 'attachment',
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof BadRequestException) throw error;
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found') || (error as any)?.status === 404) {
        throw new HttpException(message || 'Not found', HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('not a member')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to download attachment',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('attachments/proxy')
  async proxyAttachmentImage(
    @Param('projectId') projectId: string,
    @Query('url') urlParam: string,
    @Request() req: any,
  ) {
    try {
      if (!urlParam || typeof urlParam !== 'string') {
        throw new BadRequestException('Missing url');
      }
      let parsed: URL;
      try {
        parsed = new URL(urlParam.trim());
      } catch {
        throw new BadRequestException('Invalid url');
      }
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new BadRequestException('Invalid protocol');
      }
      const host = parsed.hostname.toLowerCase();
      if (!host.includes('backblazeb2.com')) {
        throw new BadRequestException('Origin not allowed');
      }
      const pathParts = parsed.pathname.replace(/^\//, '').split('/').filter(Boolean);
      const allowedBuckets: B2Bucket[] = [
        B2_BUCKETS.CHAT_ATTACHMENTS,
        B2_BUCKETS.DRIVE_FILES,
        B2_BUCKETS.DOCUMENT_IMAGES,
      ];

      let bucket: B2Bucket;
      let key: string;

      // Supported pathname formats:
      // - /<bucket>/<key...>
      // - /file/<bucket>/<key...>
      if (pathParts[0] === 'file') {
        const candidateBucket = pathParts[1] as B2Bucket | undefined;
        if (!candidateBucket || !allowedBuckets.includes(candidateBucket)) {
          throw new BadRequestException('Origin not allowed');
        }
        if (pathParts.length < 3) {
          throw new BadRequestException('Invalid attachment path');
        }
        bucket = candidateBucket;
        key = pathParts.slice(2).join('/');
      } else {
        const candidateBucket = pathParts[0] as B2Bucket | undefined;
        if (!candidateBucket || !allowedBuckets.includes(candidateBucket)) {
          throw new BadRequestException('Origin not allowed');
        }
        if (pathParts.length < 2) {
          throw new BadRequestException('Invalid attachment path');
        }
        bucket = candidateBucket;
        key = pathParts.slice(1).join('/');
      }

      await this.chatAccessService.verifyProjectAccess(projectId, req.user.userId);

      const { buffer, contentType } = await this.b2Service.getObjectBuffer(bucket, key);

      // Ensure we serve the right type even if B2 didn't return one.
      const fallbackContentType = (() => {
        const lower = key.toLowerCase();
        if (lower.endsWith('.mp4')) return 'video/mp4';
        if (lower.endsWith('.webm')) return 'video/webm';
        if (lower.endsWith('.mov')) return 'video/quicktime';
        if (lower.endsWith('.avi')) return 'video/x-msvideo';
        if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
        if (lower.endsWith('.png')) return 'image/png';
        if (lower.endsWith('.gif')) return 'image/gif';
        if (lower.endsWith('.webp')) return 'image/webp';
        if (lower.endsWith('.svg')) return 'image/svg+xml';
        return 'application/octet-stream';
      })();
      const resolvedContentType = contentType || fallbackContentType;
      return new StreamableFile(buffer, {
        type: resolvedContentType,
        disposition: 'inline',
      });
    } catch (error) {
      if (error instanceof BadRequestException || (error as any).status === 400) {
        throw error;
      }
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found') || (error as any).status === 404) {
        throw new HttpException(message || 'Not found', HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('not a member')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to proxy attachment',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('channels/:channelId/attachments')
  @UseInterceptors(FileInterceptor('file'))
  async uploadAttachment(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Request() req: any,
    @UploadedFile() file: Express.Multer.File,
    @Query('upload_only') uploadOnly?: string,
  ) {
    if (!file) {
      throw new BadRequestException('No file provided');
    }
    try {
      const accessToken = extractAccessToken(req);
      const userId = req.user.userId;
      const key = `${projectId}/${channelId}/${userId}/${Date.now()}-${(file.originalname || 'file').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const result = await this.b2Service.uploadFile(
        B2_BUCKETS.CHAT_ATTACHMENTS,
        key,
        file.buffer,
        file.mimetype || 'application/octet-stream',
        { skipTypeValidation: false },
      );

      // If upload_only=true, just return the URL without creating a message
      if (uploadOnly === 'true') {
        return { url: result.url };
      }

      const fileName = file.originalname || 'file';
      const clientId = req.body?.client_id || undefined;
      const createMessageDto: CreateMessageDto = {
        channelId,
        content: `📎 ${fileName}`,
        attachments: [result.url],
        client_id: clientId,
      };
      return await this.chatService.createMessageForProject(
        projectId,
        userId,
        createMessageDto,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (error instanceof BadRequestException) {
        throw error;
      }
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access') || message.includes('not a member')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to upload attachment',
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

  @Post('channels/:channelId/messages/:messageId/pin')
  async pinMessage(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Param('messageId') messageId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.pinMessage(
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
        message || 'Failed to pin message',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Delete('channels/:channelId/messages/:messageId/pin')
  async unpinMessage(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Param('messageId') messageId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.chatService.unpinMessage(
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
        message || 'Failed to unpin message',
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

  @Get('gifs/search')
  async searchGifs(
    @Param('projectId') _projectId: string,
    @Request() _req: any,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
  ) {
    try {
      const n = limit ? parseInt(limit, 10) : undefined;
      const safeLimit = Number.isNaN(n as number) ? undefined : n;
      return await this.chatService.searchGifs(q, safeLimit);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      throw new HttpException(
        message || 'Failed to search GIFs',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
