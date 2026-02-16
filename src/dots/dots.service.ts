import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const DEFAULT_API_BASE_URL = 'https://api.dots.dev/api/v2';

export interface CreatePayoutLinkParams {
  amountCents: number;
  currency: string;
  recipientEmail: string;
  recipientFirstName?: string;
  recipientLastName?: string;
  externalId?: string;
}

export interface CreatePayoutLinkResult {
  id: string;
  url?: string;
}

@Injectable()
export class DotsService {
  private readonly clientId: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly authHeader: string;

  constructor(private readonly configService: ConfigService) {
    this.clientId = this.configService.get<string>('DOTS_CLIENT_ID') ?? '';
    this.apiKey = this.configService.get<string>('DOTS_API_KEY') ?? '';
    this.baseUrl =
      this.configService.get<string>('DOTS_API_BASE_URL') ?? DEFAULT_API_BASE_URL;

    if (!this.clientId || !this.apiKey) {
      this.authHeader = '';
      return;
    }
    const credentials = Buffer.from(`${this.clientId}:${this.apiKey}`).toString(
      'base64',
    );
    this.authHeader = `Basic ${credentials}`;
  }

  /**
   * Create a payout link via Dots API. Throws on failure.
   * See https://docs.dots.dev/apireference/payout-links/create-a-payout-link
   */
  async createPayoutLink(
    params: CreatePayoutLinkParams,
  ): Promise<CreatePayoutLinkResult> {
    // eslint-disable-next-line no-console
    console.log('DOTS_CLIENT_ID:', this.clientId);
    // eslint-disable-next-line no-console
    console.log('DOTS_API_KEY:', this.apiKey);
    // eslint-disable-next-line no-console
    console.log('DOTS_API_BASE_URL:', this.baseUrl);
    if (!this.authHeader) {
      throw new Error(
        'Dots is not configured: set DOTS_CLIENT_ID and DOTS_API_KEY in .env',
      );
    }

    const [firstName, ...lastParts] = (params.recipientFirstName ?? '').trim().split(/\s+/);
    const lastName = params.recipientLastName ?? (lastParts.length ? lastParts.join(' ') : '');

    // Dots API v2 create payout-link does not allow 'external_id'; only documented fields are accepted.
    const body: Record<string, unknown> = {
      amount: params.amountCents,
      delivery: { method: 'email' },
      payee: {
        email: params.recipientEmail,
        first_name: firstName || 'Recipient',
        last_name: lastName || '',
      },
    };

    const url = `${this.baseUrl.replace(/\/$/, '')}/payout-links`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: this.authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text();
      let message: string;
      try {
        const json = JSON.parse(text);
        message =
          json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      throw new Error(
        `Dots create payout link failed (${response.status}): ${message}`,
      );
    }

    const data = (await response.json()) as { id: string; url?: string };
    if (!data?.id) {
      throw new Error('Dots API returned no payout link id');
    }
    return { id: data.id, url: data.url };
  }

  /**
   * Retrieve a payout link's status from Dots API.
   * See https://docs.dots.dev/apireference/payout-links/retrieve-a-payout-link
   */
  async getPayoutLink(
    payoutLinkId: string,
  ): Promise<{ id: string; status?: string; url?: string }> {
    if (!this.authHeader || !payoutLinkId?.trim()) {
      return { id: payoutLinkId ?? '', status: undefined };
    }
    const url = `${this.baseUrl.replace(/\/$/, '')}/payout-links/${encodeURIComponent(payoutLinkId.trim())}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: this.authHeader,
        'Content-Type': 'application/json',
      },
    });
    if (!response.ok) {
      const text = await response.text();
      try {
        const json = JSON.parse(text);
        throw new Error(
          `Dots get payout link failed (${response.status}): ${json.message ?? json.error ?? JSON.stringify(json)}`,
        );
      } catch (e) {
        if (e instanceof Error && e.message.startsWith('Dots get')) throw e;
        throw new Error(`Dots get payout link failed (${response.status}): ${text || response.statusText}`);
      }
    }
    const data = (await response.json()) as { id?: string; status?: string; url?: string };
    return { id: data?.id ?? payoutLinkId, status: data?.status, url: data?.url };
  }
}
