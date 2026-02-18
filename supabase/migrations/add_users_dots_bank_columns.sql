-- Dots.dev recipient onboarding: link user to Dots and track when bank details were completed.
-- Used by freelancer onboarding (connect bank details step) and flow completion webhook.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS dots_user_id text,
  ADD COLUMN IF NOT EXISTS bank_details_completed_at timestamptz;

COMMENT ON COLUMN public.users.dots_user_id IS 'Dots.dev user id after completing onboard/compliance/manage-payouts flow';
COMMENT ON COLUMN public.users.bank_details_completed_at IS 'When the user completed Dots bank/payout setup (set by webhook or flow completion)';
