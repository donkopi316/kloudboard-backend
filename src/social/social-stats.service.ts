import { Injectable, Logger, HttpException, HttpStatus, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { SupabaseService } from '../supabase/supabase.service';
import { NangoService } from './nango.service';
import { fetchSocialOutbound } from './social-outbound-fetch';
import {
  formatTikTokReachabilityMessage,
  formatYouTubeReachabilityMessage,
} from './social-network-hints';
import { resolveInstagramGraphFromUserAccessToken } from './instagram-graph-resolve.util';
import * as dns from 'node:dns/promises';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const YOUTUBE_CHANNELS_URL = 'https://www.googleapis.com/youtube/v3/channels';
const YOUTUBE_ANALYTICS_REPORTS_URL = 'https://youtubeanalytics.googleapis.com/v2/reports';
const TWITTER_USERS_ME_URL = 'https://api.x.com/2/users/me';
const TWITTER_TOKEN_URL = 'https://api.x.com/2/oauth2/token';
/** When we already know X API returns 403 (e.g. Free tier), skip calling again for this long. */
const TWITTER_403_BACKOFF_MS = 60 * 60 * 1000; // 1 hour
const TWITTER_403_ERROR_PREFIX = 'Stats unavailable (X API';
const TWITTER_TOKEN_REFRESH_SLACK_MS = 120_000; // refresh access_token if it expires within 2 min


type ErrWithCause = Error & { cause?: unknown };

/** Best-effort parse of X API error JSON for logs and user-facing hints. */
function parseTwitterApiErrorHint(body: string): string {
  const t = body.trim();
  if (!t) return '';
  try {
    const j = JSON.parse(t) as {
      detail?: string;
      title?: string;
      error?: string;
      error_description?: string;
      reason?: string;
      errors?: Array<{ message?: string }>;
    };
    const fromErrors = j.errors?.[0]?.message;
    const hint = (
      j.detail ||
      j.error_description ||
      j.title ||
      j.error ||
      j.reason ||
      fromErrors ||
      ''
    ).trim();
    return hint.length > 600 ? `${hint.slice(0, 597)}...` : hint;
  } catch {
    return t.length > 400 ? `${t.slice(0, 397)}...` : t;
  }
}

/** TikTok OAuth token endpoint returns JSON with error_description on failure. */
function parseTikTokOAuthTokenErrorMessage(body: string): string | undefined {
  const s = body.trim();
  if (!s) return undefined;
  try {
    const j = JSON.parse(s) as {
      error_description?: string;
      error?: string;
      message?: string;
    };
    const msg = (j.error_description || j.message || '').trim();
    if (msg) return msg.slice(0, 400);
    if (typeof j.error === 'string' && j.error) return j.error.slice(0, 200);
  } catch {
    /* ignore */
  }
  return undefined;
}

/** Undici/Node `fetch` throws `TypeError: fetch failed` with the real reason on `cause`. */
function describeFetchNetworkError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const parts: string[] = [];
  if (err.message && err.message !== 'fetch failed') {
    parts.push(err.message);
  }
  let c: unknown = (err as ErrWithCause).cause;
  let depth = 0;
  while (c != null && depth < 5) {
    if (c instanceof Error) {
      if (c.message) parts.push(c.message);
      c = (c as ErrWithCause).cause;
    } else if (typeof c === 'object' && c !== null && 'code' in c) {
      const code = (c as { code?: string }).code;
      if (typeof code === 'string') parts.push(code);
      break;
    } else {
      break;
    }
    depth++;
  }
  const s = parts.filter(Boolean).join(' — ');
  return (s || 'fetch failed').slice(0, 600);
}

/** OAuth / credential problems — expected until the user reconnects; avoid WARN spam in cron. */
function isCredentialRelatedRefreshFailure(err: unknown): boolean {
  if (err instanceof HttpException) {
    const status = err.getStatus();
    if (status === HttpStatus.UNAUTHORIZED) return true;
    const body = err.getResponse();
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const code = (body as { error?: string }).error;
      if (
        code === 'token_refresh_failed' ||
        code === 'token_expired' ||
        code === 'scope_not_authorized' ||
        code === 'no_connection'
      ) {
        return true;
      }
    }
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /\binvalid_grant\b|reconnect your account|token expired|revoked|Unauthorized|Failed to refresh YouTube token|Failed to fetch TikTok|\bfetch failed\b/i.test(
    msg,
  );
}
/** TikTok Display API v2: user info (stats) endpoint. */
const TIKTOK_USER_INFO_URL = 'https://open.tiktokapis.com/v2/user/info/';
const TIKTOK_TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';
/** Instagram Graph API (Business accounts). */
const FACEBOOK_GRAPH_URL = 'https://graph.facebook.com/v17.0';

@Injectable()
export class SocialStatsService {
  private readonly logger = new Logger(SocialStatsService.name);
  /** Per-user lock so only one Twitter stats refresh runs at a time (avoids duplicate 403s from concurrent requests). */
  private readonly twitterRefreshLocks = new Map<string, Promise<void>>();

  /** PostgREST when `nango_*` columns were never migrated on the remote DB. */
  private static isMissingNangoSocialColumnsError(message: string): boolean {
    return (
      /nango_connection_id|nango_provider_config_key/i.test(message) &&
      /schema cache|does not exist|could not find/i.test(message)
    );
  }

  /**
   * Normalize snapshots to a stable UTC day boundary so charts don't shift by timezone.
   */
  private getUtcDayStartIso(input: Date = new Date()): string {
    return new Date(
      Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()),
    ).toISOString();
  }

  /**
   * End of the same UTC calendar day as `input` (matches YouTube Analytics daily `period_end`).
   */
  private getUtcDayEndIso(input: Date = new Date()): string {
    const y = input.getUTCFullYear();
    const m = input.getUTCMonth();
    const d = input.getUTCDate();
    return new Date(Date.UTC(y, m, d, 23, 59, 59, 999)).toISOString();
  }

  constructor(
    private readonly config: ConfigService,
    private readonly supabase: SupabaseService,
    private readonly nangoService: NangoService,
  ) { }

  /**
   * Resolve which social_connections row to refresh when users may have per-project and/or global rows.
   * Prefer project_id match, then account-wide (null project_id), then most recently updated.
   */
  private async fetchSocialConnectionForStatsRefresh(
    userId: string,
    platform: string,
    projectId: string | undefined,
    select: string,
  ): Promise<{ data: Record<string, unknown> | null; error: { message: string; code?: string } | null }> {
    const supabase = this.supabase.getServiceClient();
    const run = async (build: (q: any) => any) => {
      let q = supabase
        .from('social_connections')
        .select(select)
        .eq('user_id', userId)
        .eq('platform', platform);
      q = build(q);
      return q.order('updated_at', { ascending: false }).limit(1).maybeSingle();
    };

    if (projectId && projectId.length > 0) {
      const scoped = await run((q) => q.eq('project_id', projectId));
      if (!scoped.error && scoped.data) {
        return { data: scoped.data as unknown as Record<string, unknown>, error: null };
      }
      const global = await run((q) => q.is('project_id', null));
      if (!global.error && global.data) {
        return { data: global.data as unknown as Record<string, unknown>, error: null };
      }
    }
    const fallback = await run((q) => q);
    return {
      data: fallback.data != null ? (fallback.data as unknown as Record<string, unknown>) : null,
      error: fallback.error,
    };
  }

  async refreshYouTubeStats(userId: string, projectId?: string): Promise<void> {
    const supabase = this.supabase.getServiceClient();
    const { data: connection, error: connError } = await this.fetchSocialConnectionForStatsRefresh(
      userId,
      'youtube',
      projectId,
      'id, refresh_token, nango_connection_id, nango_provider_config_key',
    );

    if (connError || !connection) {
      this.logger.warn(`[refreshYouTubeStats] No YouTube connection for user ${userId}`);
      throw new HttpException(
        { error: 'no_connection', message: 'YouTube is not connected' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const nangoId = connection.nango_connection_id as string | undefined;
    const nangoKey = connection.nango_provider_config_key as string | undefined;
    const hasNango = !!(nangoId && nangoKey);
    const youtubeRefreshToken = connection.refresh_token as string | undefined;
    const hasLegacy = !!youtubeRefreshToken;

    if (!hasNango && !hasLegacy) {
      this.logger.warn(`[refreshYouTubeStats] No YouTube credentials for user ${userId}`);
      throw new HttpException(
        { error: 'no_connection', message: 'YouTube is not connected' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const ytConnectionId = connection.id as string;
    let accessToken: string;

    if (hasNango) {
      try {
        accessToken = await this.nangoService.getOAuth2AccessToken(nangoId!, nangoKey!);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        this.logger.warn(`[refreshYouTubeStats] Nango token failed: ${msg}`);
        throw new HttpException(
          {
            error: 'token_refresh_failed',
            message: 'Failed to get YouTube access from Nango. Reconnect your account.',
          },
          HttpStatus.UNAUTHORIZED,
        );
      }
    } else {
      const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
      const clientSecret = this.config.get<string>('GOOGLE_CLIENT_SECRET');
      if (!clientId || !clientSecret) {
        throw new HttpException(
          { error: 'not_configured', message: 'YouTube OAuth is not configured' },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }

      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: youtubeRefreshToken!,
        grant_type: 'refresh_token',
      });

      const tokenRes = await (async () => {
        try {
          return await fetchSocialOutbound(GOOGLE_TOKEN_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
          });
        } catch (e) {
          const detail = describeFetchNetworkError(e);
          this.logger.warn(`[refreshYouTubeStats] Token endpoint network error: ${detail}`);
          throw new HttpException(
            {
              error: 'youtube_network_error',
              message: formatYouTubeReachabilityMessage(detail),
            },
            HttpStatus.BAD_GATEWAY,
          );
        }
      })();

      if (!tokenRes.ok) {
        const errText = await tokenRes.text();
        const isRevoked =
          tokenRes.status === 400 && /invalid_grant|revoked|expired/i.test(errText);
        if (isRevoked) {
          this.logger.debug(
            `[refreshYouTubeStats] YouTube refresh token invalid or revoked (user should reconnect): ${errText.slice(0, 280)}`,
          );
        } else {
          this.logger.warn(
            `[refreshYouTubeStats] Token refresh failed: ${tokenRes.status} ${errText}`,
          );
        }
        throw new HttpException(
          { error: 'token_refresh_failed', message: 'Failed to refresh YouTube token' },
          HttpStatus.UNAUTHORIZED,
        );
      }

      const tokenData = (await tokenRes.json()) as { access_token?: string };
      accessToken = tokenData.access_token ?? '';
      if (!accessToken) {
        throw new HttpException(
          { error: 'no_access_token', message: 'Failed to get YouTube access token' },
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
    }

    const channelsUrl = new URL(YOUTUBE_CHANNELS_URL);
    channelsUrl.searchParams.set('part', 'statistics,snippet');
    channelsUrl.searchParams.set('mine', 'true');

    const channelsRes = await (async () => {
      try {
        return await fetchSocialOutbound(channelsUrl.toString(), {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
      } catch (e) {
        const detail = describeFetchNetworkError(e);
        this.logger.warn(`[refreshYouTubeStats] Channels endpoint network error: ${detail}`);
        throw new HttpException(
          {
            error: 'youtube_network_error',
            message: formatYouTubeReachabilityMessage(detail),
          },
          HttpStatus.BAD_GATEWAY,
        );
      }
    })();

    if (!channelsRes.ok) {
      const errText = await channelsRes.text();
      if (channelsRes.status === 401) {
        this.logger.debug(
          `[refreshYouTubeStats] YouTube Data API 401 (reconnect may be required): ${errText.slice(0, 200)}`,
        );
        throw new HttpException(
          { error: 'token_expired', message: 'YouTube access expired. Reconnect your account.' },
          HttpStatus.UNAUTHORIZED,
        );
      }
      this.logger.warn(`[refreshYouTubeStats] YouTube API error: ${channelsRes.status} ${errText}`);
      throw new HttpException(
        { error: 'youtube_api_error', message: 'Failed to fetch YouTube channel data' },
        HttpStatus.BAD_GATEWAY,
      );
    }

    const channelsData = (await channelsRes.json()) as {
      items?: Array<{
        id?: string;
        statistics?: { subscriberCount?: string; viewCount?: string; videoCount?: string };
        snippet?: { customUrl?: string; title?: string; thumbnails?: { default?: { url?: string } } };
      }>;
    };
    const items = channelsData.items;

    const nowDate = new Date();
    const now = nowDate.toISOString();
    let subscribersCount = 0;
    let totalViews = 0;
    let totalVideos = 0;
    let channelId: string | undefined;
    let snippet: { customUrl?: string; title?: string; thumbnails?: { default?: { url?: string } } } | undefined;

    if (items && items.length > 0) {
      const channel = items[0];
      channelId = channel.id;
      const stats = channel.statistics;
      snippet = channel.snippet;
      subscribersCount = parseInt(stats?.subscriberCount ?? '0', 10) || 0;
      totalViews = parseInt(stats?.viewCount ?? '0', 10) || 0;
      totalVideos = parseInt(stats?.videoCount ?? '0', 10) || 0;
    } else {
      this.logger.warn('[refreshYouTubeStats] No YouTube channel found - inserting zero stats');
    }

    // Fetch and store daily analytics (views, subs gained, revenue per day)
    let estimatedRevenue = 0;
    let adRevenue = 0;
    let revenueError: string | null = null;
    if (channelId && accessToken) {
      const analyticsResult = await this.fetchAndStoreDailyYouTubeAnalytics(
        accessToken,
        channelId,
        ytConnectionId,
      );
      estimatedRevenue = analyticsResult.estimatedRevenue;
      adRevenue = analyticsResult.adRevenue;
      if (analyticsResult.apiError) {
        revenueError = analyticsResult.apiError;
      }
    }

    // Cumulative snapshot for latest-stats cards (Channel API lifetime subs/views/videos).
    // period_start MUST stay NULL so this row never collides with daily analytics rows
    // (same UTC day used to be upserted with summed revenue and lifetime totals, wiping
    // correct per-day metrics from the chart).
    const { error: deleteSnapshotError } = await supabase
      .from('social_channel_stats')
      .delete()
      .eq('connection_id', ytConnectionId)
      .is('period_start', null);

    if (deleteSnapshotError) {
      this.logger.warn('[refreshYouTubeStats] Delete snapshot error:', deleteSnapshotError.message);
    }

    const snapshotRow = {
      connection_id: ytConnectionId,
      subscribers_count: subscribersCount,
      total_views: totalViews,
      total_watch_hours: 0,
      total_videos: totalVideos,
      estimated_revenue: estimatedRevenue,
      ad_revenue: adRevenue,
      likes_count: 0,
      comments_count: 0,
      shares_count: 0,
      period_start: null,
      period_end: null,
      fetched_at: now,
      // Shown under Analytics → Platform Performance → expanded "Native metrics" (source key hidden in UI).
      platform_metrics: {
        source: 'youtube_data_api',
        metrics_scope: 'lifetime_channel_totals',
        ...(channelId ? { channel_id: channelId } : {}),
      },
    };

    const { error: insertSnapshotError } = await supabase
      .from('social_channel_stats')
      .insert(snapshotRow);

    if (insertSnapshotError) {
      this.logger.warn('[refreshYouTubeStats] Snapshot insert error:', insertSnapshotError.message);
      throw new HttpException(
        { error: 'save_failed', message: insertSnapshotError.message },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const channelUrl = snippet?.customUrl
      ? `https://youtube.com/${snippet.customUrl}`
      : channelId
        ? `https://youtube.com/channel/${channelId}`
        : null;
    const platformUsername = snippet?.customUrl
      ? snippet.customUrl.startsWith('@') ? snippet.customUrl.slice(1) : snippet.customUrl
      : channelId ?? null;

    await supabase
      .from('social_connections')
      .update({
        last_sync_at: now,
        connection_error: revenueError,
        updated_at: now,
        ...(channelUrl && { channel_url: channelUrl }),
        ...(snippet?.title && { platform_display_name: snippet.title }),
        ...(snippet?.thumbnails?.default?.url && { platform_avatar_url: snippet.thumbnails.default.url }),
        ...(channelId && { platform_user_id: channelId }),
        ...(platformUsername && { platform_username: platformUsername }),
      })
      .eq('id', ytConnectionId);

    this.logger.log(`[refreshYouTubeStats] Refreshed stats for connection ${ytConnectionId}`);
  }

  /**
   * Persist Nango connection ids after Connect UI success and run an initial stats refresh.
   */
  async linkYouTubeNangoConnection(
    userId: string,
    projectId: string | undefined,
    nangoConnectionId: string,
    providerConfigKey: string,
  ): Promise<void> {
    try {
      await this.nangoService.assertConnectionBelongsToUserById(
        nangoConnectionId,
        providerConfigKey,
        userId,
        projectId,
      );
    } catch (e) {
      if (e instanceof ForbiddenException) throw e;
      const msg = e instanceof Error ? e.message : String(e);
      this.logger.warn(`[linkYouTubeNangoConnection] Nango validation failed: ${msg}`);
      throw new HttpException(
        { error: 'nango_validation_failed', message: msg },
        HttpStatus.BAD_REQUEST,
      );
    }

    const supabase = this.supabase.getServiceClient();
    const now = new Date().toISOString();
    const pid = typeof projectId === 'string' && projectId.trim() ? projectId.trim() : undefined;

    const row: Record<string, unknown> = {
      user_id: userId,
      platform: 'youtube',
      nango_connection_id: nangoConnectionId,
      nango_provider_config_key: providerConfigKey,
      refresh_token: null,
      access_token: null,
      token_expires_at: null,
      is_connected: true,
      connection_error: null,
      updated_at: now,
      ...(pid ? { project_id: pid } : {}),
    };

    const { error: upsertError } = await supabase
      .from('social_connections')
      .upsert(row, { onConflict: 'user_id,platform,project_id' });

    if (upsertError) {
      this.logger.warn(`[linkYouTubeNangoConnection] upsert: ${upsertError.message}`);
      if (SocialStatsService.isMissingNangoSocialColumnsError(upsertError.message)) {
        throw new HttpException(
          {
            error: 'schema_migration_required',
            message:
              'Database is missing Nango columns on social_connections. In Supabase → SQL Editor, run scripts/run-in-supabase-sql-editor-nango-columns.sql (or migration 20260404120000_add_nango_to_social_connections.sql), then retry.',
          },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new HttpException(
        { error: 'save_failed', message: upsertError.message },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    await this.refreshYouTubeStats(userId, pid);
  }

  /**
   * Persist Nango connection ids after Connect UI success and run an initial X stats refresh.
   */
  async linkTwitterNangoConnection(
    userId: string,
    projectId: string | undefined,
    nangoConnectionId: string,
    providerConfigKey: string,
  ): Promise<void> {
    try {
      await this.nangoService.assertConnectionBelongsToUserById(
        nangoConnectionId,
        providerConfigKey,
        userId,
        projectId,
      );
    } catch (e) {
      if (e instanceof ForbiddenException) throw e;
      const msg = e instanceof Error ? e.message : String(e);
      this.logger.warn(`[linkTwitterNangoConnection] Nango validation failed: ${msg}`);
      throw new HttpException(
        { error: 'nango_validation_failed', message: msg },
        HttpStatus.BAD_REQUEST,
      );
    }

    const supabase = this.supabase.getServiceClient();
    const now = new Date().toISOString();
    const pid = typeof projectId === 'string' && projectId.trim() ? projectId.trim() : undefined;

    const row: Record<string, unknown> = {
      user_id: userId,
      platform: 'twitter',
      nango_connection_id: nangoConnectionId,
      nango_provider_config_key: providerConfigKey,
      refresh_token: null,
      access_token: null,
      token_expires_at: null,
      is_connected: true,
      connection_error: null,
      updated_at: now,
      ...(pid ? { project_id: pid } : {}),
    };

    const { error: upsertError } = await supabase
      .from('social_connections')
      .upsert(row, { onConflict: 'user_id,platform,project_id' });

    if (upsertError) {
      this.logger.warn(`[linkTwitterNangoConnection] upsert: ${upsertError.message}`);
      if (SocialStatsService.isMissingNangoSocialColumnsError(upsertError.message)) {
        throw new HttpException(
          {
            error: 'schema_migration_required',
            message:
              'Database is missing Nango columns on social_connections. In Supabase → SQL Editor, run scripts/run-in-supabase-sql-editor-nango-columns.sql (or migration 20260404120000_add_nango_to_social_connections.sql), then retry.',
          },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new HttpException(
        { error: 'save_failed', message: upsertError.message },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    await this.refreshTwitterStats(userId, { force: true, projectId: pid });
  }

  /**
   * Persist Nango connection ids after Connect UI success and run an initial TikTok stats refresh.
   */
  async linkTikTokNangoConnection(
    userId: string,
    projectId: string | undefined,
    nangoConnectionId: string,
    providerConfigKey: string,
  ): Promise<void> {
    try {
      await this.nangoService.assertConnectionBelongsToUserById(
        nangoConnectionId,
        providerConfigKey,
        userId,
        projectId,
      );
    } catch (e) {
      if (e instanceof ForbiddenException) throw e;
      const msg = e instanceof Error ? e.message : String(e);
      this.logger.warn(`[linkTikTokNangoConnection] Nango validation failed: ${msg}`);
      throw new HttpException(
        { error: 'nango_validation_failed', message: msg },
        HttpStatus.BAD_REQUEST,
      );
    }

    const supabase = this.supabase.getServiceClient();
    const now = new Date().toISOString();
    const pid = typeof projectId === 'string' && projectId.trim() ? projectId.trim() : undefined;

    const row: Record<string, unknown> = {
      user_id: userId,
      platform: 'tiktok',
      nango_connection_id: nangoConnectionId,
      nango_provider_config_key: providerConfigKey,
      refresh_token: null,
      access_token: null,
      token_expires_at: null,
      is_connected: true,
      connection_error: null,
      updated_at: now,
      ...(pid ? { project_id: pid } : {}),
    };

    const { error: upsertError } = await supabase
      .from('social_connections')
      .upsert(row, { onConflict: 'user_id,platform,project_id' });

    if (upsertError) {
      this.logger.warn(`[linkTikTokNangoConnection] upsert: ${upsertError.message}`);
      if (SocialStatsService.isMissingNangoSocialColumnsError(upsertError.message)) {
        throw new HttpException(
          {
            error: 'schema_migration_required',
            message:
              'Database is missing Nango columns on social_connections. In Supabase → SQL Editor, run scripts/run-in-supabase-sql-editor-nango-columns.sql (or migration 20260404120000_add_nango_to_social_connections.sql), then retry.',
          },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new HttpException(
        { error: 'save_failed', message: upsertError.message },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    await this.refreshTikTokStats(userId, pid);
  }

  /**
   * Persist Nango connection ids after Connect UI success and run an initial Instagram stats refresh.
   */
  async linkInstagramNangoConnection(
    userId: string,
    projectId: string | undefined,
    nangoConnectionId: string,
    providerConfigKey: string,
  ): Promise<void> {
    try {
      await this.nangoService.assertConnectionBelongsToUserById(
        nangoConnectionId,
        providerConfigKey,
        userId,
        projectId,
      );
    } catch (e) {
      if (e instanceof ForbiddenException) throw e;
      const msg = e instanceof Error ? e.message : String(e);
      this.logger.warn(`[linkInstagramNangoConnection] Nango validation failed: ${msg}`);
      throw new HttpException(
        { error: 'nango_validation_failed', message: msg },
        HttpStatus.BAD_REQUEST,
      );
    }

    let userToken: string;
    try {
      userToken = await this.nangoService.getOAuth2AccessToken(nangoConnectionId, providerConfigKey);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.logger.warn(`[linkInstagramNangoConnection] Nango token failed: ${msg}`);
      throw new HttpException(
        { error: 'token_failed', message: 'Failed to get Meta access from Nango. Reconnect your account.' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const resolved = await resolveInstagramGraphFromUserAccessToken(userToken);
    if (!resolved.ok) {
      const status =
        resolved.code === 'instagram_api_error' ? HttpStatus.BAD_GATEWAY : HttpStatus.BAD_REQUEST;
      throw new HttpException({ error: resolved.code, message: resolved.message }, status);
    }

    const {
      metaFacebookUserId,
      pageAccessToken,
      instagramBusinessId,
      igProfile,
    } = resolved.data;

    const supabase = this.supabase.getServiceClient();
    const now = new Date().toISOString();
    const pid = typeof projectId === 'string' && projectId.trim() ? projectId.trim() : undefined;

    const row: Record<string, unknown> = {
      user_id: userId,
      platform: 'instagram',
      nango_connection_id: nangoConnectionId,
      nango_provider_config_key: providerConfigKey,
      refresh_token: null,
      access_token: null,
      token_expires_at: null,
      is_connected: true,
      connection_error: null,
      updated_at: now,
      last_sync_at: now,
      ...(instagramBusinessId && { platform_user_id: instagramBusinessId }),
      ...(metaFacebookUserId && { meta_facebook_user_id: metaFacebookUserId }),
      ...(igProfile.username && { platform_username: igProfile.username }),
      ...(igProfile.name && { platform_display_name: igProfile.name }),
      ...(igProfile.profile_picture_url && { platform_avatar_url: igProfile.profile_picture_url }),
      ...(igProfile.username && { channel_url: `https://www.instagram.com/${igProfile.username}` }),
      ...(pid ? { project_id: pid } : {}),
    };

    const { error: upsertError } = await supabase
      .from('social_connections')
      .upsert(row, { onConflict: 'user_id,platform,project_id' });

    if (upsertError) {
      this.logger.warn(`[linkInstagramNangoConnection] upsert: ${upsertError.message}`);
      if (SocialStatsService.isMissingNangoSocialColumnsError(upsertError.message)) {
        throw new HttpException(
          {
            error: 'schema_migration_required',
            message:
              'Database is missing Nango columns on social_connections. In Supabase → SQL Editor, run scripts/run-in-supabase-sql-editor-nango-columns.sql (or migration 20260404120000_add_nango_to_social_connections.sql), then retry.',
          },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new HttpException(
        { error: 'save_failed', message: upsertError.message },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    await this.refreshInstagramStats(userId, pid);
  }

  /**
   * Fetches daily YouTube Analytics data (views, subscribers gained, revenue, watch time)
   * and stores each day as a separate row in social_channel_stats with period_start set.
   * Returns summed metrics over the query window (for the separate snapshot row, not per-day).
   */
  private async fetchAndStoreDailyYouTubeAnalytics(
    accessToken: string,
    channelId: string,
    connectionId: string,
  ): Promise<{ estimatedRevenue: number; adRevenue: number; dailyViews: number; dailySubscribersGained: number; apiError?: string }> {
    const supabase = this.supabase.getServiceClient();
    const endDate = new Date();
    const startDate = new Date();
    startDate.setFullYear(startDate.getFullYear() - 1);
    const startStr = startDate.toISOString().slice(0, 10);
    const endStr = endDate.toISOString().slice(0, 10);

    const url = new URL(YOUTUBE_ANALYTICS_REPORTS_URL);
    url.searchParams.set('ids', `channel==${channelId}`);
    url.searchParams.set('startDate', startStr);
    url.searchParams.set('endDate', endStr);
    url.searchParams.set('dimensions', 'day');
    url.searchParams.set(
      'metrics',
      'views,subscribersGained,subscribersLost,estimatedRevenue,estimatedAdRevenue,estimatedMinutesWatched,likes,comments,shares',
    );
    url.searchParams.set('sort', 'day');

    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!res.ok) {
      const errText = await res.text();
      this.logger.warn(`[fetchDailyYouTubeAnalytics] Analytics API error: ${res.status} ${errText}`);
      const msg = res.status === 403
        ? 'YouTube revenue unavailable. Reconnect your account to grant Analytics access.'
        : res.status === 401
          ? 'YouTube token expired. Reconnect your account.'
          : `YouTube Analytics error (${res.status}). Revenue may show $0.`;
      return { estimatedRevenue: 0, adRevenue: 0, dailyViews: 0, dailySubscribersGained: 0, apiError: msg };
    }

    const data = (await res.json()) as {
      rows?: (string | number)[][];
      columnHeaders?: Array<{ name?: string }>;
    };
    const rows = data?.rows;
    if (!rows || rows.length === 0) {
      return { estimatedRevenue: 0, adRevenue: 0, dailyViews: 0, dailySubscribersGained: 0 };
    }

    const headers = (data.columnHeaders ?? []).map((h) => (h?.name ?? '').toLowerCase());
    const dayIdx = headers.indexOf('day');
    const viewsIdx = headers.indexOf('views');
    const subsGainedIdx = headers.indexOf('subscribersgained');
    const subsLostIdx = headers.indexOf('subscriberslost');
    const revIdx = headers.indexOf('estimatedrevenue');
    const adRevIdx = headers.indexOf('estimatedadrevenue');
    const watchIdx = headers.indexOf('estimatedminuteswatched');
    const likesIdx = headers.indexOf('likes');
    const commentsIdx = headers.indexOf('comments');
    const sharesIdx = headers.indexOf('shares');

    let totalRevenue = 0;
    let totalAdRevenue = 0;
    let totalDailyViews = 0;
    let totalSubsGained = 0;

    // Build daily rows for upsert
    const dailyRows: any[] = [];
    for (const row of rows) {
      const dayStr = dayIdx >= 0 ? String(row[dayIdx]) : null;
      if (!dayStr) continue;

      const views = viewsIdx >= 0 ? (Number(row[viewsIdx]) || 0) : 0;
      const subsGained = subsGainedIdx >= 0 ? (Number(row[subsGainedIdx]) || 0) : 0;
      const subsLost = subsLostIdx >= 0 ? (Number(row[subsLostIdx]) || 0) : 0;
      const revenue = revIdx >= 0 ? (Number(row[revIdx]) || 0) : 0;
      const adRev = adRevIdx >= 0 ? (Number(row[adRevIdx]) || 0) : 0;
      const watchMinutes = watchIdx >= 0 ? (Number(row[watchIdx]) || 0) : 0;
      const dayLikes = likesIdx >= 0 ? (Number(row[likesIdx]) || 0) : 0;
      const dayComments = commentsIdx >= 0 ? (Number(row[commentsIdx]) || 0) : 0;
      const dayShares = sharesIdx >= 0 ? (Number(row[sharesIdx]) || 0) : 0;

      totalRevenue += revenue;
      totalAdRevenue += adRev;
      totalDailyViews += views;
      totalSubsGained += subsGained;

      // period_start = that day at midnight UTC
      const periodStart = `${dayStr}T00:00:00.000Z`;
      const periodEnd = `${dayStr}T23:59:59.999Z`;

      dailyRows.push({
        connection_id: connectionId,
        subscribers_count: subsGained - subsLost, // net change for that day
        total_views: views,
        total_watch_hours: Math.round((watchMinutes / 60) * 100) / 100,
        total_videos: 0,
        estimated_revenue: Math.round(revenue * 100) / 100,
        ad_revenue: Math.round(adRev * 100) / 100,
        likes_count: dayLikes,
        comments_count: dayComments,
        shares_count: dayShares,
        platform_metrics: {
          source: 'youtube_analytics',
          period: 'day',
        },
        period_start: periodStart,
        period_end: periodEnd,
        fetched_at: new Date().toISOString(),
      });
    }

    // Upsert daily rows in batches (the unique index on connection_id + period_start handles dedup)
    const BATCH_SIZE = 100;
    for (let i = 0; i < dailyRows.length; i += BATCH_SIZE) {
      const batch = dailyRows.slice(i, i + BATCH_SIZE);
      const { error: upsertError } = await supabase
        .from('social_channel_stats')
        .upsert(batch, { onConflict: 'connection_id,period_start' });

      if (upsertError) {
        this.logger.warn(`[fetchDailyYouTubeAnalytics] Upsert batch error: ${upsertError.message}`);
      }
    }

    this.logger.log(`[fetchDailyYouTubeAnalytics] Stored ${dailyRows.length} daily rows for connection ${connectionId}`);

    return {
      estimatedRevenue: totalRevenue,
      adRevenue: totalAdRevenue,
      dailyViews: totalDailyViews,
      dailySubscribersGained: totalSubsGained,
    };
  }

  /**
   * Estimates X (Twitter) revenue. X does not provide revenue via API.
   * Uses a conservative heuristic: ~$1.50 CPM on estimated monthly impressions
   * (followers * 1.5 + tweets * 25). Result is stored in estimated_revenue;
   * UI must indicate this is not revenue provided by X.
   */
  private estimateTwitterRevenue(followersCount: number, tweetCount: number): number {
    const estimatedMonthlyImpressions = followersCount * 1.5 + Math.min(tweetCount, 10000) * 25;
    const cpm = 1.5; // $ per 1000 impressions (conservative)
    return Math.round((estimatedMonthlyImpressions / 1000) * cpm);
  }

  /**
   * Rough TikTok revenue estimate.
   * TikTok's Display API does not expose earnings, so this mirrors the Twitter
   * heuristic: estimate monthly views from followers + engagement and apply a
   * conservative CPM. Result is stored in estimated_revenue; UI should label it
   * as an estimate (not provided by TikTok).
   */
  private estimateTikTokRevenue(
    followersCount: number,
    likesCount: number,
    videoCount: number,
  ): number {
    const avgLikesPerVideo = videoCount > 0 ? likesCount / videoCount : 0;
    const estimatedMonthlyViews =
      followersCount * 3 + avgLikesPerVideo * Math.min(videoCount, 200);
    const cpm = 1.2; // $ per 1000 impressions (very conservative)
    return Math.round((estimatedMonthlyViews / 1000) * cpm);
  }

  async refreshTwitterStats(
    userId: string,
    options?: { force?: boolean; projectId?: string },
  ): Promise<{ twitterPartialMetrics?: true } | undefined> {
    while (true) {
      const existing = this.twitterRefreshLocks.get(userId);
      if (!existing) break;
      await existing;
    }
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    this.twitterRefreshLocks.set(userId, promise);
    try {
      return await this.doRefreshTwitterStats(userId, options?.force ?? false, options?.projectId);
    } finally {
      this.twitterRefreshLocks.delete(userId);
      resolve();
    }
  }

  /**
   * Refresh X OAuth access_token when missing or near expiry (needs offline.access + refresh_token).
   */
  private async refreshTwitterAccessTokenIfNeeded(
    supabase: ReturnType<SupabaseService['getServiceClient']>,
    connectionId: string,
    accessToken: string,
    refreshToken: string | null | undefined,
    tokenExpiresAtRaw: unknown,
  ): Promise<string> {
    if (!refreshToken || typeof refreshToken !== 'string' || refreshToken.length === 0) {
      return accessToken;
    }
    let expiresMs = 0;
    if (typeof tokenExpiresAtRaw === 'string' && tokenExpiresAtRaw) {
      const d = new Date(tokenExpiresAtRaw).getTime();
      if (!Number.isNaN(d)) expiresMs = d;
    }
    if (expiresMs > Date.now() + TWITTER_TOKEN_REFRESH_SLACK_MS) {
      return accessToken;
    }
    const clientId = this.config.get<string>('TWITTER_CLIENT_ID')?.trim();
    const clientSecret = this.config.get<string>('TWITTER_CLIENT_SECRET')?.trim();
    if (!clientId || !clientSecret) {
      this.logger.debug('[refreshTwitterStats] Skip token refresh: TWITTER_CLIENT_ID/SECRET not set');
      return accessToken;
    }
    const body = new URLSearchParams({
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    let tokenRes: Response;
    try {
      tokenRes = await fetch(TWITTER_TOKEN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${basicAuth}`,
        },
        body: body.toString(),
      });
    } catch (e) {
      this.logger.warn(`[refreshTwitterStats] Token refresh network error: ${(e as Error)?.message}`);
      return accessToken;
    }
    if (!tokenRes.ok) {
      const txt = await tokenRes.text();
      this.logger.warn(`[refreshTwitterStats] Token refresh failed ${tokenRes.status}: ${txt.slice(0, 400)}`);
      return accessToken;
    }
    const tokens = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    const newAccess = tokens.access_token;
    if (!newAccess) {
      return accessToken;
    }
    const expiresIn = tokens.expires_in ?? 7200;
    const newExpiresIso = new Date(Date.now() + expiresIn * 1000).toISOString();
    const newRefresh = tokens.refresh_token ?? refreshToken;
    await supabase
      .from('social_connections')
      .update({
        access_token: newAccess,
        refresh_token: newRefresh,
        token_expires_at: newExpiresIso,
        updated_at: new Date().toISOString(),
      })
      .eq('id', connectionId);
    this.logger.debug(`[refreshTwitterStats] Refreshed X access token for connection ${connectionId}`);
    return newAccess;
  }

  private async doRefreshTwitterStats(
    userId: string,
    forceRetry = false,
    projectId?: string,
  ): Promise<{ twitterPartialMetrics?: true } | undefined> {
    const supabase = this.supabase.getServiceClient();
    const { data: connection, error: connError } = await this.fetchSocialConnectionForStatsRefresh(
      userId,
      'twitter',
      projectId,
      'id, access_token, refresh_token, token_expires_at, connection_error, last_sync_at, nango_connection_id, nango_provider_config_key',
    );

    if (connError || !connection) {
      this.logger.warn(`[refreshTwitterStats] No X (Twitter) connection for user ${userId}`);
      throw new HttpException(
        { error: 'no_connection', message: 'X (Twitter) is not connected' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const nangoId = connection.nango_connection_id as string | undefined;
    const nangoKey = connection.nango_provider_config_key as string | undefined;
    const hasNango = !!(nangoId && nangoKey);
    const legacyAccess = connection.access_token as string | undefined;
    const hasLegacy = !!legacyAccess;

    if (!hasNango && !hasLegacy) {
      this.logger.warn(`[refreshTwitterStats] No X (Twitter) credentials for user ${userId}`);
      throw new HttpException(
        { error: 'no_connection', message: 'X (Twitter) is not connected' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const twitterConnectionId = connection.id as string;
    let twitterAccessToken: string;

    if (hasNango) {
      try {
        twitterAccessToken = await this.nangoService.getOAuth2AccessToken(nangoId!, nangoKey!);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        this.logger.warn(`[refreshTwitterStats] Nango token failed: ${msg}`);
        throw new HttpException(
          {
            error: 'token_refresh_failed',
            message: 'Failed to get X access from Nango. Reconnect your account.',
          },
          HttpStatus.UNAUTHORIZED,
        );
      }
    } else {
      twitterAccessToken = legacyAccess as string;
      const storedRefresh = connection.refresh_token as string | null | undefined;
      twitterAccessToken = await this.refreshTwitterAccessTokenIfNeeded(
        supabase,
        twitterConnectionId,
        twitterAccessToken,
        storedRefresh,
        connection.token_expires_at,
      );
    }

    const already403 =
      typeof connection.connection_error === 'string' &&
      connection.connection_error.startsWith(TWITTER_403_ERROR_PREFIX);
    const lastSyncRaw = connection.last_sync_at;
    const lastSync =
      typeof lastSyncRaw === 'string' || typeof lastSyncRaw === 'number'
        ? new Date(lastSyncRaw).getTime()
        : 0;
    if (!forceRetry && already403 && Date.now() - lastSync < TWITTER_403_BACKOFF_MS) {
      return undefined;
    }

    const meUrlFull = `${TWITTER_USERS_ME_URL}?user.fields=public_metrics,profile_image_url,username,name`;
    let meRes = await fetch(meUrlFull, {
      headers: { Authorization: `Bearer ${twitterAccessToken}` },
    });

    if (meRes.status === 403) {
      const errText403 = await meRes.text();
      const minimalUrl = `${TWITTER_USERS_ME_URL}?user.fields=id,username,name,profile_image_url`;
      const meMinimal = await fetch(minimalUrl, {
        headers: { Authorization: `Bearer ${twitterAccessToken}` },
      });
      if (meMinimal.status === 401) {
        const t = await meMinimal.text();
        this.logger.debug(
          `[refreshTwitterStats] X API 401 on minimal /users/me (reconnect): ${t.slice(0, 200)}`,
        );
        throw new HttpException(
          { error: 'token_expired', message: 'X (Twitter) token expired. Please reconnect your account.' },
          HttpStatus.UNAUTHORIZED,
        );
      }
      if (meMinimal.ok) {
        const meDataPartial = (await meMinimal.json()) as {
          data?: {
            id?: string;
            name?: string;
            username?: string;
            profile_image_url?: string;
          };
        };
        const user = meDataPartial.data;
        this.logger.warn(
          `[refreshTwitterStats] X API allowed /users/me without public_metrics; metrics blocked. First 403 body: ${errText403.slice(0, 500)}`,
        );
        const nowDate = new Date();
        const now = nowDate.toISOString();
        const periodStart = this.getUtcDayStartIso(nowDate);
        const periodEnd = this.getUtcDayEndIso(nowDate);
        const zeroRow = {
          connection_id: twitterConnectionId,
          subscribers_count: 0,
          total_views: 0,
          total_watch_hours: 0,
          total_videos: 0,
          estimated_revenue: 0,
          ad_revenue: 0,
          likes_count: 0,
          comments_count: 0,
          shares_count: 0,
          period_start: periodStart,
          period_end: periodEnd,
          fetched_at: now,
          platform_metrics: {
            source: 'x_api_v2',
            public_metrics_blocked: true,
            hint: 'X Free tier often blocks public_metrics; upgrade app access in the X developer portal.',
          },
        };
        await supabase
          .from('social_channel_stats')
          .upsert(zeroRow, { onConflict: 'connection_id,period_start' })
          .then(() => ({}), () => ({}));
        const partialMsg =
          'Profile synced; follower and post counts need X API access to user metrics (public_metrics). Check developer portal / billing, then Reconnect.';
        await supabase
          .from('social_connections')
          .update({
            last_sync_at: now,
            connection_error: partialMsg,
            updated_at: now,
            ...(user?.username && { platform_username: user.username }),
            ...(user?.name && { platform_display_name: user.name }),
            ...(user?.profile_image_url && { platform_avatar_url: user.profile_image_url }),
            ...(user?.username && { channel_url: `https://x.com/${user.username}` }),
          })
          .eq('id', twitterConnectionId);
        return { twitterPartialMetrics: true };
      }
      meRes = new Response(errText403, { status: 403, statusText: 'Forbidden' });
    }

    if (!meRes.ok) {
      const errText = await meRes.text();
      if (meRes.status === 401) {
        this.logger.debug(
          `[refreshTwitterStats] X API 401 — access token expired or revoked (user should reconnect): ${errText.slice(0, 200)}`,
        );
        throw new HttpException(
          { error: 'token_expired', message: 'X (Twitter) token expired. Please reconnect your account.' },
          HttpStatus.UNAUTHORIZED,
        );
      }
      if (meRes.status === 403) {
        const hint = parseTwitterApiErrorHint(errText);
        this.logger.warn(
          `[refreshTwitterStats] X API 403 — ${hint || errText.slice(0, 300)}`,
        );
        const nowDate = new Date();
        const now = nowDate.toISOString();
        const periodStart = this.getUtcDayStartIso(nowDate);
        const periodEnd = this.getUtcDayEndIso(nowDate);
        const zeroRow = {
          connection_id: twitterConnectionId,
          subscribers_count: 0,
          total_views: 0,
          total_watch_hours: 0,
          total_videos: 0,
          estimated_revenue: 0,
          ad_revenue: 0,
          likes_count: 0,
          comments_count: 0,
          shares_count: 0,
          period_start: periodStart,
          period_end: periodEnd,
          fetched_at: now,
          platform_metrics: {
            source: 'x_api_v2',
            api_forbidden: true,
            hint: hint || undefined,
          },
        };
        await supabase
          .from('social_channel_stats')
          .upsert(zeroRow, { onConflict: 'connection_id,period_start' })
          .then(() => ({}), () => ({}));
        const userMsg =
          `${TWITTER_403_ERROR_PREFIX} access level). Upgrade or fund your app in the X developer console. Reconnect after changes.` +
          (hint ? ` X: ${hint}` : '');
        await supabase
          .from('social_connections')
          .update({
            last_sync_at: now,
            connection_error: userMsg.slice(0, 2000),
            updated_at: now,
          })
          .eq('id', twitterConnectionId);
        throw new HttpException(
          { error: 'twitter_api_forbidden', message: userMsg.slice(0, 2000) },
          HttpStatus.FORBIDDEN,
        );
      }
      this.logger.warn(`[refreshTwitterStats] Twitter API error: ${meRes.status} ${errText}`);
      throw new HttpException(
        { error: 'twitter_api_error', message: 'Failed to fetch X (Twitter) profile data' },
        HttpStatus.BAD_GATEWAY,
      );
    }

    const meData = (await meRes.json()) as {
      data?: {
        id?: string;
        name?: string;
        username?: string;
        profile_image_url?: string;
        public_metrics?: { followers_count?: number; following_count?: number; tweet_count?: number; listed_count?: number };
      };
    };
    const user = meData.data;
    const metrics = user?.public_metrics ?? {};
    const followersCount = metrics.followers_count ?? 0;
    const tweetCount = metrics.tweet_count ?? 0;

    // X does not provide revenue via API. Store our own estimate in estimated_revenue.
    const estimatedRevenue = this.estimateTwitterRevenue(followersCount, tweetCount);

    const nowDate = new Date();
    const now = nowDate.toISOString();
    const periodStart = this.getUtcDayStartIso(nowDate);
    const periodEnd = this.getUtcDayEndIso(nowDate);
    const row = {
      connection_id: twitterConnectionId,
      subscribers_count: followersCount,
      total_views: 0,
      total_watch_hours: 0,
      total_videos: tweetCount,
      estimated_revenue: estimatedRevenue,
      ad_revenue: 0,
      likes_count: 0,
      comments_count: 0,
      shares_count: 0,
      period_start: periodStart,
      period_end: periodEnd,
      fetched_at: now,
      platform_metrics: {
        source: 'x_api_v2',
        tweet_count: tweetCount,
        following_count: metrics.following_count,
        listed_count: metrics.listed_count,
      },
    };

    // Upsert so we only have one row per day per connection
    const { error: insertError } = await supabase
      .from('social_channel_stats')
      .upsert(row, { onConflict: 'connection_id,period_start' });

    if (insertError) {
      this.logger.warn('[refreshTwitterStats] Upsert error:', insertError.message);
      throw new HttpException(
        { error: 'save_failed', message: insertError.message },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    await supabase
      .from('social_connections')
      .update({
        last_sync_at: now,
        connection_error: null,
        updated_at: now,
        ...(user?.username && { platform_username: user.username }),
        ...(user?.name && { platform_display_name: user.name }),
        ...(user?.profile_image_url && { platform_avatar_url: user.profile_image_url }),
        ...(user?.username && { channel_url: `https://x.com/${user.username}` }),
      })
      .eq('id', twitterConnectionId);

    this.logger.log(`[refreshTwitterStats] Refreshed stats for connection ${twitterConnectionId}`);
    return undefined;
  }

  /**
   * Exchange TikTok refresh_token for a new access_token and persist to social_connections.
   */
  private async refreshTikTokAccessToken(
    supabase: ReturnType<SupabaseService['getServiceClient']>,
    connection: { id: string; refresh_token: string },
  ): Promise<string> {
    const clientKey =
      this.config.get<string>('TIKTOK_CLIENT_ID')?.trim() ||
      this.config.get<string>('NEXT_PUBLIC_TIKTOK_CLIENT_ID')?.trim();
    const clientSecret = this.config.get<string>('TIKTOK_CLIENT_SECRET')?.trim();
    if (!clientKey || !clientSecret) {
      this.logger.warn('[refreshTikTokAccessToken] TikTok OAuth credentials missing');
      throw new HttpException(
        { error: 'not_configured', message: 'TikTok OAuth is not configured' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const body = new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: connection.refresh_token,
    });

    let tokenRes: Awaited<ReturnType<typeof fetchSocialOutbound>>;
    try {
      tokenRes = await fetchSocialOutbound(TIKTOK_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
    } catch (e) {
      this.logger.warn(
        `[refreshTikTokAccessToken] Network error: ${describeFetchNetworkError(e)}`,
      );
      throw new HttpException(
        {
          error: 'token_refresh_failed',
          message: 'Could not reach TikTok to refresh your token. Try again or reconnect TikTok.',
        },
        HttpStatus.BAD_GATEWAY,
      );
    }

    const tokenBody = await tokenRes.text().catch(() => '');
    if (!tokenRes.ok) {
      const tikTokDetail = parseTikTokOAuthTokenErrorMessage(tokenBody);
      this.logger.debug(
        `[refreshTikTokAccessToken] Refresh failed ${tokenRes.status}: ${tokenBody.slice(0, 280)}`,
      );
      throw new HttpException(
        {
          error: 'token_expired',
          message: tikTokDetail
            ? `TikTok rejected token refresh (${tokenRes.status}): ${tikTokDetail}`
            : 'TikTok token expired. Please disconnect and reconnect your account.',
        },
        HttpStatus.UNAUTHORIZED,
      );
    }

    let parsed: {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    try {
      parsed = JSON.parse(tokenBody) as typeof parsed;
    } catch {
      throw new HttpException(
        { error: 'token_refresh_failed', message: 'Invalid token response from TikTok' },
        HttpStatus.BAD_GATEWAY,
      );
    }

    const accessToken = parsed.access_token;
    if (!accessToken) {
      throw new HttpException(
        { error: 'token_refresh_failed', message: 'TikTok did not return an access token' },
        HttpStatus.BAD_GATEWAY,
      );
    }

    const expiresIn = parsed.expires_in ?? 86_400;
    const tokenExpiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();
    const newRefresh = parsed.refresh_token ?? connection.refresh_token;
    const nowIso = new Date().toISOString();

    const { error: updateError } = await supabase
      .from('social_connections')
      .update({
        access_token: accessToken,
        refresh_token: newRefresh,
        token_expires_at: tokenExpiresAt,
        updated_at: nowIso,
      })
      .eq('id', connection.id);

    if (updateError) {
      this.logger.warn(`[refreshTikTokAccessToken] DB update failed: ${updateError.message}`);
      throw new HttpException(
        { error: 'save_failed', message: 'Failed to save refreshed TikTok token' },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    return accessToken;
  }

  /**
   * Refresh TikTok stats for a user. Uses Display API v2 /user/info/ endpoint.
   * Requires user.info.stats scope (for follower_count, likes_count, video_count)
   * and user.info.basic/profile for display information.
   */
  async refreshTikTokStats(userId: string, projectId?: string): Promise<void> {
    const supabase = this.supabase.getServiceClient();
    const { data: connection, error: connError } = await this.fetchSocialConnectionForStatsRefresh(
      userId,
      'tiktok',
      projectId,
      'id, access_token, refresh_token, token_expires_at, platform_user_id, connection_error, last_sync_at, nango_connection_id, nango_provider_config_key',
    );

    if (connError || !connection) {
      this.logger.warn(`[refreshTikTokStats] No TikTok connection for user ${userId}`);
      throw new HttpException(
        { error: 'no_connection', message: 'TikTok is not connected' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const nangoId = connection.nango_connection_id as string | undefined;
    const nangoKey = connection.nango_provider_config_key as string | undefined;
    const hasNango = !!(nangoId && nangoKey);
    const legacyAccess = connection.access_token as string | undefined;
    const hasLegacy = !!legacyAccess?.trim();

    if (!hasNango && !hasLegacy) {
      this.logger.warn(`[refreshTikTokStats] No TikTok credentials for user ${userId}`);
      throw new HttpException(
        { error: 'no_connection', message: 'TikTok is not connected' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const connectionId = connection.id as string;
    let accessToken: string;

    if (hasNango) {
      try {
        accessToken = await this.nangoService.getOAuth2AccessToken(nangoId!, nangoKey!);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        this.logger.warn(`[refreshTikTokStats] Nango token failed: ${msg}`);
        throw new HttpException(
          {
            error: 'token_refresh_failed',
            message: 'Failed to get TikTok access from Nango. Reconnect your account.',
          },
          HttpStatus.UNAUTHORIZED,
        );
      }
    } else {
      accessToken = legacyAccess as string;
    }

    const refreshTokenRaw = connection.refresh_token;
    const hasRefresh =
      !hasNango &&
      typeof refreshTokenRaw === 'string' &&
      refreshTokenRaw.trim().length > 0;
    const storedRefresh = hasRefresh ? refreshTokenRaw.trim() : '';

    const expiresAtMs = connection.token_expires_at
      ? new Date(connection.token_expires_at as string).getTime()
      : NaN;
    const needsProactiveRefresh =
      hasRefresh &&
      (Number.isNaN(expiresAtMs) || expiresAtMs < Date.now() + 120_000);

    if (needsProactiveRefresh) {
      try {
        accessToken = await this.refreshTikTokAccessToken(supabase, {
          id: connectionId,
          refresh_token: storedRefresh,
        });
      } catch (e) {
        if (e instanceof HttpException && e.getStatus() === HttpStatus.UNAUTHORIZED) {
          throw e;
        }
        this.logger.debug(
          `[refreshTikTokStats] Proactive token refresh failed, will try stored access token: ${e instanceof Error ? e.message : String(e)}`,
        );
        accessToken = connection.access_token as string;
      }
    }

    // Request stats + profile fields. Requires user.info.stats and user.info.basic/profile scopes.
    const fields = [
      'open_id',
      'username',
      'display_name',
      'avatar_url_100',
      'profile_deep_link',
      'follower_count',
      'likes_count',
      'video_count',
    ].join(',');

    const url = new URL(TIKTOK_USER_INFO_URL);
    url.searchParams.set('fields', fields);

    const reqUrl = url.toString();
    const fetchTikTok = (token: string) =>
      fetchSocialOutbound(reqUrl, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

    const fetchTikTokUserInfoWithRetry = async (token: string) => {
      try {
        return await fetchTikTok(token);
      } catch (firstErr) {
        this.logger.debug(
          `[refreshTikTokStats] First request failed, retrying once: ${describeFetchNetworkError(firstErr)}`,
        );
        await new Promise((r) => setTimeout(r, 1500));
        try {
          return await fetchTikTok(token);
        } catch (secondErr) {
          const detail = describeFetchNetworkError(secondErr);
          this.logger.warn(`[refreshTikTokStats] Network error (TikTok API unreachable): ${detail}`);
          try {
            const lookedUp = await dns.lookup('open.tiktokapis.com', { all: true });
            this.logger.warn(
              `[refreshTikTokStats] DNS open.tiktokapis.com -> ${JSON.stringify(lookedUp)} (if you see 10.x/192.168.x here, fix hosts/VPN/proxy)`,
            );
          } catch (dnsErr) {
            this.logger.warn(
              `[refreshTikTokStats] DNS lookup open.tiktokapis.com failed: ${(dnsErr as Error)?.message}`,
            );
          }
          throw new HttpException(
            {
              error: 'tiktok_network_error',
              message: formatTikTokReachabilityMessage(detail),
            },
            HttpStatus.BAD_GATEWAY,
          );
        }
      }
    };

    type TikTokUserInfoJson = {
      data?: {
        user?: {
          open_id?: string;
          username?: string;
          display_name?: string;
          avatar_url_100?: string;
          profile_deep_link?: string;
          follower_count?: number;
          likes_count?: number;
          video_count?: number;
        };
      };
      error?: { code?: string; message?: string };
    };

    type TikTokProfileUser = NonNullable<NonNullable<TikTokUserInfoJson['data']>['user']>;

    let refreshedForUserInfo = false;
    let user: TikTokProfileUser;

    for (; ;) {
      const res = await fetchTikTokUserInfoWithRetry(accessToken);
      const bodyText = await res.text().catch(() => '');

      let parsed: TikTokUserInfoJson | null = null;
      try {
        parsed = JSON.parse(bodyText) as TikTokUserInfoJson;
      } catch {
        parsed = null;
      }

      const flat = parsed as
        | (TikTokUserInfoJson & { code?: string; message?: string })
        | null;
      const errCode =
        typeof flat?.error?.code === 'string'
          ? flat.error.code
          : typeof flat?.code === 'string'
            ? flat.code
            : '';
      const httpAuthFail = !res.ok && (res.status === 401 || res.status === 403);
      const logicalAccessInvalid =
        res.ok &&
        errCode !== '' &&
        errCode !== 'ok' &&
        errCode === 'access_token_invalid';

      if (
        httpAuthFail &&
        (errCode === 'scope_not_authorized' || errCode === 'scope_permission_missed')
      ) {
        this.logger.debug(
          `[refreshTikTokStats] TikTok scope error (${errCode}): ${bodyText.slice(0, 240)}`,
        );
        throw new HttpException(
          {
            error: 'scope_not_authorized',
            message:
              'TikTok denied profile/stats access for this login (missing OAuth scopes). Disconnect TikTok and connect again — you must approve all requested permissions.',
          },
          HttpStatus.UNAUTHORIZED,
        );
      }

      const shouldRefreshAndRetry =
        hasRefresh &&
        !refreshedForUserInfo &&
        (httpAuthFail || logicalAccessInvalid);

      const shouldNangoRetry =
        hasNango &&
        !refreshedForUserInfo &&
        (httpAuthFail || logicalAccessInvalid);

      if (shouldRefreshAndRetry) {
        refreshedForUserInfo = true;
        try {
          accessToken = await this.refreshTikTokAccessToken(supabase, {
            id: connectionId,
            refresh_token: storedRefresh,
          });
          continue;
        } catch (refreshErr) {
          if (refreshErr instanceof HttpException) {
            throw refreshErr;
          }
          this.logger.warn(
            `[refreshTikTokStats] Unexpected error during token refresh: ${refreshErr instanceof Error ? refreshErr.message : String(refreshErr)}`,
          );
          throw new HttpException(
            {
              error: 'token_expired',
              message: 'TikTok token expired. Please disconnect and reconnect your account.',
            },
            HttpStatus.UNAUTHORIZED,
          );
        }
      }

      if (shouldNangoRetry) {
        refreshedForUserInfo = true;
        try {
          accessToken = await this.nangoService.getOAuth2AccessToken(nangoId!, nangoKey!);
          continue;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          this.logger.warn(`[refreshTikTokStats] Nango retry token failed: ${msg}`);
          throw new HttpException(
            {
              error: 'token_expired',
              message: 'Failed to get TikTok access from Nango. Reconnect your account.',
            },
            HttpStatus.UNAUTHORIZED,
          );
        }
      }

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          this.logger.debug(
            `[refreshTikTokStats] TikTok user/info HTTP ${res.status}: ${bodyText.slice(0, 200)}`,
          );
          const msg = hasNango
            ? refreshedForUserInfo
              ? 'TikTok still returned unauthorized after refreshing access via Nango. Reconnect TikTok in settings.'
              : 'Failed to get TikTok access from Nango. Reconnect your account.'
            : !hasRefresh
              ? 'TikTok login is out of date and there is no refresh token stored. Disconnect TikTok and connect again.'
              : refreshedForUserInfo
                ? 'TikTok still returned unauthorized after refreshing the access token. Disconnect TikTok and connect again, and ensure server TIKTOK_CLIENT_ID / TIKTOK_CLIENT_SECRET match your TikTok Developer app.'
                : 'TikTok token expired. Please disconnect and reconnect your account.';
          throw new HttpException({ error: 'token_expired', message: msg }, HttpStatus.UNAUTHORIZED);
        }
        this.logger.warn(`[refreshTikTokStats] TikTok API error: ${res.status} ${bodyText}`);
        throw new HttpException(
          { error: 'tiktok_api_error', message: 'Failed to fetch TikTok profile data' },
          HttpStatus.BAD_GATEWAY,
        );
      }

      if (errCode && errCode !== 'ok') {
        if (errCode === 'scope_not_authorized') {
          throw new HttpException(
            {
              error: 'scope_not_authorized',
              message:
                'TikTok did not grant a required permission (e.g. user stats). Disconnect, reconnect, and approve all scopes.',
            },
            HttpStatus.UNAUTHORIZED,
          );
        }
        const detail = parsed?.error?.message || errCode;
        this.logger.warn(`[refreshTikTokStats] TikTok user/info error code ${errCode}: ${detail}`);
        throw new HttpException(
          { error: 'tiktok_api_error', message: `TikTok: ${detail}` },
          HttpStatus.BAD_GATEWAY,
        );
      }

      const u = parsed?.data?.user;
      if (!u) {
        this.logger.warn('[refreshTikTokStats] TikTok user info missing in response');
        throw new HttpException(
          { error: 'tiktok_api_error', message: 'TikTok user info missing in response' },
          HttpStatus.BAD_GATEWAY,
        );
      }
      user = u;
      break;
    }

    const followersCount = user.follower_count ?? 0;
    const likesCount = user.likes_count ?? 0;
    const videoCount = user.video_count ?? 0;

    const estimatedRevenue = this.estimateTikTokRevenue(
      followersCount,
      likesCount,
      videoCount,
    );

    const nowDate = new Date();
    const now = nowDate.toISOString();
    const periodStart = this.getUtcDayStartIso(nowDate);
    const periodEnd = this.getUtcDayEndIso(nowDate);
    const row = {
      connection_id: connectionId,
      subscribers_count: followersCount,
      total_views: 0, // Display API does not expose view counts; requires Research API.
      total_watch_hours: 0,
      total_videos: videoCount,
      estimated_revenue: estimatedRevenue,
      ad_revenue: 0,
      likes_count: likesCount,
      comments_count: 0,
      shares_count: 0,
      period_start: periodStart,
      period_end: periodEnd,
      fetched_at: now,
      platform_metrics: {
        source: 'tiktok_display',
        account_views_not_available:
          'TikTok Display API does not expose channel-level view totals; per-video views are synced separately.',
      },
    };

    const { error: insertError } = await supabase
      .from('social_channel_stats')
      .upsert(row, { onConflict: 'connection_id,period_start' });

    if (insertError) {
      this.logger.warn('[refreshTikTokStats] Upsert error:', insertError.message);
      throw new HttpException(
        { error: 'save_failed', message: insertError.message },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    await supabase
      .from('social_connections')
      .update({
        last_sync_at: now,
        connection_error: null,
        updated_at: now,
        ...(user.username && { platform_username: user.username }),
        ...(user.display_name && { platform_display_name: user.display_name }),
        ...(user.avatar_url_100 && { platform_avatar_url: user.avatar_url_100 }),
        ...(user.profile_deep_link && { channel_url: user.profile_deep_link }),
        ...(user.open_id && { platform_user_id: user.open_id }),
      })
      .eq('id', connectionId);

    this.logger.log(
      `[refreshTikTokStats] Refreshed stats for TikTok connection ${connectionId}`,
    );

    let videosSynced = 0;
    try {
      videosSynced = await this.syncTikTokVideosForConnection(accessToken, connectionId);
    } catch (e) {
      this.logger.warn(
        `[refreshTikTokStats] TikTok video list sync failed (non-blocking): ${(e as Error)?.message}`,
      );
    }
    if (videosSynced > 0) {
      await supabase
        .from('social_channel_stats')
        .update({
          platform_metrics: {
            source: 'tiktok_display',
            tiktok_videos_synced: videosSynced,
            account_views_not_available:
              'TikTok Display API does not expose channel-level view totals; per-video views are in Recent videos below.',
          },
        })
        .eq('connection_id', connectionId)
        .eq('period_start', periodStart);
    }
  }

  /**
   * TikTok Display API: list recent public videos and upsert into social_tiktok_videos.
   * Paginates with small delays to respect rate limits.
   */
  private async syncTikTokVideosForConnection(accessToken: string, connectionId: string): Promise<number> {
    const supabase = this.supabase.getServiceClient();
    const fields = [
      'id',
      'title',
      'create_time',
      'cover_image_url',
      'share_url',
      'video_description',
      'duration',
      'like_count',
      'comment_count',
      'share_count',
      'view_count',
    ].join(',');
    const baseUrl = `https://open.tiktokapis.com/v2/video/list/?fields=${encodeURIComponent(fields)}`;

    const rows: Array<{
      connection_id: string;
      video_id: string;
      title: string | null;
      cover_url: string | null;
      share_url: string | null;
      video_created_at: string | null;
      duration_sec: number | null;
      view_count: number;
      like_count: number;
      comment_count: number;
      share_count: number;
      fetched_at: string;
    }> = [];

    let cursor: string | undefined;
    let pages = 0;
    const maxPages = 4;
    const delayMs = 120;

    while (pages < maxPages) {
      const body: { max_count: number; cursor?: string } = { max_count: 20 };
      if (cursor) body.cursor = cursor;

      const res = await fetch(baseUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      const text = await res.text();
      let parsed: {
        data?: { videos?: unknown[]; cursor?: string; has_more?: boolean };
        error?: { code?: string; message?: string };
      };
      try {
        parsed = JSON.parse(text) as typeof parsed;
      } catch {
        this.logger.warn('[syncTikTokVideosForConnection] Invalid JSON from video/list');
        break;
      }

      if (!res.ok) {
        this.logger.debug(
          `[syncTikTokVideosForConnection] video/list HTTP ${res.status} ${text.slice(0, 280)}`,
        );
        break;
      }
      if (parsed?.error?.code != null && parsed.error.code !== 'ok') {
        this.logger.debug(
          `[syncTikTokVideosForConnection] video/list error code ${parsed.error.code} ${text.slice(0, 200)}`,
        );
        break;
      }

      const videos = parsed.data?.videos ?? [];
      for (const raw of videos) {
        const v = raw as Record<string, unknown>;
        const id = typeof v.id === 'string' ? v.id : null;
        if (!id) continue;
        const createTime = v.create_time;
        let videoCreatedAt: string | null = null;
        if (typeof createTime === 'number') {
          videoCreatedAt = new Date(createTime * 1000).toISOString();
        }
        rows.push({
          connection_id: connectionId,
          video_id: id,
          title: typeof v.title === 'string' ? v.title : null,
          cover_url: typeof v.cover_image_url === 'string' ? v.cover_image_url : null,
          share_url: typeof v.share_url === 'string' ? v.share_url : null,
          video_created_at: videoCreatedAt,
          duration_sec: typeof v.duration === 'number' ? Math.round(v.duration) : null,
          view_count: Number(v.view_count) || 0,
          like_count: Number(v.like_count) || 0,
          comment_count: Number(v.comment_count) || 0,
          share_count: Number(v.share_count) || 0,
          fetched_at: new Date().toISOString(),
        });
      }

      cursor = typeof parsed.data?.cursor === 'string' ? parsed.data.cursor : undefined;
      const hasMore = parsed.data?.has_more === true;
      pages += 1;
      if (!hasMore || !cursor || videos.length === 0) break;
      await new Promise((r) => setTimeout(r, delayMs));
    }

    if (rows.length === 0) return 0;

    const BATCH = 25;
    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH);
      const { error } = await supabase.from('social_tiktok_videos').upsert(batch, {
        onConflict: 'connection_id,video_id',
      });
      if (error) {
        this.logger.warn(`[syncTikTokVideosForConnection] Upsert batch: ${error.message}`);
      }
    }

    this.logger.log(
      `[syncTikTokVideosForConnection] Stored ${rows.length} TikTok videos for connection ${connectionId}`,
    );
    return rows.length;
  }

  /** Parse Instagram insights `period=day` payload into per-day metrics. */
  private mergeInstagramDayInsightPayload(
    json: unknown,
  ): Map<string, { impressions: number; reach: number; followerTotal?: number }> {
    const map = new Map<string, { impressions: number; reach: number; followerTotal?: number }>();
    const j = json as {
      data?: Array<{
        name?: string;
        values?: Array<{ value?: number | string; end_time?: string }>;
      }>;
    };
    for (const item of j.data ?? []) {
      const name = item.name;
      for (const val of item.values ?? []) {
        const end = val.end_time;
        if (!end) continue;
        const dayKey = end.slice(0, 10);
        const cur = map.get(dayKey) ?? { impressions: 0, reach: 0 };
        const n = Number(val.value);
        const num = Number.isFinite(n) ? n : 0;
        if (name === 'impressions') cur.impressions = num;
        else if (name === 'reach') cur.reach = num;
        else if (name === 'follower_count') cur.followerTotal = num;
        map.set(dayKey, cur);
      }
    }
    return map;
  }

  private async fetchInstagramDaySeries(
    accessToken: string,
    igUserId: string,
  ): Promise<Map<string, { impressions: number; reach: number; followerTotal?: number }>> {
    const until = Math.floor(Date.now() / 1000);
    const since = until - 28 * 24 * 60 * 60;
    const tryUrls = [
      `${FACEBOOK_GRAPH_URL}/${igUserId}/insights?metric=${encodeURIComponent('impressions,reach,follower_count')}&period=day&since=${since}&until=${until}&access_token=${encodeURIComponent(accessToken)}`,
      `${FACEBOOK_GRAPH_URL}/${igUserId}/insights?metric=${encodeURIComponent('impressions,reach')}&period=day&since=${since}&until=${until}&access_token=${encodeURIComponent(accessToken)}`,
    ];
    for (const url of tryUrls) {
      const res = await fetch(url);
      if (!res.ok) {
        const t = await res.text().catch(() => '');
        this.logger.debug(`[fetchInstagramDaySeries] ${res.status} ${t.slice(0, 200)}`);
        continue;
      }
      return this.mergeInstagramDayInsightPayload(await res.json());
    }
    return new Map();
  }

  private async fetchInstagramDays28Summary(
    accessToken: string,
    igUserId: string,
  ): Promise<Record<string, number>> {
    const metrics = ['impressions', 'reach', 'profile_views', 'website_clicks'];
    const url = `${FACEBOOK_GRAPH_URL}/${igUserId}/insights?metric=${encodeURIComponent(metrics.join(','))}&period=days_28&access_token=${encodeURIComponent(accessToken)}`;
    const res = await fetch(url);
    if (!res.ok) {
      const fallbackUrl = `${FACEBOOK_GRAPH_URL}/${igUserId}/insights?metric=${encodeURIComponent('impressions,reach')}&period=days_28&access_token=${encodeURIComponent(accessToken)}`;
      const res2 = await fetch(fallbackUrl);
      if (!res2.ok) return {};
      return this.parseInstagramSingleValueMetrics(await res2.json());
    }
    return this.parseInstagramSingleValueMetrics(await res.json());
  }

  private parseInstagramSingleValueMetrics(json: unknown): Record<string, number> {
    const out: Record<string, number> = {};
    const j = json as {
      data?: Array<{ name?: string; values?: Array<{ value?: number | string }> }>;
    };
    for (const item of j.data ?? []) {
      const n = item.name;
      const v = item.values?.[0]?.value;
      if (!n || v === undefined || v === null) continue;
      const num = typeof v === 'number' ? v : parseInt(String(v), 10);
      if (Number.isFinite(num)) out[n] = num;
    }
    return out;
  }

  /**
   * Refresh Instagram Business/Creator stats. Uses Graph API profile and insights.
   * Requires instagram_basic + instagram_manage_insights (and pages_show_list for connection).
   */
  async refreshInstagramStats(userId: string, projectId?: string): Promise<void> {
    const supabase = this.supabase.getServiceClient();
    const { data: connection, error: connError } = await this.fetchSocialConnectionForStatsRefresh(
      userId,
      'instagram',
      projectId,
      'id, access_token, platform_user_id, connection_error, last_sync_at, nango_connection_id, nango_provider_config_key',
    );

    if (connError || !connection) {
      this.logger.warn(`[refreshInstagramStats] No Instagram connection for user ${userId}`);
      throw new HttpException(
        { error: 'no_connection', message: 'Instagram is not connected' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const nangoId = connection.nango_connection_id as string | undefined;
    const nangoKey = connection.nango_provider_config_key as string | undefined;
    const hasNango = !!(nangoId && nangoKey);
    const legacyAccess = connection.access_token as string | undefined;
    const hasLegacy = !!legacyAccess?.trim();

    if (!hasNango && !hasLegacy) {
      this.logger.warn(`[refreshInstagramStats] No Instagram credentials for user ${userId}`);
      throw new HttpException(
        { error: 'no_connection', message: 'Instagram is not connected' },
        HttpStatus.BAD_REQUEST,
      );
    }

    if (!connection.platform_user_id) {
      this.logger.warn(`[refreshInstagramStats] Missing platform_user_id for user ${userId}`);
      throw new HttpException(
        { error: 'no_connection', message: 'Instagram is not connected' },
        HttpStatus.BAD_REQUEST,
      );
    }

    const igConnectionId = connection.id as string;
    const igUserId = connection.platform_user_id as string;

    let accessToken: string;
    if (hasNango) {
      try {
        const userToken = await this.nangoService.getOAuth2AccessToken(nangoId!, nangoKey!);
        const resolved = await resolveInstagramGraphFromUserAccessToken(userToken);
        if (!resolved.ok) {
          const status =
            resolved.code === 'instagram_api_error' ? HttpStatus.BAD_GATEWAY : HttpStatus.BAD_REQUEST;
          throw new HttpException({ error: resolved.code, message: resolved.message }, status);
        }
        accessToken = resolved.data.pageAccessToken;
      } catch (e) {
        if (e instanceof HttpException) throw e;
        const msg = e instanceof Error ? e.message : String(e);
        this.logger.warn(`[refreshInstagramStats] Nango token or Graph resolve failed: ${msg}`);
        throw new HttpException(
          {
            error: 'token_refresh_failed',
            message: 'Failed to get Instagram access from Nango. Reconnect your account.',
          },
          HttpStatus.UNAUTHORIZED,
        );
      }
    } else {
      accessToken = legacyAccess as string;
    }

    const profileFields = ['id', 'username', 'name', 'profile_picture_url', 'followers_count', 'media_count'].join(',');
    const profileUrl = `${FACEBOOK_GRAPH_URL}/${igUserId}?fields=${encodeURIComponent(profileFields)}&access_token=${encodeURIComponent(accessToken)}`;

    const profileRes = await fetch(profileUrl);
    if (!profileRes.ok) {
      const errBody = await profileRes.text().catch(() => '');
      if (profileRes.status === 401) {
        this.logger.debug(
          `[refreshInstagramStats] Instagram Graph 401 — token expired (user should reconnect): ${errBody.slice(0, 200)}`,
        );
        throw new HttpException(
          { error: 'token_expired', message: 'Instagram token expired. Please reconnect your account.' },
          HttpStatus.UNAUTHORIZED,
        );
      }
      this.logger.warn(`[refreshInstagramStats] Profile API error: ${profileRes.status} ${errBody}`);
      throw new HttpException(
        { error: 'instagram_api_error', message: 'Failed to fetch Instagram profile' },
        HttpStatus.BAD_GATEWAY,
      );
    }

    const profile = (await profileRes.json()) as {
      id?: string;
      username?: string;
      name?: string;
      profile_picture_url?: string;
      followers_count?: number;
      media_count?: number;
    };

    const followersCount = profile.followers_count ?? 0;
    const mediaCount = profile.media_count ?? 0;

    const days28 = await this.fetchInstagramDays28Summary(accessToken, igUserId);
    const dayMap = await this.fetchInstagramDaySeries(accessToken, igUserId);

    const sortedDays = [...dayMap.keys()].sort();
    let prevFollowers = 0;
    const followerDeltas = new Map<string, number>();
    for (const day of sortedDays) {
      const ft = dayMap.get(day)?.followerTotal;
      if (ft == null) continue;
      const delta = prevFollowers === 0 ? 0 : ft - prevFollowers;
      followerDeltas.set(day, delta);
      prevFollowers = ft;
    }

    const nowDate = new Date();
    const now = nowDate.toISOString();
    const fetchedAt = now;

    const dailyRows: any[] = [];

    if (dayMap.size === 0) {
      const periodStart = this.getUtcDayStartIso(nowDate);
      const periodEnd = this.getUtcDayEndIso(nowDate);
      const impressions28 = days28.impressions ?? 0;
      dailyRows.push({
        connection_id: igConnectionId,
        subscribers_count: followersCount,
        total_views: impressions28,
        total_watch_hours: 0,
        total_videos: mediaCount,
        estimated_revenue: 0,
        ad_revenue: 0,
        likes_count: 0,
        comments_count: 0,
        shares_count: 0,
        period_start: periodStart,
        period_end: periodEnd,
        fetched_at: fetchedAt,
        platform_metrics: {
          source: 'instagram_graph',
          period: 'fallback_single_day',
          impressions_28d: impressions28,
          reach_28d: days28.reach,
          profile_views_28d: days28.profile_views,
          website_clicks_28d: days28.website_clicks,
          followers_total: followersCount,
        },
      });
    } else {
      const lastDay = sortedDays[sortedDays.length - 1];
      for (const [dayStr, m] of dayMap) {
        const periodStart = `${dayStr}T00:00:00.000Z`;
        const periodEnd = `${dayStr}T23:59:59.999Z`;
        const fDelta = followerDeltas.get(dayStr) ?? 0;
        const isLast = dayStr === lastDay;
        dailyRows.push({
          connection_id: igConnectionId,
          subscribers_count: fDelta,
          total_views: m.impressions,
          total_watch_hours: 0,
          total_videos: mediaCount,
          estimated_revenue: 0,
          ad_revenue: 0,
          likes_count: 0,
          comments_count: 0,
          shares_count: 0,
          period_start: periodStart,
          period_end: periodEnd,
          fetched_at: fetchedAt,
          platform_metrics: {
            source: 'instagram_graph',
            period: 'day',
            reach: m.reach,
            ...(isLast && {
              followers_total: followersCount,
              impressions_28d: days28.impressions,
              reach_28d: days28.reach,
              profile_views_28d: days28.profile_views,
              website_clicks_28d: days28.website_clicks,
            }),
          },
        });
      }
    }

    const BATCH_SIZE = 50;
    for (let i = 0; i < dailyRows.length; i += BATCH_SIZE) {
      const batch = dailyRows.slice(i, i + BATCH_SIZE);
      const { error: upsertErr } = await supabase
        .from('social_channel_stats')
        .upsert(batch, { onConflict: 'connection_id,period_start' });
      if (upsertErr) {
        this.logger.warn('[refreshInstagramStats] Upsert batch error:', upsertErr.message);
        throw new HttpException(
          { error: 'save_failed', message: upsertErr.message },
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
    }

    await supabase
      .from('social_connections')
      .update({
        last_sync_at: now,
        connection_error: null,
        updated_at: now,
        ...(profile.username && { platform_username: profile.username }),
        ...(profile.name && { platform_display_name: profile.name }),
        ...(profile.profile_picture_url && { platform_avatar_url: profile.profile_picture_url }),
        ...(profile.username && { channel_url: `https://www.instagram.com/${profile.username}` }),
      })
      .eq('id', igConnectionId);

    this.logger.log(
      `[refreshInstagramStats] Refreshed stats for connection ${igConnectionId} (${dailyRows.length} rows)`,
    );
  }

  /** Run daily at 00:00 UTC. Refreshes social stats for all users with connected platforms. */
  @Cron('0 0 * * *', { timeZone: 'UTC' })
  async refreshAllUsersSocialStats(): Promise<void> {
    const supabase = this.supabase.getServiceClient();
    const { data: rows, error } = await supabase
      .from('social_connections')
      // Select connection `id` so we can write a fallback snapshot even when refresh fails.
      .select('id, user_id, platform, access_token, refresh_token, nango_connection_id, nango_provider_config_key')
      .in('platform', ['youtube', 'twitter', 'tiktok', 'instagram']);

    if (error) {
      this.logger.warn('[refreshAllUsersSocialStats] Failed to load connections:', error.message);
      return;
    }

    type RefreshTarget = { platform: string; connectionId: string };
    const byUser = new Map<string, RefreshTarget[]>();
    for (const row of rows ?? []) {
      const uid = row?.user_id;
      const platform = typeof row?.platform === 'string' ? row.platform.toLowerCase() : '';
      const connectionId = row?.id;
      const hasLegacyToken = row?.access_token != null || row?.refresh_token != null;
      const hasNangoToken = !!(row?.nango_connection_id && row?.nango_provider_config_key);
      if (!uid || !platform || (!hasLegacyToken && !hasNangoToken) || !connectionId) continue;
      if (!byUser.has(uid)) byUser.set(uid, []);
      byUser.get(uid)!.push({ platform, connectionId });
    }

    let done = 0;
    let failed = 0;
    let credentialFailures = 0;
    for (const [userId, platforms] of byUser) {
      for (const { platform, connectionId } of platforms) {
        try {
          if (platform === 'youtube') await this.refreshYouTubeStats(userId);
          else if (platform === 'twitter') await this.refreshTwitterStats(userId);
          else if (platform === 'tiktok') await this.refreshTikTokStats(userId);
          else if (platform === 'instagram') await this.refreshInstagramStats(userId);
          done++;
        } catch (e) {
          failed++;
          const credential = isCredentialRelatedRefreshFailure(e);
          if (credential) credentialFailures++;
          const nowDate = new Date();
          const now = nowDate.toISOString();
          const periodStart = this.getUtcDayStartIso(nowDate);
          const periodEnd = this.getUtcDayEndIso(nowDate);
          let errCode = 'refresh_failed';
          let errMsg = 'Social stats refresh failed';
          if (e instanceof HttpException) {
            const body = e.getResponse();
            if (typeof body === 'object' && body !== null) {
              const o = body as { error?: string; message?: string };
              if (typeof o.error === 'string') errCode = o.error;
              if (typeof o.message === 'string') errMsg = o.message;
            }
          } else if (e instanceof Error) {
            errMsg =
              /^fetch failed$/i.test(e.message.trim())
                ? describeFetchNetworkError(e)
                : e.message;
          }
          const connectionError = `${errCode}: ${String(errMsg)}`.slice(0, 1000);

          // Prevent analytics from showing a blank window by storing a fallback snapshot row
          // stamped with `fetched_at=now`.
          // For YouTube: only copy from a real daily-analytics row (period_start NOT NULL)
          // to avoid writing cumulative lifetime totals into a daily bucket.
          try {
            let latestQuery = supabase
              .from('social_channel_stats')
              .select('subscribers_count,total_views,total_watch_hours,total_videos,estimated_revenue,ad_revenue,likes_count,comments_count,shares_count')
              .eq('connection_id', connectionId);

            if (platform === 'youtube') {
              latestQuery = latestQuery.not('period_start', 'is', null);
            }

            const { data: latest } = await latestQuery
              .order('fetched_at', { ascending: false })
              .limit(1)
              .maybeSingle();

            await supabase.from('social_channel_stats').upsert(
              {
                connection_id: connectionId,
                subscribers_count: latest?.subscribers_count ?? 0,
                total_views: latest?.total_views ?? 0,
                total_watch_hours: latest?.total_watch_hours ?? 0,
                total_videos: latest?.total_videos ?? 0,
                estimated_revenue: latest?.estimated_revenue ?? 0,
                ad_revenue: latest?.ad_revenue ?? 0,
                likes_count: latest?.likes_count ?? 0,
                comments_count: latest?.comments_count ?? 0,
                shares_count: latest?.shares_count ?? 0,
                period_start: periodStart,
                period_end: periodEnd,
                fetched_at: now,
              },
              { onConflict: 'connection_id,period_start' },
            );
          } catch (fallbackErr) {
            this.logger.warn(
              `[refreshAllUsersSocialStats] ${platform} fallback snapshot failed for user ${userId} (${connectionId}): ${(fallbackErr as Error)?.message}`,
            );
          }

          // Record the refresh failure for visibility, even if the snapshot insert failed.
          try {
            await supabase
              .from('social_connections')
              .update({
                last_sync_at: now,
                connection_error: connectionError,
                updated_at: now,
              })
              .eq('id', connectionId);
          } catch (updateErr) {
            this.logger.warn(
              `[refreshAllUsersSocialStats] ${platform} connection_error update failed for user ${userId} (${connectionId}): ${(updateErr as Error)?.message}`,
            );
          }

          const perConnectionMessage = `${errCode}: ${errMsg}`;
          if (credential) {
            this.logger.debug(
              `[refreshAllUsersSocialStats] ${platform} for user ${userId}: ${perConnectionMessage}`,
            );
          } else {
            this.logger.warn(
              `[refreshAllUsersSocialStats] ${platform} for user ${userId}: ${perConnectionMessage}`,
            );
          }
        }
      }
    }
    const summary = `[refreshAllUsersSocialStats] Done: ${done} refreshed, ${failed} failed`;
    if (credentialFailures > 0) {
      this.logger.log(
        `${summary}. ${credentialFailures} failure(s) are expired/revoked OAuth tokens — users should reconnect in Settings; set LOG_LEVEL=debug for per-connection detail.`,
      );
    } else {
      this.logger.log(summary);
    }
  }

  /**
   * When the same platform exists twice (e.g. legacy project_id null + reconnect with project scope),
   * keep a single row for the UI: prefer project-scoped for the active project, then account-wide null.
   */
  private preferSocialConnectionRow(a: any, b: any, projectId?: string): any {
    const pid = projectId?.trim();
    if (pid) {
      const rank = (r: any) => {
        if (r.project_id === pid) return 2;
        if (r.project_id == null) return 1;
        return 0;
      };
      const ra = rank(a);
      const rb = rank(b);
      if (rb !== ra) return rb > ra ? b : a;
    }
    const ta = new Date(a.updated_at || a.created_at || 0).getTime();
    const tb = new Date(b.updated_at || b.created_at || 0).getTime();
    return tb >= ta ? b : a;
  }

  private dedupeSocialConnectionsByPlatform(rows: any[], projectId?: string): any[] {
    const map = new Map<string, any>();
    for (const row of rows) {
      const p = typeof row?.platform === 'string' ? row.platform.toLowerCase() : row?.platform;
      if (!p) continue;
      const normalized = { ...row, platform: p };
      const existing = map.get(p);
      if (!existing) {
        map.set(p, normalized);
        continue;
      }
      map.set(p, this.preferSocialConnectionRow(existing, normalized, projectId));
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime(),
    );
  }

  /** Get social connections for a user, optionally filtered by project (bypasses RLS for reliable data). */
  async getConnections(userId: string, projectId?: string) {
    const supabase = this.supabase.getServiceClient();
    const pid = typeof projectId === 'string' && projectId.trim() ? projectId.trim() : undefined;

    const { data, error } = await supabase
      .from('social_connections')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true });

    if (error) {
      this.logger.warn('[getConnections] Error:', error.message);
      return [];
    }

    let rows = data ?? [];
    if (pid) {
      rows = rows.filter((r: any) => r.project_id === pid || r.project_id == null);
    }

    const deduped = this.dedupeSocialConnectionsByPlatform(rows, pid);

    return deduped.map((row: any) => ({
      ...row,
      platform: typeof row?.platform === 'string' ? row.platform.toLowerCase() : row?.platform,
      is_connected:
        row?.is_connected === true ||
        !!row?.access_token ||
        !!(row?.nango_connection_id && row?.nango_provider_config_key),
    }));
  }

  /**
   * Disconnect a platform: delete the row from social_connections for this user+platform.
   * For Google (Calendar), also clear users.google_refresh_token since that is where the token is stored.
   * social_channel_stats rows are removed by FK ON DELETE CASCADE.
   */
  async disconnect(userId: string, platform: string, projectId?: string): Promise<{ deleted: boolean }> {
    const p = platform.toLowerCase();
    const supabase = this.supabase.getServiceClient();

    if (p === 'google') {
      const { error: updateError } = await supabase
        .from('users')
        .update({ google_refresh_token: null })
        .eq('id', userId);

      if (updateError) {
        this.logger.warn(`[disconnect] Failed to clear google_refresh_token for user ${userId}:`, updateError.message);
        throw new HttpException(
          { error: 'disconnect_failed', message: updateError.message },
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
      this.logger.log(`[disconnect] Cleared Google Calendar connection for user ${userId}`);
      return { deleted: true };
    }

    let disconnectSelect = supabase
      .from('social_connections')
      .select('id, nango_connection_id, nango_provider_config_key')
      .eq('user_id', userId)
      .eq('platform', p);

    if (projectId && projectId.trim()) {
      disconnectSelect = disconnectSelect.eq('project_id', projectId.trim());
    } else {
      disconnectSelect = disconnectSelect.is('project_id', null);
    }

    let { data: rows, error: selectError } = await disconnectSelect;
    let rowsToDisconnect: Array<{
      id: string;
      nango_connection_id?: string | null;
      nango_provider_config_key?: string | null;
    }> = (rows ?? []) as Array<{
      id: string;
      nango_connection_id?: string | null;
      nango_provider_config_key?: string | null;
    }>;

    // DB may not have Nango columns until migration `20260404120000_add_nango_to_social_connections` is applied.
    if (
      selectError &&
      /nango_connection_id|nango_provider_config_key/i.test(selectError.message) &&
      /does not exist/i.test(selectError.message)
    ) {
      this.logger.warn(
        `[disconnect] Nango columns missing on social_connections; apply migration add_nango_to_social_connections. Disconnecting DB row only.`,
      );
      let fallback = supabase.from('social_connections').select('id').eq('user_id', userId).eq('platform', p);
      if (projectId && projectId.trim()) {
        fallback = fallback.eq('project_id', projectId.trim());
      } else {
        fallback = fallback.is('project_id', null);
      }
      const r2 = await fallback;
      selectError = r2.error;
      rowsToDisconnect = (r2.data ?? []) as typeof rowsToDisconnect;
    }

    if (selectError) {
      this.logger.warn(`[disconnect] Select failed for user ${userId} platform ${p}:`, selectError.message);
      throw new HttpException(
        { error: 'disconnect_failed', message: selectError.message },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    if (!rowsToDisconnect.length) {
      return { deleted: false };
    }

    for (const row of rowsToDisconnect) {
      const nc = row.nango_connection_id;
      const pk = row.nango_provider_config_key;
      if (nc && pk) {
        await this.nangoService.deleteConnection(nc, pk).catch((e) => {
          this.logger.warn(
            `[disconnect] Nango delete failed (continuing with DB delete): ${e instanceof Error ? e.message : String(e)}`,
          );
        });
      }
    }

    const ids = rowsToDisconnect.map((r) => r.id);
    const { error: deleteError } = await supabase.from('social_connections').delete().in('id', ids);

    if (deleteError) {
      this.logger.warn(`[disconnect] Delete failed for user ${userId} platform ${p}:`, deleteError.message);
      throw new HttpException(
        { error: 'disconnect_failed', message: deleteError.message },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    this.logger.log(`[disconnect] Removed connection for user ${userId} platform ${p}`);
    return { deleted: true };
  }

  /**
   * Meta deauthorize / data-deletion: remove all Instagram rows for a Facebook app-scoped user id.
   */
  async deleteInstagramConnectionsByMetaFacebookUserId(
    metaFacebookUserId: string,
  ): Promise<{ deleted: number }> {
    const supabase = this.supabase.getServiceClient();
    const { data, error } = await supabase
      .from('social_connections')
      .delete()
      .eq('platform', 'instagram')
      .eq('meta_facebook_user_id', metaFacebookUserId)
      .select('id');

    if (error) {
      this.logger.warn(
        `[deleteInstagramConnectionsByMetaFacebookUserId] ${error.message}`,
      );
      throw new HttpException(
        { error: 'delete_failed', message: error.message },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    const n = Array.isArray(data) ? data.length : 0;
    if (n > 0) {
      this.logger.log(
        `[Meta Instagram] Removed ${n} connection(s) for meta_facebook_user_id`,
      );
    }
    return { deleted: n };
  }
}
