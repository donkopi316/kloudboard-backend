import {
  Controller,
  Post,
  Req,
  HttpException,
  HttpStatus,
  RawBodyRequest,
} from '@nestjs/common';
import { Request } from 'express';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';

@Controller('api/webhooks/stripe')
export class StripeWebhookController {
  private readonly stripe: Stripe;

  constructor(private readonly configService: ConfigService) {
    const secretKey = this.configService.get<string>('STRIPE_SECRET_KEY')?.trim();
    if (!secretKey) {
      throw new Error('STRIPE_SECRET_KEY must be set to use Stripe webhooks.');
    }
    this.stripe = new Stripe(secretKey);
  }

  @Post()
  async handle(@Req() req: RawBodyRequest<Request>) {
    const rawBody = req.rawBody;
    const bodyBuffer =
      rawBody instanceof Buffer
        ? rawBody
        : Buffer.from(typeof rawBody === 'string' ? rawBody : '');

    if (!bodyBuffer || bodyBuffer.length === 0) {
      throw new HttpException('Missing request body', HttpStatus.BAD_REQUEST);
    }

    const webhookSecret = this.configService.get<string>('STRIPE_WEBHOOK_SECRET')?.trim();
    if (!webhookSecret) {
      throw new HttpException(
        'Stripe webhook secret not configured (set STRIPE_WEBHOOK_SECRET).',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const signature = req.headers['stripe-signature'] as string | undefined;
    if (!signature) {
      throw new HttpException('Missing Stripe-Signature header', HttpStatus.UNAUTHORIZED);
    }

    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(bodyBuffer, signature, webhookSecret);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid webhook signature';
      throw new HttpException(message, HttpStatus.UNAUTHORIZED);
    }

    try {
      switch (event.type) {
        case 'payment_intent.succeeded': {
          const paymentIntent = event.data.object as Stripe.PaymentIntent;
          const id = paymentIntent.id;
          const amount = paymentIntent.amount;
          const userId = (paymentIntent.metadata?.wallet_deposit_user_id as string | undefined)?.trim();
          console.log('[Stripe webhook] payment_intent.succeeded', {
            id,
            amount,
            userId,
          });
          break;
        }
        default:
          // eslint-disable-next-line no-console
          console.log('[Stripe webhook] Unhandled event type', event.type);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Stripe webhook handler failed';
      // Return 200 to Stripe to avoid repeated retries for application-level errors.
      // Errors are logged for investigation.
      // eslint-disable-next-line no-console
      console.error('[Stripe webhook] Handler error:', message);
      return { ok: false };
    }

    return { ok: true };
  }
}

