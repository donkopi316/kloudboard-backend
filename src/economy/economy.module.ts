import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EconomyController } from './economy.controller';
import { EconomyDotsWebhookController } from './economy-dots-webhook.controller';
import { EconomyService } from './economy.service';
import { PayoutLinkRemindersService } from './payout-link-reminders.service';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';
import { SupabaseModule } from '../supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';
import { DotsModule } from '../dots/dots.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { EmailModule } from '../email/email.module';
import { StripeWebhookController } from '../stripe/stripe-webhook.controller';

@Module({
  imports: [ConfigModule, SupabaseModule, AuthModule, DotsModule, NotificationsModule, EmailModule],
  controllers: [EconomyController, EconomyDotsWebhookController, WalletController, StripeWebhookController],
  providers: [EconomyService, WalletService, PayoutLinkRemindersService],
  exports: [EconomyService, WalletService],
})
export class EconomyModule { }
