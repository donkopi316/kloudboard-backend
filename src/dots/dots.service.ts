import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const DEFAULT_API_BASE_URL = 'https://api.dots.dev/api/v2';

/** Dots API expects country_code as 1–3 digit string (E.164 dial code). Map ISO alpha-2 to dial code. */
const ALPHA2_TO_DIAL_CODE: Record<string, string> = {
  US: '1', CA: '1', PR: '1', GB: '44', UK: '44', DE: '49', FR: '33', IN: '91',
  AU: '61', JP: '81', CN: '86', BR: '55', MX: '52', ES: '34', IT: '39', NL: '31',
  PL: '48', SE: '46', BE: '32', AT: '43', CH: '41', IE: '353', NZ: '64',
  SG: '65', HK: '852', KR: '82', ZA: '27', NG: '234', EG: '20', KE: '254',
  AE: '971', SA: '966', IL: '972', TR: '90', RU: '7', PH: '63', ID: '62',
  MY: '60', TH: '66', VN: '84', PK: '92', BD: '880', AR: '54', CL: '56',
  CO: '57', PE: '51', VE: '58', GR: '30', PT: '351', RO: '40', CZ: '420',
  HU: '36', FI: '358', NO: '47', DK: '45', LU: '352', EE: '372',
  LV: '371', LT: '370', SK: '421', SI: '386', HR: '385', BG: '359', UA: '380',
};

/** Normalize date to YYYY-MM-DD (ISO 8601) for Dots API. Expects 'date' type. */
function normalizeDateToISO(value: string | undefined): string | undefined {
  const s = value?.trim();
  if (!s) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const slash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) {
    const [, a, b, y] = slash;
    const m = a!.padStart(2, '0');
    const d = b!.padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const dash = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dash) {
    const [, a, b, y] = dash;
    const m = a!.padStart(2, '0');
    const d = b!.padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return undefined;
}

function toDotsCountryCode(value: string | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  const trimmed = value.trim();
  if (/^[0-9]{1,3}$/.test(trimmed)) return trimmed;
  const upper = trimmed.toUpperCase();
  if (upper.length === 2 && ALPHA2_TO_DIAL_CODE[upper])
    return ALPHA2_TO_DIAL_CODE[upper];
  return undefined;
}

/** ABA routing number checksum validation (Mod 10). Weights: 3,7,1,3,7,1,3,7,1. */
function isValidUsRoutingNumber(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (digits.length !== 9) return false;
  const weights = [3, 7, 1, 3, 7, 1, 3, 7, 1];
  const sum = digits
    .split('')
    .reduce((acc, d, i) => acc + parseInt(d, 10) * weights[i], 0);
  return sum % 10 === 0;
}

/** Map US state name to 2-letter code for Dots compliance (many APIs expect CA not California). */
const US_STATE_TO_CODE: Record<string, string> = {
  Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA',
  Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE', Florida: 'FL', Georgia: 'GA',
  Hawaii: 'HI', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA',
  Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD',
  Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN', Mississippi: 'MS', Missouri: 'MO',
  Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ',
  'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND',
  Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR', Pennsylvania: 'PA', 'Rhode Island': 'RI',
  'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX',
  Utah: 'UT', Vermont: 'VT', Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV',
  Wisconsin: 'WI', Wyoming: 'WY', 'District of Columbia': 'DC', DC: 'DC',
  'D.C.': 'DC', 'Washington, D.C.': 'DC', 'Washington D.C.': 'DC', 'Washington DC': 'DC',
};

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

/** Params for creating a Dots flow (onboard + compliance + manage-payouts). */
export interface CreateFlowParams {
  /** Our user id; stored in metadata so webhook can set bank_details_completed_at. */
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  /** Optional; if provided, append redirect step so user returns here after flow. */
  redirectUrl?: string;
}

export interface CreateFlowResult {
  flowId: string;
  url: string;
}

/** Params for white-label create recipient (Dots user). See https://docs.dots.dev/apireference/users/create-a-user */
export interface CreateRecipientUserParams {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber?: string;
  countryCode?: string;
  externalId?: string;
}

/** Compliance payload for US (W-9). Shape per Dots Submit Compliance API. */
export interface DotsComplianceW9 {
  type: 'w9';
  taxId?: string; // SSN or EIN
  name: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country: string;
  taxClassification?: string;
}

/** Compliance payload for non-US (W-8BEN). Shape per Dots Submit Compliance API. */
export interface DotsComplianceW8BEN {
  type: 'w8ben';
  countryOfCitizenship: string;
  name?: string;
  signature?: string;
  addressLine1?: string;
  city?: string;
  postalCode?: string;
  country?: string;
  permanentResidenceAddress?: Record<string, string>;
  taxId?: string;
  dateOfBirth?: string;
}

export type DotsCompliancePayload = DotsComplianceW9 | DotsComplianceW8BEN;

/** Bank account payload for Add Payout Method. See https://docs.dots.dev/apireference/users/add-a-payout-method */
export interface DotsPayoutMethodParams {
  routingNumber: string;
  accountNumber: string;
  accountType: 'checking' | 'savings';
  accountHolderName: string;
  countryCode?: string;
}

/** Address for Add User Address. See https://docs.dots.dev/apireference/users/add-user-address */
export interface DotsUserAddressParams {
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

@Injectable()
export class DotsService {
  private readonly logger = new Logger(DotsService.name);
  private readonly clientId: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly authHeader: string;
  /** Organization-scoped auth (for routes like apps/deposit). Built when DOTS_ORG_* are set. */
  private readonly orgAuthHeader: string;

  constructor(private readonly configService: ConfigService) {
    this.clientId = this.configService.get<string>('DOTS_CLIENT_ID') ?? '';
    this.apiKey = this.configService.get<string>('DOTS_API_KEY') ?? '';
    this.baseUrl =
      this.configService.get<string>('DOTS_API_BASE_URL') ?? DEFAULT_API_BASE_URL;

    if (!this.clientId || !this.apiKey) {
      this.authHeader = '';
    } else {
      const credentials = Buffer.from(`${this.clientId}:${this.apiKey}`).toString(
        'base64',
      );
      this.authHeader = `Basic ${credentials}`;
    }

    const orgClientId = this.configService.get<string>('DOTS_ORG_CLIENT_ID') ?? '';
    const orgApiKey = this.configService.get<string>('DOTS_ORG_API_KEY') ?? '';
    if (!orgClientId || !orgApiKey) {
      this.orgAuthHeader = '';
    } else {
      const orgCredentials = Buffer.from(`${orgClientId}:${orgApiKey}`).toString(
        'base64',
      );
      this.orgAuthHeader = `Basic ${orgCredentials}`;
    }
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

  /**
   * Send a payout directly to a Dots user. If the user has a payout method on file,
   * funds are delivered immediately without a claim email. If the user does not have
   * a Dots account or payout method, Dots falls back to sending a Payout Link.
   * See https://docs.dots.dev/apireference/payouts/send-a-payout
   */
  async sendPayout(params: {
    dotsUserId: string;
    amountCents: number;
    message?: string;
  }): Promise<{ id: string; status: string }> {
    if (!this.authHeader) {
      throw new Error(
        'Dots is not configured: set DOTS_CLIENT_ID and DOTS_API_KEY in .env',
      );
    }
    if (!params.dotsUserId?.trim()) {
      throw new Error('dotsUserId is required for sendPayout');
    }
    if (!params.amountCents || params.amountCents <= 0) {
      throw new Error('amountCents must be a positive number');
    }

    const body: Record<string, unknown> = {
      user_id: params.dotsUserId.trim(),
      amount: params.amountCents,
    };
    if (params.message?.trim()) {
      body.delivery = { message: params.message.trim() };
    }

    const url = `${this.baseUrl.replace(/\/$/, '')}/payouts/send-payout`;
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
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      throw new Error(
        `Dots send payout failed (${response.status}): ${message}`,
      );
    }

    const data = (await response.json()) as { id?: string; status?: string };
    return {
      id: data?.id ?? '',
      status: data?.status ?? 'created',
    };
  }

  /**
   * Create a Dots flow for recipient onboarding: onboard + compliance + manage-payouts.
   * If no Dots user exists, the onboard step creates one. Returns the URL to open (iframe or redirect).
   * See https://docs.dots.dev/apireference/flows/create-a-flow
   */
  async createFlow(params: CreateFlowParams): Promise<CreateFlowResult> {
    if (!this.authHeader) {
      throw new Error(
        'Dots is not configured: set DOTS_CLIENT_ID and DOTS_API_KEY in .env',
      );
    }

    const steps: (string | Record<string, unknown>)[] = [
      'onboard',
      'compliance',
      'manage-payouts',
    ];
    if (params.redirectUrl?.trim()) {
      steps.push({ name: 'redirect', redirect_url: params.redirectUrl.trim() });
    }

    const body: Record<string, unknown> = {
      steps,
      metadata: { kloud_user_id: params.userId },
    };

    const url = `${this.baseUrl.replace(/\/$/, '')}/flows`;
    const controller = new AbortController();
    const timeoutMs = 15000;
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: this.authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (fetchErr: unknown) {
      clearTimeout(timeoutId);
      const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      if (msg.includes('abort')) {
        throw new Error(`Dots API request timed out after ${timeoutMs / 1000}s. Check DOTS_API_BASE_URL and network.`);
      }
      throw fetchErr;
    }
    clearTimeout(timeoutId);

    if (!response.ok) {
      const text = await response.text();
      let message: string;
      try {
        const json = JSON.parse(text);
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      throw new Error(`Dots create flow failed (${response.status}): ${message}`);
    }

    const data = (await response.json()) as Record<string, unknown>;
    const flowId = typeof data?.id === 'string' ? data.id : undefined;
    const flowUrl =
      typeof data?.url === 'string'
        ? data.url
        : typeof (data as any)?.session_url === 'string'
          ? (data as any).session_url
          : typeof (data as any)?.embed_url === 'string'
            ? (data as any).embed_url
            : typeof (data as any)?.link === 'string'
              ? (data as any).link
              : undefined;

    if (!flowId || !flowUrl) {
      throw new Error(
        'Dots API returned no flow id or url: ' + JSON.stringify(data),
      );
    }
    return { flowId, url: flowUrl };
  }

  /**
   * Create a compliance + manage-payouts flow for an existing Dots user.
   * Use for non-US users to complete tax form and bank via Dots' hosted flow,
   * avoiding white-label API validation issues (e.g. DOB vs tax ID).
   * See https://docs.dots.dev/apireference/flows/create-a-flow
   */
  async createComplianceAndPayoutsFlow(params: {
    dotsUserId: string;
    kloudUserId: string;
    redirectUrl?: string;
  }): Promise<CreateFlowResult> {
    if (!this.authHeader || !params.dotsUserId?.trim()) {
      throw new Error('Dots not configured or missing dots user id');
    }
    const steps: (string | Record<string, unknown>)[] = ['compliance', 'manage-payouts'];
    if (params.redirectUrl?.trim()) {
      steps.push({ name: 'redirect', redirect_url: params.redirectUrl.trim() });
    }
    const body: Record<string, unknown> = {
      steps,
      user_id: params.dotsUserId.trim(),
      metadata: { kloud_user_id: params.kloudUserId },
    };
    const url = `${this.baseUrl.replace(/\/$/, '')}/flows`;
    const controller = new AbortController();
    const timeoutMs = 15000;
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: this.authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (fetchErr: unknown) {
      clearTimeout(timeoutId);
      const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      if (msg.includes('abort')) {
        throw new Error(`Dots API request timed out after ${timeoutMs / 1000}s.`);
      }
      throw fetchErr;
    }
    clearTimeout(timeoutId);
    if (!response.ok) {
      const text = await response.text();
      let message: string;
      try {
        const json = JSON.parse(text);
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      throw new Error(`Dots create flow failed (${response.status}): ${message}`);
    }
    const data = (await response.json()) as Record<string, unknown>;
    const flowId = typeof data?.id === 'string' ? data.id : undefined;
    const flowUrl =
      typeof data?.url === 'string'
        ? data.url
        : typeof (data as any)?.session_url === 'string'
          ? (data as any).session_url
          : typeof (data as any)?.embed_url === 'string'
            ? (data as any).embed_url
            : typeof (data as any)?.link === 'string'
              ? (data as any).link
              : undefined;
    if (!flowId || !flowUrl) {
      throw new Error('Dots returned no flow id or url: ' + JSON.stringify(data));
    }
    return { flowId, url: flowUrl };
  }

  /**
   * Create a manage-payouts-only flow for an existing Dots user.
   * Use this when the user's country does not support ACH (e.g. Canada).
   * Dots will show country-appropriate payout options (Local Bank Transfer, Wire, PayPal, etc.).
   * See https://docs.dots.dev/apireference/flows/create-a-flow
   */
  async createManagePayoutsFlow(params: {
    dotsUserId: string;
    kloudUserId: string;
    redirectUrl?: string;
  }): Promise<CreateFlowResult> {
    if (!this.authHeader || !params.dotsUserId?.trim()) {
      throw new Error(
        'Dots not configured or missing dots user id',
      );
    }
    const steps: (string | Record<string, unknown>)[] = ['manage-payouts'];
    if (params.redirectUrl?.trim()) {
      steps.push({ name: 'redirect', redirect_url: params.redirectUrl.trim() });
    }
    const body: Record<string, unknown> = {
      steps,
      user_id: params.dotsUserId.trim(),
      metadata: { kloud_user_id: params.kloudUserId },
    };
    const url = `${this.baseUrl.replace(/\/$/, '')}/flows`;
    const controller = new AbortController();
    const timeoutMs = 15000;
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: this.authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (fetchErr: unknown) {
      clearTimeout(timeoutId);
      const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      if (msg.includes('abort')) {
        throw new Error(`Dots API request timed out after ${timeoutMs / 1000}s.`);
      }
      throw fetchErr;
    }
    clearTimeout(timeoutId);
    if (!response.ok) {
      const text = await response.text();
      let message: string;
      try {
        const json = JSON.parse(text);
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      throw new Error(`Dots create flow failed (${response.status}): ${message}`);
    }
    const data = (await response.json()) as Record<string, unknown>;
    const flowId = typeof data?.id === 'string' ? data.id : undefined;
    const flowUrl =
      typeof data?.url === 'string'
        ? data.url
        : typeof (data as any)?.session_url === 'string'
          ? (data as any).session_url
          : typeof (data as any)?.embed_url === 'string'
            ? (data as any).embed_url
            : typeof (data as any)?.link === 'string'
              ? (data as any).link
              : undefined;
    if (!flowId || !flowUrl) {
      throw new Error('Dots returned no flow id or url: ' + JSON.stringify(data));
    }
    return { flowId, url: flowUrl };
  }

  /**
   * Deposit funds into the app wallet via bank transfer (ACH). Used for Add Funds in wallet.
   * This route is organization-scoped: use DOTS_ORG_CLIENT_ID and DOTS_ORG_API_KEY. App is identified by app_id in the URL path only.
   * If org keys are not set, returns { status: 'skipped' } so the deposit is recorded locally only.
   * See https://docs.dots.dev/apireference/apps/deposit-funds-into-app-wallet
   */
  async depositToAppWallet(
    amountCents: number,
    idempotencyKey: string,
  ): Promise<{ transferId: string; status: string }> {
    const appId = this.configService.get<string>('DOTS_APP_ID') ?? this.clientId;
    if (!appId) {
      this.logger.warn(
        'Dots deposit skipped: no app id. Set DOTS_APP_ID or DOTS_CLIENT_ID. Deposit recorded locally only.',
      );
      return { transferId: '', status: 'skipped' };
    }
    const trimmed = appId.trim();
    if (trimmed.startsWith('pk_dev_') || trimmed.startsWith('pk_live_')) {
      throw new Error(
        'Dots deposit requires the app UUID, not the publishable key. Set DOTS_APP_ID to your app\'s UUID (from Dots dashboard → select your app → Settings or API Management → App ID / UUID). Do not use the pk_dev_ or pk_live_ key here.',
      );
    }
    if (!this.orgAuthHeader) {
      this.logger.warn(
        'Dots deposit skipped: organization keys not set. Set DOTS_ORG_CLIENT_ID and DOTS_ORG_API_KEY for deposits to appear on Dots dashboard. Deposit recorded locally only.',
      );
      return { transferId: '', status: 'skipped' };
    }
    const url = `${this.baseUrl.replace(/\/$/, '')}/apps/${encodeURIComponent(appId)}/deposit`;
    this.logger.log(
      `Dots deposit: calling API app_id=${appId} amountCents=${amountCents} (verify this app_id matches the app in your Dots dashboard)`,
    );
    const body = {
      amount: amountCents,
      idempotency_key: idempotencyKey,
    };
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: this.orgAuthHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) {
      let message: string;
      try {
        const json = JSON.parse(text);
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      this.logger.error(
        `Dots deposit failed status=${response.status} app_id=${appId} body=${message}`,
      );
      let hint = '';
      if (/invalid uuid/i.test(message)) {
        hint =
          ' Use DOTS_APP_ID with your app\'s UUID from Dots dashboard (Settings or API Management), not the publishable key (pk_dev_/pk_live_).';
      } else if (/no payment method registered/i.test(message) || /payment method.*registered/i.test(message)) {
        hint =
          ' Link a bank account (ACH) for your app in the Dots dashboard so the app wallet can receive deposits: Dots Dashboard → your App → Bank Account / Wallet settings, or use the Add App ACH Account API.';
      }
      throw new Error(
        `Dots deposit failed (${response.status}): ${message}. App id used: ${appId}.${hint}`,
      );
    }
    const data = (await (() => {
      try {
        return JSON.parse(text);
      } catch {
        return {};
      }
    })()) as { id?: string; status?: string };
    const transferId = typeof data?.id === 'string' ? data.id : '';
    const status = typeof data?.status === 'string' ? data.status : 'created';
    this.logger.log(`Dots deposit success transferId=${transferId} status=${status} app_id=${appId}`);
    return { transferId, status };
  }

  /**
   * Withdraw funds from the app wallet. Creates a transfer on Dots so it appears on the dots.dev Transfers dashboard.
   * Uses organization credentials. See https://docs.dots.dev/apireference/apps/withdraw-funds-from-app-wallet
   */
  async withdrawFromAppWallet(
    amountCents: number,
    idempotencyKey: string,
  ): Promise<{ transferId: string; status: string }> {
    const appId = this.configService.get<string>('DOTS_APP_ID') ?? this.clientId;
    if (!appId) {
      this.logger.warn(
        'Dots withdraw skipped: no app id. Set DOTS_APP_ID or DOTS_CLIENT_ID. Withdrawal recorded locally only.',
      );
      return { transferId: '', status: 'skipped' };
    }
    const trimmed = appId.trim();
    if (trimmed.startsWith('pk_dev_') || trimmed.startsWith('pk_live_')) {
      throw new Error(
        'Dots withdraw requires the app UUID, not the publishable key. Set DOTS_APP_ID to your app\'s UUID (from Dots dashboard → select your app → Settings or API Management → App ID / UUID). Do not use the pk_dev_ or pk_live_ key here.',
      );
    }
    if (!this.orgAuthHeader) {
      this.logger.warn(
        'Dots withdraw skipped: organization keys not set. Set DOTS_ORG_CLIENT_ID and DOTS_ORG_API_KEY for withdrawals to appear on Dots dashboard. Withdrawal recorded locally only.',
      );
      return { transferId: '', status: 'skipped' };
    }
    const url = `${this.baseUrl.replace(/\/$/, '')}/apps/${encodeURIComponent(appId)}/withdraw`;
    this.logger.log(
      `Dots withdraw: calling API app_id=${appId} amountCents=${amountCents}`,
    );
    const body = {
      amount: amountCents,
      idempotency_key: idempotencyKey,
    };
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: this.orgAuthHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) {
      let message: string;
      try {
        const json = JSON.parse(text);
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      this.logger.error(
        `Dots withdraw failed status=${response.status} app_id=${appId} body=${message}`,
      );
      let hint = '';
      if (/invalid uuid/i.test(message)) {
        hint =
          ' Use DOTS_APP_ID with your app\'s UUID from Dots dashboard (Settings or API Management), not the publishable key (pk_dev_/pk_live_).';
      } else if (/insufficient|balance|payment method/i.test(message)) {
        hint =
          ' Ensure the app wallet has sufficient balance and a linked bank account for withdrawals in the Dots dashboard.';
      }
      throw new Error(
        `Dots withdraw failed (${response.status}): ${message}. App id used: ${appId}.${hint}`,
      );
    }
    const data = (await (() => {
      try {
        return JSON.parse(text);
      } catch {
        return {};
      }
    })()) as { id?: string; status?: string };
    const transferId = typeof data?.id === 'string' ? data.id : '';
    const status = typeof data?.status === 'string' ? data.status : 'created';
    this.logger.log(`Dots withdraw success transferId=${transferId} status=${status} app_id=${appId}`);
    return { transferId, status };
  }

  /**
   * Get a transfer by ID from Dots. Used to sync status for pending wallet deposits/withdrawals.
   * Tries organization transfer endpoint first (app wallet deposit/withdraw IDs are org transfers),
   * then falls back to GET /transfers/:id. Uses organization credentials.
   * See https://docs.dots.dev/apireference/transfers/get-an-organization-transfer and get-a-transfer
   */
  async getTransfer(transferId: string): Promise<{ status: string } | null> {
    if (!transferId?.trim()) return null;
    if (!this.orgAuthHeader) return null;
    const tid = transferId.trim();
    const base = this.baseUrl.replace(/\/$/, '');

    // App wallet deposit/withdraw return org transfer IDs; GET /transfers/:id often returns 400 for those.
    const orgResult = await this.getTransferByPath(`${base}/organization-transfers/${encodeURIComponent(tid)}`);
    if (orgResult !== null) return orgResult;

    const standardResult = await this.getTransferByPath(`${base}/transfers/${encodeURIComponent(tid)}`);
    if (standardResult !== null) return standardResult;

    this.logger.warn(`Dots get transfer failed (tried organization-transfers and transfers) transferId=${tid}`);
    return null;
  }

  /**
   * GET a transfer from the given URL with org auth. Returns { status } or null. Does not log.
   */
  private async getTransferByPath(url: string): Promise<{ status: string } | null> {
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: this.orgAuthHeader,
          'Content-Type': 'application/json',
        },
      });
      const text = await response.text();
      if (!response.ok) return null;
      const data = (await (() => {
        try {
          return JSON.parse(text);
        } catch {
          return {};
        }
      })()) as { id?: string; status?: string };
      const status = typeof data?.status === 'string' ? data.status : '';
      return status ? { status } : null;
    } catch {
      return null;
    }
  }

  /**
   * Add an ACH bank account for the app so the app wallet can receive deposits.
   * Uses organization credentials. See https://docs.dots.dev/apireference/apps/add-app-ach-account
   */
  async addAppAchAccount(params: {
    routingNumber: string;
    accountNumber: string;
    accountType: 'checking' | 'savings';
    accountHolderName: string;
  }): Promise<{ id?: string }> {
    const appId = this.configService.get<string>('DOTS_APP_ID') ?? this.clientId;
    if (!appId?.trim() || appId.trim().startsWith('pk_')) {
      throw new Error('DOTS_APP_ID must be set to your app UUID (not a publishable key).');
    }
    if (!this.orgAuthHeader) {
      throw new Error(
        'Organization keys required. Set DOTS_ORG_CLIENT_ID and DOTS_ORG_API_KEY.',
      );
    }
    const routing = params.routingNumber.replace(/\D/g, '');
    const account = params.accountNumber.replace(/\D/g, '');
    if (routing.length !== 9) {
      throw new Error("Please enter a 9-digit routing number.");
    }
    if (account.length < 4) {
      throw new Error('Please enter your account number.');
    }
    if (!isValidUsRoutingNumber(routing)) {
      throw new Error("That routing number doesn't look right. Please check and try again.");
    }

    const body = {
      routing_number: routing,
      account_number: account,
      account_type: params.accountType,
      account_holder_name: params.accountHolderName.trim(),
    };
    this.logger.log(`Dots add app ACH account: app_id=${appId}`);
    const base = this.baseUrl.replace(/\/$/, '');
    const appPath = `/apps/${encodeURIComponent(appId.trim())}`;
    // Try plural then singular path; for each path try POST then PUT (Dots may expect PUT).
    const pathsToTry = [`${appPath}/ach-accounts`, `${appPath}/ach-account`];
    const methodsToTry = ['POST', 'PUT'] as const;
    let lastStatus = 0;
    let lastMessage = '';
    for (const path of pathsToTry) {
      for (const method of methodsToTry) {
        const url = `${base}${path}`;
        const response = await fetch(url, {
          method,
          headers: {
            Authorization: this.orgAuthHeader,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });
        const text = await response.text();
        if (response.ok) {
          let data: any = {};
          try {
            data = JSON.parse(text);
          } catch {
            data = {};
          }
          this.logger.log(`Dots add app ACH account success (${method} ${path})`);
          const id =
            typeof data?.id === 'string'
              ? data.id
              : typeof data?.data?.id === 'string'
                ? data.data.id
                : typeof data?.ach_account?.id === 'string'
                  ? data.ach_account.id
                  : undefined;
          return { id };
        }
        lastStatus = response.status;
        try {
          const json = JSON.parse(text);
          lastMessage = json.message ?? json.error ?? JSON.stringify(json);
        } catch {
          lastMessage = text || response.statusText;
        }
        this.logger.warn(`Dots add app ACH ${method} ${path} returned ${response.status}: ${lastMessage}`);
        // If 405 Method Not Allowed, try next method; if 404, try next path; else fail.
        if (response.status !== 405 && response.status !== 404) break;
      }
      if (lastStatus !== 405 && lastStatus !== 404) break;
    }
    this.logger.error(`Dots add app ACH failed status=${lastStatus} body=${lastMessage}`);
    if (lastStatus === 404) {
      throw new Error(
        "We couldn't complete linking your bank account right now. Please try again later.",
      );
    }
    if (lastStatus === 405) {
      throw new Error(
        "We couldn't complete linking your bank account right now. Please try again later.",
      );
    }
    throw new Error(
      "We couldn't link your bank account. Please check your details and try again, or try again later.",
    );
  }

  /**
   * Check whether the app has an ACH bank account linked.
   * Returns a best-effort result; on configuration or network issues, returns null.
   */
  async getAppAchAccount(): Promise<{ id?: string } | null> {
    const appId = this.configService.get<string>('DOTS_APP_ID') ?? this.clientId;
    const trimmed = appId?.trim();
    if (!trimmed || trimmed.startsWith('pk_')) {
      this.logger.warn(
        'Dots get app ACH account skipped: DOTS_APP_ID must be set to your app UUID (not a publishable key).',
      );
      return null;
    }
    if (!this.orgAuthHeader) {
      this.logger.warn(
        'Dots get app ACH account skipped: organization keys not set. Set DOTS_ORG_CLIENT_ID and DOTS_ORG_API_KEY.',
      );
      return null;
    }

    const base = this.baseUrl.replace(/\/$/, '');
    const appPath = `/apps/${encodeURIComponent(trimmed)}`;
    // Try singular and plural paths; API docs may use either.
    const pathsToTry = [`${appPath}/ach-account`, `${appPath}/ach-accounts`];

    for (const path of pathsToTry) {
      const url = `${base}${path}`;
      try {
        const response = await fetch(url, {
          method: 'GET',
          headers: {
            Authorization: this.orgAuthHeader,
            'Content-Type': 'application/json',
          },
        });
        const text = await response.text();

        if (response.ok) {
          let data: any = {};
          try {
            data = JSON.parse(text);
          } catch {
            data = {};
          }

          // Response may be a single object, an array, or wrapped (e.g. { data: [] }, { ach_account: {} }).
          if (Array.isArray(data) && data.length > 0) {
            const id = typeof data[0]?.id === 'string' ? data[0].id : undefined;
            if (id != null) return { id };
          }
          if (Array.isArray(data?.data) && data.data.length > 0) {
            const id = typeof data.data[0]?.id === 'string' ? data.data[0].id : undefined;
            if (id != null) return { id };
          }
          if (typeof data?.id === 'string') {
            return { id: data.id };
          }
          // Dots may return { ach_account: { id: "..." } } or { data: { id: "..." } } (single object).
          const ach = data?.ach_account ?? data?.data;
          if (ach && typeof ach === 'object' && typeof ach.id === 'string') {
            return { id: ach.id };
          }
          if (ach && typeof ach === 'object') {
            // Account object present but id may be missing; treat as linked.
            return { id: typeof ach.id === 'string' ? ach.id : undefined };
          }

          // If the response shape is successful but contains no ACH accounts,
          // treat this as "not linked" so the UI does not show a false positive.
          this.logger.warn(
            `Dots get app ACH account returned 200 but no accounts found for path=${path}: ${text || '[empty body]'
            }`,
          );
          return null;
        }

        if (response.status === 404) {
          // No ACH account on this path; try the next path.
          continue;
        }

        this.logger.warn(
          `Dots get app ACH account ${path} returned ${response.status}: ${text || response.statusText}`,
        );
      } catch (err: any) {
        this.logger.error(
          `Dots get app ACH account failed for path=${path}: ${err?.message ?? String(err)}`,
        );
        break;
      }
    }

    return null;
  }

  /**
   * White-label: Create a recipient user in Dots. Returns Dots user id.
   * See https://docs.dots.dev/apireference/users/create-a-user
   */
  async createRecipientUser(params: CreateRecipientUserParams): Promise<string> {
    if (!this.authHeader) {
      throw new Error(
        'Dots is not configured: set DOTS_CLIENT_ID and DOTS_API_KEY in .env',
      );
    }
    const body: Record<string, unknown> = {
      first_name: params.firstName.trim(),
      last_name: params.lastName.trim(),
      email: params.email.trim(),
    };

    // Dots expects phone_number WITHOUT the country dial code; country_code is sent separately.
    // Frontend formats as E.164-like (+47 406 12 345), so strip the dial code when present.
    const rawDigits = params.phoneNumber?.replace(/\D/g, '').slice(0, 20);
    const alpha2 = params.countryCode?.trim().toUpperCase();
    const dialFromAlpha2 = alpha2 && ALPHA2_TO_DIAL_CODE[alpha2];
    let nationalDigits = rawDigits;
    if (nationalDigits && dialFromAlpha2 && nationalDigits.startsWith(dialFromAlpha2)) {
      nationalDigits = nationalDigits.slice(dialFromAlpha2.length);
    }
    if (nationalDigits) {
      body.phone_number = nationalDigits;
    }

    const dotsCountryCode = toDotsCountryCode(params.countryCode);
    if (dotsCountryCode) {
      body.country_code = dotsCountryCode;
    }
    if (params.externalId?.trim()) {
      body.external_id = params.externalId.trim();
    }
    const url = `${this.baseUrl.replace(/\/$/, '')}/users`;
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
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      throw new Error(`Dots create user failed (${response.status}): ${message}`);
    }
    const data = (await response.json()) as { id?: string };
    const dotsUserId = typeof data?.id === 'string' ? data.id : undefined;
    if (!dotsUserId) {
      throw new Error('Dots API returned no user id: ' + JSON.stringify(data));
    }
    return dotsUserId;
  }

  /**
   * Best-effort lookup of an existing Dots user id by email.
   * Dots supports querying users by email; we use this when a create call
   * fails with "email is already in use" so we can link the pre-existing
   * Dots user to our local Supabase user record.
   */
  async findUserIdByEmail(email: string): Promise<string | null> {
    if (!this.authHeader) {
      throw new Error(
        'Dots is not configured: set DOTS_CLIENT_ID and DOTS_API_KEY in .env',
      );
    }
    const trimmed = email?.trim();
    if (!trimmed) return null;

    const url = `${this.baseUrl.replace(/\/$/, '')}/users?email=${encodeURIComponent(
      trimmed,
    )}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: this.authHeader,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      // Log but don't throw; caller can fall back to original error.
      this.logger.warn(
        `Dots findUserIdByEmail failed (${response.status}): ${text || response.statusText}`,
      );
      return null;
    }

    const text = await response.text();
    if (!text) return null;

    try {
      const json: any = JSON.parse(text);
      // Handle common response shapes defensively:
      // 1) { data: [{ id: '...' }, ...] }
      // 2) { users: [{ id: '...' }, ...] }
      // 3) [{ id: '...' }, ...]
      const candidates: any[] =
        Array.isArray(json)
          ? json
          : Array.isArray(json.data)
            ? json.data
            : Array.isArray(json.users)
              ? json.users
              : [];
      const first = candidates.find((u) => typeof u?.id === 'string');
      return first?.id ?? null;
    } catch (err: any) {
      this.logger.warn(
        `Dots findUserIdByEmail parse failed: ${err?.message ?? String(err)}`,
      );
      return null;
    }
  }

  /**
   * White-label: Request a verification code sent via SMS to the user's phone.
   * Must be called before submitCompliance; Dots returns 403 "User is unverified" until verified.
   * See https://docs.dots.dev/apireference/users/send-verification-token
   */
  async sendVerificationToken(dotsUserId: string): Promise<void> {
    if (!this.authHeader || !dotsUserId?.trim()) {
      throw new Error('Dots not configured or missing user id');
    }
    const url = `${this.baseUrl.replace(/\/$/, '')}/users/${encodeURIComponent(dotsUserId.trim())}/send-verification-token`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: this.authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    if (!response.ok) {
      const text = await response.text();
      let message: string;
      try {
        const json = JSON.parse(text);
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      // Normalize Dots daily rate-limit error for a clearer user-facing message
      if (
        response.status === 400 &&
        /maximum number of messages|daily limit|rate limit/i.test(message)
      ) {
        throw new Error(
          "You've reached the daily limit for verification codes. Please try again tomorrow.",
        );
      }
      throw new Error(`Dots send verification token failed (${response.status}): ${message}`);
    }
  }

  /**
   * White-label: Verify the user with the code they received via SMS.
   * See https://docs.dots.dev/apireference/users/verify-a-user
   */
  async verifyUser(dotsUserId: string, code: string): Promise<void> {
    if (!this.authHeader || !dotsUserId?.trim()) {
      throw new Error('Dots not configured or missing user id');
    }
    const url = `${this.baseUrl.replace(/\/$/, '')}/users/${encodeURIComponent(dotsUserId.trim())}/verify`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: this.authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token: code.trim() }),
    });
    if (!response.ok) {
      const text = await response.text();
      let message: string;
      try {
        const json = JSON.parse(text);
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      throw new Error(`Dots verify user failed (${response.status}): ${message}`);
    }
  }

  /**
   * White-label: Submit compliance (W-9 or W-8BEN) for a Dots user.
   * See https://docs.dots.dev/apireference/users/submit-compliance-information
   */
  async submitCompliance(
    dotsUserId: string,
    payload: DotsCompliancePayload,
    userEmail?: string,
  ): Promise<void> {
    if (!this.authHeader || !dotsUserId?.trim()) {
      throw new Error('Dots not configured or missing user id');
    }
    const url = `${this.baseUrl.replace(/\/$/, '')}/users/${encodeURIComponent(dotsUserId.trim())}/compliance`;
    let body: Record<string, unknown>;
    if (payload.type === 'w9') {
      // Dots expects { type: 'w9', w9: { name, tin, country, address, ... } }; tin and address are required.
      const stateRaw = payload.state?.trim();
      const country = payload.country?.trim()?.toUpperCase();
      const state =
        country === 'US' && stateRaw && stateRaw.length > 2
          ? US_STATE_TO_CODE[stateRaw] ?? stateRaw
          : stateRaw;
      const w9Payload: Record<string, unknown> = {};
      if (payload.name?.trim()) w9Payload.name = payload.name.trim();
      const tinDigits = payload.taxId?.trim().replace(/\D/g, '') ?? '';
      if (tinDigits.length === 9) w9Payload.tin = tinDigits;
      if (payload.country?.trim()) w9Payload.country = payload.country.trim();
      if (payload.taxClassification?.trim()) w9Payload.tax_classification = payload.taxClassification.trim();
      w9Payload.address = {
        ...(payload.addressLine1?.trim() && { line_1: payload.addressLine1.trim() }),
        ...(payload.addressLine2?.trim() && { line_2: payload.addressLine2.trim() }),
        ...(payload.city?.trim() && { city: payload.city.trim() }),
        ...(state && { state }),
        ...(payload.postalCode?.trim() && { postcode: payload.postalCode.trim() }),
        ...(payload.country?.trim() && { country: payload.country.trim() }),
      };
      body = { type: 'w9', w9: w9Payload };
    } else {
      // Dots expects { type: 'w8ben', w8ben: { citizenship_country, name, address, ... } }; address is required.
      const w8benPayload: Record<string, unknown> = {};
      if (payload.countryOfCitizenship?.trim()) w8benPayload.citizenship_country = payload.countryOfCitizenship.trim();
      if (payload.name?.trim()) w8benPayload.name = payload.name.trim();
      if (payload.signature?.trim()) {
        w8benPayload.signature = {
          name: payload.signature.trim(),
          consent: true,
          ...(userEmail && { email: userEmail }),
        };
      }
      if (payload.taxId?.trim()) {
        const taxId = payload.taxId.trim().replace(/[\s\-]/g, '');
        if (taxId) {
          w8benPayload.foreign_tax_id = taxId;
          w8benPayload.tax_id = taxId;
        }
      }
      const dob = normalizeDateToISO(payload.dateOfBirth);
      if (dob) w8benPayload.date_of_birth = dob;
      if (payload.permanentResidenceAddress != null && Object.keys(payload.permanentResidenceAddress).length > 0) {
        w8benPayload.address = payload.permanentResidenceAddress;
      } else {
        const address: Record<string, string> = {
          ...(payload.addressLine1?.trim() && { line_1: payload.addressLine1.trim() }),
          ...(payload.city?.trim() && { city: payload.city.trim() }),
          ...(payload.postalCode?.trim() && { postcode: payload.postalCode.trim() }),
          ...((payload.country?.trim() || payload.countryOfCitizenship?.trim()) && {
            country: (payload.country || payload.countryOfCitizenship || '').trim(),
          }),
        };
        w8benPayload.address = address;
      }
      body = { type: 'w8ben', w8ben: w8benPayload };
    }
    const response = await fetch(url, {
      method: 'PUT',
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
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      // If the user already has a verified SSN/TIN on file, Dots returns a 403
      // "Unable to change already verified SSN on user". In our product, we
      // treat this as a non-fatal, idempotent success: the existing verified
      // SSN remains and we allow the user to continue without changing it.
      if (
        response.status === 403 &&
        /unable to change already verified ssn on user/i.test(message)
      ) {
        return;
      }
      if (/date of birth does not match/i.test(message)) {
        message +=
          ' The date of birth must match the one on file with your tax authority for this tax ID. Use real matching data.';
      }
      throw new Error(
        `Dots submit compliance failed (${response.status}): ${message}`,
      );
    }
  }

  /**
   * White-label: Add address for a Dots user (e.g. after W-9 compliance).
   * See https://docs.dots.dev/apireference/users/add-user-address
   */
  async addUserAddress(
    dotsUserId: string,
    params: DotsUserAddressParams,
  ): Promise<void> {
    if (!this.authHeader || !dotsUserId?.trim()) {
      throw new Error('Dots not configured or missing user id');
    }
    const url = `${this.baseUrl.replace(/\/$/, '')}/users/${encodeURIComponent(dotsUserId.trim())}/address`;
    const country = params.country?.trim()?.toUpperCase();
    const stateRaw = params.state?.trim();
    const state =
      country === 'US' && stateRaw && stateRaw.length > 2
        ? US_STATE_TO_CODE[stateRaw] ?? stateRaw
        : stateRaw;
    const body = {
      line_1: params.line1.trim(),
      ...(params.line2?.trim() && { line_2: params.line2.trim() }),
      city: params.city.trim(),
      state: state ?? stateRaw,
      postal_code: params.postalCode.trim(),
      country: params.country.trim(),
    };
    const response = await fetch(url, {
      method: 'PUT',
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
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      throw new Error(
        `Dots add user address failed (${response.status}): ${message}`,
      );
    }
  }

  /**
   * White-label: Add a bank payout method for a Dots user.
   * See https://docs.dots.dev/apireference/users/add-a-payout-method
   */
  async addPayoutMethod(
    dotsUserId: string,
    params: DotsPayoutMethodParams,
  ): Promise<void> {
    if (!this.authHeader || !dotsUserId?.trim()) {
      throw new Error('Dots not configured or missing user id');
    }
    const isoCountry = (params.countryCode?.trim() ?? 'US').toUpperCase();
    const countryCode = toDotsCountryCode(params.countryCode?.trim()) ?? params.countryCode?.trim() ?? '1';
    let routingNumber = params.routingNumber.trim().replace(/\D/g, '');

    if (isoCountry === 'CA' && routingNumber.length === 8) {
      routingNumber = '0' + routingNumber;
    }

    if (routingNumber.length > 0 && routingNumber.length !== 9) {
      throw new Error(
        isoCountry === 'CA'
          ? 'Invalid routing number. Canadian routing numbers are 8 digits (transit + institution).'
          : 'Invalid routing number. US routing numbers must be exactly 9 digits.',
      );
    }

    if (isoCountry === 'US' && routingNumber.length === 9 && !isValidUsRoutingNumber(routingNumber)) {
      throw new Error(
        'Invalid routing number. The routing number failed validation. Use a valid 9-digit US routing number.',
      );
    }

    const url = `${this.baseUrl.replace(/\/$/, '')}/users/${encodeURIComponent(dotsUserId.trim())}/payout-methods`;
    const body = {
      platform: 'ach',
      routing_number: routingNumber,
      account_number: params.accountNumber.trim().replace(/\D/g, ''),
      account_type: params.accountType,
      account_holder_name: params.accountHolderName.trim(),
      country_code: countryCode,
      currency: 'usd',
    };
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'PUT',
        headers: {
          Authorization: this.authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    } catch (fetchErr) {
      const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      const isNetworkError =
        msg === 'fetch failed' ||
        /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|network|socket/i.test(msg);
      throw new Error(
        isNetworkError
          ? 'Unable to reach the payment provider. Please try again later or contact support.'
          : `Payment provider request failed: ${msg}`,
      );
    }
    if (!response.ok) {
      const text = await response.text();
      let message: string;
      try {
        const json = JSON.parse(text);
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      if (response.status === 422 && /invalid bank account/i.test(message)) {
        const isSandbox = this.baseUrl.includes('senddotssandbox');
        message =
          'Invalid bank account info. Use a valid 9-digit US routing number (must pass checksum validation) and account number. ' +
          (isSandbox
            ? 'In sandbox, connect a real bank account via Plaid or use credentials from the Dots dashboard.'
            : 'Test routing numbers are not accepted in production. Use real bank details or switch to sandbox (DOTS_API_BASE_URL) for testing.');
      }
      throw new Error(
        `Dots add payout method failed (${response.status}): ${message}`,
      );
    }
  }

  /**
   * White-label: Add a PayPal payout method for a Dots user.
   * Same PUT users/:id/payout-methods endpoint with platform: 'paypal'.
   * See https://docs.dots.dev/apireference/users/add-a-payout-method
   */
  async addPayPalPayoutMethod(
    dotsUserId: string,
    params: { email: string },
  ): Promise<void> {
    if (!this.authHeader || !dotsUserId?.trim()) {
      throw new Error('Dots not configured or missing user id');
    }
    const email = (params.email || '').trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('A valid PayPal email is required');
    }
    const url = `${this.baseUrl.replace(/\/$/, '')}/users/${encodeURIComponent(dotsUserId.trim())}/payout-methods`;
    const body = {
      platform: 'paypal',
      email,
      currency: 'usd',
    };
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'PUT',
        headers: {
          Authorization: this.authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    } catch (fetchErr) {
      const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      const isNetworkError =
        msg === 'fetch failed' ||
        /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|network|socket/i.test(msg);
      throw new Error(
        isNetworkError
          ? 'Unable to reach the payment provider. Please try again later or contact support.'
          : `Payment provider request failed: ${msg}`,
      );
    }
    if (!response.ok) {
      const text = await response.text();
      let message: string;
      try {
        const json = JSON.parse(text);
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      throw new Error(
        `Dots add PayPal payout method failed (${response.status}): ${message}`,
      );
    }
  }

  /**
   * White-label: Add a Venmo payout method for a Dots user.
   * Same PUT users/:id/payout-methods endpoint with platform: 'venmo'.
   * See https://docs.dots.dev/apireference/users/add-a-payout-method
   */
  async addVenmoPayoutMethod(
    dotsUserId: string,
    params: { phone: string },
  ): Promise<void> {
    if (!this.authHeader || !dotsUserId?.trim()) {
      throw new Error('Dots not configured or missing user id');
    }
    const phone = (params.phone || '').replace(/\D/g, '').trim();
    if (!phone || phone.length < 10) {
      throw new Error('A valid Venmo phone number is required');
    }
    const url = `${this.baseUrl.replace(/\/$/, '')}/users/${encodeURIComponent(dotsUserId.trim())}/payout-methods`;
    const e164 = phone.length === 10 ? `1${phone}` : phone;
    const body = {
      platform: 'venmo',
      phone_number: e164,
      currency: 'usd',
    };
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'PUT',
        headers: {
          Authorization: this.authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    } catch (fetchErr) {
      const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      const isNetworkError =
        msg === 'fetch failed' ||
        /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|network|socket/i.test(msg);
      throw new Error(
        isNetworkError
          ? 'Unable to reach the payment provider. Please try again later or contact support.'
          : `Payment provider request failed: ${msg}`,
      );
    }
    if (!response.ok) {
      const text = await response.text();
      let message: string;
      try {
        const json = JSON.parse(text);
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      if (/not supported for user's country|not available in your country/i.test(message)) {
        throw new Error(
          "Venmo isn't available in your country. Try PayPal or bank transfer instead.",
        );
      }
      throw new Error(message);
    }
  }

  /**
   * White-label: Add a Cash App payout method for a Dots user.
   * Uses the same users/:id/payout-methods endpoint with platform: 'cash_app'.
   * The cashtag is sent without the leading '$' character.
   */
  async addCashAppPayoutMethod(
    dotsUserId: string,
    params: { cashtag: string },
  ): Promise<void> {
    if (!this.authHeader || !dotsUserId?.trim()) {
      throw new Error('Dots not configured or missing user id');
    }
    const raw = (params.cashtag || '').trim();
    const normalized = raw.startsWith('$') ? raw.slice(1) : raw;
    if (!normalized) {
      throw new Error('A valid Cash App $Cashtag is required');
    }
    const url = `${this.baseUrl.replace(/\/$/, '')}/users/${encodeURIComponent(dotsUserId.trim())}/payout-methods`;
    const body = {
      platform: 'cashapp',
      cashtag: normalized,
      currency: 'usd',
    };
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'PUT',
        headers: {
          Authorization: this.authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    } catch (fetchErr) {
      const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      const isNetworkError =
        msg === 'fetch failed' ||
        /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|network|socket/i.test(msg);
      throw new Error(
        isNetworkError
          ? 'Unable to reach the payment provider. Please try again later or contact support.'
          : `Payment provider request failed: ${msg}`,
      );
    }
    if (!response.ok) {
      const text = await response.text();
      let message: string;
      try {
        const json = JSON.parse(text);
        message = json.message ?? json.error ?? JSON.stringify(json);
      } catch {
        message = text || response.statusText;
      }
      throw new Error(
        `Dots add Cash App payout method failed (${response.status}): ${message}`,
      );
    }
  }
}
