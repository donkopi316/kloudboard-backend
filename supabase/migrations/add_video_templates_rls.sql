-- ============================================================================
-- RLS for video_templates and template_stage_checklists
-- ============================================================================
-- Allows project owners and project members to create, read, update, and delete
-- templates and their checklist items. Fixes "new row violates row-level security
-- policy for table video_templates" when using the user Supabase client.
-- ============================================================================

-- Helper: user can access a project (owner or in project_members)
-- Used in policy expressions via subqueries.

-- video_templates: enable RLS and add policies
ALTER TABLE IF EXISTS public.video_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Project members can select video_templates" ON public.video_templates;
CREATE POLICY "Project members can select video_templates"
  ON public.video_templates FOR SELECT
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.projects p WHERE p.id = video_templates.project_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = video_templates.project_id AND pm.user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Project members can insert video_templates" ON public.video_templates;
CREATE POLICY "Project members can insert video_templates"
  ON public.video_templates FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.projects p WHERE p.id = video_templates.project_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = video_templates.project_id AND pm.user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Project members can update video_templates" ON public.video_templates;
CREATE POLICY "Project members can update video_templates"
  ON public.video_templates FOR UPDATE
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.projects p WHERE p.id = video_templates.project_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = video_templates.project_id AND pm.user_id = auth.uid())
    )
  )
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.projects p WHERE p.id = video_templates.project_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = video_templates.project_id AND pm.user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Project members can delete video_templates" ON public.video_templates;
CREATE POLICY "Project members can delete video_templates"
  ON public.video_templates FOR DELETE
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.projects p WHERE p.id = video_templates.project_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = video_templates.project_id AND pm.user_id = auth.uid())
    )
  );

-- template_stage_checklists: enable RLS and add policies (access via template's project)
ALTER TABLE IF EXISTS public.template_stage_checklists ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Project members can select template_stage_checklists" ON public.template_stage_checklists;
CREATE POLICY "Project members can select template_stage_checklists"
  ON public.template_stage_checklists FOR SELECT
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.video_templates vt
      WHERE vt.id = template_stage_checklists.template_id
      AND (
        EXISTS (SELECT 1 FROM public.projects p WHERE p.id = vt.project_id AND p.user_id = auth.uid())
        OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = vt.project_id AND pm.user_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "Project members can insert template_stage_checklists" ON public.template_stage_checklists;
CREATE POLICY "Project members can insert template_stage_checklists"
  ON public.template_stage_checklists FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.video_templates vt
      WHERE vt.id = template_stage_checklists.template_id
      AND (
        EXISTS (SELECT 1 FROM public.projects p WHERE p.id = vt.project_id AND p.user_id = auth.uid())
        OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = vt.project_id AND pm.user_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "Project members can update template_stage_checklists" ON public.template_stage_checklists;
CREATE POLICY "Project members can update template_stage_checklists"
  ON public.template_stage_checklists FOR UPDATE
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.video_templates vt
      WHERE vt.id = template_stage_checklists.template_id
      AND (
        EXISTS (SELECT 1 FROM public.projects p WHERE p.id = vt.project_id AND p.user_id = auth.uid())
        OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = vt.project_id AND pm.user_id = auth.uid())
      )
    )
  )
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.video_templates vt
      WHERE vt.id = template_stage_checklists.template_id
      AND (
        EXISTS (SELECT 1 FROM public.projects p WHERE p.id = vt.project_id AND p.user_id = auth.uid())
        OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = vt.project_id AND pm.user_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "Project members can delete template_stage_checklists" ON public.template_stage_checklists;
CREATE POLICY "Project members can delete template_stage_checklists"
  ON public.template_stage_checklists FOR DELETE
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.video_templates vt
      WHERE vt.id = template_stage_checklists.template_id
      AND (
        EXISTS (SELECT 1 FROM public.projects p WHERE p.id = vt.project_id AND p.user_id = auth.uid())
        OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = vt.project_id AND pm.user_id = auth.uid())
      )
    )
  );
