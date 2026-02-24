-- Link wallet withdrawals to Dots transfer so they appear on dots.dev Transfers dashboard.
ALTER TABLE public.wallet_withdrawals
  ADD COLUMN IF NOT EXISTS dots_transfer_id text;

COMMENT ON COLUMN public.wallet_withdrawals.dots_transfer_id IS 'Dots transfer id from apps/withdraw API when withdrawal is sent to Dots.';

-- Allow user to update their own withdrawal row (e.g. set dots_transfer_id and status after Dots API call).
CREATE POLICY wallet_withdrawals_update_own ON public.wallet_withdrawals
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
