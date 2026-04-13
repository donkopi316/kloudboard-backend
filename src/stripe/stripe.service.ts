import {
  Injectable,
  Logger,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from '../supabase/supabase.service';
import { AffiliateService } from '../affiliate/affiliate.service';
import Stripe from 'stripe';

@Injectable()
export class StripeService {
  private readonly logger = new Logger(StripeService.name);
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

  private readonly referralCouponId: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly supabaseService: SupabaseService,
    private readonly affiliateService: AffiliateService,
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

    this.referralCouponId = this.configService.get<string>('STRIPE_REFERRAL_COUPON_ID') || 'REFERRAL_20_3MO';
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

  /**
   * Counts billable seats for a workspace (project): owner + all non-guest
   * members. Guests are always free.
   */
  private async countWorkspaceSeats(projectId: string): Promise<number> {
    const supabase = this.supabaseService.getServiceClient();

    const { data: members } = await supabase
      .from('project_members')
      .select('user_id, role_tier')
      .eq('project_id', projectId)
      .neq('role_tier', 'guest');

    // project_members typically contains the owner row too. If it doesn't,
    // the minimum billable count is still 1 (the owner).
    if (!members?.length) return 1;

    const uniqueUserIds = new Set(members.map((m) => m.user_id));
    return Math.max(uniqueUserIds.size, 1);
  }

  /**
   * Verifies that `userId` is the owner of `projectId`. Throws 404/403.
   * Returns the project row.
   */
  private async assertWorkspaceOwner(projectId: string, userId: string) {
    const supabase = this.supabaseService.getServiceClient();
    const { data: project, error } = await supabase
      .from('projects')
      .select('id, user_id, plan, stripe_subscription_id')
      .eq('id', projectId)
      .maybeSingle();

    if (error) {
      this.logger.error(
        `[assertWorkspaceOwner] Supabase error loading project ${projectId}: ${error.message}`,
      );
      throw new NotFoundException('Workspace not found');
    }
    if (!project) {
      this.logger.warn(
        `[assertWorkspaceOwner] Project ${projectId} not found (caller=${userId})`,
      );
      throw new NotFoundException('Workspace not found');
    }
    if (project.user_id !== userId) {
      this.logger.warn(
        `[assertWorkspaceOwner] 403: project ${projectId} owned by ${project.user_id}, caller is ${userId}`,
      );
      throw new ForbiddenException(
        'Only the workspace owner can manage billing for this workspace',
      );
    }
    return project as {
      id: string;
      user_id: string;
      plan: string | null;
      stripe_subscription_id: string | null;
    };
  }

  /**
   * Recounts seats for a workspace and updates its Stripe subscription quantity.
   * - Adding seats: charges prorated amount immediately via a new invoice
   * - Removing seats: credits prorated amount on the next invoice
   *
   * Looks up the Stripe subscription id directly from the project row, so it
   * no longer depends on user-level subscription fields.
   */
  async syncSeatsForProjectOwner(projectId: string, memberRemoved = false): Promise<void> {
    const supabase = this.supabaseService.getServiceClient();

    const { data: project } = await supabase
      .from('projects')
      .select('plan, stripe_subscription_id')
      .eq('id', projectId)
      .maybeSingle();

    if (!project?.stripe_subscription_id || project.plan !== 'pro') return;

    const newSeatCount = await this.countWorkspaceSeats(projectId);

    const sub = await this.stripe.subscriptions.retrieve(project.stripe_subscription_id);
    if (sub.status !== 'active' && sub.status !== 'trialing') return;

    const subItem = sub.items.data[0];
    if (!subItem || subItem.quantity === newSeatCount) return;

    await this.stripe.subscriptions.update(sub.id, {
      items: [{ id: subItem.id, quantity: newSeatCount }],
      // Adding seats: charge immediately. Removing seats: credit on next invoice.
      proration_behavior: memberRemoved ? 'create_prorations' : 'always_invoice',
    });

    await supabase
      .from('projects')
      .update({ seat_count: newSeatCount })
      .eq('id', projectId);
  }

  async createCheckoutSession(
    userId: string,
    email: string,
    body:
      | { type: 'pro'; interval: 'monthly' | 'annual'; workspaceId: string }
      | { type: 'storage'; tier: string },
  ): Promise<{ url: string }> {
    const customerId = await this.getOrCreateStripeCustomer(userId, email);
    const frontendUrl = this.getFrontendUrl();
    const discountParams = await this.buildDiscountParams(customerId, email);

    if (body.type === 'pro') {
      // Per-workspace billing: caller must own the workspace they're upgrading.
      const project = await this.assertWorkspaceOwner(body.workspaceId, userId);

      if (project.plan === 'pro') {
        throw new BadRequestException('Workspace is already on the Pro plan');
      }

      const priceId =
        body.interval === 'monthly' ? this.proMonthlyPriceId : this.proAnnualPriceId;
      const seatCount = await this.countWorkspaceSeats(body.workspaceId);

      const session = await this.stripe.checkout.sessions.create({
        customer: customerId,
        mode: 'subscription',
        line_items: [{ price: priceId, quantity: seatCount }],
        ...discountParams,
        success_url: `${frontendUrl}/dashboard?checkout=success&workspace=${body.workspaceId}`,
        cancel_url: `${frontendUrl}/pricing?checkout=cancelled`,
        // workspace_id is the primary key the webhook uses to route the
        // subscription to the right project row. user_id is kept for audit.
        subscription_data: {
          metadata: { workspace_id: body.workspaceId, user_id: userId },
        },
        metadata: {
          workspace_id: body.workspaceId,
          user_id: userId,
          type: 'pro',
        },
      });

      return { url: session.url! };
    }

    // Storage add-on — requires the caller to own at least one Pro workspace.
    const supabase = this.supabaseService.getServiceClient();
    const { data: proProjects } = await supabase
      .from('projects')
      .select('id')
      .eq('user_id', userId)
      .eq('plan', 'pro')
      .limit(1);

    if (!proProjects?.length) {
      throw new ForbiddenException(
        'An active Pro workspace is required for storage add-ons',
      );
    }

    const { data: user } = await supabase
      .from('users')
      .select('storage_subscription_id')
      .eq('id', userId)
      .maybeSingle();

    const storagePriceId = this.storagePriceIds[body.tier];
    if (!storagePriceId) {
      throw new BadRequestException(`Invalid storage tier: ${body.tier}`);
    }

    // If user already has a storage subscription, update it instead
    if (user?.storage_subscription_id) {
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
      ...discountParams,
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
    const priceId = sub.items.data[0]?.price?.id;
    if (!priceId) return;

    const supabase = this.supabaseService.getServiceClient();

    if (this.isProPrice(priceId)) {
      // Pro is per-workspace. Prefer workspace_id from metadata, fall back to
      // looking up the existing stripe_subscription_id on projects (handles
      // edge cases where metadata was not set, e.g. migrated subs).
      const workspaceId =
        sub.metadata?.workspace_id ||
        (await this.findWorkspaceBySubscriptionId(sub.id));
      if (!workspaceId) return;

      const interval = sub.items.data[0]?.price?.recurring?.interval;
      const isActive = sub.status === 'active' || sub.status === 'trialing';
      await supabase
        .from('projects')
        .update({
          plan: isActive ? 'pro' : 'free',
          subscription_status: sub.status,
          subscription_interval: interval === 'year' ? 'annual' : 'monthly',
          stripe_subscription_id: sub.id,
          seat_count: sub.items.data[0]?.quantity ?? 1,
        })
        .eq('id', workspaceId);
      return;
    }

    if (this.isStoragePrice(priceId)) {
      // Storage add-on is still keyed to the user who purchased it. When
      // storage is migrated to per-workspace, update this block the same way.
      const userId = sub.metadata?.user_id;
      if (!userId) return;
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
    const priceId = sub.items.data[0]?.price?.id;
    if (!priceId) return;

    const supabase = this.supabaseService.getServiceClient();

    if (this.isProPrice(priceId)) {
      const workspaceId =
        sub.metadata?.workspace_id ||
        (await this.findWorkspaceBySubscriptionId(sub.id));
      if (!workspaceId) return;

      await supabase
        .from('projects')
        .update({
          plan: 'free',
          subscription_status: 'cancelled',
          subscription_interval: null,
          stripe_subscription_id: null,
          seat_count: 0,
        })
        .eq('id', workspaceId);
      return;
    }

    if (this.isStoragePrice(priceId)) {
      const userId = sub.metadata?.user_id;
      if (!userId) return;
      await supabase
        .from('users')
        .update({
          storage_tier: null,
          storage_subscription_id: null,
        })
        .eq('id', userId);
    }
  }

  private async buildDiscountParams(
    customerId: string,
    email: string,
  ): Promise<
    | { discounts: { promotion_code: string }[] }
    | { allow_promotion_codes: true }
  > {
    const { eligible } = await this.affiliateService.getReferralEligibility(email);
    if (!eligible) {
      return { allow_promotion_codes: true };
    }

    try {
      // Check if this customer already has a referral promo code
      const existing = await this.stripe.promotionCodes.list({
        customer: customerId,
        limit: 10,
      });

      const alreadyUsed = existing.data.some((pc) => {
        const coupon = pc.promotion.coupon;
        const couponId = typeof coupon === 'string' ? coupon : coupon?.id;
        return couponId === this.referralCouponId;
      });

      if (alreadyUsed) {
        return { allow_promotion_codes: true };
      }

      // Create a single-use promotion code locked to this customer
      const promoCode = await this.stripe.promotionCodes.create({
        promotion: { type: 'coupon', coupon: this.referralCouponId },
        customer: customerId,
        max_redemptions: 1,
      });

      return { discounts: [{ promotion_code: promoCode.id }] };
    } catch (err) {
      this.logger.error(`Failed to create referral promo code: ${(err as Error).message}`);
      return { allow_promotion_codes: true };
    }
  }

  private async findWorkspaceBySubscriptionId(subId: string): Promise<string | null> {
    const supabase = this.supabaseService.getServiceClient();
    const { data } = await supabase
      .from('projects')
      .select('id')
      .eq('stripe_subscription_id', subId)
      .maybeSingle();
    return data?.id ?? null;
  }

  async handlePaymentFailed(invoice: Stripe.Invoice): Promise<void> {
    const subId = (invoice as any).subscription as string | null;
    if (!subId) return;

    const sub = await this.stripe.subscriptions.retrieve(subId);
    const priceId = sub.items.data[0]?.price?.id;
    if (!priceId) return;

    const supabase = this.supabaseService.getServiceClient();

    if (this.isProPrice(priceId)) {
      const workspaceId =
        sub.metadata?.workspace_id ||
        (await this.findWorkspaceBySubscriptionId(sub.id));
      if (!workspaceId) return;
      await supabase
        .from('projects')
        .update({ subscription_status: 'past_due' })
        .eq('id', workspaceId);
      return;
    }

    // Storage add-on fallback — still user-scoped.
    const userId = sub.metadata?.user_id;
    if (!userId) return;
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
