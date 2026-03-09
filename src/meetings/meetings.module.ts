import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MeetingsController } from './meetings.controller';
import { MeetingsService } from './meetings.service';
import { GoogleCalendarService } from './google-calendar.service';
import { GoogleTasksService } from './google-tasks.service';
import { SupabaseModule } from '../supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [ConfigModule, SupabaseModule, AuthModule, NotificationsModule],
  controllers: [MeetingsController],
  providers: [MeetingsService, GoogleCalendarService, GoogleTasksService],
  exports: [MeetingsService, GoogleTasksService],
})
export class MeetingsModule { }
