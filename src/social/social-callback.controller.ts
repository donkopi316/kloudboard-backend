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

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
// Use api.x.com (avoids connect timeout when api.twitter.com is blocked or unreachable).
const TWITTER_TOKEN_URL = 'https://api.x.com/2/oauth2/token';
const TWITTER_TOKEN_TIMEOUT_MS = 30_000;
const TIKTOK_TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';

const SUPPORTED_PLATFORMS = ['google', 'youtube', 'twitter', 'tiktok'] as const;

type StatePayload = {
  userId?: string;
  platform?: string;
  timestamp?: number;
  redirectUri?: string;
  codeVerifier?: string;
};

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
    @Req() req: Request,
    @Res({ passthrough: false }) res: Response,
  ) {
    const p = platform?.toLowerCase();
    if (!SUPPORTED_PLATFORMS.includes(p as any)) {
      return this.redirectWithError(res, 'unsupported_platform', this.getDefaultPath(p));
    }
    if (error) {
      const errMsg = error === 'access_denied' ? 'cancelled' : errorDescription || error;
      return this.redirectWithError(res, errMsg, this.getOAuthClosingPath(p));
    }
    if (!code || !state) {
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
        return this.redirectWithError(res, 'invalid_state', this.getDefaultPath(p));
      }
    }
    const userId = payload?.userId;
    if (!userId) {
      return this.redirectWithError(res, 'invalid_state', this.getDefaultPath(p));
    }
    const statePlatform = (payload.platform || p) as string;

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

    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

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
        };

        const { error: upsertError } = await service
          .from('social_connections')
          .upsert(row, { onConflict: 'user_id,platform' });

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
          return this.redirectWithError(res, 'save_failed', '/dashboard/calendar');
        }
        const redirectTo = `${frontendBase}/dashboard/calendar?google_connected=true`;
        res.redirect(302, redirectTo);
      }
    } catch (e: any) {
      console.warn('[SocialCallback] Error saving token:', e?.message);
      return this.redirectWithError(res, 'save_failed', this.getOAuthClosingPath(statePlatform));
    }
  }

  private getDefaultPath(platform: string): string {
    if (platform === 'google') return '/dashboard/calendar';
    return '/dashboard';
  }

  /** For popup OAuth: redirect to minimal page so popup never loads full app. */
  private getOAuthClosingPath(platform: string): string {
    if (platform === 'twitter' || platform === 'youtube' || platform === 'tiktok') return '/auth/oauth-closing.html';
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
      return this.redirectWithError(res, 'token_exchange_failed', '/dashboard');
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
      const row = {
        user_id: userId,
        platform: 'twitter',
        access_token: accessToken,
        refresh_token: refreshToken ?? null,
        token_expires_at: tokenExpiresAt,
        is_connected: true,
        updated_at: new Date().toISOString(),
      };

      const { error: upsertError } = await service
        .from('social_connections')
        .upsert(row, { onConflict: 'user_id,platform' });

      if (upsertError) {
        const msg = upsertError.message || '';
        console.warn('[SocialCallback] Twitter social_connections upsert error:', msg, upsertError);
        if (msg.includes('does not exist') || msg.includes('relation')) {
          return this.redirectWithError(res, 'migration_required', '/auth/oauth-closing.html', 'twitter_connected');
        }
        const { data: existing } = await service
          .from('social_connections')
          .select('id')
          .eq('user_id', userId)
          .eq('platform', 'twitter')
          .maybeSingle();
        const { error: fallbackError } = existing
          ? await service.from('social_connections').update(row).eq('user_id', userId).eq('platform', 'twitter')
          : await service.from('social_connections').insert(row);
        if (fallbackError) {
          console.warn('[SocialCallback] Twitter fallback save error:', fallbackError.message);
          return this.redirectWithError(res, 'save_failed', '/auth/oauth-closing.html', 'twitter_connected');
        }
      }

      // Verify the row was persisted (avoids showing success when DB write didn't actually persist)
      const { data: verified, error: verifyError } = await service
        .from('social_connections')
        .select('id')
        .eq('user_id', userId)
        .eq('platform', 'twitter')
        .maybeSingle();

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
      };

      const { error: upsertError } = await service
        .from('social_connections')
        .upsert(row, { onConflict: 'user_id,platform' });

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
    res.redirect(302, redirectTo);
  }
}
