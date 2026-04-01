-- Fix: the 20260324 backfill migration incorrectly set period_start on YouTube
-- cumulative snapshot rows (which store lifetime totals like total subscribers
-- and total views). This made them appear as daily chart data points, causing
-- a single day to show "all time" stats while other days showed correct deltas.
--
-- Strategy: For each YouTube connection, compare each daily row's total_views
-- against the median daily total_views for that connection. Genuine daily
-- analytics rows from YouTube have views in the hundreds/thousands, while
-- contaminated snapshot rows have the channel's lifetime total (often 10x-100x
-- larger). We NULL out period_start on these outlier rows so they are excluded
-- from the chart (the frontend already filters out rows with NULL period_start).
--
-- We also NULL out period_end to keep the row consistent as a snapshot.

WITH youtube_connections AS (
  SELECT id FROM public.social_connections WHERE platform::text = 'youtube'
),
-- For each YouTube connection, find the median daily total_views to establish a baseline
connection_medians AS (
  SELECT
    s.connection_id,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY s.total_views) AS median_views
  FROM public.social_channel_stats s
  JOIN youtube_connections yc ON yc.id = s.connection_id
  WHERE s.period_start IS NOT NULL
  GROUP BY s.connection_id
  HAVING count(*) >= 3
),
-- Identify rows where total_views is at least 50x the median (clearly cumulative, not daily)
contaminated_rows AS (
  SELECT s.id
  FROM public.social_channel_stats s
  JOIN connection_medians cm ON cm.connection_id = s.connection_id
  WHERE s.period_start IS NOT NULL
    AND cm.median_views > 0
    AND s.total_views >= cm.median_views * 50
)
UPDATE public.social_channel_stats s
SET period_start = NULL, period_end = NULL
FROM contaminated_rows cr
WHERE s.id = cr.id;
