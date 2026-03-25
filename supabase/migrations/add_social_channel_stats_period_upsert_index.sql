-- Partial unique index to enable upsert for YouTube monthly rows.
-- Snapshot rows (period_start IS NULL) from Twitter/TikTok are unaffected.
CREATE UNIQUE INDEX IF NOT EXISTS idx_social_channel_stats_connection_period
  ON public.social_channel_stats (connection_id, period_start)
  WHERE period_start IS NOT NULL;
