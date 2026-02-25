-- Per-user "app ACH linked": only the user who completed "Link app bank account" sees "Connected successfully".
CREATE TABLE IF NOT EXISTS public.user_app_ach_linked (
  app_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (app_id, user_id)
);

CREATE INDEX IF NOT EXISTS user_app_ach_linked_user_id_idx ON public.user_app_ach_linked(user_id);

COMMENT ON TABLE public.user_app_ach_linked IS 'Per-user: which users have completed "Link app bank account". Only they see "Connected successfully".';

-- No RLS: backend uses service role to read/write.
