import { Module } from '@nestjs/common';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { StagesController } from './stages.controller';
import { StagesService } from './stages.service';
import { SupabaseModule } from '../supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';
import { EmailModule } from '../email/email.module';

@Module({
  imports: [SupabaseModule, AuthModule, EmailModule],
  controllers: [ProjectsController, StagesController],
  providers: [ProjectsService, StagesService],
  exports: [ProjectsService, StagesService],
})
export class ProjectsModule { }
