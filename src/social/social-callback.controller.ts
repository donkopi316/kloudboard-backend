import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { SupabaseService } from '../supabase/supabase.service';
import { SocialStatsService } from './social-stats.service';
import { getTwitterRedirectUri } from './twitter-redirect-uri.util';
import { TwitterOAuthStateService } from './twitter-oauth-state.service';
import { fetchSocialOutbound } from './social-outbound-fetch';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FACEBOOK_TOKEN_URL = 'https://graph.facebook.com/v17.0/oauth/access_token';
const FACEBOOK_GRAPH_URL = 'https://graph.facebook.com/v17.0';
// Use api.x.com (avoids connect timeout when api.twitter.com is blocked or unreachable).
const TWITTER_TOKEN_URL = 'https://api.x.com/2/oauth2/token';
const TWITTER_TOKEN_TIMEOUT_MS = 30_000;
const TIKTOK_TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';

const SUPPORTED_PLATFORMS = ['google', 'youtube', 'twitter', 'tiktok', 'instagram'] as const;

type StatePayload = {
  userId?: string;
  platform?: string;
  timestamp?: number;
  redirectUri?: string;
  codeVerifier?: string;
  projectId?: string;
};

/** Node fetch often sets `cause` (e.g. ETIMEDOUT, ENOTFOUND); log it for OAuth/token debugging. */
function formatFetchError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const parts: string[] = [err.message || 'Error'];
  const c = (err as Error & { cause?: unknown }).cause;
  if (c instanceof Error) {
    parts.push(`cause: ${c.message}`);
    const code = (c as NodeJS.ErrnoException).code;
    if (code) parts.push(`errno: ${code}`);
  } else if (c != null && typeof c === 'object' && 'code' in c) {
    parts.push(`errno: ${String((c as NodeJS.ErrnoException).code)}`);
  } else if (c != null) {
    parts.push(`cause: ${String(c)}`);
  }
  return parts.join(' | ');
}

/** User-facing copy for Instagram OAuth popup / dashboard toasts (codes stay stable for logs). */
const IG_OAUTH_MSG = {
  invalidState:
    'Your login session expired or was interrupted. Close this window and tap Connect or Reconnect again.',
  notConfigured:
    'Instagram connection is not configured on the server (missing INSTAGRAM_CLIENT_ID / INSTAGRAM_CLIENT_SECRET).',
  tokenNetwork:
    'Could not reach Meta to complete login. Check your network, firewall, DNS, or VPN, then try again.',
  tokenMetaRejected: (detail: string) =>
    `Meta rejected the login exchange.${detail ? ` ${detail}` : ' Verify the app secret matches your Meta app and your redirect URI is whitelisted exactly.'}`,
  noAccessToken:
    'Meta did not return an access token. Try connecting again. If it keeps happening, confirm your Meta app is in Development/Live and test users are added when required.',
  facebookAccounts:
    'We could not load your Facebook Pages. Confirm you granted access to the Pages you manage during login, and that this Facebook account owns or administers a Page.',
  noProfessionalInstagram:
    'No Instagram professional account is linked to a Facebook Page. In Instagram, switch this profile to Business or Creator, link it to a Facebook Page you manage, then try again.',
  instagramProfile:
    'We could not load your Instagram profile from Meta. Try again shortly. If it continues, confirm your Instagram is Business or Creator and linked to your Facebook Page.',
  migration:
    'The database needs an update for social connections. Please contact support or your administrator.',
  saveFailed:
    'We could not save your Instagram connection. Try again in a moment.',
} as const;

function parseFacebookGraphUserMessage(errBody: string): string | undefined {
  try {
    const j = JSON.parse(errBody) as {
      error?: { message?: string; error_user_msg?: string };
    };
    const m = j?.error?.error_user_msg || j?.error?.message;
    if (m && typeof m === 'string' && m.trim()) return m.trim();
  } catch {
    return undefined;
  }
  return undefined;
}

@Controller('api/social')
export class SocialCallbackController {
  constructor(
    private readonly config: ConfigService,
    private readonly supabase: SupabaseService,
    private readonly statsService: SocialStatsService,
    private readonly twitterState: TwitterOAuthStateService,
  ) { }

  @Get(':platform/callback')
  async handleCallback(
    @Param('platform') platform: string,
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Query('error_description') errorDescription: string,
    @Query('hub.challenge') hubChallenge: string,
    @Req() req: Request,
    @Res({ passthrough: false }) res: Response,
  ) {
    const p = platform?.toLowerCase();
    if (p === 'instagram' && hubChallenge) {
      return res.send(hubChallenge);
    }
    if (!SUPPORTED_PLATFORMS.includes(p as any)) {
      return this.redirectWithError(res, 'unsupported_platform', this.getDefaultPath(p));
    }
    if (error) {
      const errMsg = error === 'access_denied' ? 'cancelled' : errorDescription || error;
      if (p === 'instagram') {
        const desc =
          error === 'access_denied'
            ? 'You cancelled Instagram login. Tap Connect again when you are ready to authorize Kloudboard.'
            : (errorDescription?.trim() ||
              `Meta reported an error (${error}). Try again or check your Meta app settings.`);
        return this.redirectWithError(
          res,
          errMsg,
          this.getOAuthClosingPath(p),
          undefined,
          desc,
          'instagram',
        );
      }
      return this.redirectWithError(res, errMsg, this.getOAuthClosingPath(p));
    }
    if (!code || !state) {
      if (p === 'instagram') {
        return this.redirectWithError(
          res,
          'missing_code_or_state',
          this.getOAuthClosingPath(p),
          undefined,
          'Instagram login did not return a complete response. Close the window and tap Connect again.',
          'instagram',
        );
      }
      return this.redirectWithError(res, 'missing_code_or_state', this.getOAuthClosingPath(p));
    }

    let payload: StatePayload;
    if (p === 'twitter') {
      const twitterPayload = this.twitterState.get(state);
      if (twitterPayload) {
        payload = { ...twitterPayload };
      } else {
        try {
          payload = JSON.parse(
            Buffer.from(state, 'base64url').toString('utf8'),
          ) as StatePayload;
        } catch {
          return this.redirectWithError(res, 'invalid_state', this.getOAuthClosingPath(p));
        }
      }
    } else {
      try {
        payload = JSON.parse(
          Buffer.from(state, 'base64url').toString('utf8'),
        ) as StatePayload;
      } catch {
        return p === 'instagram'
          ? this.redirectWithError(
            res,
            'invalid_state',
            this.getOAuthClosingPath(p),
            undefined,
            IG_OAUTH_MSG.invalidState,
            'instagram',
          )
          : this.redirectWithError(res, 'invalid_state', this.getDefaultPath(p));
      }
    }
    const userId = payload?.userId;
    if (!userId) {
      return p === 'instagram'
        ? this.redirectWithError(
          res,
          'invalid_state',
          this.getOAuthClosingPath(p),
          undefined,
          IG_OAUTH_MSG.invalidState,
          'instagram',
        )
        : this.redirectWithError(res, 'invalid_state', this.getDefaultPath(p));
    }
    const statePlatform = (payload.platform || p) as string;

    if (statePlatform === 'instagram') {
      return this.handleInstagramCallback(res, code, payload);
    }

    if (statePlatform === 'twitter') {
      return this.handleTwitterCallback(req, res, code, state, payload);
    }

    if (statePlatform === 'tiktok') {
      return this.handleTikTokCallback(res, code, payload);
    }

    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    const clientSecret = this.config.get<string>('GOOGLE_CLIENT_SECRET');
    // Same redirect_uri as auth: backend URL (or from state for backwards compat).
    const backendUrl = (
      this.config.get<string>('BACKEND_URL') ||
      this.config.get<string>('NEXT_PUBLIC_BACKEND_URL') ||
      'http://localhost:5000'
    ).replace(/\/$/, '').replace(/\/api\/?$/, '');
    const redirectUri =
      (typeof payload.redirectUri === 'string' && payload.redirectUri.trim()) ||
      this.config.get<string>('GOOGLE_REDIRECT_URI') ||
      `${backendUrl}/api/social/${statePlatform === 'youtube' ? 'youtube' : 'google'}/callback`;

    if (!clientId || !clientSecret) {
      return this.redirectWithError(res, 'not_configured', this.getOAuthClosingPath(statePlatform));
    }

    const body = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });

    let tokenRes: any;

    try {
      tokenRes = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
    } catch (err) {
      console.warn('[SocialCallback] Google token fetch failed:', err);
      return this.redirectWithError(res, 'token_exchange_failed', this.getOAuthClosingPath(statePlatform));
    }

    if (!tokenRes.ok) {
      const errBody = await tokenRes.text();
      console.warn('[SocialCallback] Google token error:', tokenRes.status, errBody);
      return this.redirectWithError(res, 'token_exchange_failed', this.getOAuthClosingPath(statePlatform));
    }

    const tokens = (await tokenRes.json()) as {
      refresh_token?: string;
      access_token?: string;
      expires_in?: number;
    };
    const refreshToken = tokens?.refresh_token;
    if (!refreshToken) {
      return this.redirectWithError(res, 'no_refresh_token', this.getOAuthClosingPath(statePlatform));
    }
    const accessToken = tokens?.access_token;
    const expiresIn = tokens?.expires_in ?? 3600;
    const tokenExpiresAt = accessToken
      ? new Date(Date.now() + expiresIn * 1000).toISOString()
      : null;

    const frontendBase =
      (this.config.get<string>('FRONTEND_URL') || this.config.get<string>('NEXT_PUBLIC_BASE_URL') || 'http://localhost:3000')
        .replace(/\/api\/?$/, '').replace(/\/$/, '');

    try {
      const service = this.supabase.getServiceClient();

      if (statePlatform === 'youtube') {
        // Save YouTube OAuth to social_connections with token and then fetch channel metadata.
        const row = {
          user_id: userId,
          platform: 'youtube',
          refresh_token: refreshToken,
          ...(accessToken && { access_token: accessToken }),
          ...(tokenExpiresAt && { token_expires_at: tokenExpiresAt }),
          is_connected: true,
          updated_at: new Date().toISOString(),
          ...(payload.projectId && { project_id: payload.projectId }),
        };

        const { error: upsertError } = await service
          .from('social_connections')
          .upsert(row, { onConflict: 'user_id,platform,project_id' });

        if (upsertError) {
          const msg = upsertError.message || '';
          console.warn('[SocialCallback] social_connections upsert error:', msg, upsertError);
          if (msg.includes('does not exist') || msg.includes('relation')) {
            return this.redirectWithError(res, 'migration_required', this.getOAuthClosingPath(statePlatform));
          }
          if (msg.includes('foreign key') || msg.includes('violates')) {
            console.warn('[SocialCallback] FK/constraint error - ensure user exists in auth.users:', userId);
            return this.redirectWithError(res, 'save_failed', this.getOAuthClosingPath(statePlatform));
          }
          // Fallback: try update if row exists, else insert
          const { data: existing } = await service
            .from('social_connections')
            .select('id')
            .eq('user_id', userId)
            .eq('platform', 'youtube')
            .single();
          const { error: fallbackError } = existing
            ? await service.from('social_connections').update(row).eq('user_id', userId).eq('platform', 'youtube')
            : await service.from('social_connections').insert(row);
          if (fallbackError) {
            console.warn('[SocialCallback] fallback save error:', fallbackError.message);
            return this.redirectWithError(res, 'save_failed', this.getOAuthClosingPath(statePlatform));
          }
        }
        // Fetch channel metadata and first stats so social_connections gets channel_url, platform_display_name, etc.
        try {
          await this.statsService.refreshYouTubeStats(userId);
        } catch (e: any) {
          console.warn('[SocialCallback] refresh YouTube stats after connect:', e?.message);
        }
        const redirectTo = `${frontendBase}/auth/oauth-closing.html?youtube_connected=true`;
        res.redirect(302, redirectTo);
      } else {
        // Google Calendar: save to users.google_refresh_token; redirect to calendar.
        const { error: updateError } = await service
          .from('users')
          .update({ google_refresh_token: refreshToken })
          .eq('id', userId);

        if (updateError) {
          console.warn('[SocialCallback] Supabase update error:', updateError.message);
          return this.redirectWithError(res, 'save_failed', '/calendar');
        }
        const redirectTo = `${frontendBase}/calendar?google_connected=true`;
        res.redirect(302, redirectTo);
      }
    } catch (e: any) {
      console.warn('[SocialCallback] Error saving token:', e?.message);
      return this.redirectWithError(res, 'save_failed', this.getOAuthClosingPath(statePlatform));
    }
  }

  private getDefaultPath(platform: string): string {
    if (platform === 'google') return '/calendar';
    return '/dashboard';
  }

  /** For popup OAuth: redirect to minimal page so popup never loads full app. */
  private getOAuthClosingPath(platform: string): string {
    if (platform === 'twitter' || platform === 'youtube' || platform === 'tiktok' || platform === 'instagram')
      return '/auth/oauth-closing.html';
    return this.getDefaultPath(platform);
  }

  /** Build the absolute callback URL from the current request (matches what X redirected the user to). */
  private getCallbackUrlFromRequest(req: Request): string | null {
    try {
      const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'http';
      const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || '';
      const path = (req.originalUrl || req.url || '').split('?')[0] || '/api/social/twitter/callback';
      if (!host) return null;
      const hostLower = host.split(':')[0].toLowerCase();
      // X requires https for production; use https for any non-localhost host
      const scheme = hostLower === 'localhost' || hostLower === '127.0.0.1'
        ? (proto === 'https' ? 'https' : 'http')
        : 'https';
      const url = `${scheme}://${host}${path.startsWith('/') ? path : `/${path}`}`;
      return url.replace(/localhost/g, '127.0.0.1');
    } catch {
      return null;
    }
  }

  private async handleTwitterCallback(
    req: Request,
    res: Response,
    code: string,
    _state: string,
    payload: StatePayload,
  ): Promise<void> {
    console.warn('[Twitter OAuth] Callback hit – exchanging code for tokens');
    const userId = payload.userId!;
    const codeVerifier = payload.codeVerifier;
    if (!codeVerifier) {
      return this.redirectWithError(res, 'invalid_state', '/auth/oauth-closing.html', 'twitter_connected');
    }

    const clientId = this.config.get<string>('TWITTER_CLIENT_ID') ||
      this.config.get<string>('TWITTER_CLIENT_ID');
    const clientSecret = this.config.get<string>('TWITTER_CLIENT_SECRET');
    if (!clientId || !clientSecret) {
      const hint = !clientSecret
        ? 'Add TWITTER_CLIENT_SECRET to the backend .env (X Developer Portal → your app → Client Secret)'
        : 'Add TWITTER_CLIENT_ID or TWITTER_CLIENT_ID to the backend .env';
      return this.redirectWithError(res, 'not_configured', '/auth/oauth-closing.html', 'twitter_connected', hint);
    }

    // redirect_uri must match exactly what was sent in the authorize request (X binds the code to it).
    // Prefer the value stored in state (same string as in auth URL); fall back to request URL or env only when state is missing.
    const fromState = typeof payload.redirectUri === 'string' && payload.redirectUri.trim();
    const fromRequest = this.getCallbackUrlFromRequest(req);
    const backendUrl = (
      this.config.get<string>('BACKEND_URL') ||
      this.config.get<string>('NEXT_PUBLIC_BACKEND_URL') ||
      'http://localhost:5000'
    ).replace(/\/$/, '').replace(/\/api\/?$/, '');
    const explicitRedirect = this.config.get<string>('TWITTER_REDIRECT_URI')?.trim();
    const redirectUri = fromState
      ? payload.redirectUri!.trim()
      : (fromRequest ||
        (explicitRedirect
          ? getTwitterRedirectUri({ backendUrl, explicitRedirect })
          : getTwitterRedirectUri({ backendUrl })));

    console.warn('[Twitter OAuth] Token exchange redirect_uri:', redirectUri, fromState ? '(from state)' : fromRequest ? '(from request)' : '(from env)');

    const body = new URLSearchParams({
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    });

    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TWITTER_TOKEN_TIMEOUT_MS);
    let tokenRes: Awaited<ReturnType<typeof fetch>>;
    try {
      tokenRes = await fetch(TWITTER_TOKEN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${basicAuth}`,
        },
        body: body.toString(),
        signal: controller.signal,
      });
    } catch (err: any) {
      clearTimeout(timeoutId);
      const msg = err?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT' || err?.name === 'AbortError'
        ? 'Connection to X timed out. Try again or check network.'
        : err?.message || 'token_exchange_failed';
      console.warn('[SocialCallback] Twitter token request failed:', msg);
      return this.redirectWithError(res, 'token_exchange_failed', '/auth/oauth-closing.html', 'twitter_connected', msg);
    }
    clearTimeout(timeoutId);

    if (!tokenRes.ok) {
      const errBody = await tokenRes.text();
      console.warn('[SocialCallback] Twitter token error:', tokenRes.status, errBody);
      const hint =
        errBody.length > 0 && errBody.length < 800
          ? errBody
          : `HTTP ${tokenRes.status} from X token endpoint`;
      // Same-window OAuth must land on oauth-closing → /dashboard with twitter_connected= (not social_connected=)
      return this.redirectWithError(
        res,
        'token_exchange_failed',
        '/auth/oauth-closing.html',
        'twitter_connected',
        hint,
      );
    }

    const tokens = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    const accessToken = tokens?.access_token;
    const refreshToken = tokens?.refresh_token;
    if (!accessToken) {
      return this.redirectWithError(res, 'no_access_token', '/auth/oauth-closing.html', 'twitter_connected');
    }

    const expiresIn = tokens?.expires_in ?? 7200;
    const tokenExpiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

    const frontendBase = (
      this.config.get<string>('FRONTEND_URL') ||
      this.config.get<string>('NEXT_PUBLIC_BASE_URL') ||
      'http://localhost:3000'
    ).replace(/\/api\/?$/, '').replace(/\/$/, '');

    try {
      const service = this.supabase.getServiceClient();
      const projectId = payload.projectId ?? null;
      const row = {
        user_id: userId,
        platform: 'twitter',
        access_token: accessToken,
        refresh_token: refreshToken ?? null,
        token_expires_at: tokenExpiresAt,
        is_connected: true,
        connection_error: null,
        updated_at: new Date().toISOString(),
        project_id: projectId,
      };

      const { error: upsertError } = await service
        .from('social_connections')
        .upsert(row, { onConflict: 'user_id,platform,project_id' });

      if (upsertError) {
        const msg = upsertError.message || '';
        console.warn('[SocialCallback] Twitter social_connections upsert error:', msg, upsertError);
        if (msg.includes('does not exist') || msg.includes('relation')) {
          return this.redirectWithError(res, 'migration_required', '/auth/oauth-closing.html', 'twitter_connected');
        }
        let existingQuery = service
          .from('social_connections')
          .select('id')
          .eq('user_id', userId)
          .eq('platform', 'twitter');
        existingQuery = projectId
          ? existingQuery.eq('project_id', projectId)
          : existingQuery.is('project_id', null);
        const { data: existing } = await existingQuery.maybeSingle();
        let updateQuery = service.from('social_connections').update(row).eq('user_id', userId).eq('platform', 'twitter');
        updateQuery = projectId
          ? updateQuery.eq('project_id', projectId)
          : updateQuery.is('project_id', null);
        const { error: fallbackError } = existing
          ? await updateQuery
          : await service.from('social_connections').insert(row);
        if (fallbackError) {
          console.warn('[SocialCallback] Twitter fallback save error:', fallbackError.message);
          return this.redirectWithError(res, 'save_failed', '/auth/oauth-closing.html', 'twitter_connected');
        }
      }

      // Verify the row was persisted (avoids showing success when DB write didn't actually persist)
      let verifyQuery = service
        .from('social_connections')
        .select('id')
        .eq('user_id', userId)
        .eq('platform', 'twitter');
      verifyQuery = projectId
        ? verifyQuery.eq('project_id', projectId)
        : verifyQuery.is('project_id', null);
      const { data: verified, error: verifyError } = await verifyQuery.maybeSingle();

      if (verifyError || !verified) {
        console.warn('[SocialCallback] Twitter row missing after save, retrying with insert:', verifyError?.message);
        const { error: insertError } = await service.from('social_connections').insert(row);
        if (insertError) {
          console.warn('[SocialCallback] Twitter insert retry failed:', insertError.message);
          return this.redirectWithError(res, 'save_failed', '/auth/oauth-closing.html', 'twitter_connected');
        }
      }

      // Redirect to minimal page so popup never loads full app (matches YouTube flow: twitter_connected=true)
      const redirectTo = `${frontendBase}/auth/oauth-closing.html?twitter_connected=true`;
      res.redirect(302, redirectTo);
    } catch (e: any) {
      console.warn('[SocialCallback] Twitter error saving token:', e?.message);
      return this.redirectWithError(res, 'save_failed', '/auth/oauth-closing.html', 'twitter_connected');
    }
  }

  private async handleInstagramCallback(
    res: Response,
    code: string,
    payload: StatePayload,
  ): Promise<void> {
    const userId = payload.userId;
    if (!userId) {
      return this.redirectInstagramOAuthError(res, 'invalid_state', IG_OAUTH_MSG.invalidState);
    }

    const clientId = this.config.get<string>('INSTAGRAM_CLIENT_ID');
    const clientSecret = this.config.get<string>('INSTAGRAM_CLIENT_SECRET');
    if (!clientId || !clientSecret) {
      return this.redirectInstagramOAuthError(res, 'not_configured', IG_OAUTH_MSG.notConfigured);
    }

    const explicitRedirect = this.config.get<string>('INSTAGRAM_REDIRECT_URI')?.trim();
    const backendUrl = (
      this.config.get<string>('BACKEND_URL') ||
      this.config.get<string>('NEXT_PUBLIC_BACKEND_URL') ||
      'http://localhost:5000'
    ).replace(/\/$/, '').replace(/\/api\/?$/, '');
    const redirectUri =
      explicitRedirect && explicitRedirect.length > 0
        ? explicitRedirect
        : `${backendUrl}/api/social/instagram/callback`;

    const tokenParams = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code,
    });

    let tokenRes: Awaited<ReturnType<typeof fetchSocialOutbound>>;
    try {
      // Use undici agent (60s connect) — global fetch defaults to 10s connect and fails to graph.facebook.com on slow/blocked routes.
      tokenRes = await fetchSocialOutbound(`${FACEBOOK_TOKEN_URL}?${tokenParams.toString()}`);
    } catch (err) {
      console.warn(
        '[SocialCallback] Instagram token fetch failed:',
        formatFetchError(err),
        '(check outbound HTTPS to graph.facebook.com: firewall, DNS, proxy, or corporate SSL inspection)',
      );
      return this.redirectInstagramOAuthError(
        res,
        'token_exchange_failed',
        `${IG_OAUTH_MSG.tokenNetwork} (${formatFetchError(err)})`,
      );
    }

    if (!tokenRes.ok) {
      const errBody = await tokenRes.text().catch(() => '');
      console.warn('[SocialCallback] Instagram token error:', tokenRes.status, errBody);
      const metaMsg = parseFacebookGraphUserMessage(errBody);
      return this.redirectInstagramOAuthError(
        res,
        'token_exchange_failed',
        IG_OAUTH_MSG.tokenMetaRejected(metaMsg ? `Meta says: ${metaMsg}` : ''),
      );
    }

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      token_type?: string;
      expires_in?: number;
    };
    const userAccessToken = tokenJson.access_token;
    if (!userAccessToken) {
      return this.redirectInstagramOAuthError(res, 'no_access_token', IG_OAUTH_MSG.noAccessToken);
    }

    let metaFacebookUserId: string | undefined;
    try {
      const meUrl = `${FACEBOOK_GRAPH_URL}/me?fields=id&access_token=${encodeURIComponent(
        userAccessToken,
      )}`;
      const meRes = await fetchSocialOutbound(meUrl);
      if (meRes.ok) {
        const meJson = (await meRes.json()) as { id?: string };
        if (meJson.id) metaFacebookUserId = String(meJson.id);
      } else {
        const errBody = await meRes.text().catch(() => '');
        console.warn('[SocialCallback] Instagram /me id error:', meRes.status, errBody);
      }
    } catch (e: any) {
      console.warn('[SocialCallback] Instagram /me id fetch failed:', e?.message);
    }

    // Fetch pages with connected Instagram business accounts.
    const accountsUrl = `${FACEBOOK_GRAPH_URL}/me/accounts?fields=name,instagram_business_account,access_token&access_token=${encodeURIComponent(
      userAccessToken,
    )}`;

    const accountsRes = await fetchSocialOutbound(accountsUrl);
    if (!accountsRes.ok) {
      const errBody = await accountsRes.text().catch(() => '');
      console.warn('[SocialCallback] Instagram /me/accounts error:', accountsRes.status, errBody);
      const metaMsg = parseFacebookGraphUserMessage(errBody);
      return this.redirectInstagramOAuthError(
        res,
        'facebook_accounts_error',
        metaMsg
          ? `${IG_OAUTH_MSG.facebookAccounts} Meta says: ${metaMsg}`
          : IG_OAUTH_MSG.facebookAccounts,
      );
    }

    const accountsJson = (await accountsRes.json()) as {
      data?: Array<{
        id?: string;
        name?: string;
        access_token?: string;
        instagram_business_account?: { id?: string };
      }>;
    };
    const pages = accountsJson.data || [];
    const pageWithInstagram = pages.find((page) => page.instagram_business_account?.id);
    if (!pageWithInstagram) {
      console.warn('[SocialCallback] No Instagram business account connected to any Facebook Page');
      return this.redirectInstagramOAuthError(
        res,
        'no_instagram_business_account',
        IG_OAUTH_MSG.noProfessionalInstagram,
      );
    }

    const pageAccessToken = pageWithInstagram.access_token || userAccessToken;
    const instagramBusinessId = pageWithInstagram.instagram_business_account!.id!;

    // Fetch Instagram account details.
    const igFields = ['id', 'username', 'name', 'profile_picture_url'].join(',');
    const igUrl = `${FACEBOOK_GRAPH_URL}/${instagramBusinessId}?fields=${encodeURIComponent(
      igFields,
    )}&access_token=${encodeURIComponent(pageAccessToken)}`;

    const igRes = await fetchSocialOutbound(igUrl);
    if (!igRes.ok) {
      const errBody = await igRes.text().catch(() => '');
      console.warn('[SocialCallback] Instagram account fetch error:', igRes.status, errBody);
      const metaMsg = parseFacebookGraphUserMessage(errBody);
      return this.redirectInstagramOAuthError(
        res,
        'instagram_api_error',
        metaMsg
          ? `${IG_OAUTH_MSG.instagramProfile} Meta says: ${metaMsg}`
          : IG_OAUTH_MSG.instagramProfile,
      );
    }

    const igJson = (await igRes.json()) as {
      id?: string;
      username?: string;
      name?: string;
      profile_picture_url?: string;
    };

    const now = new Date().toISOString();
    const service = this.supabase.getServiceClient();
    const row = {
      user_id: userId,
      platform: 'instagram',
      access_token: pageAccessToken,
      token_expires_at: tokenJson.expires_in ? new Date(Date.now() + tokenJson.expires_in * 1000).toISOString() : null,
      is_connected: true,
      updated_at: now,
      last_sync_at: now,
      ...(instagramBusinessId && { platform_user_id: instagramBusinessId }),
      ...(metaFacebookUserId && { meta_facebook_user_id: metaFacebookUserId }),
      ...(igJson.username && { platform_username: igJson.username }),
      ...(igJson.name && { platform_display_name: igJson.name }),
      ...(igJson.profile_picture_url && { platform_avatar_url: igJson.profile_picture_url }),
      ...(igJson.username && { channel_url: `https://www.instagram.com/${igJson.username}` }),
      ...(payload.projectId && { project_id: payload.projectId }),
    };

    try {
      const { error: upsertError } = await service
        .from('social_connections')
        .upsert(row, { onConflict: 'user_id,platform,project_id' });

      if (upsertError) {
        const msg = upsertError.message || '';
        console.warn('[SocialCallback] Instagram social_connections upsert error:', msg, upsertError);
        if (msg.includes('does not exist') || msg.includes('relation')) {
          return this.redirectInstagramOAuthError(res, 'migration_required', IG_OAUTH_MSG.migration);
        }

        const { data: existing } = await service
          .from('social_connections')
          .select('id')
          .eq('user_id', userId)
          .eq('platform', 'instagram')
          .maybeSingle();

        const { error: fallbackError } = existing
          ? await service
            .from('social_connections')
            .update(row)
            .eq('user_id', userId)
            .eq('platform', 'instagram')
          : await service.from('social_connections').insert(row);

        if (fallbackError) {
          console.warn('[SocialCallback] Instagram fallback save error:', fallbackError.message);
          return this.redirectInstagramOAuthError(res, 'save_failed', IG_OAUTH_MSG.saveFailed);
        }
      }
    } catch (e: any) {
      console.warn('[SocialCallback] Instagram error saving token:', e?.message);
      return this.redirectInstagramOAuthError(res, 'save_failed', IG_OAUTH_MSG.saveFailed);
    }

    try {
      await this.statsService.refreshInstagramStats(userId);
    } catch (e: any) {
      console.warn('[SocialCallback] refresh Instagram stats after connect:', e?.message);
    }

    const frontendBase =
      (this.config.get<string>('FRONTEND_URL') ||
        this.config.get<string>('NEXT_PUBLIC_BASE_URL') ||
        'http://localhost:3000')
        .replace(/\/api\/?$/, '')
        .replace(/\/$/, '');
    const redirectTo = `${frontendBase}/auth/oauth-closing.html?social_connected=instagram`;
    res.redirect(302, redirectTo);
  }

  private async handleTikTokCallback(
    res: Response,
    code: string,
    payload: StatePayload,
  ): Promise<void> {
    const userId = payload.userId;
    const codeVerifier = payload.codeVerifier;

    if (!userId || !codeVerifier) {
      return this.redirectWithError(res, 'invalid_state', this.getOAuthClosingPath('tiktok'));
    }

    const clientKey =
      this.config.get<string>('TIKTOK_CLIENT_ID') ||
      this.config.get<string>('NEXT_PUBLIC_TIKTOK_CLIENT_ID');
    const clientSecret = this.config.get<string>('TIKTOK_CLIENT_SECRET');

    if (!clientKey || !clientSecret) {
      return this.redirectWithError(
        res,
        'not_configured',
        this.getOAuthClosingPath('tiktok'),
      );
    }

    const backendUrl = (
      this.config.get<string>('BACKEND_URL') ||
      this.config.get<string>('NEXT_PUBLIC_BACKEND_URL') ||
      'http://localhost:5000'
    ).replace(/\/$/, '').replace(/\/api\/?$/, '');

    const explicitRedirect = this.config.get<string>('TIKTOK_REDIRECT_URI')?.trim();
    const redirectUri =
      explicitRedirect && explicitRedirect.length > 0
        ? explicitRedirect
        : `${backendUrl}/api/social/tiktok/callback`;

    const body = new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    });

    let tokenRes: Awaited<ReturnType<typeof fetch>>;
    try {
      tokenRes = await fetch(TIKTOK_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
    } catch (err: any) {
      const msg =
        err?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT'
          ? 'Connection to TikTok timed out. Try again or check network.'
          : err?.message || 'token_exchange_failed';
      console.warn('[SocialCallback] TikTok token request failed:', msg);
      return this.redirectWithError(
        res,
        'token_exchange_failed',
        this.getOAuthClosingPath('tiktok'),
        undefined,
        msg,
      );
    }

    if (!tokenRes.ok) {
      const errBody = await tokenRes.text().catch(() => '');
      console.warn('[SocialCallback] TikTok token error:', tokenRes.status, errBody);
      return this.redirectWithError(
        res,
        'token_exchange_failed',
        this.getOAuthClosingPath('tiktok'),
      );
    }

    const tokens = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      open_id?: string;
      scope?: string;
    };

    const accessToken = tokens.access_token;
    if (!accessToken) {
      return this.redirectWithError(
        res,
        'no_access_token',
        this.getOAuthClosingPath('tiktok'),
      );
    }

    const refreshToken = tokens.refresh_token ?? null;
    const expiresIn = tokens.expires_in ?? 86_400;
    const tokenExpiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

    const frontendBase = (
      this.config.get<string>('FRONTEND_URL') ||
      this.config.get<string>('NEXT_PUBLIC_BASE_URL') ||
      'http://localhost:3000'
    ).replace(/\/api\/?$/, '').replace(/\/$/, '');

    try {
      const service = this.supabase.getServiceClient();
      const row = {
        user_id: userId,
        platform: 'tiktok',
        access_token: accessToken,
        refresh_token: refreshToken,
        token_expires_at: tokenExpiresAt,
        is_connected: true,
        updated_at: new Date().toISOString(),
        ...(tokens.open_id && { platform_user_id: tokens.open_id }),
        ...(payload.projectId && { project_id: payload.projectId }),
      };

      const { error: upsertError } = await service
        .from('social_connections')
        .upsert(row, { onConflict: 'user_id,platform,project_id' });

      if (upsertError) {
        const msg = upsertError.message || '';
        console.warn('[SocialCallback] TikTok social_connections upsert error:', msg, upsertError);
        if (msg.includes('does not exist') || msg.includes('relation')) {
          return this.redirectWithError(
            res,
            'migration_required',
            this.getOAuthClosingPath('tiktok'),
          );
        }

        const { data: existing } = await service
          .from('social_connections')
          .select('id')
          .eq('user_id', userId)
          .eq('platform', 'tiktok')
          .maybeSingle();

        const { error: fallbackError } = existing
          ? await service
            .from('social_connections')
            .update(row)
            .eq('user_id', userId)
            .eq('platform', 'tiktok')
          : await service.from('social_connections').insert(row);

        if (fallbackError) {
          console.warn(
            '[SocialCallback] TikTok fallback save error:',
            fallbackError.message,
          );
          return this.redirectWithError(
            res,
            'save_failed',
            this.getOAuthClosingPath('tiktok'),
          );
        }
      }

      const redirectTo = `${frontendBase}/auth/oauth-closing.html?social_connected=tiktok`;
      res.redirect(302, redirectTo);
    } catch (e: any) {
      console.warn('[SocialCallback] TikTok error saving token:', e?.message);
      return this.redirectWithError(
        res,
        'save_failed',
        this.getOAuthClosingPath('tiktok'),
      );
    }
  }

  private redirectWithError(
    res: Response,
    error: string,
    defaultPath = '/dashboard/calendar',
    paramName?: string,
    errorDescription?: string,
    oauthPlatform?: string,
  ): void {
    const frontendUrl =
      this.config.get<string>('FRONTEND_URL') ||
      this.config.get<string>('NEXT_PUBLIC_BASE_URL') ||
      'http://localhost:3000';
    const baseUrl = frontendUrl.replace(/\/api\/?$/, '').replace(/\/$/, '');
    const param =
      paramName ?? (defaultPath.includes('calendar') ? 'google_connected' : 'social_connected');
    let redirectTo = `${baseUrl}${defaultPath}?${param}=false&error=${encodeURIComponent(error)}`;
    if (errorDescription) {
      redirectTo += `&error_description=${encodeURIComponent(errorDescription)}`;
    }
    if (oauthPlatform) {
      redirectTo += `&oauth_platform=${encodeURIComponent(oauthPlatform)}`;
    }
    res.redirect(302, redirectTo);
  }

  /** Instagram OAuth errors: stable `error` code + human `error_description` + `oauth_platform=instagram` for UI. */
  private redirectInstagramOAuthError(
    res: Response,
    errorCode: string,
    userMessage: string,
  ): void {
    this.redirectWithError(
      res,
      errorCode,
      this.getOAuthClosingPath('instagram'),
      undefined,
      userMessage,
      'instagram',
    );
  }
}
