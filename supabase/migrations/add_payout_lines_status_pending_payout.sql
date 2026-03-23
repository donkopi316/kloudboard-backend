-- Allow 'pending_payout' while owner funding completes (e.g. ACH bank transfer to wallet).
-- Backend mark-funding-pending sets this status; without it, Postgres rejects the UPDATE.

ALTER TABLE public.payout_lines
  DROP CONSTRAINT IF EXISTS valid_status;

ALTER TABLE public.payout_lines
  ADD CONSTRAINT valid_status
  CHECK (status IN (
    'pending_approval',
    'approved_unpaid',
    'pending_payout',
    'link_sent',
    'paid',
    'denied'
  ));
