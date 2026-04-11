import { Module } from '@nestjs/common';
import { SocialAuthController } from './social-auth.controller';
import { SocialCallbackController } from './social-callback.controller';
import { InstagramMetaCallbackController } from './instagram-meta-callback.controller';
import { NangoWebhookController } from './nango-webhook.controller';
import { SocialStatsService } from './social-stats.service';
import { NangoService } from './nango.service';
import { TwitterOAuthStateService } from './twitter-oauth-state.service';
import { AuthModule } from '../auth/auth.module';
import { SupabaseModule } from '../supabase/supabase.module';

@Module({
  imports: [AuthModule, SupabaseModule],
  controllers: [
    SocialAuthController,
    SocialCallbackController,
    InstagramMetaCallbackController,
    NangoWebhookController,
  ],
  providers: [SocialStatsService, NangoService, TwitterOAuthStateService],
})
export class SocialModule { }
