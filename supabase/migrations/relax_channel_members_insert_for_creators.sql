-- ============================================================================
-- Relax INSERT RLS on channel_members so channel creators / project owners
-- can add the first members to a channel even when they are not yet members.
--
-- Previously the "Channel members can add members" policy ONLY allowed inserts
-- when auth.uid() was already a member of the channel. That breaks new or
-- migrated channels where the creator has no channel_members row yet, causing
-- 403 errors when trying to invite the first member from the UI.
--
-- This migration keeps the "members can invite" behaviour, and additionally
-- allows:
--   - the channel creator,
--   - the owning project user, and
--   - any project member
-- to insert channel_members rows.
--
-- NOTE: This policy depends on:
--   - public.current_user_is_channel_member(p_channel_id uuid)
--   - chat_channels.project_id, chat_channels.created_by
--   - projects.user_id
-- ============================================================================

-- Replace INSERT policy to also allow channel creator / project owner / project members
DROP POLICY IF EXISTS "Channel members can add members" ON public.channel_members;
CREATE POLICY "Channel members can add members"
  ON public.channel_members FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND (
      -- Existing behaviour: any current member of the channel can add members
      public.current_user_is_channel_member(channel_id)
      OR
      -- Channel creator can add members even if they are not yet in channel_members
      EXISTS (
        SELECT 1
        FROM public.chat_channels ch
        WHERE ch.id = channel_members.channel_id
          AND ch.created_by = auth.uid()
      )
      OR
      -- Project owner can add members
      EXISTS (
        SELECT 1
        FROM public.chat_channels ch
        JOIN public.projects p ON p.id = ch.project_id
        WHERE ch.id = channel_members.channel_id
          AND p.user_id = auth.uid()
      )
      OR
      -- Any project member can add members
      EXISTS (
        SELECT 1
        FROM public.chat_channels ch
        JOIN public.project_members pm ON pm.project_id = ch.project_id
        WHERE ch.id = channel_members.channel_id
          AND pm.user_id = auth.uid()
      )
    )
  );

