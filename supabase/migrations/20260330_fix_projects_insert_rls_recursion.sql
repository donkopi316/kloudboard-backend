-- ============================================================================
-- Fix infinite recursion on projects INSERT RLS
-- ============================================================================
-- The restrictive policy "projects_insert_block_member_only_users" used
-- EXISTS (SELECT 1 FROM public.projects ...). Checking INSERT on projects
-- triggered a SELECT on projects, which re-evaluated the same policies →
-- "infinite recursion detected in policy for relation projects".
-- Use SECURITY DEFINER to read projects without RLS (same pattern as
-- fix_channel_members_rls_recursion.sql).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.user_owns_any_project(check_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.user_id = check_user
  );
$$;

REVOKE ALL ON FUNCTION public.user_owns_any_project(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_owns_any_project(uuid) TO authenticated;

DROP POLICY IF EXISTS "projects_insert_block_member_only_users" ON public.projects;

CREATE POLICY "projects_insert_block_member_only_users"
ON public.projects
AS RESTRICTIVE
FOR INSERT
TO authenticated
WITH CHECK (
  (select auth.uid()) IS NOT NULL
  AND (select auth.uid()) = user_id
  AND (
    public.user_owns_any_project((select auth.uid()))
    OR NOT EXISTS (
      SELECT 1 FROM public.project_members pm
      WHERE pm.user_id = (select auth.uid())
    )
  )
);
