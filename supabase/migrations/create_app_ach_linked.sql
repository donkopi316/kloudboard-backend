-- Persist "app has linked ACH" so status survives refresh when Dots GET is delayed or unavailable.
CREATE TABLE IF NOT EXISTS public.app_ach_linked (
  app_id text PRIMARY KEY,
  linked_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.app_ach_linked IS 'Tracks that the app (DOTS_APP_ID) has successfully linked an ACH account via Dots; used so GET status returns connected after refresh.';

-- No RLS: backend uses service role to read/write; this is app-level config, not user data.
