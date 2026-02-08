-- Allow 'doc' type in drive_files (for rich text documents).
-- The existing drive_files_type_check likely allows only 'file' and 'folder'.
-- Drop and recreate to include 'doc'.

ALTER TABLE public.drive_files
  DROP CONSTRAINT IF EXISTS drive_files_type_check;

ALTER TABLE public.drive_files
  ADD CONSTRAINT drive_files_type_check
  CHECK (type IN ('file', 'folder', 'doc'));
