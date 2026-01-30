-- ============================================================================
-- CREATE VIDEO_ATTACHMENTS TABLE
-- ============================================================================
-- Stores file attachments on video cards (e.g. images, PDFs). Files are stored
-- in B2; this table holds metadata and storage key.

CREATE TABLE IF NOT EXISTS public.video_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  uploaded_by uuid NOT NULL,
  name text NOT NULL,
  storage_bucket text NOT NULL,
  storage_key text NOT NULL,
  file_type text,
  file_size bigint,
  is_cover boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_video_attachments_video_id
  ON public.video_attachments (video_id);

COMMENT ON TABLE public.video_attachments IS 'File attachments on video cards; files stored in B2.';
