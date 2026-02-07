-- Create drive_folder_permissions table for folder-level access control
-- user_id NULL = all project members; otherwise specific user
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'drive_folder_permissions') THEN
    CREATE TABLE public.drive_folder_permissions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      folder_id UUID NOT NULL,
      project_id UUID NOT NULL,
      user_id UUID,
      permission_level TEXT NOT NULL DEFAULT 'view' CHECK (permission_level IN ('view', 'edit', 'upload', 'delete', 'manage')),
      inherit_to_children BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'drive_folder_permissions' AND column_name = 'project_id') THEN
    ALTER TABLE public.drive_folder_permissions ADD COLUMN project_id UUID;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_drive_folder_permissions_folder
  ON public.drive_folder_permissions(folder_id);
CREATE INDEX IF NOT EXISTS idx_drive_folder_permissions_project
  ON public.drive_folder_permissions(project_id);
