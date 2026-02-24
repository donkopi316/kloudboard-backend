-- Debits from user wallet when paying payouts via "Pay from wallet" (no Dots link).
-- Balance = sum(completed deposits) - sum(completed withdrawals) - sum(wallet_payout_debits).
CREATE TABLE IF NOT EXISTS public.wallet_payout_debits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  payout_line_id uuid NOT NULL,
  project_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS wallet_payout_debits_user_id_idx ON public.wallet_payout_debits(user_id);
CREATE INDEX IF NOT EXISTS wallet_payout_debits_created_at_idx ON public.wallet_payout_debits(created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS wallet_payout_debits_payout_line_id_idx ON public.wallet_payout_debits(payout_line_id);

COMMENT ON TABLE public.wallet_payout_debits IS 'Debits from user wallet when paying payout lines via Pay from wallet (not Dots).';

ALTER TABLE public.wallet_payout_debits ENABLE ROW LEVEL SECURITY;

CREATE POLICY wallet_payout_debits_select_own ON public.wallet_payout_debits
  FOR SELECT USING (auth.uid() = user_id);

-- Inserts are done only by the backend using the service role client (bypasses RLS).
-- No INSERT policy for authenticated users, so they cannot insert.
