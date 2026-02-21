-- Profile onboarding (timezone, availability, role, team_size, use_case) from "Set up your profile" flow.
-- Also ensure updated_at, payout_method, payout_details exist for PATCH profile-onboarding and payout-preference.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS profile_onboarding jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS payout_method text,
  ADD COLUMN IF NOT EXISTS payout_details jsonb;

COMMENT ON COLUMN public.users.profile_onboarding IS
  'Profile onboarding data: timezone, availability, onboarding role/team_size/use_case from first-project flow.';
COMMENT ON COLUMN public.users.payout_method IS
  'Legacy: preferred payout method (paypal, venmo, cashapp). Used with payout_details.';
COMMENT ON COLUMN public.users.payout_details IS
  'Legacy: payout details (e.g. paypalEmail, venmoPhone, cashTag) as jsonb.';
