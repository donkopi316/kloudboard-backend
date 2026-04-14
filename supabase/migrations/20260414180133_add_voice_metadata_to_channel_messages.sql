-- Add voice_metadata column to channel_messages for voice note duration/transcription
ALTER TABLE channel_messages
ADD COLUMN IF NOT EXISTS voice_metadata jsonb DEFAULT NULL;
