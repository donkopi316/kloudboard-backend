-- Fix project_members_role_tier_check to allow admin, freelancer, guest (matches app role_tier values).
-- 1) Drop existing constraint 2) Normalize existing role_tier values 3) Add new constraint.

ALTER TABLE IF EXISTS public.project_members
  DROP CONSTRAINT IF EXISTS project_members_role_tier_check;

-- Normalize existing rows: fix any role_tier not in (admin, freelancer, guest)
UPDATE public.project_members
SET role_tier = CASE
  WHEN LOWER(TRIM(role_tier)) IN ('admin', 'guest') THEN LOWER(TRIM(role_tier))
  ELSE 'freelancer'
END
WHERE role_tier IS NOT NULL AND LOWER(TRIM(role_tier)) NOT IN ('admin', 'freelancer', 'guest');

ALTER TABLE IF EXISTS public.project_members
  ADD CONSTRAINT project_members_role_tier_check
  CHECK (role_tier IS NULL OR role_tier IN ('admin', 'freelancer', 'guest'));
