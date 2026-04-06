import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'node:crypto';

/** Default Nango cloud API host. */
const DEFAULT_NANGO_HOST = 'https://api.nango.dev';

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
 * Nango API client for YouTube OAuth via Connect UI.
 * Dashboard: create a Google-based integration with the same scopes as OAUTH_CONFIGS.youtube
 * (youtube + yt-analytics.readonly + yt-analytics-monetary.readonly, etc.).
 * Set env NANGO_YOUTUBE_PROVIDER_CONFIG_KEY to that integration’s unique key.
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
  async createYoutubeConnectSession(params: {
    userId: string;
    projectId?: string;
  }): Promise<{ sessionToken: string; connectLink?: string; expiresAt?: string }> {
    const secret = this.getSecretKey();
    const providerKey = this.getYoutubeProviderConfigKey();
    if (!secret || !providerKey) {
      throw new Error('Nango is not configured (NANGO_SECRET_KEY / NANGO_YOUTUBE_PROVIDER_CONFIG_KEY)');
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
      this.logger.warn(`[createYoutubeConnectSession] ${res.status} ${text.slice(0, 500)}`);
      throw new Error(`Nango connect session failed (${res.status})`);
    }

    let json: ConnectSessionResponse;
    try {
      json = JSON.parse(text) as ConnectSessionResponse;
    } catch {
      throw new Error('Nango connect session: invalid JSON');
    }

    const data = (json.data ?? json) as {
      token?: string;
      connect_link?: string;
      expires_at?: string;
    };
    const sessionToken = data.token;
    if (!sessionToken) {
      throw new Error('Nango connect session: missing token');
    }

    return {
      sessionToken,
      connectLink: data.connect_link,
      expiresAt: data.expires_at,
    };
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
