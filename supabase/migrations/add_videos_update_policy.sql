-- Allow project members to UPDATE videos (e.g. description, status) so PATCH persists
-- when using the authenticated Supabase client (no service role required).

DROP POLICY IF EXISTS "Project members can update videos" ON public.videos;
CREATE POLICY "Project members can update videos"
  ON public.videos FOR UPDATE
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.projects p WHERE p.id = videos.project_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = videos.project_id AND pm.user_id = auth.uid())
    )
  )
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.projects p WHERE p.id = videos.project_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = videos.project_id AND pm.user_id = auth.uid())
    )
  );
