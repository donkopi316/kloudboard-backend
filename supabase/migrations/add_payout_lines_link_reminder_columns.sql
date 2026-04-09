-- Track when a Dots payout link was sent and when Kloudboard reminder emails were sent.
ALTER TABLE public.payout_lines
  ADD COLUMN IF NOT EXISTS link_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS unclaimed_reminder_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS unclaimed_reminder_count integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.payout_lines.link_sent_at IS 'When status became link_sent (Dots payout link issued)';
COMMENT ON COLUMN public.payout_lines.unclaimed_reminder_sent_at IS 'Last Kloudboard unclaimed-link reminder email sent at';
COMMENT ON COLUMN public.payout_lines.unclaimed_reminder_count IS 'Number of Kloudboard reminder emails sent for this line';

-- Backfill link_sent_at for existing rows (best-effort; payout_lines has no updated_at)
UPDATE public.payout_lines
SET link_sent_at = created_at
WHERE status = 'link_sent' AND link_sent_at IS NULL;
