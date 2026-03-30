-- Invite-only users (rows in project_members, no owned projects) must not INSERT into projects.
-- This is a RESTRICTIVE policy: it applies on top of existing permissive INSERT policies (e.g. auth.uid() = user_id).
-- Requires PostgreSQL 15+ (RESTRICTIVE policies).
--
-- Ownership check must use SECURITY DEFINER: a plain SELECT from public.projects inside this policy
-- re-triggers RLS on projects and causes "infinite recursion detected in policy for relation projects".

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
