-- ============================================================================
-- ADD EMOJI TO BOARDS
-- ============================================================================
-- Optional emoji/icon for the board (Notion-style). Safe to run multiple times.

ALTER TABLE public.boards
ADD COLUMN IF NOT EXISTS emoji text;

COMMENT ON COLUMN public.boards.emoji IS 'Optional emoji/icon for the board (Notion-style).';
