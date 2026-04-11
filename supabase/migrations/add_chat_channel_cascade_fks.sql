-- Ensure child rows are automatically cleaned up when a chat channel or message is deleted.
-- Safe to run repeatedly: drops existing FKs before re-adding with ON DELETE CASCADE.

-- channel_members.channel_id -> chat_channels.id
ALTER TABLE public.channel_members
  DROP CONSTRAINT IF EXISTS channel_members_channel_id_fkey;
ALTER TABLE public.channel_members
  ADD CONSTRAINT channel_members_channel_id_fkey
  FOREIGN KEY (channel_id) REFERENCES public.chat_channels(id) ON DELETE CASCADE;

-- channel_messages.channel_id -> chat_channels.id
ALTER TABLE public.channel_messages
  DROP CONSTRAINT IF EXISTS channel_messages_channel_id_fkey;
ALTER TABLE public.channel_messages
  ADD CONSTRAINT channel_messages_channel_id_fkey
  FOREIGN KEY (channel_id) REFERENCES public.chat_channels(id) ON DELETE CASCADE;

-- message_reactions.message_id -> channel_messages.id
ALTER TABLE public.message_reactions
  DROP CONSTRAINT IF EXISTS message_reactions_message_id_fkey;
ALTER TABLE public.message_reactions
  ADD CONSTRAINT message_reactions_message_id_fkey
  FOREIGN KEY (message_id) REFERENCES public.channel_messages(id) ON DELETE CASCADE;

-- pinned_messages.message_id -> channel_messages.id
ALTER TABLE public.pinned_messages
  DROP CONSTRAINT IF EXISTS pinned_messages_message_id_fkey;
ALTER TABLE public.pinned_messages
  ADD CONSTRAINT pinned_messages_message_id_fkey
  FOREIGN KEY (message_id) REFERENCES public.channel_messages(id) ON DELETE CASCADE;
