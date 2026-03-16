-- Add a monotonic sort_index and client_id correlation field to channel_messages

-- 1) sort_index: BIGSERIAL, unique, used for stable ordering in chat UI
ALTER TABLE public.channel_messages
ADD COLUMN IF NOT EXISTS sort_index BIGSERIAL;

DO $$
BEGIN
  -- Ensure sort_index is NOT NULL for existing and future rows
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'channel_messages'
      AND column_name = 'sort_index'
  ) THEN
    UPDATE public.channel_messages
    SET sort_index = nextval(pg_get_serial_sequence('public.channel_messages', 'sort_index'))
    WHERE sort_index IS NULL;

    ALTER TABLE public.channel_messages
    ALTER COLUMN sort_index SET NOT NULL;

    -- Helpful index for ordering by sort_index
    IF NOT EXISTS (
      SELECT 1
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename = 'channel_messages'
        AND indexname = 'channel_messages_sort_index_idx'
    ) THEN
      CREATE INDEX channel_messages_sort_index_idx
        ON public.channel_messages (channel_id, sort_index);
    END IF;
  END IF;
END $$;

-- 2) client_id: optional correlation ID from frontend, used to reconcile optimistic messages
ALTER TABLE public.channel_messages
ADD COLUMN IF NOT EXISTS client_id text;

COMMENT ON COLUMN public.channel_messages.sort_index IS 'Monotonic ordering key for chat messages';
COMMENT ON COLUMN public.channel_messages.client_id IS 'Optional client-generated UUID used to reconcile optimistic messages';

