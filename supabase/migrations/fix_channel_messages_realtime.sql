-- ============================================================================
-- FIX REALTIME FOR CHANNEL_MESSAGES TABLE
-- ============================================================================
-- This ensures channel_messages table is properly configured for real-time
-- by setting REPLICA IDENTITY and verifying RLS policies

-- 1. Set REPLICA IDENTITY to FULL for real-time to work properly
-- This is required for Supabase Realtime to send full row data in events
ALTER TABLE public.channel_messages REPLICA IDENTITY FULL;

-- 2. Verify realtime is enabled in publication
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' 
    AND tablename = 'channel_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.channel_messages;
    RAISE NOTICE 'Added channel_messages to supabase_realtime publication';
  ELSE
    RAISE NOTICE 'channel_messages already in supabase_realtime publication';
  END IF;
END $$;

-- 3. Also ensure chat_channels and channel_members are enabled
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' 
    AND tablename = 'chat_channels'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_channels;
    RAISE NOTICE 'Added chat_channels to supabase_realtime publication';
  END IF;
  
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' 
    AND tablename = 'channel_members'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.channel_members;
    RAISE NOTICE 'Added channel_members to supabase_realtime publication';
  END IF;
END $$;

-- 4. Verify the setup
SELECT 
  schemaname, 
  tablename,
  (SELECT relreplident FROM pg_class WHERE relname = tablename) as replica_identity
FROM pg_publication_tables 
WHERE pubname = 'supabase_realtime'
AND tablename IN ('channel_messages', 'chat_channels', 'channel_members')
ORDER BY tablename;

-- Expected output:
-- schemaname | tablename        | replica_identity
-- public     | channel_messages | f (FULL)
-- public     | chat_channels    | d (DEFAULT) or f (FULL)
-- public     | channel_members  | d (DEFAULT) or f (FULL)
