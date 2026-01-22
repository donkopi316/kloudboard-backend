import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ChatService } from './chat.service';
import { CreateMessageDto } from './dto/create-message.dto';
import { MarkInboxReadDto } from './dto/mark-inbox-read.dto';

@Controller('api/chat')
@UseGuards(AuthGuard('jwt'))
export class ChatController {
  constructor(private chatService: ChatService) { }

  @Get('inbox')
  async getInbox(@Request() req: any) {
    try {
      return await this.chatService.getInbox(req.user.userId);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to fetch inbox';
      throw new HttpException(message, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  @Post('inbox/mark-read')
  async markAsRead(
    @Request() req: any,
    @Body() markAsReadDto: MarkInboxReadDto,
  ) {
    try {
      return await this.chatService.markAsRead(req.user.userId, markAsReadDto);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to update inbox',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('messages')
  async createMessage(
    @Request() req: any,
    @Body() createMessageDto: CreateMessageDto,
  ) {
    try {
      return await this.chatService.createMessage(
        req.user.userId,
        createMessageDto,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to create message',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
