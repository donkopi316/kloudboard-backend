-- Add storage_bucket and storage_key to video_attachments if the table was created
-- with an older schema. Fixes PGRST204 "Could not find the 'storage_bucket' column
-- of 'video_attachments' in the schema cache".

ALTER TABLE public.video_attachments
  ADD COLUMN IF NOT EXISTS storage_bucket text;

ALTER TABLE public.video_attachments
  ADD COLUMN IF NOT EXISTS storage_key text;
