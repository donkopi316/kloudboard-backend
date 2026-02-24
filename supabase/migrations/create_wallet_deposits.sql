-- Wallet deposit requests (add funds). Can be wired to Dots or other providers for bank/card.
CREATE TABLE IF NOT EXISTS public.wallet_deposits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  method text NOT NULL CHECK (method IN ('bank_transfer', 'card')),
  note text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS wallet_deposits_user_id_idx ON public.wallet_deposits(user_id);
CREATE INDEX IF NOT EXISTS wallet_deposits_created_at_idx ON public.wallet_deposits(created_at DESC);

COMMENT ON TABLE public.wallet_deposits IS 'Add-funds (deposit) requests; can be integrated with Dots or other providers for bank/card.';

-- RLS: users can only see/insert their own deposits
ALTER TABLE public.wallet_deposits ENABLE ROW LEVEL SECURITY;

CREATE POLICY wallet_deposits_select_own ON public.wallet_deposits
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY wallet_deposits_insert_own ON public.wallet_deposits
  FOR INSERT WITH CHECK (auth.uid() = user_id);
