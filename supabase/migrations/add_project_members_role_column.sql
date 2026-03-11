-- Ensure project_members has role column (display label: Team Member, Freelancer, Guest).
-- Safe to run multiple times (ADD COLUMN IF NOT EXISTS).

ALTER TABLE IF EXISTS public.project_members
  ADD COLUMN IF NOT EXISTS role text;

COMMENT ON COLUMN public.project_members.role IS 'Display role label; derived from role_tier (Team Member, Freelancer, Guest).';
