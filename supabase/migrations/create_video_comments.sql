-- ============================================================================
-- CREATE VIDEO_COMMENTS TABLE
-- ============================================================================
-- Stores comments on video cards. Used by the Comments and activity tab.

CREATE TABLE IF NOT EXISTS public.video_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL,
  user_id uuid NOT NULL,
  content text NOT NULL,
  is_edited boolean NOT NULL DEFAULT false,
  edited_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_video_comments_video_id
  ON public.video_comments (video_id);

COMMENT ON TABLE public.video_comments IS 'Comments on video cards in the kanban board.';
