import { Module } from '@nestjs/common';
import { BoardTemplatesController } from './board-templates.controller';
import { BoardTemplatesService } from './board-templates.service';
import { FirstPromoterService } from './firstpromoter.service';
import { FirstPromoterWebhookController } from './firstpromoter-webhook.controller';
import { SupabaseModule } from '../supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';
import { ProjectsModule } from '../projects/projects.module';

@Module({
  imports: [SupabaseModule, AuthModule, ProjectsModule],
  controllers: [BoardTemplatesController, FirstPromoterWebhookController],
  providers: [BoardTemplatesService, FirstPromoterService],
  exports: [BoardTemplatesService, FirstPromoterService],
})
export class BoardTemplatesModule {}
