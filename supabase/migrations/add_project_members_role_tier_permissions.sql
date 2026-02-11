-- Ensure project_members has role_tier and permissions for invite-accept and permission-aware UI.
-- Safe to run multiple times (ADD COLUMN IF NOT EXISTS).

ALTER TABLE IF EXISTS public.project_members
  ADD COLUMN IF NOT EXISTS role_tier text;

ALTER TABLE IF EXISTS public.project_members
  ADD COLUMN IF NOT EXISTS permissions jsonb;

COMMENT ON COLUMN public.project_members.role_tier IS 'Role tier: admin, freelancer, or guest. Used for permission defaults.';
COMMENT ON COLUMN public.project_members.permissions IS 'Custom permission overrides (e.g. from invite). When set, used by get_user_project_permissions / frontend can().';
