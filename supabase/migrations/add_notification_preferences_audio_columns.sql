-- Add audio_enabled and audio_volume if the table was created without them
-- (e.g. from an older migration). Safe to run multiple times.

ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS audio_enabled boolean DEFAULT true;

ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS audio_volume numeric(3,2) DEFAULT 0.25 CHECK (audio_volume >= 0 AND audio_volume <= 1);

COMMENT ON COLUMN public.notification_preferences.audio_enabled IS 'Whether notification sounds are enabled';
COMMENT ON COLUMN public.notification_preferences.audio_volume IS 'Notification sound volume 0-1';
