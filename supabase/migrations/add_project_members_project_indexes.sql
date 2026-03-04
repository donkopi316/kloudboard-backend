-- Optimize project_members lookups for team endpoints.
-- Speeds up queries like:
--   select * from project_members
--   where project_id = ?
--   order by created_at asc;
-- and membership checks:
--   select id from project_members
--   where project_id = ? and user_id = ?;

CREATE INDEX IF NOT EXISTS idx_project_members_project
  ON public.project_members (project_id);

CREATE INDEX IF NOT EXISTS idx_project_members_project_user
  ON public.project_members (project_id, user_id);

