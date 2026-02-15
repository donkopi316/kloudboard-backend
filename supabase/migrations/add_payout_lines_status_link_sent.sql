-- Allow 'link_sent' status on payout_lines (Dots link sent, awaiting claim).
-- Drop existing status check constraint(s) and recreate with link_sent included.

ALTER TABLE public.payout_lines
  DROP CONSTRAINT IF EXISTS valid_status;

ALTER TABLE public.payout_lines
  DROP CONSTRAINT IF EXISTS payout_lines_status_check;

ALTER TABLE public.payout_lines
  ADD CONSTRAINT valid_status
  CHECK (status IN ('pending_approval', 'approved_unpaid', 'link_sent', 'paid', 'denied'));
