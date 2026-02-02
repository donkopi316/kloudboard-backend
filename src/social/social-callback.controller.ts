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
    if (p !== 'google') {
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
      `${backendUrl}/api/social/google/callback`;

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
    };
    const refreshToken = tokens?.refresh_token;
    if (!refreshToken) {
      return this.redirectWithError(res, 'no_refresh_token');
    }

    try {
      const service = this.supabase.getServiceClient();
      const { error: updateError } = await service
        .from('users')
        .update({ google_refresh_token: refreshToken })
        .eq('id', userId);

      if (updateError) {
        console.warn('[SocialCallback] Supabase update error:', updateError.message);
        return this.redirectWithError(res, 'save_failed');
      }
    } catch (e: any) {
      console.warn('[SocialCallback] Error saving token:', e?.message);
      return this.redirectWithError(res, 'save_failed');
    }

    const frontendBase =
      (this.config.get<string>('FRONTEND_URL') || this.config.get<string>('NEXT_PUBLIC_BASE_URL') || 'http://localhost:3000')
        .replace(/\/api\/?$/, '').replace(/\/$/, '');
    const redirectTo = `${frontendBase}/dashboard/calendar?google_connected=true`;
    res.redirect(302, redirectTo);
  }

  private redirectWithError(res: Response, error: string): void {
    const frontendUrl =
      this.config.get<string>('FRONTEND_URL') ||
      this.config.get<string>('NEXT_PUBLIC_BASE_URL') ||
      'http://localhost:3000';
    const baseUrl = frontendUrl.replace(/\/api\/?$/, '').replace(/\/$/, '');
    const redirectTo = `${baseUrl}/dashboard/calendar?google_connected=false&error=${encodeURIComponent(error)}`;
    res.redirect(302, redirectTo);
  }
}
