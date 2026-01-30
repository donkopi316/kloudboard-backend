-- ============================================================================
-- PROJECT_LABELS: table + RLS
-- ============================================================================
-- Creates project_labels if missing, then enables RLS so project owners and
-- members can create, read, update, and delete labels.
-- ============================================================================

-- Create table if it doesn't exist (in case create_project_labels.sql wasn't run)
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

-- RLS
ALTER TABLE IF EXISTS public.project_labels ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Project members can select project_labels" ON public.project_labels;
CREATE POLICY "Project members can select project_labels"
  ON public.project_labels FOR SELECT
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_labels.project_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = project_labels.project_id AND pm.user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Project members can insert project_labels" ON public.project_labels;
CREATE POLICY "Project members can insert project_labels"
  ON public.project_labels FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_labels.project_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = project_labels.project_id AND pm.user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Project members can update project_labels" ON public.project_labels;
CREATE POLICY "Project members can update project_labels"
  ON public.project_labels FOR UPDATE
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_labels.project_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = project_labels.project_id AND pm.user_id = auth.uid())
    )
  )
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_labels.project_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = project_labels.project_id AND pm.user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Project members can delete project_labels" ON public.project_labels;
CREATE POLICY "Project members can delete project_labels"
  ON public.project_labels FOR DELETE
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_labels.project_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = project_labels.project_id AND pm.user_id = auth.uid())
    )
  );
