import { Module } from '@nestjs/common';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { StagesController } from './stages.controller';
import { StagesService } from './stages.service';
import { BoardsController } from './boards.controller';
import { LabelsController } from './labels.controller';
import { TemplatesController } from './templates.controller';
import { PaymentProfilesController } from './payment-profiles.controller';
import { TeamPayoutConfigController } from './team-payout-config.controller';
import { VideosController } from './videos.controller';
import { PermissionsRoleController } from './permissions-role.controller';
import { SupabaseModule } from '../supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';
import { EmailModule } from '../email/email.module';
import { StorageModule } from '../storage/storage.module';
import { EconomyModule } from '../economy/economy.module';
import { MeetingsModule } from '../meetings/meetings.module';
import { EventsModule } from '../events/events.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [SupabaseModule, AuthModule, EmailModule, StorageModule, EconomyModule, NotificationsModule, MeetingsModule, EventsModule],
  controllers: [
    ProjectsController,
    StagesController,
    BoardsController,
    LabelsController,
    TemplatesController,
    PaymentProfilesController,
    TeamPayoutConfigController,
    VideosController,
    PermissionsRoleController,
  ],
  providers: [ProjectsService, StagesService],
  exports: [ProjectsService, StagesService],
})
export class ProjectsModule { }
