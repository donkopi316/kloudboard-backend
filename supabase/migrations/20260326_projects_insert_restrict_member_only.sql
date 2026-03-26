-- Invite-only users (rows in project_members, no owned projects) must not INSERT into projects.
-- This is a RESTRICTIVE policy: it applies on top of existing permissive INSERT policies (e.g. auth.uid() = user_id).
-- Requires PostgreSQL 15+ (RESTRICTIVE policies).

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
    EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.user_id = (select auth.uid())
    )
    OR NOT EXISTS (
      SELECT 1 FROM public.project_members pm
      WHERE pm.user_id = (select auth.uid())
    )
  )
);
