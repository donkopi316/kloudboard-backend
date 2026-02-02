-- Add google_refresh_token to public.users for Google Calendar OAuth callback.
-- Run this if Connect Google Calendar fails with save_failed.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'google_refresh_token'
  ) THEN
    ALTER TABLE public.users ADD COLUMN google_refresh_token text;
  END IF;
END $$;
