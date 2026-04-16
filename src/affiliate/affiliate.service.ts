import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from '../supabase/supabase.service';

interface CachedResult {
  data: AffiliateResponse;
  expiresAt: number;
}

export interface PromoterData {
  referral_link: string;
  clicks: number;
  signups: number;
  customers: number;
  commissions_total: number;
  currency: string;
}

export interface AffiliateResponse {
  isPromoter: boolean;
  promoter?: PromoterData;
}

export interface EnrollResponse {
  promoter?: PromoterData;
  error?: string;
}

@Injectable()
export class AffiliateService {
  private readonly logger = new Logger(AffiliateService.name);
  private readonly apiKey: string | undefined;
  private readonly accountId: string | undefined;
  private readonly baseUrl = 'https://v2.firstpromoter.com/api/v2/company';
  private readonly cache = new Map<string, CachedResult>();
  private readonly CACHE_TTL = 5 * 60 * 1000; // 5 minutes

  constructor(
    private readonly config: ConfigService,
    private readonly supabase: SupabaseService,
  ) {
    this.apiKey = this.config.get<string>('FIRSTPROMOTER_API_KEY')?.trim();
    this.accountId = this.config.get<string>('FIRSTPROMOTER_ACCOUNT_ID')?.trim();
  }

  private get enabled(): boolean {
    return !!this.apiKey && !!this.accountId;
  }

  private readonly NOT_PROMOTER: AffiliateResponse = { isPromoter: false };

  async getAffiliateStatus(email: string): Promise<AffiliateResponse> {
    const cached = this.cache.get(email);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    if (!this.enabled) {
      this.logger.warn('FirstPromoter API credentials not configured');
      return this.NOT_PROMOTER;
    }

    try {
      const res = await fetch(
        `${this.baseUrl}/promoters?email=${encodeURIComponent(email)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${this.apiKey!}`,
            'Account-ID': this.accountId!,
          },
        },
      );

      if (!res.ok) {
        if (res.status === 401) {
          this.logger.error('FirstPromoter API returned 401 — check API key');
        }
        return this.cacheAndReturn(email, this.NOT_PROMOTER);
      }

      const payload = await res.json() as any;
      const promoter = this.extractPromoter(payload);
      if (!promoter) {
        return this.cacheAndReturn(email, this.NOT_PROMOTER);
      }

      const result: AffiliateResponse = {
        isPromoter: true,
        promoter: this.mapPromoter(promoter),
      };

      return this.cacheAndReturn(email, result);
    } catch (err) {
      this.logger.error(`FirstPromoter API error: ${(err as Error).message}`);
      return this.NOT_PROMOTER;
    }
  }

  async enrollPromoter(userId: string, email: string): Promise<EnrollResponse> {
    if (!this.enabled) {
      this.logger.warn('FirstPromoter API credentials not configured');
      return { error: 'Failed to create promoter' };
    }

    // Check if already a promoter
    const existing = await this.getAffiliateStatus(email);
    if (existing.isPromoter) {
      return { promoter: existing.promoter };
    }

    // Fetch user profile for name
    const service = this.supabase.getServiceClient();
    const { data: user } = await service
      .from('users')
      .select('full_name')
      .eq('id', userId)
      .maybeSingle();

    const nameParts = (user?.full_name || '').split(' ');
    const firstName = nameParts[0] || '';
    const lastName = nameParts.slice(1).join(' ') || '';

    try {
      const res = await fetch(`${this.baseUrl}/promoters`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey!}`,
          'Account-ID': this.accountId!,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email,
          first_name: firstName,
          last_name: lastName,
          cust_id: userId,
        }),
      });

      if (res.status === 422) {
        // Already exists in FP — fetch and return existing
        this.cache.delete(email);
        const status = await this.getAffiliateStatus(email);
        return status.isPromoter ? { promoter: status.promoter } : { error: 'Failed to create promoter' };
      }

      if (!res.ok) {
        const text = await res.text();
        this.logger.error(`FirstPromoter create promoter failed (${res.status}): ${text}`);
        return { error: 'Failed to create promoter' };
      }

      const payload = await res.json() as any;
      const promoter = this.extractPromoter(payload) || payload;
      const promoterData = this.mapPromoter(promoter);

      this.cache.delete(email);

      return { promoter: promoterData };
    } catch (err) {
      this.logger.error(`FirstPromoter enroll error: ${(err as Error).message}`);
      return { error: 'Failed to create promoter' };
    }
  }

  async getReferralEligibility(email: string): Promise<{ eligible: boolean }> {
    if (!this.enabled) return { eligible: false };

    try {
      const res = await fetch(
        `${this.baseUrl}/leads?email=${encodeURIComponent(email)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${this.apiKey!}`,
            'Account-ID': this.accountId!,
          },
        },
      );

      if (!res.ok) return { eligible: false };

      const payload = await res.json() as any;
      const lead = this.extractLead(payload);
      const createdAt = lead?.created_at ? new Date(lead.created_at) : null;

      if (!createdAt) return { eligible: false };

      const threeMonthsAgo = new Date();
      threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);

      return { eligible: createdAt >= threeMonthsAgo };
    } catch {
      return { eligible: false };
    }
  }

  private mapPromoter(promoter: any): PromoterData {
    const promotion = Array.isArray(promoter.promotions) ? promoter.promotions[0] : null;
    const revenue = promoter?.revenue || promoter?.stats?.revenue || {};
    const balance = promoter?.balance || {};

    return {
      referral_link: promotion?.referral_link || promoter.referral_link || '',
      clicks: this.pickFirstNumber(
        promoter.clicks_count,
        promoter.visitors_count,
        promoter.clicks,
        promoter.stats?.clicks_count,
        promoter.stats?.visitors_count,
      ),
      signups: this.pickFirstNumber(
        promoter.signups_count,
        promoter.leads_count,
        promoter.signups,
        promoter.stats?.signups_count,
        promoter.stats?.leads_count,
      ),
      customers: this.pickFirstNumber(
        promoter.customers_count,
        promoter.customers,
        promoter.stats?.customers_count,
      ),
      commissions_total: this.pickFirstNumber(
        promoter.commissions_total,
        promoter.earnings_balance,
        promoter.earnings_total,
        revenue.total,
        revenue.commissions_total,
        balance.commissions,
      ),
      currency: promoter.default_currency || 'USD',
    };
  }

  private extractPromoter(payload: any): any | null {
    if (!payload) return null;
    if (Array.isArray(payload)) return payload[0] ?? null;
    if (payload.promoter) return payload.promoter;
    if (Array.isArray(payload.promoters)) return payload.promoters[0] ?? null;
    if (Array.isArray(payload.data)) return payload.data[0] ?? null;
    if (payload.data && typeof payload.data === 'object') return payload.data;
    if (payload.id || payload.email || payload.referral_link || payload.promotions) return payload;
    return null;
  }

  private extractLead(payload: any): any | null {
    if (!payload) return null;
    if (Array.isArray(payload)) return payload[0] ?? null;
    if (payload.lead) return payload.lead;
    if (Array.isArray(payload.leads)) return payload.leads[0] ?? null;
    if (Array.isArray(payload.data)) return payload.data[0] ?? null;
    if (payload.data && typeof payload.data === 'object') return payload.data;
    return payload;
  }

  private pickFirstNumber(...values: unknown[]): number {
    for (const value of values) {
      const parsed = this.parseNumber(value);
      if (parsed !== null) return parsed;
    }
    return 0;
  }

  private parseNumber(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim().length > 0) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
    return null;
  }

  private cacheAndReturn(email: string, data: AffiliateResponse): AffiliateResponse {
    this.cache.set(email, { data, expiresAt: Date.now() + this.CACHE_TTL });
    return data;
  }
}
