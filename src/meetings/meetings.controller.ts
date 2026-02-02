import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Request,
  Param,
  Query,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { MeetingsService } from './meetings.service';
import { CreateMeetingDto } from './dto/create-meeting.dto';

@Controller('api/meetings')
@UseGuards(SupabaseAuthGuard)
export class MeetingsController {
  constructor(private meetingsService: MeetingsService) { }

  @Get()
  async getMeetings(
    @Query('projectId') projectId: string,
    @Request() req: any,
  ) {
    if (!projectId) {
      throw new HttpException(
        'projectId query parameter is required',
        HttpStatus.BAD_REQUEST,
      );
    }

    try {
      if (!req.user || !req.user.userId) {
        return { meetings: [] };
      }

      const authHeader = req.headers.authorization;
      const accessToken = authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7)
        : null;

      return await this.meetingsService.getMeetings(projectId, req.user.userId, accessToken);
    } catch {
      return { meetings: [] };
    }
  }

  @Post()
  async createMeeting(
    @Query('projectId') projectId: string,
    @Request() req: any,
    @Body() createMeetingDto: CreateMeetingDto,
  ) {
    if (!projectId) {
      throw new HttpException(
        'projectId query parameter is required',
        HttpStatus.BAD_REQUEST,
      );
    }

    try {
      return await this.meetingsService.createMeeting(
        projectId,
        req.user.userId,
        createMeetingDto,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.toLowerCase().includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to create meeting',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get(':meetingId')
  async getMeeting(@Param('meetingId') meetingId: string) {
    try {
      return await this.meetingsService.getMeeting(meetingId);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to fetch meeting',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
