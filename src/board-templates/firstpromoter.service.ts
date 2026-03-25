import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface PromoterResponse {
  id: number;
  default_ref_id: string;
  email: string;
}

interface LeadResponse {
  id: number;
  email: string;
}

@Injectable()
export class FirstPromoterService {
  private readonly logger = new Logger(FirstPromoterService.name);
  private readonly apiKey: string | undefined;
  private readonly baseUrl = 'https://firstpromoter.com/api/v1';

  constructor(private readonly config: ConfigService) {
    this.apiKey = this.config.get<string>('FIRSTPROMOTER_API_KEY')?.trim();
  }

  private get enabled(): boolean {
    return !!this.apiKey;
  }

  private async request<T>(path: string, body: Record<string, unknown>): Promise<T | null> {
    if (!this.enabled) {
      this.logger.warn('FirstPromoter API key not configured — skipping API call');
      return null;
    }

    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey!,
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const text = await res.text();
        this.logger.error(`FirstPromoter ${path} failed (${res.status}): ${text}`);
        return null;
      }

      return (await res.json()) as T;
    } catch (err) {
      this.logger.error(`FirstPromoter ${path} error: ${(err as Error).message}`);
      return null;
    }
  }

  async createPromoter(params: {
    email: string;
    firstName?: string;
    lastName?: string;
    custId: string;
  }): Promise<PromoterResponse | null> {
    return this.request<PromoterResponse>('/promoters/create', {
      email: params.email,
      first_name: params.firstName || '',
      last_name: params.lastName || '',
      cust_id: params.custId,
    });
  }

  async getPromoter(email: string): Promise<PromoterResponse | null> {
    if (!this.enabled) return null;

    try {
      const res = await fetch(
        `${this.baseUrl}/promoters/show?promoter_email=${encodeURIComponent(email)}`,
        {
          method: 'GET',
          headers: { 'x-api-key': this.apiKey! },
        },
      );

      if (!res.ok) return null;
      return (await res.json()) as PromoterResponse;
    } catch {
      return null;
    }
  }

  async createLead(params: {
    email: string;
    refId: string;
    uid: string;
  }): Promise<LeadResponse | null> {
    return this.request<LeadResponse>('/leads/create', {
      email: params.email,
      ref_id: params.refId,
      uid: params.uid,
    });
  }

  async createSale(params: {
    email: string;
    uid: string;
    plan: string;
    amountInCents: number;
    currency?: string;
  }): Promise<unknown> {
    return this.request('/sales/create', {
      email: params.email,
      uid: params.uid,
      plan: params.plan,
      amount: params.amountInCents,
      currency: params.currency || 'USD',
    });
  }
}
