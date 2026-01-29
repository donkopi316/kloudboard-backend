-- ============================================================================
-- CREATE CHAT_INBOX TABLE
-- ============================================================================
-- Stores unread chat notifications per user. When a message is sent, we insert
-- rows for each recipient so unread counts and sidebar badges work when they're
-- on a different channel. Enables realtime for instant badge updates.

CREATE TABLE IF NOT EXISTS public.chat_inbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  channel_id uuid NOT NULL,
  message_id uuid NOT NULL,
  project_id uuid NOT NULL,
  type text NOT NULL,
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_inbox_user_project_read
  ON public.chat_inbox (user_id, project_id, read);
CREATE INDEX IF NOT EXISTS idx_chat_inbox_channel_user
  ON public.chat_inbox (channel_id, user_id);

COMMENT ON TABLE public.chat_inbox IS 'Per-user unread chat notifications; used for unread counts and badges.';

-- RLS: users can only read/update their own rows. Inserts are done by backend (service role).
ALTER TABLE public.chat_inbox ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own chat_inbox" ON public.chat_inbox;
CREATE POLICY "Users can read own chat_inbox"
  ON public.chat_inbox FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own chat_inbox" ON public.chat_inbox;
CREATE POLICY "Users can update own chat_inbox"
  ON public.chat_inbox FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Realtime: required for postgres_changes (INSERT/UPDATE) so unread badges update when messages arrive.
ALTER TABLE public.chat_inbox REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
    AND tablename = 'chat_inbox'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_inbox;
    RAISE NOTICE 'Added chat_inbox to supabase_realtime publication';
  ELSE
    RAISE NOTICE 'chat_inbox already in supabase_realtime publication';
  END IF;
END $$;
