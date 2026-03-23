ALTER TABLE public.income ADD COLUMN IF NOT EXISTS recurring_cancelled_at date;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS recurring_cancelled_at date;
