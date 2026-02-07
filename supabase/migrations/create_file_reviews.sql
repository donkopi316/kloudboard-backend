-- ============================================================================
-- CREATE FILE_REVIEWS TABLE
-- ============================================================================
-- Stores review comments on drive files (images, PDFs, etc.). Supports
-- annotations, markers, and threaded replies.

CREATE TABLE IF NOT EXISTS public.file_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id uuid NOT NULL,
  user_id uuid NOT NULL,
  content text NOT NULL,
  parent_id uuid REFERENCES public.file_reviews(id) ON DELETE CASCADE,
  timestamp_seconds numeric(10,3),
  position_x numeric(10,4),
  position_y numeric(10,4),
  marker_width numeric(10,4),
  marker_height numeric(10,4),
  annotations jsonb,
  resolved boolean NOT NULL DEFAULT false,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_file_reviews_file_id
  ON public.file_reviews (file_id);

CREATE INDEX IF NOT EXISTS idx_file_reviews_user_id
  ON public.file_reviews (user_id);

CREATE INDEX IF NOT EXISTS idx_file_reviews_parent_id
  ON public.file_reviews (parent_id);

COMMENT ON TABLE public.file_reviews IS 'Review comments and annotations on drive files.';
