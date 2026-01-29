-- Add is_required column to template_stage_checklists if missing.
-- Fixes: "Could not find the 'is_required' column of 'template_stage_checklists' in the schema cache"

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'template_stage_checklists'
      AND column_name = 'is_required'
  ) THEN
    ALTER TABLE public.template_stage_checklists
    ADD COLUMN is_required boolean NOT NULL DEFAULT false;
  END IF;
END $$;
