import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Request,
  Param,
  Query,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '@nestjs/passport';
import { DocumentsService } from './documents.service';
import { CreateCommentDto } from './dto/create-comment.dto';
import { CreateCommentReplyDto } from './dto/create-comment-reply.dto';

@Controller('api/documents')
@UseGuards(AuthGuard('jwt'))
export class DocumentsController {
  constructor(private documentsService: DocumentsService) { }

  @Get(':documentId/comments')
  async getComments(
    @Param('documentId') documentId: string,
    @Query('markId') markId?: string,
  ) {
    try {
      return await this.documentsService.getComments(documentId, markId);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to fetch comments',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post(':documentId/comments')
  async createComment(
    @Request() req: any,
    @Param('documentId') documentId: string,
    @Body() createCommentDto: CreateCommentDto,
  ) {
    try {
      return await this.documentsService.createComment(
        req.user.userId,
        documentId,
        createCommentDto,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to create comment',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post(':documentId/comments/:commentId/replies')
  async createCommentReply(
    @Request() req: any,
    @Param('documentId') documentId: string,
    @Param('commentId') commentId: string,
    @Body() createReplyDto: CreateCommentReplyDto,
  ) {
    try {
      return await this.documentsService.createCommentReply(
        req.user.userId,
        documentId,
        commentId,
        createReplyDto,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to create reply',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('images')
  @UseInterceptors(FileInterceptor('file'))
  async uploadImage(
    @Request() req: any,
    @UploadedFile() file: any,
    @Query('documentId') documentId: string,
  ) {
    if (!documentId) {
      throw new BadRequestException('documentId query parameter is required');
    }

    try {
      return await this.documentsService.uploadImage(
        req.user.userId,
        file,
        documentId,
      );
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      const message =
        error instanceof Error ? error.message : 'Failed to upload image';
      throw new HttpException(message, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }
}
