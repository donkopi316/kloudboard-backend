import { Module } from '@nestjs/common';
import { SocialAuthController } from './social-auth.controller';
import { SocialCallbackController } from './social-callback.controller';
import { SocialStatsService } from './social-stats.service';
import { TwitterOAuthStateService } from './twitter-oauth-state.service';
import { AuthModule } from '../auth/auth.module';
import { SupabaseModule } from '../supabase/supabase.module';

@Module({
  imports: [AuthModule, SupabaseModule],
  controllers: [SocialAuthController, SocialCallbackController],
  providers: [SocialStatsService, TwitterOAuthStateService],
})
export class SocialModule { }
