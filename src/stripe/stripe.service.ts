import { Injectable, ForbiddenException, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from '../supabase/supabase.service';
import Stripe from 'stripe';

@Injectable()
export class StripeService {
  private readonly stripe: Stripe;

  private readonly proMonthlyPriceId: string;
  private readonly proAnnualPriceId: string;

  private readonly storagePriceIds: Record<string, string>;
  private readonly tokenPriceIds: Record<string, string>;
  private readonly tokenCounts: Record<string, number> = {
    '10k': 10000,
    '50k': 50000,
    '250k': 250000,
    '1m': 1000000,
  };

  constructor(
    private readonly configService: ConfigService,
    private readonly supabaseService: SupabaseService,
  ) {
    this.stripe = new Stripe(this.configService.get<string>('STRIPE_SECRET_KEY')!.trim());

    this.proMonthlyPriceId = this.configService.get<string>('STRIPE_PRO_MONTHLY_PRICE_ID')!;
    this.proAnnualPriceId = this.configService.get<string>('STRIPE_PRO_ANNUAL_PRICE_ID')!;

    this.storagePriceIds = {
      '1tb': this.configService.get<string>('STRIPE_STORAGE_1TB_PRICE_ID')!,
      '2tb': this.configService.get<string>('STRIPE_STORAGE_2TB_PRICE_ID')!,
      '3tb': this.configService.get<string>('STRIPE_STORAGE_3TB_PRICE_ID')!,
      '4tb': this.configService.get<string>('STRIPE_STORAGE_4TB_PRICE_ID')!,
      '5tb': this.configService.get<string>('STRIPE_STORAGE_5TB_PRICE_ID')!,
      '10tb': this.configService.get<string>('STRIPE_STORAGE_10TB_PRICE_ID')!,
    };

    this.tokenPriceIds = {
      '10k': this.configService.get<string>('STRIPE_TOKENS_10K_PRICE_ID')!,
      '50k': this.configService.get<string>('STRIPE_TOKENS_50K_PRICE_ID')!,
      '250k': this.configService.get<string>('STRIPE_TOKENS_250K_PRICE_ID')!,
      '1m': this.configService.get<string>('STRIPE_TOKENS_1M_PRICE_ID')!,
    };
  }

  private getFrontendUrl(): string {
    return (
      this.configService.get<string>('FRONTEND_URL') ||
      this.configService.get<string>('NEXT_PUBLIC_BASE_URL') ||
      'http://localhost:3000'
    );
  }

  private async getOrCreateStripeCustomer(userId: string, email: string): Promise<string> {
    const supabase = this.supabaseService.getServiceClient();
    const { data: user } = await supabase
      .from('users')
      .select('stripe_customer_id')
      .eq('id', userId)
      .maybeSingle();

    // Verify existing customer still exists in Stripe (may be stale from a different key/mode)
    if (user?.stripe_customer_id) {
      try {
        await this.stripe.customers.retrieve(user.stripe_customer_id);
        return user.stripe_customer_id;
      } catch {
        // Customer doesn't exist in current Stripe account — create a new one
      }
    }

    const customer = await this.stripe.customers.create({
      email,
      metadata: { user_id: userId },
    });

    await supabase
      .from('users')
      .update({ stripe_customer_id: customer.id })
      .eq('id', userId);

    return customer.id;
  }

  private async countUserSeats(userId: string): Promise<number> {
    const supabase = this.supabaseService.getServiceClient();

    // Get all projects owned by this user
    const { data: ownedProjects } = await supabase
      .from('projects')
      .select('id')
      .eq('user_id', userId);

    if (!ownedProjects?.length) return 1; // At minimum, the owner counts as 1 seat

    const projectIds = ownedProjects.map((p) => p.id);

    // Count unique non-guest members across all owned projects (including the owner)
    const { data: members } = await supabase
      .from('project_members')
      .select('user_id, role_tier')
      .in('project_id', projectIds)
      .neq('role_tier', 'guest');

    if (!members?.length) return 1;

    const uniqueUserIds = new Set(members.map((m) => m.user_id));
    return Math.max(uniqueUserIds.size, 1);
  }

  /**
   * Recounts seats for a project owner and updates their Stripe subscription quantity.
   * - Adding seats: charges prorated amount immediately via a new invoice
   * - Removing seats: credits prorated amount on the next invoice
   */
  async syncSeatsForProjectOwner(projectId: string, memberRemoved = false): Promise<void> {
    const supabase = this.supabaseService.getServiceClient();

    const { data: project } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .maybeSingle();

    if (!project?.user_id) return;

    const { data: owner } = await supabase
      .from('users')
      .select('subscription_status, stripe_customer_id')
      .eq('id', project.user_id)
      .maybeSingle();

    if (owner?.subscription_status !== 'active' || !owner.stripe_customer_id) return;

    const newSeatCount = await this.countUserSeats(project.user_id);

    const subscriptions = await this.stripe.subscriptions.list({
      customer: owner.stripe_customer_id,
      status: 'active',
      limit: 10,
    });

    const proSub = subscriptions.data.find((sub) => {
      const priceId = sub.items.data[0]?.price?.id;
      return priceId && this.isProPrice(priceId);
    });

    if (!proSub) return;

    const subItem = proSub.items.data[0];
    if (subItem.quantity === newSeatCount) return;

    await this.stripe.subscriptions.update(proSub.id, {
      items: [{ id: subItem.id, quantity: newSeatCount }],
      // Adding seats: charge immediately. Removing seats: credit on next invoice.
      proration_behavior: memberRemoved ? 'create_prorations' : 'always_invoice',
    });

    await supabase
      .from('users')
      .update({ seat_count: newSeatCount })
      .eq('id', project.user_id);
  }

  async createCheckoutSession(
    userId: string,
    email: string,
    body: { type: 'pro'; interval: 'monthly' | 'annual' } | { type: 'storage'; tier: string },
  ): Promise<{ url: string }> {
    const customerId = await this.getOrCreateStripeCustomer(userId, email);
    const frontendUrl = this.getFrontendUrl();

    if (body.type === 'pro') {
      const priceId = body.interval === 'monthly' ? this.proMonthlyPriceId : this.proAnnualPriceId;
      const seatCount = await this.countUserSeats(userId);

      const session = await this.stripe.checkout.sessions.create({
        customer: customerId,
        mode: 'subscription',
        line_items: [{ price: priceId, quantity: seatCount }],
        allow_promotion_codes: true,
        success_url: `${frontendUrl}/dashboard?checkout=success`,
        cancel_url: `${frontendUrl}/pricing?checkout=cancelled`,
        subscription_data: { metadata: { user_id: userId } },
        metadata: { user_id: userId },
      });

      return { url: session.url! };
    }

    // Storage add-on
    const supabase = this.supabaseService.getServiceClient();
    const { data: user } = await supabase
      .from('users')
      .select('subscription_status, storage_subscription_id')
      .eq('id', userId)
      .maybeSingle();

    if (user?.subscription_status !== 'active') {
      throw new ForbiddenException('An active PRO subscription is required for storage add-ons');
    }

    const storagePriceId = this.storagePriceIds[body.tier];
    if (!storagePriceId) {
      throw new BadRequestException(`Invalid storage tier: ${body.tier}`);
    }

    // If user already has a storage subscription, update it instead
    if (user.storage_subscription_id) {
      const existingSub = await this.stripe.subscriptions.retrieve(user.storage_subscription_id);
      const itemId = existingSub.items.data[0]?.id;
      if (itemId) {
        await this.stripe.subscriptions.update(user.storage_subscription_id, {
          items: [{ id: itemId, price: storagePriceId }],
          proration_behavior: 'create_prorations',
        });

        await supabase
          .from('users')
          .update({ storage_tier: body.tier })
          .eq('id', userId);

        return { url: `${frontendUrl}/dashboard?checkout=storage-success` };
      }
    }

    const session = await this.stripe.checkout.sessions.create({
      customer: customerId,
      mode: 'subscription',
      line_items: [{ price: storagePriceId, quantity: 1 }],
      allow_promotion_codes: true,
      success_url: `${frontendUrl}/dashboard?checkout=storage-success`,
      cancel_url: `${frontendUrl}/dashboard?checkout=cancelled`,
      metadata: { user_id: userId, type: 'storage', tier: body.tier },
      subscription_data: { metadata: { user_id: userId } },
    });

    return { url: session.url! };
  }

  async createTokenPurchase(
    userId: string,
    email: string,
    pack: string,
  ): Promise<{ url: string }> {
    const priceId = this.tokenPriceIds[pack];
    if (!priceId) {
      throw new BadRequestException(`Invalid token pack: ${pack}`);
    }

    const customerId = await this.getOrCreateStripeCustomer(userId, email);
    const frontendUrl = this.getFrontendUrl();
    const tokenCount = this.tokenCounts[pack];

    const session = await this.stripe.checkout.sessions.create({
      customer: customerId,
      mode: 'payment',
      line_items: [{ price: priceId, quantity: 1 }],
      allow_promotion_codes: true,
      success_url: `${frontendUrl}/dashboard?checkout=tokens-success`,
      cancel_url: `${frontendUrl}/dashboard?checkout=cancelled`,
      metadata: {
        user_id: userId,
        type: 'token_topup',
        pack,
        token_count: tokenCount.toString(),
      },
    });

    return { url: session.url! };
  }

  async createPortalSession(userId: string, email: string): Promise<{ url: string }> {
    const customerId = await this.getOrCreateStripeCustomer(userId, email);
    const frontendUrl = this.getFrontendUrl();

    const session = await this.stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: `${frontendUrl}/account/billing`,
    });

    return { url: session.url };
  }

  // --- Webhook helpers ---

  isProPrice(priceId: string): boolean {
    return priceId === this.proMonthlyPriceId || priceId === this.proAnnualPriceId;
  }

  isStoragePrice(priceId: string): boolean {
    return Object.values(this.storagePriceIds).includes(priceId);
  }

  priceIdToStorageTier(priceId: string): string | null {
    for (const [tier, id] of Object.entries(this.storagePriceIds)) {
      if (id === priceId) return tier;
    }
    return null;
  }

  async handleCheckoutCompleted(session: Stripe.Checkout.Session): Promise<void> {
    const userId = session.metadata?.user_id;
    const type = session.metadata?.type;
    if (!userId) return;

    if (type === 'token_topup') {
      const tokenCount = parseInt(session.metadata!.token_count, 10);
      if (tokenCount > 0) {
        await this.addTokensToUser(userId, tokenCount, session.id);
      }
    }
    // PRO and storage subscriptions are handled by subscription.created/updated events
  }

  async handleSubscriptionCreatedOrUpdated(sub: Stripe.Subscription): Promise<void> {
    const userId = sub.metadata?.user_id;
    if (!userId) return;

    const priceId = sub.items.data[0]?.price?.id;
    if (!priceId) return;

    const supabase = this.supabaseService.getServiceClient();

    if (this.isProPrice(priceId)) {
      const interval = sub.items.data[0]?.price?.recurring?.interval;
      await supabase
        .from('users')
        .update({
          subscription_status: sub.status === 'active' ? 'active' : sub.status,
          subscription_plan: interval === 'year' ? 'annual' : 'monthly',
          stripe_customer_id: sub.customer as string,
          seat_count: sub.items.data[0]?.quantity ?? 1,
        })
        .eq('id', userId);
    } else if (this.isStoragePrice(priceId)) {
      const tier = this.priceIdToStorageTier(priceId);
      await supabase
        .from('users')
        .update({
          storage_tier: tier,
          storage_subscription_id: sub.id,
        })
        .eq('id', userId);
    }
  }

  async handleSubscriptionDeleted(sub: Stripe.Subscription): Promise<void> {
    const userId = sub.metadata?.user_id;
    if (!userId) return;

    const priceId = sub.items.data[0]?.price?.id;
    if (!priceId) return;

    const supabase = this.supabaseService.getServiceClient();

    if (this.isProPrice(priceId)) {
      await supabase
        .from('users')
        .update({
          subscription_status: 'cancelled',
          subscription_plan: null,
          seat_count: 0,
        })
        .eq('id', userId);
    } else if (this.isStoragePrice(priceId)) {
      await supabase
        .from('users')
        .update({
          storage_tier: null,
          storage_subscription_id: null,
        })
        .eq('id', userId);
    }
  }

  async handlePaymentFailed(invoice: Stripe.Invoice): Promise<void> {
    const subId = (invoice as any).subscription as string | null;
    if (!subId) return;

    const sub = await this.stripe.subscriptions.retrieve(subId);
    const userId = sub.metadata?.user_id;
    if (!userId) return;

    const supabase = this.supabaseService.getServiceClient();
    await supabase
      .from('users')
      .update({ subscription_status: 'past_due' })
      .eq('id', userId);
  }

  private async addTokensToUser(userId: string, amount: number, sessionId: string): Promise<void> {
    const supabase = this.supabaseService.getServiceClient();

    // Upsert token balance
    const { data: existing } = await supabase
      .from('workspace_ai_tokens')
      .select('balance, total_purchased')
      .eq('user_id', userId)
      .maybeSingle();

    if (existing) {
      await supabase
        .from('workspace_ai_tokens')
        .update({
          balance: existing.balance + amount,
          total_purchased: existing.total_purchased + amount,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', userId);
    } else {
      await supabase
        .from('workspace_ai_tokens')
        .insert({
          user_id: userId,
          balance: amount,
          total_purchased: amount,
        });
    }

    // Record transaction
    await supabase
      .from('ai_token_transactions')
      .insert({
        user_id: userId,
        amount,
        type: 'purchase',
        description: `Purchased ${amount.toLocaleString()} AI tokens`,
        stripe_session_id: sessionId,
      });
  }
}
