-- Saved payment methods for Add Funds (bank account or card placeholder).
CREATE TABLE IF NOT EXISTS public.wallet_funding_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('bank', 'card')),
  display_name text,
  last4 text,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS wallet_funding_sources_user_id_idx ON public.wallet_funding_sources(user_id);

COMMENT ON TABLE public.wallet_funding_sources IS 'User payment methods for wallet deposits (bank/card).';

ALTER TABLE public.wallet_funding_sources ENABLE ROW LEVEL SECURITY;

CREATE POLICY wallet_funding_sources_select_own ON public.wallet_funding_sources
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY wallet_funding_sources_insert_own ON public.wallet_funding_sources
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY wallet_funding_sources_delete_own ON public.wallet_funding_sources
  FOR DELETE USING (auth.uid() = user_id);
