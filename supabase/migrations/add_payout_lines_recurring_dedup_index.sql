-- Index to support fast dedup checks when generating recurring payout lines.
-- The economy service checks (project_id, freelancer_user_id, rate_source, metadata->>'payout_type', metadata->>'period_start')
-- before inserting to prevent duplicates.

CREATE INDEX IF NOT EXISTS idx_payout_lines_recurring_dedup
  ON public.payout_lines (project_id, freelancer_user_id, rate_source)
  WHERE rate_source = 'profile';
