-- ============================================================================
-- ENSURE FILE_REVIEWS HAS ALL REQUIRED COLUMNS
-- ============================================================================
-- Run this if file_reviews exists but add comment still fails (500).
-- Adds any missing columns.

ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS timestamp_seconds numeric(10,3);
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS position_x numeric(10,4);
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS position_y numeric(10,4);
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS marker_width numeric(10,4);
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS marker_height numeric(10,4);
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS annotations jsonb;
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS resolved boolean DEFAULT false;
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS resolved_by uuid;
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS resolved_at timestamptz;
