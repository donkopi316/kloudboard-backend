-- Add email_high_priority, email_medium_priority, email_low_priority if missing
-- (e.g. table was created before these columns existed). Safe to run multiple times.

ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS email_high_priority boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_medium_priority boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_low_priority boolean DEFAULT false;

COMMENT ON COLUMN public.notification_preferences.email_high_priority IS 'Email for payment requests, deadline warnings, mentions';
COMMENT ON COLUMN public.notification_preferences.email_medium_priority IS 'Email for task assignments, project updates, payments sent';
COMMENT ON COLUMN public.notification_preferences.email_low_priority IS 'Email for system announcements, general updates';
