-- Store who initiated the payout (user who clicked "Pay") so we can notify them when payment is completed.
ALTER TABLE public.payout_lines
  ADD COLUMN IF NOT EXISTS initiated_by_user_id uuid REFERENCES auth.users(id);

COMMENT ON COLUMN public.payout_lines.initiated_by_user_id IS 'User who initiated the payout (sent the link). Notified when payment is completed.';
