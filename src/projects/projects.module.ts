import { Module } from '@nestjs/common';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { StagesController } from './stages.controller';
import { StagesService } from './stages.service';
import { SupabaseModule } from '../supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [SupabaseModule, AuthModule],
  controllers: [ProjectsController, StagesController],
  providers: [ProjectsService, StagesService],
  exports: [ProjectsService, StagesService],
})
export class ProjectsModule { }
