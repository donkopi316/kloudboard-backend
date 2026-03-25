import {
  Controller,
  Post,
  Req,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request } from 'express';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from '../supabase/supabase.service';

@Controller('api/webhooks/firstpromoter')
export class FirstPromoterWebhookController {
  private readonly logger = new Logger(FirstPromoterWebhookController.name);
  private readonly webhookSecret: string | undefined;

  constructor(
    private readonly config: ConfigService,
    private readonly supabase: SupabaseService,
  ) {
    this.webhookSecret = this.config.get<string>('FIRSTPROMOTER_WEBHOOK_SECRET')?.trim();
  }

  @Post()
  async handle(@Req() req: Request) {
    // Verify webhook secret if configured
    if (this.webhookSecret) {
      const signature = req.headers['x-firstpromoter-signature'] as string | undefined;
      if (signature !== this.webhookSecret) {
        throw new HttpException('Invalid webhook signature', HttpStatus.UNAUTHORIZED);
      }
    }

    const event = req.body as {
      type?: string;
      data?: Record<string, any>;
    };

    if (!event?.type) {
      throw new HttpException('Missing event type', HttpStatus.BAD_REQUEST);
    }

    try {
      switch (event.type) {
        case 'sale_created': {
          await this.handleSaleCreated(event.data);
          break;
        }
        case 'promoter_accepted': {
          this.logger.log(`Promoter accepted: ${event.data?.email}`);
          break;
        }
        default:
          this.logger.log(`Unhandled FirstPromoter event: ${event.type}`);
      }
    } catch (err) {
      this.logger.error(`Webhook handler error: ${(err as Error).message}`);
      return { ok: false };
    }

    return { ok: true };
  }

  private async handleSaleCreated(data?: Record<string, any>) {
    if (!data) return;

    const promoterEmail = data.promoter_email || data.promoter?.email;
    const amount = data.amount;
    const currency = data.currency || 'USD';

    this.logger.log(`Sale created: promoter=${promoterEmail}, amount=${amount} ${currency}`);

    if (!promoterEmail) return;

    // Find the promoter user by email
    const service = this.supabase.getServiceClient();
    const { data: user } = await service
      .from('users')
      .select('id')
      .eq('email', promoterEmail)
      .maybeSingle();

    if (!user) {
      this.logger.warn(`Promoter user not found for email: ${promoterEmail}`);
      return;
    }

    // Create in-app notification
    const amountFormatted = typeof amount === 'number'
      ? `$${(amount / 100).toFixed(2)}`
      : `$${amount}`;

    await service.from('notifications').insert({
      user_id: user.id,
      type: 'affiliate_earning',
      title: 'You earned a commission!',
      body: `You earned ${amountFormatted} from your shared template.`,
      metadata: { amount, currency, promoter_email: promoterEmail },
    });
  }
}
