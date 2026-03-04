-- Optimize videos listing for kanban/board views.
-- Speeds up queries like:
--   select ... from videos
--   where project_id = ?
--   order by status, order_index asc, created_at desc;

CREATE INDEX IF NOT EXISTS idx_videos_project_status_order_created
  ON public.videos (project_id, status, order_index, created_at DESC);

