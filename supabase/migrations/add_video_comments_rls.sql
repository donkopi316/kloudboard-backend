-- ============================================================================
-- RLS for videos and video_comments
-- ============================================================================
-- Allows project members to read videos and read/write video_comments so the
-- Comments tab works with the user Supabase client (no service role key).
-- ============================================================================

-- videos: allow project members to SELECT (so we can verify video belongs to project)
ALTER TABLE IF EXISTS public.videos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Project members can select videos" ON public.videos;
CREATE POLICY "Project members can select videos"
  ON public.videos FOR SELECT
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.projects p WHERE p.id = videos.project_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = videos.project_id AND pm.user_id = auth.uid())
    )
  );

-- video_comments: allow project members to read/write comments for videos in their projects
ALTER TABLE IF EXISTS public.video_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Project members can select video_comments" ON public.video_comments;
CREATE POLICY "Project members can select video_comments"
  ON public.video_comments FOR SELECT
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.videos v
      WHERE v.id = video_comments.video_id
      AND (
        EXISTS (SELECT 1 FROM public.projects p WHERE p.id = v.project_id AND p.user_id = auth.uid())
        OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = v.project_id AND pm.user_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "Project members can insert video_comments" ON public.video_comments;
CREATE POLICY "Project members can insert video_comments"
  ON public.video_comments FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.videos v
      WHERE v.id = video_comments.video_id
      AND (
        EXISTS (SELECT 1 FROM public.projects p WHERE p.id = v.project_id AND p.user_id = auth.uid())
        OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = v.project_id AND pm.user_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "Project members can update video_comments" ON public.video_comments;
CREATE POLICY "Project members can update video_comments"
  ON public.video_comments FOR UPDATE
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.videos v
      WHERE v.id = video_comments.video_id
      AND (
        EXISTS (SELECT 1 FROM public.projects p WHERE p.id = v.project_id AND p.user_id = auth.uid())
        OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = v.project_id AND pm.user_id = auth.uid())
      )
    )
  )
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.videos v
      WHERE v.id = video_comments.video_id
      AND (
        EXISTS (SELECT 1 FROM public.projects p WHERE p.id = v.project_id AND p.user_id = auth.uid())
        OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = v.project_id AND pm.user_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "Project members can delete video_comments" ON public.video_comments;
CREATE POLICY "Project members can delete video_comments"
  ON public.video_comments FOR DELETE
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.videos v
      WHERE v.id = video_comments.video_id
      AND (
        EXISTS (SELECT 1 FROM public.projects p WHERE p.id = v.project_id AND p.user_id = auth.uid())
        OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = v.project_id AND pm.user_id = auth.uid())
      )
    )
  );
