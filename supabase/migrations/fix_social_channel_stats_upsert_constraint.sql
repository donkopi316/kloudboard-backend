-- ============================================================================
-- FIX: Replace partial unique index with a proper unique constraint
-- ============================================================================
-- PostgREST's upsert (onConflict) doesn't work with partial unique indexes.
-- Replace with a full unique index. PostgreSQL treats NULLs as distinct,
-- so cumulative snapshots (period_start = NULL) remain unaffected.

DROP INDEX IF EXISTS idx_social_channel_stats_connection_period;

ALTER TABLE public.social_channel_stats
  ADD CONSTRAINT uq_social_channel_stats_connection_period
  UNIQUE (connection_id, period_start);
