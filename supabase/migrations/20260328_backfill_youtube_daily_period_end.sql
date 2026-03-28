-- Optional repair: legacy YouTube Analytics daily rows may have period_start set but period_end NULL.
-- Channel snapshot / backfilled rows often have huge lifetime total_views; skip those.
--
-- Audit (run in SQL editor if needed):
-- SELECT count(*) FROM public.social_channel_stats s
-- JOIN public.social_connections c ON c.id = s.connection_id AND c.platform::text = 'youtube'
-- WHERE s.period_start IS NOT NULL AND s.period_end IS NULL;

-- Match backend fetchAndStoreDailyYouTubeAnalytics: end of UTC calendar day for that row.
UPDATE public.social_channel_stats s
SET period_end = s.period_start + interval '1 day' - interval '1 millisecond'
FROM public.social_connections c
WHERE c.id = s.connection_id
  AND c.platform::text = 'youtube'
  AND s.period_start IS NOT NULL
  AND s.period_end IS NULL
  AND coalesce(s.total_views, 0) < 500000;
