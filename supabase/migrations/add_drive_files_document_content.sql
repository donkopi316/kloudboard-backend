-- Add document_content column for rich text documents (TipTap/ProseMirror JSON)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'drive_files'
        AND column_name = 'document_content'
    ) THEN
        ALTER TABLE public.drive_files ADD COLUMN document_content jsonb;
        RAISE NOTICE 'Added document_content column to drive_files table';
    ELSE
        RAISE NOTICE 'document_content column already exists on drive_files';
    END IF;
END $$;
