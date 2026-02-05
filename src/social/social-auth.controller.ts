import { Controller, Delete, Get, Post, Param, UseGuards, Request, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SocialStatsService } from './social-stats.service';
import * as crypto from 'crypto';

const VALID_PLATFORMS = ['youtube', 'instagram', 'tiktok', 'facebook', 'twitter', 'google'];

const OAUTH_CONFIGS: Record<string, { authUrl: string; scopes: string[]; clientIdEnv: string }> = {
  youtube: {
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    scopes: ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/youtube'],
    clientIdEnv: 'GOOGLE_CLIENT_ID',
  },
  google: {
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    scopes: ['https://www.googleapis.com/auth/calendar', 'https://www.googleapis.com/auth/calendar.events'],
    clientIdEnv: 'GOOGLE_CLIENT_ID',
  },
  instagram: { authUrl: 'https://api.instagram.com/oauth/authorize', scopes: ['user_profile', 'user_media'], clientIdEnv: 'INSTAGRAM_CLIENT_ID' },
  tiktok: { authUrl: 'https://www.tiktok.com/auth/authorize/', scopes: ['user.info.basic', 'video.list'], clientIdEnv: 'NEXT_PUBLIC_TIKTOK_CLIENT_ID' },
  facebook: { authUrl: 'https://www.facebook.com/v17.0/dialog/oauth', scopes: ['pages_show_list', 'pages_read_engagement', 'read_insights'], clientIdEnv: 'FACEBOOK_CLIENT_ID' },
  twitter: { authUrl: 'https://twitter.com/i/oauth2/authorize', scopes: ['tweet.read', 'users.read', 'offline.access'], clientIdEnv: 'NEXT_PUBLIC_TWITTER_CLIENT_ID' },
};

function generatePKCE() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

@Controller('api/social')
@UseGuards(SupabaseAuthGuard)
export class SocialAuthController {
  constructor(
    private readonly config: ConfigService,
    private readonly statsService: SocialStatsService,
  ) {}

  @Get(':platform/auth')
  async getAuthUrl(@Param('platform') platform: string, @Request() req: any) {
    const p = platform.toLowerCase();
    if (!VALID_PLATFORMS.includes(p)) throw new HttpException('Invalid platform', HttpStatus.BAD_REQUEST);
    const config = OAUTH_CONFIGS[p];
    const clientId = this.config.get<string>(config.clientIdEnv);
    // Use BACKEND URL for redirect_uri so it's one fixed URI to add in Google Console (fixes redirect_uri_mismatch).
    const explicitGoogleRedirect = this.config.get<string>('GOOGLE_REDIRECT_URI');
    const backendUrl = (
      this.config.get<string>('BACKEND_URL') ||
      this.config.get<string>('NEXT_PUBLIC_BACKEND_URL') ||
      'http://localhost:5000'
    ).replace(/\/$/, '').replace(/\/api\/?$/, '');
    const redirectUri =
      (p === 'google' || p === 'youtube') && explicitGoogleRedirect
        ? explicitGoogleRedirect
        : `${backendUrl}/api/social/${p}/callback`;
    if (!clientId) {
      throw new HttpException(
        { error: 'not_configured', message: `${p} OAuth is not configured. Add ${config.clientIdEnv} to environment.` },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const pkce = p === 'twitter' || p === 'tiktok' ? generatePKCE() : null;
    const statePayload = {
      userId: req.user.userId,
      platform: p,
      timestamp: Date.now(),
      codeVerifier: pkce?.verifier,
      ...((p === 'google' || p === 'youtube') && { redirectUri }),
    };
    const state = Buffer.from(JSON.stringify(statePayload)).toString('base64url');
    const authUrl = new URL(config.authUrl);
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', config.scopes.join(' '));
    authUrl.searchParams.set('state', state);
    if (p === 'youtube' || p === 'google') {
      authUrl.searchParams.set('access_type', 'offline');
      authUrl.searchParams.set('prompt', 'consent');
    } else if ((p === 'twitter' || p === 'tiktok') && pkce) {
      authUrl.searchParams.set('code_challenge', pkce.challenge);
      authUrl.searchParams.set('code_challenge_method', 'S256');
    }
    return { authUrl: authUrl.toString(), redirectUri };
  }

  @Post('stats/:platform')
  async refreshStats(@Param('platform') platform: string, @Request() req: any) {
    const p = platform.toLowerCase();
    if (p !== 'youtube') {
      throw new HttpException(
        { error: 'unsupported', message: `Stats refresh for ${p} is not yet supported` },
        HttpStatus.BAD_REQUEST,
      );
    }
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    await this.statsService.refreshYouTubeStats(userId);
    return { ok: true };
  }

  @Post(':platform/disconnect')
  async disconnectPost(@Param('platform') platform: string, @Request() req: any) {
    return this.disconnect(platform, req);
  }

  @Delete(':platform/disconnect')
  async disconnectDelete(@Param('platform') platform: string, @Request() req: any) {
    return this.disconnect(platform, req);
  }

  private async disconnect(platform: string, req: any) {
    const p = platform.toLowerCase();
    if (!VALID_PLATFORMS.includes(p)) throw new HttpException('Invalid platform', HttpStatus.BAD_REQUEST);
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    const { deleted } = await this.statsService.disconnect(userId, p);
    if (!deleted) {
      throw new HttpException(
        { error: 'no_connection', message: `No ${p} account connected to disconnect` },
        HttpStatus.NOT_FOUND,
      );
    }
    return { ok: true };
  }
}
