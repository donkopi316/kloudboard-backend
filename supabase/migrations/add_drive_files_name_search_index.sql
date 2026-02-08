-- Speed up drive file search (ILIKE on name) with trigram index
-- Enables fast partial matching: WHERE project_id = ? AND name ILIKE '%query%'

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_drive_files_name_trgm
  ON public.drive_files USING gin (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_drive_files_project_id
  ON public.drive_files (project_id)
  WHERE trashed = false;
