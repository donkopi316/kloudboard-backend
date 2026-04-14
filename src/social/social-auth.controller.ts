import {
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Param,
  Query,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SocialStatsService } from './social-stats.service';
import { NangoService } from './nango.service';
import { getTwitterRedirectUri } from './twitter-redirect-uri.util';
import { TwitterOAuthStateService } from './twitter-oauth-state.service';
import * as crypto from 'crypto';

const VALID_PLATFORMS = ['youtube', 'instagram', 'tiktok', 'facebook', 'twitter', 'google'];

const OAUTH_CONFIGS: Record<string, { authUrl: string; scopes: string[]; clientIdEnv: string }> = {
  youtube: {
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    scopes: [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/youtube',
      'https://www.googleapis.com/auth/yt-analytics.readonly',
      'https://www.googleapis.com/auth/yt-analytics-monetary.readonly',
    ],
    clientIdEnv: 'GOOGLE_CLIENT_ID',
  },
  google: {
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    scopes: [
      'https://www.googleapis.com/auth/calendar',
      'https://www.googleapis.com/auth/calendar.events',
      // Needed for creating Google Tasks from chat-based tasks
      'https://www.googleapis.com/auth/tasks',
    ],
    clientIdEnv: 'GOOGLE_CLIENT_ID',
  },
  instagram: {
    authUrl: 'https://www.facebook.com/v17.0/dialog/oauth',
    scopes: ['instagram_basic', 'pages_show_list', 'instagram_manage_insights'],
    clientIdEnv: 'INSTAGRAM_CLIENT_ID',
  },
  // TikTok: user.info.basic (open_id), user.info.profile (username, display_name, avatar, profile link), user.info.stats (counts), video.list.
  tiktok: {
    authUrl: 'https://www.tiktok.com/v2/auth/authorize/',
    scopes: ['user.info.basic', 'user.info.profile', 'user.info.stats', 'video.list'],
    clientIdEnv: 'TIKTOK_CLIENT_ID',
  },
  facebook: { authUrl: 'https://www.facebook.com/v17.0/dialog/oauth', scopes: ['pages_show_list', 'pages_read_engagement', 'read_insights'], clientIdEnv: 'FACEBOOK_CLIENT_ID' },
  // X OAuth 2.0: offline.access issues a refresh_token; tweet.read pairs with users.read for v2 user reads per X docs.
  twitter: {
    authUrl: 'https://x.com/i/oauth2/authorize',
    scopes: ['users.read', 'tweet.read', 'offline.access'],
    clientIdEnv: 'TWITTER_CLIENT_ID',
  },
};

/** RFC 7636 PKCE: base64url-encoded SHA256 of verifier, no padding (X API rejects padded code_challenge with 400). */
function generatePKCE() {
  const verifier = crypto.randomBytes(32).toString('base64url').replace(/=+$/, '');
  const rawChallenge = crypto.createHash('sha256').update(verifier).digest();
  const challenge = rawChallenge.toString('base64url').replace(/=+$/, '');
  return { verifier, challenge };
}

@Controller('api/social')
@UseGuards(SupabaseAuthGuard)
export class SocialAuthController {
  constructor(
    private readonly config: ConfigService,
    private readonly statsService: SocialStatsService,
    private readonly nangoService: NangoService,
    private readonly twitterState: TwitterOAuthStateService,
  ) { }

  @Get('connections')
  async getConnections(@Request() req: any, @Query('projectId') projectId?: string) {
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    const connections = await this.statsService.getConnections(userId, projectId);
    return connections;
  }

  /** Whether YouTube Nango Connect is enabled server-side (flag + Nango env). */
  @Get('youtube/nango/status')
  async youtubeNangoStatus(@Request() req: any) {
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    const flag = this.config.get<string>('YOUTUBE_USE_NANGO')?.trim() === 'true';
    const configured = this.nangoService.isYoutubeNangoConfigured();
    return {
      enabled: flag && configured,
      providerConfigKey: this.nangoService.getYoutubeProviderConfigKey() ?? null,
    };
  }

  /** Create a Nango Connect session for YouTube (requires YOUTUBE_USE_NANGO=true and Nango env). */
  @Post('youtube/nango/connect-session')
  async youtubeNangoConnectSession(@Request() req: any, @Body() body?: { projectId?: string }) {
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    if (this.config.get<string>('YOUTUBE_USE_NANGO')?.trim() !== 'true') {
      throw new HttpException(
        { error: 'disabled', message: 'YouTube Nango flow is not enabled (set YOUTUBE_USE_NANGO=true).' },
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!this.nangoService.isYoutubeNangoConfigured()) {
      throw new HttpException(
        { error: 'not_configured', message: 'Nango is not configured (NANGO_SECRET_KEY / NANGO_YOUTUBE_PROVIDER_CONFIG_KEY).' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const projectId =
      typeof body?.projectId === 'string' && body.projectId.trim() ? body.projectId.trim() : undefined;
    const session = await this.nangoService.createYoutubeConnectSession({ userId, projectId });
    return {
      sessionToken: session.sessionToken,
      connectLink: session.connectLink ?? null,
      expiresAt: session.expiresAt ?? null,
    };
  }

  /** After Nango Connect UI success: persist connection ids and run initial YouTube stats refresh. */
  @Post('youtube/nango/complete')
  async youtubeNangoComplete(
    @Request() req: any,
    @Body()
    body: { connectionId?: string; providerConfigKey?: string; projectId?: string },
  ) {
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    const cid = typeof body?.connectionId === 'string' ? body.connectionId.trim() : '';
    if (!cid) {
      throw new HttpException(
        { error: 'bad_request', message: 'connectionId is required' },
        HttpStatus.BAD_REQUEST,
      );
    }
    const providerKey =
      (typeof body?.providerConfigKey === 'string' && body.providerConfigKey.trim()
        ? body.providerConfigKey.trim()
        : null) ?? this.nangoService.getYoutubeProviderConfigKey();
    if (!providerKey) {
      throw new HttpException(
        { error: 'not_configured', message: 'providerConfigKey is required' },
        HttpStatus.BAD_REQUEST,
      );
    }
    const projectId =
      typeof body?.projectId === 'string' && body.projectId.trim() ? body.projectId.trim() : undefined;
    await this.statsService.linkYouTubeNangoConnection(userId, projectId, cid, providerKey);
    return { ok: true };
  }

  /** Whether X (Twitter) Nango Connect is enabled server-side (flag + Nango env). */
  @Get('twitter/nango/status')
  async twitterNangoStatus(@Request() req: any) {
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    const flag = this.config.get<string>('TWITTER_USE_NANGO')?.trim() === 'true';
    const configured = this.nangoService.isTwitterNangoConfigured();
    return {
      enabled: flag && configured,
      providerConfigKey: this.nangoService.getTwitterProviderConfigKey() ?? null,
    };
  }

  /** Create a Nango Connect session for X/Twitter (requires TWITTER_USE_NANGO=true and Nango env). */
  @Post('twitter/nango/connect-session')
  async twitterNangoConnectSession(@Request() req: any, @Body() body?: { projectId?: string }) {
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    if (this.config.get<string>('TWITTER_USE_NANGO')?.trim() !== 'true') {
      throw new HttpException(
        { error: 'disabled', message: 'Twitter Nango flow is not enabled (set TWITTER_USE_NANGO=true).' },
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!this.nangoService.isTwitterNangoConfigured()) {
      throw new HttpException(
        { error: 'not_configured', message: 'Nango is not configured (NANGO_SECRET_KEY / NANGO_TWITTER_PROVIDER_CONFIG_KEY).' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const projectId =
      typeof body?.projectId === 'string' && body.projectId.trim() ? body.projectId.trim() : undefined;
    const session = await this.nangoService.createTwitterConnectSession({ userId, projectId });
    return {
      sessionToken: session.sessionToken,
      connectLink: session.connectLink ?? null,
      expiresAt: session.expiresAt ?? null,
    };
  }

  /** After Nango Connect UI success: persist connection ids and run initial X stats refresh. */
  @Post('twitter/nango/complete')
  async twitterNangoComplete(
    @Request() req: any,
    @Body()
    body: { connectionId?: string; providerConfigKey?: string; projectId?: string },
  ) {
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    const cid = typeof body?.connectionId === 'string' ? body.connectionId.trim() : '';
    if (!cid) {
      throw new HttpException(
        { error: 'bad_request', message: 'connectionId is required' },
        HttpStatus.BAD_REQUEST,
      );
    }
    const providerKey =
      (typeof body?.providerConfigKey === 'string' && body.providerConfigKey.trim()
        ? body.providerConfigKey.trim()
        : null) ?? this.nangoService.getTwitterProviderConfigKey();
    if (!providerKey) {
      throw new HttpException(
        { error: 'not_configured', message: 'providerConfigKey is required' },
        HttpStatus.BAD_REQUEST,
      );
    }
    const projectId =
      typeof body?.projectId === 'string' && body.projectId.trim() ? body.projectId.trim() : undefined;
    await this.statsService.linkTwitterNangoConnection(userId, projectId, cid, providerKey);
    return { ok: true };
  }

  /** Whether TikTok Nango Connect is enabled server-side (flag + Nango env). */
  @Get('tiktok/nango/status')
  async tiktokNangoStatus(@Request() req: any) {
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    const flag = this.config.get<string>('TIKTOK_USE_NANGO')?.trim() === 'true';
    const configured = this.nangoService.isTikTokNangoConfigured();
    return {
      enabled: flag && configured,
      providerConfigKey: this.nangoService.getTikTokProviderConfigKey() ?? null,
    };
  }

  /** Create a Nango Connect session for TikTok (requires TIKTOK_USE_NANGO=true and Nango env). */
  @Post('tiktok/nango/connect-session')
  async tiktokNangoConnectSession(@Request() req: any, @Body() body?: { projectId?: string }) {
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    if (this.config.get<string>('TIKTOK_USE_NANGO')?.trim() !== 'true') {
      throw new HttpException(
        { error: 'disabled', message: 'TikTok Nango flow is not enabled (set TIKTOK_USE_NANGO=true).' },
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!this.nangoService.isTikTokNangoConfigured()) {
      throw new HttpException(
        { error: 'not_configured', message: 'Nango is not configured (NANGO_SECRET_KEY / NANGO_TIKTOK_PROVIDER_CONFIG_KEY).' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const projectId =
      typeof body?.projectId === 'string' && body.projectId.trim() ? body.projectId.trim() : undefined;
    const session = await this.nangoService.createTikTokConnectSession({ userId, projectId });
    return {
      sessionToken: session.sessionToken,
      connectLink: session.connectLink ?? null,
      expiresAt: session.expiresAt ?? null,
    };
  }

  /** After Nango Connect UI success: persist connection ids and run initial TikTok stats refresh. */
  @Post('tiktok/nango/complete')
  async tiktokNangoComplete(
    @Request() req: any,
    @Body()
    body: { connectionId?: string; providerConfigKey?: string; projectId?: string },
  ) {
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    const cid = typeof body?.connectionId === 'string' ? body.connectionId.trim() : '';
    if (!cid) {
      throw new HttpException(
        { error: 'bad_request', message: 'connectionId is required' },
        HttpStatus.BAD_REQUEST,
      );
    }
    const providerKey =
      (typeof body?.providerConfigKey === 'string' && body.providerConfigKey.trim()
        ? body.providerConfigKey.trim()
        : null) ?? this.nangoService.getTikTokProviderConfigKey();
    if (!providerKey) {
      throw new HttpException(
        { error: 'not_configured', message: 'providerConfigKey is required' },
        HttpStatus.BAD_REQUEST,
      );
    }
    const projectId =
      typeof body?.projectId === 'string' && body.projectId.trim() ? body.projectId.trim() : undefined;
    await this.statsService.linkTikTokNangoConnection(userId, projectId, cid, providerKey);
    return { ok: true };
  }

  /** Whether Instagram Nango Connect is enabled server-side (flag + Nango env). */
  @Get('instagram/nango/status')
  async instagramNangoStatus(@Request() req: any) {
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    const flag = this.config.get<string>('INSTAGRAM_USE_NANGO')?.trim() === 'true';
    const configured = this.nangoService.isInstagramNangoConfigured();
    return {
      enabled: flag && configured,
      providerConfigKey: this.nangoService.getInstagramProviderConfigKey() ?? null,
    };
  }

  /** Create a Nango Connect session for Instagram (requires INSTAGRAM_USE_NANGO=true and Nango env). */
  @Post('instagram/nango/connect-session')
  async instagramNangoConnectSession(@Request() req: any, @Body() body?: { projectId?: string }) {
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    if (this.config.get<string>('INSTAGRAM_USE_NANGO')?.trim() !== 'true') {
      throw new HttpException(
        { error: 'disabled', message: 'Instagram Nango flow is not enabled (set INSTAGRAM_USE_NANGO=true).' },
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!this.nangoService.isInstagramNangoConfigured()) {
      throw new HttpException(
        { error: 'not_configured', message: 'Nango is not configured (NANGO_SECRET_KEY / NANGO_INSTAGRAM_PROVIDER_CONFIG_KEY).' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const projectId =
      typeof body?.projectId === 'string' && body.projectId.trim() ? body.projectId.trim() : undefined;
    const session = await this.nangoService.createInstagramConnectSession({ userId, projectId });
    return {
      sessionToken: session.sessionToken,
      connectLink: session.connectLink ?? null,
      expiresAt: session.expiresAt ?? null,
    };
  }

  /** After Nango Connect UI success: persist connection ids and run initial Instagram stats refresh. */
  @Post('instagram/nango/complete')
  async instagramNangoComplete(
    @Request() req: any,
    @Body()
    body: { connectionId?: string; providerConfigKey?: string; projectId?: string },
  ) {
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    const cid = typeof body?.connectionId === 'string' ? body.connectionId.trim() : '';
    if (!cid) {
      throw new HttpException(
        { error: 'bad_request', message: 'connectionId is required' },
        HttpStatus.BAD_REQUEST,
      );
    }
    const providerKey =
      (typeof body?.providerConfigKey === 'string' && body.providerConfigKey.trim()
        ? body.providerConfigKey.trim()
        : null) ?? this.nangoService.getInstagramProviderConfigKey();
    if (!providerKey) {
      throw new HttpException(
        { error: 'not_configured', message: 'providerConfigKey is required' },
        HttpStatus.BAD_REQUEST,
      );
    }
    const projectId =
      typeof body?.projectId === 'string' && body.projectId.trim() ? body.projectId.trim() : undefined;
    await this.statsService.linkInstagramNangoConnection(userId, projectId, cid, providerKey);
    return { ok: true };
  }

  @Get(':platform/auth')
  async getAuthUrl(@Param('platform') platform: string, @Request() req: any, @Query('projectId') projectId?: string) {
    const p = platform.toLowerCase();
    if (p === 'twitter') console.warn('[Twitter OAuth] GET /auth requested – building auth URL');
    if (!VALID_PLATFORMS.includes(p)) throw new HttpException('Invalid platform', HttpStatus.BAD_REQUEST);
    const config = OAUTH_CONFIGS[p];
    const rawClientId = this.config.get<string>(config.clientIdEnv);
    const clientId = rawClientId?.trim();
    // Use BACKEND URL for redirect_uri so it's one fixed URI to add in provider consoles (fixes redirect_uri_mismatch).
    const explicitGoogleRedirect = this.config.get<string>('GOOGLE_REDIRECT_URI');
    const explicitTikTokRedirect = this.config.get<string>('TIKTOK_REDIRECT_URI');
    const explicitInstagramRedirect = this.config.get<string>('INSTAGRAM_REDIRECT_URI');
    const backendUrl = (
      this.config.get<string>('BACKEND_URL') ||
      this.config.get<string>('NEXT_PUBLIC_BACKEND_URL') ||
      `http://localhost:${process.env.PORT || '5000'}`
    ).replace(/\/$/, '').replace(/\/api\/?$/, '');
    let redirectUri: string;
    if (p === 'twitter') {
      // Prefer explicit env var over request-derived URL (request Host header is
      // unreliable behind frontend proxies like app.localhost:3000).
      const explicitTwitterRedirect = this.config.get<string>('TWITTER_REDIRECT_URI')?.trim();
      if (explicitTwitterRedirect) {
        redirectUri = getTwitterRedirectUri({
          backendUrl,
          explicitRedirect: explicitTwitterRedirect,
        });
      } else {
        const fromRequest = this.buildTwitterCallbackUrlFromRequest(req);
        redirectUri =
          fromRequest ||
          getTwitterRedirectUri({ backendUrl });
      }
    } else {
      if ((p === 'google' || p === 'youtube') && explicitGoogleRedirect) {
        redirectUri = explicitGoogleRedirect;
      } else if (p === 'tiktok' && typeof explicitTikTokRedirect === 'string' && explicitTikTokRedirect.trim()) {
        redirectUri = explicitTikTokRedirect.trim();
      } else if (p === 'instagram' && typeof explicitInstagramRedirect === 'string' && explicitInstagramRedirect.trim()) {
        redirectUri = explicitInstagramRedirect.trim();
      } else {
        redirectUri = `${backendUrl}/api/social/${p}/callback`;
      }
    }
    if (p === 'instagram') {
      console.warn('[Instagram OAuth] Using redirect_uri:', redirectUri);
    }
    if (!clientId) {
      throw new HttpException(
        { error: 'not_configured', message: `${p} OAuth is not configured. Add ${config.clientIdEnv} to environment.` },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const pkce = p === 'twitter' || p === 'tiktok' ? generatePKCE() : null;
    let state: string;
    if (p === 'twitter' && pkce) {
      // Use short state for Twitter so X's internal API doesn't reject long state (400).
      state = this.twitterState.set({
        userId: req.user.userId,
        platform: p,
        timestamp: Date.now(),
        codeVerifier: pkce.verifier,
        redirectUri,
        projectId: projectId || undefined,
      });
      console.warn('[Twitter OAuth] redirect_uri sent to X (must match X Developer Portal exactly):', redirectUri);
    } else {
      const statePayload = {
        userId: req.user.userId,
        platform: p,
        timestamp: Date.now(),
        codeVerifier: pkce?.verifier,
        ...((p === 'google' || p === 'youtube') && { redirectUri }),
        ...(projectId && { projectId }),
      };
      state = Buffer.from(JSON.stringify(statePayload)).toString('base64url');
    }
    let authUrlStr: string;
    if (p === 'twitter' && pkce) {
      // Build Twitter URL with fixed param order; some X internal APIs are strict.
      const twitterScopes = this.config.get<string>('TWITTER_SCOPES')?.trim();
      const scope = twitterScopes || config.scopes.join(' ');
      const params = new URLSearchParams([
        ['client_id', clientId],
        ['redirect_uri', redirectUri],
        ['response_type', 'code'],
        ['scope', scope],
        ['state', state],
        ['code_challenge', pkce.challenge],
        ['code_challenge_method', 'S256'],
      ]);
      authUrlStr = `${config.authUrl}?${params.toString()}`;
    } else {
      const authUrl = new URL(config.authUrl);
      if (p === 'tiktok') {
        authUrl.searchParams.set('client_key', clientId);
        authUrl.searchParams.set('scope', config.scopes.join(','));
      } else {
        authUrl.searchParams.set('client_id', clientId);
        authUrl.searchParams.set('scope', config.scopes.join(' '));
      }
      authUrl.searchParams.set('redirect_uri', redirectUri);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('state', state);
      if (p === 'youtube' || p === 'google') {
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'consent');
      } else if (p === 'tiktok' && pkce) {
        authUrl.searchParams.set('code_challenge', pkce.challenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
      }
      authUrlStr = authUrl.toString();
    }
    return { authUrl: authUrlStr, redirectUri };
  }

  /** Build callback URL from request so auth and callback use the same redirect_uri (X requires exact match). */
  private buildTwitterCallbackUrlFromRequest(req: any): string | null {
    try {
      const proto = (req?.headers?.['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req?.protocol || 'http';
      const host = (req?.headers?.['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req?.get?.('host') || '';
      if (!host) return null;
      const hostLower = host.split(':')[0].toLowerCase();
      // X requires https for production; use https for any non-localhost host
      const scheme = hostLower === 'localhost' || hostLower === '127.0.0.1'
        ? (proto === 'https' ? 'https' : 'http')
        : 'https';
      const path = '/api/social/twitter/callback';
      const url = `${scheme}://${host}${path}`;
      return url.replace(/localhost/g, '127.0.0.1');
    } catch {
      return null;
    }
  }

  @Post('stats/:platform')
  async refreshStats(
    @Param('platform') platform: string,
    @Request() req: any,
    @Query('force') force?: string,
    @Query('projectId') projectId?: string,
  ) {
    const p = platform.toLowerCase();
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    const forceRetry = force === 'true' || force === '1';
    const pid = typeof projectId === 'string' && projectId.trim() ? projectId.trim() : undefined;
    if (p === 'youtube') {
      await this.statsService.refreshYouTubeStats(userId, pid);
    } else if (p === 'twitter') {
      const twitterMeta = await this.statsService.refreshTwitterStats(userId, {
        force: forceRetry,
        projectId: pid,
      });
      return { ok: true, ...(twitterMeta ?? {}) };
    } else if (p === 'tiktok') {
      await this.statsService.refreshTikTokStats(userId, pid);
    } else if (p === 'instagram') {
      await this.statsService.refreshInstagramStats(userId, pid);
    } else {
      throw new HttpException(
        { error: 'unsupported', message: `Stats refresh for ${p} is not yet supported` },
        HttpStatus.BAD_REQUEST,
      );
    }
    return { ok: true };
  }

  @Post(':platform/disconnect')
  async disconnectPost(@Param('platform') platform: string, @Request() req: any, @Query('projectId') projectId?: string) {
    return this.disconnect(platform, req, projectId);
  }

  @Delete(':platform/disconnect')
  async disconnectDelete(@Param('platform') platform: string, @Request() req: any, @Query('projectId') projectId?: string) {
    return this.disconnect(platform, req, projectId);
  }

  private async disconnect(platform: string, req: any, projectId?: string) {
    const p = platform.toLowerCase();
    if (!VALID_PLATFORMS.includes(p)) throw new HttpException('Invalid platform', HttpStatus.BAD_REQUEST);
    const userId = req.user?.userId;
    if (!userId) throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    const pid = typeof projectId === 'string' && projectId.trim() ? projectId.trim() : undefined;
    const { deleted } = await this.statsService.disconnect(userId, p, pid);
    if (!deleted) {
      throw new HttpException(
        { error: 'no_connection', message: `No ${p} account connected to disconnect` },
        HttpStatus.NOT_FOUND,
      );
    }
    return { ok: true };
  }
}
