-- ============================================================================
-- ENABLE REALTIME FOR CHANNEL_MESSAGES TABLE
-- ============================================================================
-- This enables postgres_changes realtime events for the channel_messages table
-- so that clients can receive instant updates when new messages are sent

-- Enable realtime for channel_messages table
ALTER PUBLICATION supabase_realtime ADD TABLE public.channel_messages;

-- Also enable for chat_channels and channel_members for completeness
ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_channels;
ALTER PUBLICATION supabase_realtime ADD TABLE public.channel_members;

-- Verify realtime is enabled
SELECT schemaname, tablename 
FROM pg_publication_tables 
WHERE pubname = 'supabase_realtime'
AND tablename IN ('channel_messages', 'chat_channels', 'channel_members');

-- Add comments
COMMENT ON TABLE public.channel_messages IS 'Chat messages. Realtime enabled for instant message delivery.';
COMMENT ON TABLE public.chat_channels IS 'Chat channels. Realtime enabled for channel updates.';
COMMENT ON TABLE public.channel_members IS 'Channel members. Realtime enabled for membership changes.';
