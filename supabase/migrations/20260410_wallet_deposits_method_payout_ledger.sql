-- Ledger-only earnings rows (Dots settled externally); excluded from withdrawable balance in app.
-- Also ensure 'payout' is allowed (accrual withdrawable credits).
ALTER TABLE public.wallet_deposits
  DROP CONSTRAINT IF EXISTS wallet_deposits_method_check;

ALTER TABLE public.wallet_deposits
  ADD CONSTRAINT wallet_deposits_method_check
  CHECK (method IN ('bank_transfer', 'card', 'payout', 'payout_ledger'));

COMMENT ON COLUMN public.wallet_deposits.method IS
  'bank_transfer/card = owner funding; payout = accrual freelancer credit (withdrawable); payout_ledger = Dots-settled payment history only (not withdrawable).';
