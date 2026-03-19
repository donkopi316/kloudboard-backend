-- Optimize board summary queries over videos and board_members.
-- Safe to run multiple times in Supabase (IF NOT EXISTS guards).

CREATE INDEX IF NOT EXISTS idx_videos_project_board_status_dates
  ON public.videos (project_id, board_id, status, created_at, completed_at);

CREATE INDEX IF NOT EXISTS idx_kanban_stages_project_board
  ON public.kanban_stages (project_id, board_id, order_index);

CREATE INDEX IF NOT EXISTS idx_board_members_board_id_user_id
  ON public.board_members (board_id, user_id);

-- Per-board kanban load: batch lookups by video_id
CREATE INDEX IF NOT EXISTS idx_video_assignees_video_id
  ON public.video_assignees (video_id);
