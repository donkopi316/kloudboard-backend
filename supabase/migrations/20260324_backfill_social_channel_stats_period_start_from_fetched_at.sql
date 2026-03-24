-- Backfill missing social analytics bucket date.
-- We normalize to UTC day-start so cross-platform chart bucketing is stable.
--
-- Some historical rows can have multiple snapshots in the same UTC day for one
-- connection. Because the table has a unique day-level constraint per
-- (connection_id, period_start), we only backfill ONE row per connection/day
-- (the newest snapshot), and skip the rest to avoid constraint violations.

WITH null_period_rows AS (
  SELECT
    id,
    connection_id,
    fetched_at,
    (date_trunc('day', fetched_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS utc_day_start,
    ROW_NUMBER() OVER (
      PARTITION BY connection_id, (fetched_at AT TIME ZONE 'UTC')::date
      ORDER BY fetched_at DESC, id DESC
    ) AS rn
  FROM public.social_channel_stats
  WHERE period_start IS NULL
    AND fetched_at IS NOT NULL
)
UPDATE public.social_channel_stats s
SET period_start = n.utc_day_start
FROM null_period_rows n
WHERE s.id = n.id
  AND n.rn = 1
  AND NOT EXISTS (
    SELECT 1
    FROM public.social_channel_stats e
    WHERE e.connection_id = n.connection_id
      AND e.period_start = n.utc_day_start
      AND e.id <> n.id
  );
