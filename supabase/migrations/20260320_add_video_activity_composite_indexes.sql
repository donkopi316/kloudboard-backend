-- ============================================================================
-- Add composite index for fast video activity feed queries
-- ============================================================================
-- UI fetches activity like:
--   SELECT ... FROM video_activity
--   WHERE video_id = ?
--   ORDER BY created_at DESC
--   LIMIT 50
--
-- Without this, Postgres may scan many rows per video.

CREATE INDEX IF NOT EXISTS idx_video_activity_video_id_created_at_desc
  ON public.video_activity (video_id, created_at DESC);

