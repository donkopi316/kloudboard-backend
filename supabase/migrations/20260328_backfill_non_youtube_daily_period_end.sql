-- Backfill period_end for daily-style rows on non-YouTube connections (X, TikTok, Instagram, etc.).
-- Matches backend: end of UTC calendar day for the row's period_start.
-- YouTube is handled separately (20260328_backfill_youtube_daily_period_end.sql) with a total_views guard.

UPDATE public.social_channel_stats s
SET period_end = s.period_start + interval '1 day' - interval '1 millisecond'
FROM public.social_connections c
WHERE c.id = s.connection_id
  AND c.platform::text <> 'youtube'
  AND s.period_start IS NOT NULL
  AND s.period_end IS NULL;
