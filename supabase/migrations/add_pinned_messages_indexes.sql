-- Indexes to speed up chat pinned messages operations

-- Ensure fast lookup of pins by channel and message
create index if not exists pinned_messages_channel_message_idx
  on public.pinned_messages (channel_id, message_id);

-- Index pins by channel and pinned_at for ordered listing
create index if not exists pinned_messages_channel_pinned_at_idx
  on public.pinned_messages (channel_id, pinned_at desc);

