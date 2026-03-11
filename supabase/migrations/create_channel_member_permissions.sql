-- ============================================================================
-- CREATE CHANNEL_MEMBER_PERMISSIONS TABLE
-- ============================================================================
-- Per-channel permission overrides for individual members.
-- This backs the chat channel "Permissions" UI and is used together with
-- project-level permissions to resolve what a user can do in a channel.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.channel_member_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id uuid NOT NULL REFERENCES public.chat_channels(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  -- Partial map of ChannelPermissionKey -> boolean
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT channel_member_permissions_channel_user_unique UNIQUE (channel_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_channel_member_permissions_channel_id
  ON public.channel_member_permissions (channel_id);

CREATE INDEX IF NOT EXISTS idx_channel_member_permissions_user_id
  ON public.channel_member_permissions (user_id);

COMMENT ON TABLE public.channel_member_permissions IS
  'Per-channel permission overrides for chat members (e.g. send, delete, pin).';

-- ============================================================================
-- ROW LEVEL SECURITY
-- ============================================================================
-- We allow:
-- - SELECT: any authenticated user who is a member of the channel
-- - INSERT/UPDATE/DELETE:
--      * the row owner (user_id = auth.uid())
--      * the channel creator
--      * the owning project''s creator (project owner)
-- This mirrors the permissions model used for channel_members.
-- ============================================================================

ALTER TABLE public.channel_member_permissions ENABLE ROW LEVEL SECURITY;

-- Helper predicate reused across policies
CREATE OR REPLACE FUNCTION public.current_user_can_manage_channel_member_permissions(p_channel_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND (
      -- Row owner can manage their own permissions
      auth.uid() = p_user_id
      -- Channel creator can manage any member
      OR EXISTS (
        SELECT 1
        FROM public.chat_channels ch
        WHERE ch.id = p_channel_id
          AND ch.created_by = auth.uid()
      )
      -- Project owner can manage any member
      OR EXISTS (
        SELECT 1
        FROM public.chat_channels ch
        JOIN public.projects p ON p.id = ch.project_id
        WHERE ch.id = p_channel_id
          AND p.user_id = auth.uid()
      )
    );
$$;

-- SELECT: channel members can read overrides for channels they belong to
DROP POLICY IF EXISTS "Channel members can select channel_member_permissions" ON public.channel_member_permissions;
CREATE POLICY "Channel members can select channel_member_permissions"
  ON public.channel_member_permissions FOR SELECT
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND public.current_user_is_channel_member(channel_id)
  );

-- INSERT: row owner, channel creator, or project owner
DROP POLICY IF EXISTS "Users can insert channel_member_permissions" ON public.channel_member_permissions;
CREATE POLICY "Users can insert channel_member_permissions"
  ON public.channel_member_permissions FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_can_manage_channel_member_permissions(channel_id, user_id)
  );

-- UPDATE: row owner, channel creator, or project owner
DROP POLICY IF EXISTS "Users can update channel_member_permissions" ON public.channel_member_permissions;
CREATE POLICY "Users can update channel_member_permissions"
  ON public.channel_member_permissions FOR UPDATE
  TO authenticated
  USING (
    public.current_user_can_manage_channel_member_permissions(channel_id, user_id)
  )
  WITH CHECK (
    public.current_user_can_manage_channel_member_permissions(channel_id, user_id)
  );

-- DELETE: row owner, channel creator, or project owner
DROP POLICY IF EXISTS "Users can delete channel_member_permissions" ON public.channel_member_permissions;
CREATE POLICY "Users can delete channel_member_permissions"
  ON public.channel_member_permissions FOR DELETE
  TO authenticated
  USING (
    public.current_user_can_manage_channel_member_permissions(channel_id, user_id)
  );

