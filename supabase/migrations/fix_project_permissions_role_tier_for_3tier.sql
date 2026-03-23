-- Fix project_permissions for 3-tier role system (owner, member, guest).
-- The check constraint rejects 'admin' which the old trigger was inserting.

-- 1. Drop the old check constraint
ALTER TABLE public.project_permissions
  DROP CONSTRAINT IF EXISTS project_permissions_role_tier_check;

-- 2. Migrate existing 'admin' rows to 'owner'
UPDATE public.project_permissions
  SET role_tier = 'owner'
  WHERE role_tier = 'admin';

-- 3. Migrate any 'freelancer' rows to 'member'
UPDATE public.project_permissions
  SET role_tier = 'member'
  WHERE role_tier = 'freelancer';

-- 4. Add new check constraint allowing only the 3 tiers
ALTER TABLE public.project_permissions
  ADD CONSTRAINT project_permissions_role_tier_check
  CHECK (role_tier IN ('owner', 'member', 'guest'));

-- 5. Replace the trigger function that auto-creates permissions on project insert.
--    The old one inserted role_tier = 'admin'; now it should use 'owner'.
--    Only insert core columns (project_id, role, role_tier, is_protected, is_template).
--    All boolean permission columns default to false, so we update Owner/Member to true after.
CREATE OR REPLACE FUNCTION public.create_default_project_permissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  col record;
BEGIN
  -- Insert the 3 default roles with minimal columns
  INSERT INTO public.project_permissions (project_id, role, role_tier, is_protected, is_template)
  VALUES (NEW.id, 'Owner', 'owner', true, true);

  INSERT INTO public.project_permissions (project_id, role, role_tier, is_protected, is_template)
  VALUES (NEW.id, 'Member', 'member', true, true);

  INSERT INTO public.project_permissions (project_id, role, role_tier, is_protected, is_template)
  VALUES (NEW.id, 'Guest', 'guest', true, true);

  -- Set all boolean columns to true for Owner
  FOR col IN
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'project_permissions'
      AND data_type = 'boolean'
      AND column_name NOT IN ('is_protected', 'is_template')
  LOOP
    EXECUTE format(
      'UPDATE public.project_permissions SET %I = true WHERE project_id = %L AND role = %L',
      col.column_name, NEW.id, 'Owner'
    );
  END LOOP;

  -- Set all boolean columns to true for Member, except economy-edit and manage-team style cols
  FOR col IN
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'project_permissions'
      AND data_type = 'boolean'
      AND column_name NOT IN ('is_protected', 'is_template')
  LOOP
    EXECUTE format(
      'UPDATE public.project_permissions SET %I = true WHERE project_id = %L AND role = %L',
      col.column_name, NEW.id, 'Member'
    );
  END LOOP;

  -- Guest: leave all booleans as default (false) — view-only access handled by frontend

  RETURN NEW;
END;
$$;

-- 6. Ensure the trigger exists (recreate to be safe)
DROP TRIGGER IF EXISTS create_default_project_permissions_trigger ON public.projects;
CREATE TRIGGER create_default_project_permissions_trigger
  AFTER INSERT ON public.projects
  FOR EACH ROW
  EXECUTE FUNCTION public.create_default_project_permissions();
