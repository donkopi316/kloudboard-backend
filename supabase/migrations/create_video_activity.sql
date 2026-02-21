-- ============================================================================
-- CREATE VIDEO_ACTIVITY TABLE
-- ============================================================================
-- Stores activity log for video cards (moves, attachments, members, labels, etc.).
-- Used by the Activity tab in the video detail modal (Trello-style activity feed).

CREATE TABLE IF NOT EXISTS public.video_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  action_type text NOT NULL,
  entity_type text NOT NULL DEFAULT 'video',
  entity_id uuid,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_video_activity_video_id
  ON public.video_activity (video_id);

CREATE INDEX IF NOT EXISTS idx_video_activity_created_at
  ON public.video_activity (video_id, created_at DESC);

COMMENT ON TABLE public.video_activity IS 'Activity log for video cards (moves, attachments, members, labels, checklist, etc.).';
