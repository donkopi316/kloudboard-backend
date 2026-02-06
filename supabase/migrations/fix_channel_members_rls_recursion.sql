-- ============================================================================
-- Fix infinite recursion in channel_members RLS policies
-- ============================================================================
-- Policies that queried channel_members from within channel_members RLS
-- caused "infinite recursion detected in policy for relation channel_members".
-- Use a SECURITY DEFINER function to check membership without triggering RLS.
-- ============================================================================

-- Helper: returns true if the current user is a member of the given channel.
-- SECURITY DEFINER so it reads channel_members without going through RLS.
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

-- Replace SELECT policy to use the function (no self-reference)
DROP POLICY IF EXISTS "Channel members can select channel_members" ON public.channel_members;
CREATE POLICY "Channel members can select channel_members"
  ON public.channel_members FOR SELECT
  TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND public.current_user_is_channel_member(channel_id)
  );

-- Replace INSERT policy to use the function (no self-reference)
DROP POLICY IF EXISTS "Channel members can add members" ON public.channel_members;
CREATE POLICY "Channel members can add members"
  ON public.channel_members FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND public.current_user_is_channel_member(channel_id)
  );
