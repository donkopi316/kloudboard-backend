-- ============================================================================
-- CREATE BOARD TEMPLATES TABLE
-- ============================================================================
-- Stores published board templates for sharing via affiliate links.
-- A snapshot of the board's columns, labels, and optionally cards is stored as JSONB.

CREATE TABLE IF NOT EXISTS public.board_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id uuid REFERENCES public.boards(id) ON DELETE SET NULL,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text UNIQUE NOT NULL,
  description text,
  visibility text NOT NULL DEFAULT 'private',
  include_cards boolean NOT NULL DEFAULT false,
  include_labels boolean NOT NULL DEFAULT true,
  affiliate_code text,
  snapshot jsonb NOT NULL DEFAULT '{}',
  use_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_board_templates_project_id
  ON public.board_templates (project_id);

CREATE INDEX IF NOT EXISTS idx_board_templates_created_by
  ON public.board_templates (created_by);

CREATE INDEX IF NOT EXISTS idx_board_templates_slug
  ON public.board_templates (slug);

ALTER TABLE public.board_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own templates"
  ON public.board_templates FOR SELECT
  USING (auth.uid() = created_by);

CREATE POLICY "Users can insert own templates"
  ON public.board_templates FOR INSERT
  WITH CHECK (auth.uid() = created_by);

CREATE POLICY "Users can update own templates"
  ON public.board_templates FOR UPDATE
  USING (auth.uid() = created_by);

CREATE POLICY "Users can delete own templates"
  ON public.board_templates FOR DELETE
  USING (auth.uid() = created_by);

CREATE POLICY "Anyone can view shared templates"
  ON public.board_templates FOR SELECT
  USING (visibility = 'shared');
