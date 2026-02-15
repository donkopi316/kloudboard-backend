import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { DeadlineRemindersService } from './deadline-reminders.service';
import { SupabaseModule } from '../supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [SupabaseModule, AuthModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, DeadlineRemindersService],
  exports: [NotificationsService],
})
export class NotificationsModule { }
