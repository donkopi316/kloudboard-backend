import { Module } from '@nestjs/common';
import { OnboardingController } from './onboarding.controller';
import { OnboardingFreelancerController } from './onboarding-freelancer.controller';
import { SupabaseModule } from '../supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';
import { DotsModule } from '../dots/dots.module';

@Module({
  imports: [SupabaseModule, AuthModule, DotsModule],
  controllers: [OnboardingController, OnboardingFreelancerController],
})
export class OnboardingModule {}
