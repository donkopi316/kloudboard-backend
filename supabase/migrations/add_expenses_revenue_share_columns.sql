-- Add columns for revenue-share-generated expenses (optional; allow NULL for existing rows).
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS revenue_share_rule_id uuid,
  ADD COLUMN IF NOT EXISTS source_income_id uuid;

COMMENT ON COLUMN public.expenses.revenue_share_rule_id IS 'When set, this expense was auto-created from a revenue share rule.';
COMMENT ON COLUMN public.expenses.source_income_id IS 'When set, this expense was generated from this income entry (revenue share).';
