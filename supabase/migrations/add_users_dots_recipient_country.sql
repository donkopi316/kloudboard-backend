-- Store the country used when creating the Dots recipient so we can create a new
-- Dots user when the user submits a different country (e.g. US after previously NO).

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS dots_recipient_country text;

COMMENT ON COLUMN public.users.dots_recipient_country IS 'ISO alpha-2 country code used when creating dots_user_id (e.g. US, NO). When user submits a different country we create a new Dots user.';
