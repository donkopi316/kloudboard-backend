import {
  Controller,
  Get,
  Logger,
  Post,
  Body,
  Patch,
  Delete,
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
import { UpdateMeetingDto } from './dto/update-meeting.dto';

@Controller('api/meetings')
@UseGuards(SupabaseAuthGuard)
export class MeetingsController {
  private readonly logger = new Logger(MeetingsController.name);

  constructor(private meetingsService: MeetingsService) { }

  @Get()
  async getMeetings(
    @Query('projectId') projectId: string,
    @Request() req: any,
  ) {
    const start = Date.now();
    if (!projectId) {
      throw new HttpException(
        'projectId query parameter is required',
        HttpStatus.BAD_REQUEST,
      );
    }

    try {
      if (!req.user || !req.user.userId) {
        this.logger.warn('[getMeetings] no req.user or userId');
        return { meetings: [] };
      }

      const authHeader = req.headers.authorization;
      const accessToken = authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7)
        : null;

      const result = await this.meetingsService.getMeetings(projectId, req.user.userId, accessToken);
      const duration = Date.now() - start;
      this.logger.log(`[getMeetings] projectId=${projectId} durationMs=${duration}`);
      return result;
    } catch (err) {
      this.logger.error(`[getMeetings] controller catch: ${err instanceof Error ? err.message : String(err)}`);
      const duration = Date.now() - start;
      this.logger.error(`[getMeetings] projectId=${projectId} failed after ${duration}ms`);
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
      const message = error instanceof Error ? error.message : String(error);
      const cause = (error as any)?.cause;
      const causeMessage = cause instanceof Error ? cause.message : String(cause ?? '');
      const isNetworkError =
        message.includes('EAI_AGAIN') ||
        message.includes('getaddrinfo') ||
        message.includes('fetch failed') ||
        causeMessage.includes('EAI_AGAIN') ||
        cause?.code === 'EAI_AGAIN' ||
        cause?.code === 'ENOTFOUND';

      if (message.toLowerCase().includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      if (isNetworkError) {
        throw new HttpException(
          'Database is temporarily unreachable. Please check your connection and try again.',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new HttpException(
        message || 'Failed to create meeting',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('sync-from-google')
  async syncFromGoogle(@Request() req: any) {
    const start = Date.now();
    if (!req.user?.userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    try {
      const result = await this.meetingsService.syncMeetingsDeletedInGoogleForUser(req.user.userId);
      const duration = Date.now() - start;
      this.logger.log(`[sync-from-google] userId=${req.user.userId} durationMs=${duration}, removed=${(result as any)?.removed ?? 'n/a'}`);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const duration = Date.now() - start;
      this.logger.error(`[sync-from-google] userId=${req.user.userId} failed after ${duration}ms: ${message}`);
      throw new HttpException(
        message || 'Failed to sync from Google Calendar',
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

  @Patch(':meetingId')
  async updateMeeting(
    @Param('meetingId') meetingId: string,
    @Request() req: any,
    @Body() updateMeetingDto: UpdateMeetingDto,
  ) {
    if (!req.user?.userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    try {
      return await this.meetingsService.updateMeeting(
        meetingId,
        req.user.userId,
        updateMeetingDto,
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
        message || 'Failed to update meeting',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Delete(':meetingId')
  async deleteMeeting(
    @Param('meetingId') meetingId: string,
    @Request() req: any,
  ) {
    if (!req.user?.userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    try {
      return await this.meetingsService.deleteMeeting(meetingId, req.user.userId);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('not have access')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to delete meeting',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
