-- Threaded replies on video card comments (one level: reply to top-level only).

ALTER TABLE public.video_comments
  ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.video_comments(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_video_comments_parent_id
  ON public.video_comments (parent_id)
  WHERE parent_id IS NOT NULL;

COMMENT ON COLUMN public.video_comments.parent_id IS 'If set, this row is a direct reply to another comment on the same video (top-level comments have NULL).';

NOTIFY pgrst, 'reload schema';
