-- Allow users to delete their own wallet deposit and withdrawal records (for transaction list management).
CREATE POLICY wallet_deposits_delete_own ON public.wallet_deposits
  FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY wallet_withdrawals_delete_own ON public.wallet_withdrawals
  FOR DELETE USING (auth.uid() = user_id);
