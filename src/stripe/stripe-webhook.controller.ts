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
import { StripeService } from './stripe.service';

@Controller('api/webhooks/stripe')
export class StripeWebhookController {
  private readonly stripe: Stripe;

  constructor(
    private readonly configService: ConfigService,
    private readonly stripeService: StripeService,
  ) {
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
        case 'checkout.session.completed': {
          const session = event.data.object as Stripe.Checkout.Session;
          await this.stripeService.handleCheckoutCompleted(session);
          break;
        }

        case 'customer.subscription.created':
        case 'customer.subscription.updated': {
          const sub = event.data.object as Stripe.Subscription;
          await this.stripeService.handleSubscriptionCreatedOrUpdated(sub);
          break;
        }

        case 'customer.subscription.deleted': {
          const sub = event.data.object as Stripe.Subscription;
          await this.stripeService.handleSubscriptionDeleted(sub);
          break;
        }

        case 'invoice.payment_failed': {
          const invoice = event.data.object as Stripe.Invoice;
          await this.stripeService.handlePaymentFailed(invoice);
          break;
        }

        case 'payment_intent.succeeded': {
          const paymentIntent = event.data.object as Stripe.PaymentIntent;
          const userId = paymentIntent.metadata?.wallet_deposit_user_id?.trim();
          console.log('[Stripe webhook] payment_intent.succeeded', {
            id: paymentIntent.id,
            amount: paymentIntent.amount,
            userId,
          });
          break;
        }

        default:
          console.log('[Stripe webhook] Unhandled event type', event.type);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Stripe webhook handler failed';
      console.error('[Stripe webhook] Handler error:', message);
      return { ok: false };
    }

    return { ok: true };
  }
}
