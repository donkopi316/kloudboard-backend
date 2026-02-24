-- Link wallet deposits to Dots transfer for bank-transfer Add Funds.
ALTER TABLE public.wallet_deposits
  ADD COLUMN IF NOT EXISTS dots_transfer_id text;

COMMENT ON COLUMN public.wallet_deposits.dots_transfer_id IS 'Dots transfer id from apps/deposit API when method is bank_transfer.';

-- Allow user to update their own deposit row (e.g. set dots_transfer_id and status after Dots API call).
CREATE POLICY wallet_deposits_update_own ON public.wallet_deposits
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
