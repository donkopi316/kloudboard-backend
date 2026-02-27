-- Add order_index to videos for per-column (per-status) ordering on the kanban board.
-- Order is applied within each status so reordering cards in a column can be persisted.

ALTER TABLE public.videos
  ADD COLUMN IF NOT EXISTS order_index integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.videos.order_index IS 'Display order within the same status (column) on the board.';
