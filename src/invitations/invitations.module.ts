import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { InvitationsController } from './invitations.controller';
import { InvitationsPublicController } from './invitations-public.controller';
import { InvitationsService } from './invitations.service';
import { SupabaseModule } from '../supabase/supabase.module';
import { StripeModule } from '../stripe/stripe.module';

@Module({
  imports: [SupabaseModule, AuthModule, StripeModule],
  controllers: [InvitationsController, InvitationsPublicController],
  providers: [InvitationsService],
  exports: [InvitationsService],
})
export class InvitationsModule {}
