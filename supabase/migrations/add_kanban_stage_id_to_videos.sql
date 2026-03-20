-- Cards reference a column by stable id so duplicate column titles do not merge in the UI.
ALTER TABLE public.videos
  ADD COLUMN IF NOT EXISTS kanban_stage_id uuid REFERENCES public.kanban_stages (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_videos_kanban_stage_id
  ON public.videos (kanban_stage_id);

COMMENT ON COLUMN public.videos.kanban_stage_id IS 'Kanban column (stage) this card belongs to; preferred over status when set.';

-- Backfill when the stage name is unique for this project + board scope (skip ambiguous duplicates).
UPDATE public.videos v
SET kanban_stage_id = ks.id
FROM public.kanban_stages ks
WHERE v.kanban_stage_id IS NULL
  AND v.project_id = ks.project_id
  AND v.status = ks.name
  AND (
    v.board_id IS NULL
    AND ks.board_id IS NULL
    OR v.board_id IS NOT NULL
    AND ks.board_id IS NOT NULL
    AND v.board_id = ks.board_id
  )
  AND (
    SELECT COUNT(*)
    FROM public.kanban_stages ks2
    WHERE ks2.project_id = v.project_id
      AND v.status = ks2.name
      AND (
        v.board_id IS NULL
        AND ks2.board_id IS NULL
        OR v.board_id IS NOT NULL
        AND ks2.board_id IS NOT NULL
        AND v.board_id = ks2.board_id
      )
  ) = 1;
