-- ============================================================================
-- CREATE BOARDS TABLE
-- ============================================================================
-- Boards belong to projects. Each board can have its own columns (stages).
-- Used by the board selector and create board modal.

CREATE TABLE IF NOT EXISTS public.boards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  order_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_boards_project_id
  ON public.boards (project_id);

CREATE INDEX IF NOT EXISTS idx_boards_order
  ON public.boards (project_id, order_index);

COMMENT ON TABLE public.boards IS 'Kanban boards within a project. Each project can have multiple boards.';
