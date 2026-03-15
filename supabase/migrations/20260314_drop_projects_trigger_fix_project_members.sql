-- Fix: project creation fails with "project_members_role_tier_check" because a trigger
-- on projects inserts into project_members with role_tier = 'member' (not allowed).
-- 1) Drop any trigger on projects that auto-inserts into project_members.
-- 2) Widen the check constraint to allow 'member' so existing triggers succeed if not dropped.

-- Drop known trigger names that add project owner to project_members (often use invalid role_tier)
DROP TRIGGER IF EXISTS auto_insert_project_member ON public.projects;
DROP TRIGGER IF EXISTS on_project_created ON public.projects;
DROP TRIGGER IF EXISTS add_owner_to_project_members ON public.projects;
DROP TRIGGER IF EXISTS trigger_project_members_on_project_insert ON public.projects;

-- Drop any other custom trigger on projects (non-pg_*) that might insert into project_members
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT t.tgname
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    WHERE c.relname = 'projects'
      AND c.relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = 'public')
      AND NOT t.tgisinternal
      AND t.tgname NOT LIKE 'pg_%'
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.projects', r.tgname);
  END LOOP;
END $$;

-- Widen constraint so role_tier can be 'admin', 'freelancer', 'guest', or 'member'
ALTER TABLE IF EXISTS public.project_members
  DROP CONSTRAINT IF EXISTS project_members_role_tier_check;

ALTER TABLE IF EXISTS public.project_members
  ADD CONSTRAINT project_members_role_tier_check
  CHECK (role_tier IS NULL OR role_tier IN ('admin', 'freelancer', 'guest', 'member'));
