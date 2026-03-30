-- ============================================================================
-- CHANNEL CATEGORIES (Slack-style grouping per project)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.channel_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  position int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_channel_categories_project_position
  ON public.channel_categories (project_id, position);

COMMENT ON TABLE public.channel_categories IS 'Project-wide channel sidebar categories.';

ALTER TABLE public.chat_channels
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES public.channel_categories(id) ON DELETE SET NULL;

ALTER TABLE public.chat_channels
  ADD COLUMN IF NOT EXISTS sidebar_position int NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_chat_channels_project_category_sidebar
  ON public.chat_channels (project_id, category_id, sidebar_position);

-- Preserve existing visual order: per project, by created_at
WITH numbered AS (
  SELECT
    id,
    (ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY created_at ASC) - 1)::int AS pos
  FROM public.chat_channels
)
UPDATE public.chat_channels c
SET sidebar_position = n.pos
FROM numbered n
WHERE c.id = n.id;

ALTER TABLE public.channel_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Project access can select channel_categories" ON public.channel_categories;
CREATE POLICY "Project access can select channel_categories"
  ON public.channel_categories FOR SELECT
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = channel_categories.project_id
          AND p.user_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.project_members pm
        WHERE pm.project_id = channel_categories.project_id
          AND pm.user_id = auth.uid()
      )
    )
  );

-- Realtime: sidebar refresh when categories change
ALTER TABLE public.channel_categories REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND tablename = 'channel_categories'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.channel_categories;
    RAISE NOTICE 'Added channel_categories to supabase_realtime publication';
  ELSE
    RAISE NOTICE 'channel_categories already in supabase_realtime publication';
  END IF;
END $$;
