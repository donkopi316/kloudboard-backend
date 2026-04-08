import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'node:crypto';

/** Default Nango cloud API host. */
const DEFAULT_NANGO_HOST = 'https://api.nango.dev';

/** Nango POST /connect/sessions error body: `{ error: { code, message } }`. */
function parseNangoConnectSessionErrorMessage(body: string): string {
  try {
    const j = JSON.parse(body) as { error?: { message?: string } };
    const m = j?.error?.message;
    if (typeof m === 'string' && m.trim()) return m.trim();
  } catch {
    /* ignore */
  }
  const trimmed = body.trim();
  return trimmed ? trimmed.slice(0, 500) : 'Nango connect session failed';
}

type ConnectSessionResponse = {
  data?: {
    token?: string;
    connect_link?: string;
    expires_at?: string;
  };
};

/** Parsed GET /connection(s)/{id} response (top-level or wrapped in `data`). */
export type NangoConnectionFull = {
  connection_id?: string;
  credentials?: {
    type?: string;
    access_token?: string;
  };
  tags?: Record<string, string>;
};

/**
 * Nango API client for OAuth via Connect UI (YouTube, X/Twitter, TikTok, Instagram/Meta, etc.).
 * Dashboard: create integrations and set NANGO_*_PROVIDER_CONFIG_KEY to each integration’s unique key.
 */
@Injectable()
export class NangoService {
  private readonly logger = new Logger(NangoService.name);

  constructor(private readonly config: ConfigService) {}

  getHost(): string {
    return (
      this.config.get<string>('NANGO_HOST')?.replace(/\/$/, '') ||
      DEFAULT_NANGO_HOST
    );
  }

  getSecretKey(): string | undefined {
    return this.config.get<string>('NANGO_SECRET_KEY')?.trim();
  }

  getYoutubeProviderConfigKey(): string | undefined {
    return this.config.get<string>('NANGO_YOUTUBE_PROVIDER_CONFIG_KEY')?.trim();
  }

  isYoutubeNangoConfigured(): boolean {
    return !!this.getSecretKey() && !!this.getYoutubeProviderConfigKey();
  }

  getTwitterProviderConfigKey(): string | undefined {
    return this.config.get<string>('NANGO_TWITTER_PROVIDER_CONFIG_KEY')?.trim();
  }

  isTwitterNangoConfigured(): boolean {
    return !!this.getSecretKey() && !!this.getTwitterProviderConfigKey();
  }

  getTikTokProviderConfigKey(): string | undefined {
    return this.config.get<string>('NANGO_TIKTOK_PROVIDER_CONFIG_KEY')?.trim();
  }

  isTikTokNangoConfigured(): boolean {
    return !!this.getSecretKey() && !!this.getTikTokProviderConfigKey();
  }

  getInstagramProviderConfigKey(): string | undefined {
    return this.config.get<string>('NANGO_INSTAGRAM_PROVIDER_CONFIG_KEY')?.trim();
  }

  isInstagramNangoConfigured(): boolean {
    return !!this.getSecretKey() && !!this.getInstagramProviderConfigKey();
  }

  /**
   * Verify Nango webhook HMAC (`X-Nango-Hmac-Sha256` vs raw body).
   * @see https://nango.dev/docs/implementation-guides/platform/webhooks-from-nango
   */
  verifyWebhookSignature(rawBody: Buffer, hmacHeader: string | undefined): boolean {
    const secret = this.getSecretKey();
    if (!secret || !hmacHeader || !rawBody?.length) return false;
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(hmacHeader.trim(), 'utf8'));
    } catch {
      return false;
    }
  }

  /**
   * Create a short-lived Connect session for the Nango Connect UI iframe.
   * @see https://nango.dev/docs/reference/api/connect/sessions/create
   */
  private async createConnectSessionForIntegration(
    providerKey: string,
    envHint: string,
    logLabel: string,
    params: { userId: string; projectId?: string },
  ): Promise<{ sessionToken: string; connectLink?: string; expiresAt?: string }> {
    const secret = this.getSecretKey();
    if (!secret || !providerKey) {
      throw new Error(`Nango is not configured (NANGO_SECRET_KEY / ${envHint})`);
    }

    const host = this.getHost();
    const tags: Record<string, string> = {
      end_user_id: params.userId,
      project_id: params.projectId?.trim() || 'global',
    };

    const res = await fetch(`${host}/connect/sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        allowed_integrations: [providerKey],
        tags,
      }),
    });

    const text = await res.text();
    if (!res.ok) {
      const detail = parseNangoConnectSessionErrorMessage(text);
      this.logger.warn(`[${logLabel}] ${res.status} ${text.slice(0, 500)}`);
      const status =
        res.status === 401 || res.status === 403
          ? HttpStatus.UNAUTHORIZED
          : res.status >= 400 && res.status < 500
            ? HttpStatus.BAD_REQUEST
            : HttpStatus.BAD_GATEWAY;
      throw new HttpException(detail, status);
    }

    let json: ConnectSessionResponse;
    try {
      json = JSON.parse(text) as ConnectSessionResponse;
    } catch {
      throw new HttpException(
        'Nango connect session: invalid JSON',
        HttpStatus.BAD_GATEWAY,
      );
    }

    const data = (json.data ?? json) as {
      token?: string;
      connect_link?: string;
      expires_at?: string;
    };
    const sessionToken = data.token;
    if (!sessionToken) {
      throw new HttpException(
        'Nango connect session: missing token',
        HttpStatus.BAD_GATEWAY,
      );
    }

    return {
      sessionToken,
      connectLink: data.connect_link,
      expiresAt: data.expires_at,
    };
  }

  async createYoutubeConnectSession(params: {
    userId: string;
    projectId?: string;
  }): Promise<{ sessionToken: string; connectLink?: string; expiresAt?: string }> {
    const providerKey = this.getYoutubeProviderConfigKey();
    return this.createConnectSessionForIntegration(
      providerKey ?? '',
      'NANGO_YOUTUBE_PROVIDER_CONFIG_KEY',
      'createYoutubeConnectSession',
      params,
    );
  }

  async createTwitterConnectSession(params: {
    userId: string;
    projectId?: string;
  }): Promise<{ sessionToken: string; connectLink?: string; expiresAt?: string }> {
    const providerKey = this.getTwitterProviderConfigKey();
    return this.createConnectSessionForIntegration(
      providerKey ?? '',
      'NANGO_TWITTER_PROVIDER_CONFIG_KEY',
      'createTwitterConnectSession',
      params,
    );
  }

  async createTikTokConnectSession(params: {
    userId: string;
    projectId?: string;
  }): Promise<{ sessionToken: string; connectLink?: string; expiresAt?: string }> {
    const providerKey = this.getTikTokProviderConfigKey();
    return this.createConnectSessionForIntegration(
      providerKey ?? '',
      'NANGO_TIKTOK_PROVIDER_CONFIG_KEY',
      'createTikTokConnectSession',
      params,
    );
  }

  async createInstagramConnectSession(params: {
    userId: string;
    projectId?: string;
  }): Promise<{ sessionToken: string; connectLink?: string; expiresAt?: string }> {
    const providerKey = this.getInstagramProviderConfigKey();
    return this.createConnectSessionForIntegration(
      providerKey ?? '',
      'NANGO_INSTAGRAM_PROVIDER_CONFIG_KEY',
      'createInstagramConnectSession',
      params,
    );
  }

  /**
   * Full connection payload (credentials + tags for ownership checks).
   * @see https://nango.dev/docs/reference/api/connections/get
   */
  async fetchConnection(
    connectionId: string,
    providerConfigKey: string,
  ): Promise<NangoConnectionFull> {
    const secret = this.getSecretKey();
    if (!secret) {
      throw new Error('NANGO_SECRET_KEY is not set');
    }

    const host = this.getHost();
    const url = new URL(`${host}/connections/${encodeURIComponent(connectionId)}`);
    url.searchParams.set('provider_config_key', providerConfigKey);

    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${secret}` },
    });

    const text = await res.text();
    if (!res.ok) {
      this.logger.warn(
        `[fetchConnection] ${res.status} for connection ${connectionId.slice(0, 24)}… ${text.slice(0, 280)}`,
      );
      throw new Error(`Nango get connection failed (${res.status})`);
    }

    let parsed: NangoConnectionFull & { data?: NangoConnectionFull };
    try {
      parsed = JSON.parse(text) as NangoConnectionFull & { data?: NangoConnectionFull };
    } catch {
      throw new Error('Nango get connection: invalid JSON');
    }

    const json = parsed.data ?? parsed;
    return json;
  }

  /**
   * Tags from Connect session must match the authenticated user (and project).
   * Nango normalizes tag keys to lowercase.
   */
  assertConnectionBelongsToUser(
    conn: NangoConnectionFull,
    userId: string,
    projectId?: string,
  ): void {
    const tags = conn.tags ?? {};
    const uid = tags.end_user_id ?? tags['end_user_id'];
    if (!uid || uid !== userId) {
      this.logger.warn('[assertConnectionBelongsToUser] end_user_id mismatch');
      throw new ForbiddenException({
        error: 'forbidden',
        message: 'This connection does not belong to the current user.',
      });
    }
    const expectedProject = projectId?.trim() || 'global';
    const tagProject = tags.project_id ?? tags['project_id'] ?? 'global';
    if (tagProject !== expectedProject) {
      this.logger.warn('[assertConnectionBelongsToUser] project_id mismatch');
      throw new ForbiddenException({
        error: 'forbidden',
        message: 'This connection does not match the selected project.',
      });
    }
  }

  async assertConnectionBelongsToUserById(
    connectionId: string,
    providerConfigKey: string,
    userId: string,
    projectId?: string,
  ): Promise<void> {
    const conn = await this.fetchConnection(connectionId, providerConfigKey);
    this.assertConnectionBelongsToUser(conn, userId, projectId);
  }

  /**
   * Fetch OAuth2 access token for a connection (Nango refreshes expired tokens).
   */
  async getOAuth2AccessToken(connectionId: string, providerConfigKey: string): Promise<string> {
    const conn = await this.fetchConnection(connectionId, providerConfigKey);
    const token = conn.credentials?.access_token;
    if (!token) {
      throw new Error('Nango connection has no access_token');
    }
    return token;
  }

  /**
   * Delete connection in Nango (best-effort; callers may ignore errors).
   * @see https://nango.dev/docs/reference/api/connections/delete
   */
  async deleteConnection(connectionId: string, providerConfigKey: string): Promise<void> {
    const secret = this.getSecretKey();
    if (!secret) {
      throw new Error('NANGO_SECRET_KEY is not set');
    }
    const host = this.getHost();
    const url = new URL(`${host}/connections/${encodeURIComponent(connectionId)}`);
    url.searchParams.set('provider_config_key', providerConfigKey);

    const res = await fetch(url.toString(), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${secret}` },
    });

    if (!res.ok && res.status !== 404) {
      const text = await res.text();
      this.logger.warn(
        `[deleteConnection] ${res.status} ${connectionId.slice(0, 24)}… ${text.slice(0, 200)}`,
      );
      throw new Error(`Nango delete connection failed (${res.status})`);
    }
  }
}
