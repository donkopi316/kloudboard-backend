import { Module } from '@nestjs/common';
import { EconomyController } from './economy.controller';
import { EconomyDotsWebhookController } from './economy-dots-webhook.controller';
import { EconomyService } from './economy.service';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';
import { SupabaseModule } from '../supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';
import { DotsModule } from '../dots/dots.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [SupabaseModule, AuthModule, DotsModule, NotificationsModule],
  controllers: [EconomyController, EconomyDotsWebhookController, WalletController],
  providers: [EconomyService, WalletService],
  exports: [EconomyService, WalletService],
})
export class EconomyModule { }
