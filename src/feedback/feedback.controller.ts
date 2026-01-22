import {
  Body,
  Controller,
  HttpException,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { CreateFeedbackDto } from './dto/create-feedback.dto';
import { FeedbackService } from './feedback.service';

@Controller('api/feedback')
export class FeedbackController {
  constructor(private readonly feedbackService: FeedbackService) { }

  @Post()
  @UseGuards(SupabaseAuthGuard)
  async create(@Body() body: CreateFeedbackDto, @Req() req: any) {
    try {
      const userId = req?.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }

      const message = body.message?.trim();
      if (!message) {
        throw new HttpException('Message is required', HttpStatus.BAD_REQUEST);
      }

      const userAgent = req?.headers?.['user-agent'] || '';
      const pageUrl = body.pageUrl || '';

      const data = await this.feedbackService.createFeedback({
        userId,
        message,
        pageUrl,
        userAgent,
      });

      return { success: true, data };
    } catch (error: any) {
      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(
        { error: 'Failed to save feedback' },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
