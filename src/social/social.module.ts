import { Module } from '@nestjs/common';
import { SocialAuthController } from './social-auth.controller';
import { SocialCallbackController } from './social-callback.controller';
import { SocialStatsService } from './social-stats.service';
import { AuthModule } from '../auth/auth.module';
import { SupabaseModule } from '../supabase/supabase.module';

@Module({
  imports: [AuthModule, SupabaseModule],
  controllers: [SocialAuthController, SocialCallbackController],
  providers: [SocialStatsService],
})
export class SocialModule {}
