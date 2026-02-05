import { Injectable, Logger, HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from '../supabase/supabase.service';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const YOUTUBE_CHANNELS_URL = 'https://www.googleapis.com/youtube/v3/channels';

@Injectable()
export class SocialStatsService {
  private readonly logger = new Logger(SocialStatsService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly supabase: SupabaseService,
  ) { }

  async refreshYouTubeStats(userId: string): Promise<void> {
    const supabase = this.supabase.getServiceClient();
    const { data: connection, error: connError } = await supabase
      .from('social_connections')
      .select('id, refresh_token')
      .eq('user_id', userId)
      .eq('platform', 'youtube')
      .maybeSingle();

    if (connError || !connection?.refresh_token) {
      this.logger.warn(`[refreshYouTubeStats] No YouTube connection for user ${userId}`);
      throw new HttpException(
        { error: 'no_connection', message: 'YouTube is not connected' },
        HttpStatus.BAD_REQUEST,
      );
    }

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
      refresh_token: connection.refresh_token,
      grant_type: 'refresh_token',
    });

    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      this.logger.warn(`[refreshYouTubeStats] Token refresh failed: ${tokenRes.status} ${errText}`);
      throw new HttpException(
        { error: 'token_refresh_failed', message: 'Failed to refresh YouTube token' },
        HttpStatus.UNAUTHORIZED,
      );
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    const accessToken = tokenData.access_token;
    if (!accessToken) {
      throw new HttpException(
        { error: 'no_access_token', message: 'Failed to get YouTube access token' },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const channelsUrl = new URL(YOUTUBE_CHANNELS_URL);
    channelsUrl.searchParams.set('part', 'statistics,snippet');
    channelsUrl.searchParams.set('mine', 'true');

    const channelsRes = await fetch(channelsUrl.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!channelsRes.ok) {
      const errText = await channelsRes.text();
      this.logger.warn(`[refreshYouTubeStats] YouTube API error: ${channelsRes.status} ${errText}`);
      throw new HttpException(
        { error: 'youtube_api_error', message: 'Failed to fetch YouTube channel data' },
        HttpStatus.BAD_GATEWAY,
      );
    }

    const channelsData = (await channelsRes.json()) as {
      items?: Array<{
        statistics?: { subscriberCount?: string; viewCount?: string; videoCount?: string };
        snippet?: { customUrl?: string; title?: string; thumbnails?: { default?: { url?: string } } };
      }>;
    };
    const items = channelsData.items;

    const now = new Date().toISOString();
    let subscribersCount = 0;
    let totalViews = 0;
    let totalVideos = 0;
    let snippet: { customUrl?: string; title?: string; thumbnails?: { default?: { url?: string } } } | undefined;

    if (items && items.length > 0) {
      const channel = items[0];
      const stats = channel.statistics;
      snippet = channel.snippet;
      subscribersCount = parseInt(stats?.subscriberCount ?? '0', 10) || 0;
      totalViews = parseInt(stats?.viewCount ?? '0', 10) || 0;
      totalVideos = parseInt(stats?.videoCount ?? '0', 10) || 0;
    } else {
      this.logger.warn('[refreshYouTubeStats] No YouTube channel found - inserting zero stats');
    }

    const row = {
      connection_id: connection.id,
      subscribers_count: subscribersCount,
      total_views: totalViews,
      total_watch_hours: 0,
      total_videos: totalVideos,
      estimated_revenue: 0,
      ad_revenue: 0,
      likes_count: 0,
      comments_count: 0,
      shares_count: 0,
      period_start: null,
      period_end: null,
      fetched_at: now,
    };

    const { error: insertError } = await supabase
      .from('social_channel_stats')
      .insert(row);

    if (insertError) {
      this.logger.warn('[refreshYouTubeStats] Insert error:', insertError.message);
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
        ...(snippet?.customUrl && { channel_url: `https://youtube.com/${snippet.customUrl}` }),
        ...(snippet?.title && { platform_display_name: snippet.title }),
        ...(snippet?.thumbnails?.default?.url && { platform_avatar_url: snippet.thumbnails.default.url }),
      })
      .eq('id', connection.id);

    this.logger.log(`[refreshYouTubeStats] Refreshed stats for connection ${connection.id}`);
  }

  /**
   * Disconnect a platform: delete the row from social_connections for this user+platform.
   * social_channel_stats rows are removed by FK ON DELETE CASCADE.
   */
  async disconnect(userId: string, platform: string): Promise<{ deleted: boolean }> {
    const p = platform.toLowerCase();
    const supabase = this.supabase.getServiceClient();
    const { data, error } = await supabase
      .from('social_connections')
      .delete()
      .eq('user_id', userId)
      .eq('platform', p)
      .select('id');

    if (error) {
      this.logger.warn(`[disconnect] Delete failed for user ${userId} platform ${p}:`, error.message);
      throw new HttpException(
        { error: 'disconnect_failed', message: error.message },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    const deleted = Array.isArray(data) && data.length > 0;
    if (deleted) this.logger.log(`[disconnect] Removed connection for user ${userId} platform ${p}`);
    return { deleted };
  }
}
