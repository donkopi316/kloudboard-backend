-- Add starred column to drive_files table for quick-access favorites
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'drive_files'
        AND column_name = 'starred'
    ) THEN
        ALTER TABLE public.drive_files ADD COLUMN starred BOOLEAN DEFAULT FALSE;
        RAISE NOTICE 'Added starred column to drive_files table';
    ELSE
        RAISE NOTICE 'starred column already exists on drive_files';
    END IF;

    -- Create index only if drive_files has project_id column (avoids ERROR: column "project_id" does not exist)
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'drive_files'
        AND column_name = 'project_id'
    ) THEN
        CREATE INDEX IF NOT EXISTS idx_drive_files_starred
        ON public.drive_files(project_id, starred)
        WHERE starred = TRUE;
    END IF;
END $$;
