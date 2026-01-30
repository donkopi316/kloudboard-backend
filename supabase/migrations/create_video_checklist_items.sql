-- ============================================================================
-- CREATE VIDEO_CHECKLIST_ITEMS TABLE
-- ============================================================================
-- Checklist items per video. Used by the Checklist tab in the video detail modal.

CREATE TABLE IF NOT EXISTS public.video_checklist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  title text NOT NULL,
  stage_name text NOT NULL DEFAULT 'default',
  is_header boolean NOT NULL DEFAULT false,
  order_index integer NOT NULL DEFAULT 0,
  is_completed boolean NOT NULL DEFAULT false,
  completed_at timestamptz,
  completed_by uuid,
  assigned_to uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Add columns if the table already existed without them (e.g. from an older migration)
ALTER TABLE public.video_checklist_items
  ADD COLUMN IF NOT EXISTS stage_name text NOT NULL DEFAULT 'default';
ALTER TABLE public.video_checklist_items
  ADD COLUMN IF NOT EXISTS is_header boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_video_checklist_items_video_id
  ON public.video_checklist_items (video_id);

CREATE INDEX IF NOT EXISTS idx_video_checklist_items_video_stage
  ON public.video_checklist_items (video_id, stage_name);

COMMENT ON TABLE public.video_checklist_items IS 'Checklist items for video cards in the kanban board.';
