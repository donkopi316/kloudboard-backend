-- ============================================================================
-- CREATE PAYOUT_CONFIG TABLE
-- ============================================================================
-- Stores payout rules per project member (from Team Members modal > Payout tab).
-- One row per (project_id, member_id). config = primary config; configs = full rules array.

CREATE TABLE IF NOT EXISTS public.payout_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  member_id uuid NOT NULL,
  config jsonb,
  configs jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_payout_config_project_member
  ON public.payout_config (project_id, member_id);

COMMENT ON TABLE public.payout_config IS 'Payout rules per team member (amount, schedule, start date, etc.) from Settings > Team Members > Payout tab.';
