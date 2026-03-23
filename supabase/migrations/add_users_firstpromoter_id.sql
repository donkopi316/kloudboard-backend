-- ============================================================================
-- ADD FIRSTPROMOTER ID TO USERS
-- ============================================================================
-- Stores the FirstPromoter promoter ID for affiliate tracking.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS firstpromoter_id text;
