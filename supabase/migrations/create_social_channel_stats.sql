-- Create social_channel_stats table for storing synced stats from social platforms.
-- Backend inserts via service role; users read their own via RLS.
-- Rows are tied to social_connections; ON DELETE CASCADE removes stats when connection is deleted.

CREATE TABLE IF NOT EXISTS public.social_channel_stats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES public.social_connections(id) ON DELETE CASCADE,
  subscribers_count integer NOT NULL DEFAULT 0,
  total_views integer NOT NULL DEFAULT 0,
  total_watch_hours numeric(12, 2) NOT NULL DEFAULT 0,
  total_videos integer NOT NULL DEFAULT 0,
  estimated_revenue numeric(12, 2) NOT NULL DEFAULT 0,
  ad_revenue numeric(12, 2) NOT NULL DEFAULT 0,
  likes_count integer NOT NULL DEFAULT 0,
  comments_count integer NOT NULL DEFAULT 0,
  shares_count integer NOT NULL DEFAULT 0,
  period_start timestamptz,
  period_end timestamptz,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_social_channel_stats_connection_id ON public.social_channel_stats(connection_id);
CREATE INDEX IF NOT EXISTS idx_social_channel_stats_fetched_at ON public.social_channel_stats(fetched_at DESC);

COMMENT ON TABLE public.social_channel_stats IS 'Synced stats from YouTube, X, etc. Backend inserts; users read own via RLS.';

-- RLS: users can only read stats for their own connections.
ALTER TABLE public.social_channel_stats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own social_channel_stats" ON public.social_channel_stats;
CREATE POLICY "Users can read own social_channel_stats"
  ON public.social_channel_stats FOR SELECT
  USING (
    connection_id IN (
      SELECT id FROM public.social_connections WHERE user_id = auth.uid()
    )
  );
