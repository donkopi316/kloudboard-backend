-- ============================================================================
-- ADD COLOR AND IMAGE URL TO BOARDS
-- ============================================================================
-- Adds optional visual fields so each board can have its own color and cover
-- image. Safe to run multiple times.

ALTER TABLE public.boards
ADD COLUMN IF NOT EXISTS color text;

ALTER TABLE public.boards
ADD COLUMN IF NOT EXISTS image_url text;

COMMENT ON COLUMN public.boards.color IS 'Optional accent color for the board UI.';
COMMENT ON COLUMN public.boards.image_url IS 'Optional cover image URL for the board.';

