-- Indexes to speed up chat message reactions operations
-- Ensures fast lookups by message, user, and emoji and prevents duplicates

-- Composite index (and uniqueness) for reactions per user/message/emoji
create unique index if not exists message_reactions_message_user_emoji_unique
  on public.message_reactions (message_id, user_id, emoji);

-- Narrow index to support bulk metadata lookups by message_id
create index if not exists message_reactions_message_id_idx
  on public.message_reactions (message_id);

