-- ============================================================================
-- RLS for channel_members table
-- ============================================================================
-- Allows authenticated users to:
-- - SELECT: see members of channels they belong to
-- - INSERT: add members to a channel when they are already a member (fixes 403 on invite)
-- - UPDATE: update their own membership row (e.g. is_starred, last_read_at)
-- - DELETE: remove themselves or remove others if channel creator or project owner
-- ============================================================================

ALTER TABLE public.channel_members ENABLE ROW LEVEL SECURITY;

-- SELECT: users can see channel_members for channels they are in
DROP POLICY IF EXISTS "Channel members can select channel_members" ON public.channel_members;
CREATE POLICY "Channel members can select channel_members"
  ON public.channel_members FOR SELECT
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.channel_members cm
      WHERE cm.channel_id = channel_members.channel_id
        AND cm.user_id = auth.uid()
    )
  );

-- INSERT: users who are already members of the channel can add new members
DROP POLICY IF EXISTS "Channel members can add members" ON public.channel_members;
CREATE POLICY "Channel members can add members"
  ON public.channel_members FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.channel_members cm
      WHERE cm.channel_id = channel_members.channel_id
        AND cm.user_id = auth.uid()
    )
  );

-- UPDATE: users can only update their own membership row
DROP POLICY IF EXISTS "Users can update own channel_members row" ON public.channel_members;
CREATE POLICY "Users can update own channel_members row"
  ON public.channel_members FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- DELETE: users can remove themselves, or channel creator / project owner can remove others
DROP POLICY IF EXISTS "Users can delete channel_members" ON public.channel_members;
CREATE POLICY "Users can delete channel_members"
  ON public.channel_members FOR DELETE
  TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.chat_channels ch
      WHERE ch.id = channel_members.channel_id
        AND ch.created_by = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.chat_channels ch
      JOIN public.projects p ON p.id = ch.project_id
      WHERE ch.id = channel_members.channel_id
        AND p.user_id = auth.uid()
    )
  );
