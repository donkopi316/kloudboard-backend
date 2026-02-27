-- Add board_id to kanban_stages and videos so each board has its own columns and cards.
-- Run this in Supabase SQL Editor (or via supabase db push) so "Create first column" creates a clean column with no cards from other boards.

-- kanban_stages: allow stages to belong to a specific board
ALTER TABLE public.kanban_stages
  ADD COLUMN IF NOT EXISTS board_id uuid REFERENCES public.boards(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_kanban_stages_board_id
  ON public.kanban_stages (board_id);

CREATE INDEX IF NOT EXISTS idx_kanban_stages_project_board
  ON public.kanban_stages (project_id, board_id);

-- videos (cards): allow cards to belong to a specific board
ALTER TABLE public.videos
  ADD COLUMN IF NOT EXISTS board_id uuid REFERENCES public.boards(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_videos_board_id
  ON public.videos (board_id);

CREATE INDEX IF NOT EXISTS idx_videos_project_board
  ON public.videos (project_id, board_id);

COMMENT ON COLUMN public.kanban_stages.board_id IS 'When set, this stage belongs to a specific board. Null = legacy/unscoped.';
COMMENT ON COLUMN public.videos.board_id IS 'When set, this card belongs to a specific board. Null = legacy/unscoped.';
