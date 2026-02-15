-- Store Dots payout link id for each payout line (tracking and idempotency).
ALTER TABLE public.payout_lines
  ADD COLUMN IF NOT EXISTS dots_payout_link_id text;

COMMENT ON COLUMN public.payout_lines.dots_payout_link_id IS 'Dots.dev payout link id for this line';
