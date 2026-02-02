import { Module } from '@nestjs/common';
import { OnboardingController } from './onboarding.controller';
import { SupabaseModule } from '../supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [SupabaseModule, AuthModule],
  controllers: [OnboardingController],
})
export class OnboardingModule {}
