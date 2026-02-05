import {
  Controller,
  Get,
  Param,
  Query,
  Res,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Response } from 'express';
import { SupabaseService } from '../supabase/supabase.service';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

@Controller('api/social')
export class SocialCallbackController {
  constructor(
    private readonly config: ConfigService,
    private readonly supabase: SupabaseService,
  ) {}

  @Get(':platform/callback')
  async handleCallback(
    @Param('platform') platform: string,
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Res({ passthrough: false }) res: Response,
  ) {
    const p = platform?.toLowerCase();
    // Both Google Calendar and YouTube use Google OAuth; they may share the same redirect URI.
    if (p !== 'google' && p !== 'youtube') {
      return this.redirectWithError(res, 'unsupported_platform');
    }
    if (error) {
      return this.redirectWithError(res, error === 'access_denied' ? 'cancelled' : error);
    }
    if (!code || !state) {
      return this.redirectWithError(res, 'missing_code_or_state');
    }

    let payload: { userId?: string; platform?: string; timestamp?: number; redirectUri?: string };
    try {
      payload = JSON.parse(
        Buffer.from(state, 'base64url').toString('utf8'),
      ) as { userId?: string; platform?: string; timestamp?: number; redirectUri?: string };
    } catch {
      return this.redirectWithError(res, 'invalid_state');
    }
    const userId = payload?.userId;
    if (!userId) {
      return this.redirectWithError(res, 'invalid_state');
    }
    // Use platform from state (authoritative). When both YouTube and Google share the same
    // redirect URI, the URL path is always .../google/callback, so we rely on state.platform.
    const statePlatform = (payload.platform || p) as string;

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
      return this.redirectWithError(res, 'not_configured');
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
      return this.redirectWithError(res, 'token_exchange_failed');
    }

    const tokens = (await tokenRes.json()) as {
      refresh_token?: string;
      access_token?: string;
      expires_in?: number;
    };
    const refreshToken = tokens?.refresh_token;
    if (!refreshToken) {
      return this.redirectWithError(res, 'no_refresh_token');
    }

    const frontendBase =
      (this.config.get<string>('FRONTEND_URL') || this.config.get<string>('NEXT_PUBLIC_BASE_URL') || 'http://localhost:3000')
        .replace(/\/api\/?$/, '').replace(/\/$/, '');

    try {
      const service = this.supabase.getServiceClient();

      if (statePlatform === 'youtube') {
        // Save YouTube OAuth to social_connections; redirect to dashboard (channels view).
        // Omit access_token, token_expires_at - table may lack these columns (PGRST204).
        const row = {
          user_id: userId,
          platform: 'youtube',
          refresh_token: refreshToken,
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
            return this.redirectWithError(res, 'migration_required', '/dashboard');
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
            return this.redirectWithError(res, 'save_failed', '/dashboard');
          }
        }
        const redirectTo = `${frontendBase}/dashboard?youtube_connected=true`;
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
      const redirectPath = statePlatform === 'youtube' ? '/dashboard' : '/dashboard/calendar';
      return this.redirectWithError(res, 'save_failed', redirectPath);
    }
  }

  private redirectWithError(res: Response, error: string, defaultPath = '/dashboard/calendar'): void {
    const frontendUrl =
      this.config.get<string>('FRONTEND_URL') ||
      this.config.get<string>('NEXT_PUBLIC_BASE_URL') ||
      'http://localhost:3000';
    const baseUrl = frontendUrl.replace(/\/api\/?$/, '').replace(/\/$/, '');
    const param = defaultPath.includes('calendar') ? 'google_connected' : 'youtube_connected';
    const redirectTo = `${baseUrl}${defaultPath}?${param}=false&error=${encodeURIComponent(error)}`;
    res.redirect(302, redirectTo);
  }
}
