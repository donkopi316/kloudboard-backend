-- Add attachments column to channel_messages for file uploads (chat)
-- Stores an array of file URLs as JSONB; default [] for existing rows.

ALTER TABLE public.channel_messages
ADD COLUMN IF NOT EXISTS attachments jsonb DEFAULT '[]'::jsonb;

COMMENT ON COLUMN public.channel_messages.attachments IS 'Array of attachment URLs (e.g. from B2) for this message';
