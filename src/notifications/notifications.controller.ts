import {
  Controller,
  Get,
  Put,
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
import { NotificationsService } from './notifications.service';
import { UpdateNotificationPreferencesDto } from './dto/update-notification-preferences.dto';
import { CreateNotificationSelfDto } from './dto/create-notification-self.dto';

@Controller('api/notifications')
@UseGuards(SupabaseAuthGuard)
export class NotificationsController {
  constructor(private notificationsService: NotificationsService) { }

  @Get()
  async getNotifications(
    @Request() req: any,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('bypassRLS') bypassRLS?: string,
  ) {
    try {
      const limitNum = limit ? parseInt(limit, 10) : 20;
      const offsetNum = offset ? parseInt(offset, 10) : 0;
      const bypass = bypassRLS === 'true';
      return await this.notificationsService.getNotifications(
        req.user.userId,
        limitNum,
        offsetNum,
        bypass,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      throw new HttpException(
        message || 'Failed to fetch notifications',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('self')
  async createForSelf(@Request() req: any, @Body() dto: CreateNotificationSelfDto) {
    if (!req.user?.userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    try {
      const result = await this.notificationsService.createNotification({
        userId: req.user.userId,
        type: dto.type,
        title: dto.title,
        message: dto.message,
        link: dto.link ?? undefined,
        metadata: dto.metadata && typeof dto.metadata === 'object' ? dto.metadata : undefined,
      });
      if (!result) {
        return { id: null, created: false };
      }
      return { id: result.id, created: true };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const message = error instanceof Error ? error.message : '';
      throw new HttpException(
        message || 'Failed to create notification',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('unread-count')
  async getUnreadCount(@Request() req: any, @Query('bypassRLS') bypassRLS?: string) {
    try {
      const bypass = bypassRLS === 'true';
      return await this.notificationsService.getUnreadCount(req.user.userId, bypass);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      throw new HttpException(
        message || 'Failed to fetch unread count',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post(':notificationId/mark-read')
  async markAsRead(
    @Param('notificationId') notificationId: string,
    @Request() req: any,
    @Query('bypassRLS') bypassRLS?: string,
  ) {
    try {
      const bypass = bypassRLS === 'true';
      return await this.notificationsService.markAsRead(
        req.user.userId,
        notificationId,
        bypass,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('Unauthorized')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      throw new HttpException(
        message || 'Failed to update notification',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('mark-all-read')
  async markAllAsRead(@Request() req: any, @Query('bypassRLS') bypassRLS?: string) {
    try {
      const bypass = bypassRLS === 'true';
      return await this.notificationsService.markAllAsRead(req.user.userId, bypass);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      throw new HttpException(
        message || 'Failed to update notifications',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('preferences')
  async getPreferences(@Request() req: any, @Query('bypassRLS') bypassRLS?: string) {
    try {
      if (!req.user || !req.user.userId) {
        return {
          preferences: {
            user_id: req.user?.userId || null,
            chat_audio_all_messages: false,
            chat_audio_replies: true,
            chat_audio_mentions: true,
            chat_audio_starred_channels: true,
            chat_audio_direct_messages: true,
            chat_desktop_enabled: true,
            notif_chat_mentions: true,
            notif_payment_requests: true,
            notif_added_to_card: true,
            notif_deadline_reminders: true,
            notif_system_messages: true,
            notif_payment_confirmations: true,
            notif_meeting_invitations: true,
            notif_task_assignments: true,
            notif_project_updates: true,
            email_high_priority: true,
            email_medium_priority: true,
            email_low_priority: false,
            email_digest_frequency: 'daily',
            audio_enabled: true,
            audio_volume: 0.25,
          }
        };
      }

      const authHeader = req.headers.authorization;
      const accessToken = authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7)
        : null;

      const bypass = bypassRLS === 'true';

      try {
        return await this.notificationsService.getPreferences(req.user.userId, accessToken, bypass);
      } catch {
        return {
          preferences: {
            user_id: req.user.userId,
            chat_audio_all_messages: false,
            chat_audio_replies: true,
            chat_audio_mentions: true,
            chat_audio_starred_channels: true,
            chat_audio_direct_messages: true,
            chat_desktop_enabled: true,
            notif_chat_mentions: true,
            notif_payment_requests: true,
            notif_added_to_card: true,
            notif_deadline_reminders: true,
            notif_system_messages: true,
            notif_payment_confirmations: true,
            notif_meeting_invitations: true,
            notif_task_assignments: true,
            notif_project_updates: true,
            email_high_priority: true,
            email_medium_priority: true,
            email_low_priority: false,
            email_digest_frequency: 'daily',
            audio_enabled: true,
            audio_volume: 0.25,
          }
        };
      }
    } catch {
      return {
        preferences: {
          user_id: req.user?.userId || null,
          chat_audio_all_messages: false,
          chat_audio_replies: true,
          chat_audio_mentions: true,
          chat_audio_starred_channels: true,
          chat_audio_direct_messages: true,
          chat_desktop_enabled: true,
          notif_chat_mentions: true,
          notif_payment_requests: true,
          notif_added_to_card: true,
          notif_deadline_reminders: true,
          notif_system_messages: true,
          notif_payment_confirmations: true,
          notif_meeting_invitations: true,
          notif_task_assignments: true,
          notif_project_updates: true,
          email_high_priority: true,
          email_medium_priority: true,
          email_low_priority: false,
          email_digest_frequency: 'daily',
          audio_enabled: true,
          audio_volume: 0.25,
        }
      };
    }
  }

  @Put('preferences')
  async updatePreferences(
    @Request() req: any,
    @Body() updatePreferencesDto: UpdateNotificationPreferencesDto,
    @Query('bypassRLS') bypassRLS?: string,
  ) {
    try {
      const bypass = bypassRLS === 'true';
      const authHeader = req.headers?.authorization;
      const accessToken =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7)
          : null;
      return await this.notificationsService.updatePreferences(
        req.user.userId,
        updatePreferencesDto,
        bypass,
        accessToken,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      throw new HttpException(
        message || 'Failed to update preferences',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
