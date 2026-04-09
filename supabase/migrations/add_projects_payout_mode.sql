-- immediate: route each payment through Dots (current behavior).
-- accrual: credit freelancer Kloudboard wallet only; they withdraw to Dots separately.
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS payout_mode text NOT NULL DEFAULT 'immediate';

ALTER TABLE public.projects
  DROP CONSTRAINT IF EXISTS projects_payout_mode_check;

ALTER TABLE public.projects
  ADD CONSTRAINT projects_payout_mode_check
  CHECK (payout_mode IN ('immediate', 'accrual'));

COMMENT ON COLUMN public.projects.payout_mode IS 'immediate = Dots per payment; accrual = wallet credit only, withdraw via freelancer flow';
