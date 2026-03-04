-- Optimize kanban_stages lookups by project, board, and order_index.
-- Speeds up queries like:
--   select ... from kanban_stages
--   where project_id = ? and board_id = ?
--   order by order_index asc;

CREATE INDEX IF NOT EXISTS idx_kanban_stages_project_board_order
  ON public.kanban_stages (project_id, board_id, order_index);

