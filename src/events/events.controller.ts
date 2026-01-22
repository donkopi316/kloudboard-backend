import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  UseGuards,
  Request,
  Param,
  Query,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { EventsService } from './events.service';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { extractAccessToken } from '../common/utils/request.util';

@Controller('api/events')
@UseGuards(SupabaseAuthGuard)
export class EventsController {
  constructor(private eventsService: EventsService) { }

  @Get()
  async getEvents(@Query('projectId') projectId: string, @Request() req: any) {
    if (!projectId) {
      throw new HttpException(
        'projectId query parameter is required',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (!req.user?.userId) {
      return { events: [] };
    }

    const accessToken = extractAccessToken(req);
    return await this.eventsService.getEvents(projectId, req.user.userId, accessToken);
  }

  @Post()
  async createEvent(
    @Query('projectId') projectId: string,
    @Request() req: any,
    @Body() createEventDto: CreateEventDto,
  ) {
    if (!projectId) {
      throw new HttpException(
        'projectId query parameter is required',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (!req.user?.userId) {
      throw new HttpException('User not authenticated', HttpStatus.UNAUTHORIZED);
    }

    try {
      const accessToken = extractAccessToken(req);
      return await this.eventsService.createEvent(
        projectId,
        req.user.userId,
        createEventDto,
        accessToken,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not have access') || message.includes('do not have access')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      if (error instanceof HttpException) {
        throw error;
      }
      throw new HttpException(
        message || 'Failed to create event',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Put(':eventId')
  async updateEvent(
    @Param('eventId') eventId: string,
    @Request() req: any,
    @Body() updateEventDto: UpdateEventDto,
  ) {
    if (!req.user?.userId) {
      throw new HttpException('User not authenticated', HttpStatus.UNAUTHORIZED);
    }

    try {
      const accessToken = extractAccessToken(req);
      return await this.eventsService.updateEvent(
        eventId,
        req.user.userId,
        updateEventDto,
        accessToken,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('only update')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      if (error instanceof HttpException) {
        throw error;
      }
      throw new HttpException(
        message || 'Failed to update event',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Delete(':eventId')
  async deleteEvent(@Param('eventId') eventId: string, @Request() req: any) {
    if (!req.user?.userId) {
      throw new HttpException('User not authenticated', HttpStatus.UNAUTHORIZED);
    }

    try {
      const accessToken = extractAccessToken(req);
      return await this.eventsService.deleteEvent(eventId, req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('only delete')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      if (error instanceof HttpException) {
        throw error;
      }
      throw new HttpException(
        message || 'Failed to delete event',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

}
