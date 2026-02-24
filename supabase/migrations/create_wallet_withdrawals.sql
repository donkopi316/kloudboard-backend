-- Wallet withdrawal requests (transfer money out of wallet).
CREATE TABLE IF NOT EXISTS public.wallet_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  note text,
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'failed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS wallet_withdrawals_user_id_idx ON public.wallet_withdrawals(user_id);
CREATE INDEX IF NOT EXISTS wallet_withdrawals_created_at_idx ON public.wallet_withdrawals(created_at DESC);

COMMENT ON TABLE public.wallet_withdrawals IS 'Withdrawal requests; money transferred out of user wallet.';

-- RLS: users can only see/insert their own withdrawals
ALTER TABLE public.wallet_withdrawals ENABLE ROW LEVEL SECURITY;

CREATE POLICY wallet_withdrawals_select_own ON public.wallet_withdrawals
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY wallet_withdrawals_insert_own ON public.wallet_withdrawals
  FOR INSERT WITH CHECK (auth.uid() = user_id);
