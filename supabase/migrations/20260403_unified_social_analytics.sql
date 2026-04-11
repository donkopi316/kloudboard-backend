-- Unified social analytics: extensible JSON metrics + TikTok per-video storage.
-- Backend writes via service role; users read via RLS through social_connections ownership.

-- Extra platform-specific metrics (IG reach 28d, TikTok top video ids, aggregator source, etc.)
ALTER TABLE public.social_channel_stats
  ADD COLUMN IF NOT EXISTS platform_metrics jsonb DEFAULT NULL;

COMMENT ON COLUMN public.social_channel_stats.platform_metrics IS
  'Optional JSON: native metric names, periods (e.g. impressions_28d), source tags. Daily rows: extra fields; snapshot rows (period_start null): summary.';

CREATE INDEX IF NOT EXISTS idx_social_channel_stats_platform_metrics
  ON public.social_channel_stats USING gin (platform_metrics)
  WHERE platform_metrics IS NOT NULL;

-- Per-video stats from TikTok Display API video.list (and future platforms).
CREATE TABLE IF NOT EXISTS public.social_tiktok_videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES public.social_connections(id) ON DELETE CASCADE,
  video_id text NOT NULL,
  title text,
  cover_url text,
  share_url text,
  video_created_at timestamptz,
  duration_sec integer,
  view_count bigint NOT NULL DEFAULT 0,
  like_count bigint NOT NULL DEFAULT 0,
  comment_count bigint NOT NULL DEFAULT 0,
  share_count bigint NOT NULL DEFAULT 0,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz DEFAULT now(),
  CONSTRAINT uq_social_tiktok_videos_connection_video UNIQUE (connection_id, video_id)
);

CREATE INDEX IF NOT EXISTS idx_social_tiktok_videos_connection
  ON public.social_tiktok_videos (connection_id, fetched_at DESC);

COMMENT ON TABLE public.social_tiktok_videos IS
  'Latest sync of TikTok videos from Display API; replaces prior rows for same connection_id+video_id on upsert.';

ALTER TABLE public.social_tiktok_videos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own social_tiktok_videos" ON public.social_tiktok_videos;
CREATE POLICY "Users can read own social_tiktok_videos"
  ON public.social_tiktok_videos FOR SELECT
  USING (
    connection_id IN (
      SELECT id FROM public.social_connections WHERE user_id = auth.uid()
    )
  );
