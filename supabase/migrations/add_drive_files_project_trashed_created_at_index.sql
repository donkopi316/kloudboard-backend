-- Optimize drive_files listing by project, trashed flag, and created_at.
-- Speeds up queries like:
--   select ... from drive_files
--   where project_id = ? and trashed = false
--   order by created_at desc
--   limit N;

CREATE INDEX IF NOT EXISTS idx_drive_files_project_trashed_created_at
  ON public.drive_files (project_id, trashed, created_at DESC);

