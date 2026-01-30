-- ============================================================================
-- VIDEO_LABELS: join table for labels assigned to videos
-- ============================================================================
-- Used by the Labels tab in the video detail modal (assign/remove label).
-- Drop first so we always get the correct schema (fixes "column video_id does not exist"
-- when an older or differently shaped video_labels table already existed).

DROP TABLE IF EXISTS public.video_labels CASCADE;

CREATE TABLE public.video_labels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  label_id uuid NOT NULL REFERENCES public.project_labels(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(video_id, label_id)
);

CREATE INDEX IF NOT EXISTS idx_video_labels_video_id ON public.video_labels (video_id);
CREATE INDEX IF NOT EXISTS idx_video_labels_label_id ON public.video_labels (label_id);

COMMENT ON TABLE public.video_labels IS 'Labels assigned to videos (many-to-many).';

-- RLS: project members can manage video labels for videos in their project
ALTER TABLE IF EXISTS public.video_labels ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Project members can select video_labels" ON public.video_labels;
CREATE POLICY "Project members can select video_labels"
  ON public.video_labels FOR SELECT TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.videos v JOIN public.projects p ON p.id = v.project_id WHERE v.id = video_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.videos v JOIN public.project_members pm ON pm.project_id = v.project_id WHERE v.id = video_id AND pm.user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Project members can insert video_labels" ON public.video_labels;
CREATE POLICY "Project members can insert video_labels"
  ON public.video_labels FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.videos v JOIN public.projects p ON p.id = v.project_id WHERE v.id = video_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.videos v JOIN public.project_members pm ON pm.project_id = v.project_id WHERE v.id = video_id AND pm.user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Project members can delete video_labels" ON public.video_labels;
CREATE POLICY "Project members can delete video_labels"
  ON public.video_labels FOR DELETE TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (SELECT 1 FROM public.videos v JOIN public.projects p ON p.id = v.project_id WHERE v.id = video_id AND p.user_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.videos v JOIN public.project_members pm ON pm.project_id = v.project_id WHERE v.id = video_id AND pm.user_id = auth.uid())
    )
  );
