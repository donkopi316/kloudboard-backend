-- ============================================================================
-- RLS for channel_messages table
-- ============================================================================
-- Allows authenticated channel members to:
-- - SELECT: see messages in channels they belong to
-- - INSERT: send messages in channels they belong to (user_id must be self)
-- - UPDATE: edit or soft-delete their own messages
-- Uses current_user_is_channel_member (from fix_channel_members_rls_recursion)
-- so membership check does not trigger RLS recursion.
-- ============================================================================

-- Ensure helper exists (in case this migration runs before fix_channel_members_rls_recursion)
CREATE OR REPLACE FUNCTION public.current_user_is_channel_member(p_channel_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.channel_members
    WHERE channel_id = p_channel_id AND user_id = auth.uid()
  );
$$;

ALTER TABLE public.channel_messages ENABLE ROW LEVEL SECURITY;

-- SELECT: channel members can read messages in their channels
DROP POLICY IF EXISTS "Channel members can select channel_messages" ON public.channel_messages;
CREATE POLICY "Channel members can select channel_messages"
  ON public.channel_messages FOR SELECT
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND public.current_user_is_channel_member(channel_id)
  );

-- INSERT: channel members can send messages; must set user_id to self
DROP POLICY IF EXISTS "Channel members can insert channel_messages" ON public.channel_messages;
CREATE POLICY "Channel members can insert channel_messages"
  ON public.channel_messages FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND user_id = auth.uid()
    AND public.current_user_is_channel_member(channel_id)
  );

-- UPDATE: users can only update their own messages (edit or soft-delete)
DROP POLICY IF EXISTS "Users can update own channel_messages" ON public.channel_messages;
CREATE POLICY "Users can update own channel_messages"
  ON public.channel_messages FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
