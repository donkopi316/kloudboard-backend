-- Add chat_desktop_enabled if missing (e.g. table created before this column existed).
-- Safe to run multiple times.

ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS chat_desktop_enabled boolean DEFAULT true;

COMMENT ON COLUMN public.notification_preferences.chat_desktop_enabled IS 'Show browser notifications for chat messages';
