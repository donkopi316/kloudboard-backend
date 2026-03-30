-- Review comments / annotations on board card attachments (video_attachments),
-- parallel to file_reviews on drive_files.

CREATE TABLE IF NOT EXISTS public.video_attachment_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  video_attachment_id uuid NOT NULL REFERENCES public.video_attachments(id) ON DELETE CASCADE,
  user_id uuid,
  guest_name text,
  guest_email text,
  content text NOT NULL,
  parent_id uuid REFERENCES public.video_attachment_reviews(id) ON DELETE CASCADE,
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

CREATE INDEX IF NOT EXISTS idx_video_attachment_reviews_attachment
  ON public.video_attachment_reviews (video_attachment_id);

CREATE INDEX IF NOT EXISTS idx_video_attachment_reviews_video
  ON public.video_attachment_reviews (video_id);

CREATE INDEX IF NOT EXISTS idx_video_attachment_reviews_parent
  ON public.video_attachment_reviews (parent_id);

COMMENT ON TABLE public.video_attachment_reviews IS 'Review comments and annotations on video card file attachments.';

-- PostgREST / API access (matches typical Supabase table grants)
GRANT ALL ON TABLE public.video_attachment_reviews TO postgres;
GRANT ALL ON TABLE public.video_attachment_reviews TO service_role;

-- Refresh PostgREST schema cache so the table is visible immediately (hosted Supabase)
NOTIFY pgrst, 'reload schema';
