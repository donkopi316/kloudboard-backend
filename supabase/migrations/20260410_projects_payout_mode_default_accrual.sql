-- New projects default to accrual (Kloudboard wallet first; withdraw via Dots later).
-- Does not UPDATE existing rows.
ALTER TABLE public.projects ALTER COLUMN payout_mode SET DEFAULT 'accrual';
