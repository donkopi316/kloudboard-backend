-- ============================================================================
-- CREATE PROJECT_LABELS TABLE
-- ============================================================================
-- Labels for projects. Used by the Labels tab in the video detail modal.

CREATE TABLE IF NOT EXISTS public.project_labels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  color text NOT NULL DEFAULT '#6b7280',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_labels_project_id
  ON public.project_labels (project_id);

COMMENT ON TABLE public.project_labels IS 'Labels that can be assigned to videos within a project.';
