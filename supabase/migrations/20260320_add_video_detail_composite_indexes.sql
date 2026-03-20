-- ============================================================================
-- Add composite indexes to speed up video card modal queries
-- ============================================================================
-- The UI typically queries by:
-- - video_comments: WHERE video_id = ? ORDER BY created_at (DESC) LIMIT ...
-- - video_attachments: WHERE video_id = ? ORDER BY created_at (DESC)
-- - video_checklist_items: WHERE video_id = ? ORDER BY order_index

-- Speed up comment feed ordering by created_at.
CREATE INDEX IF NOT EXISTS idx_video_comments_video_id_created_at_desc
  ON public.video_comments (video_id, created_at DESC);

-- Speed up attachment ordering by created_at.
CREATE INDEX IF NOT EXISTS idx_video_attachments_video_id_created_at_desc
  ON public.video_attachments (video_id, created_at DESC);

-- Speed up checklist ordering inside each card column.
CREATE INDEX IF NOT EXISTS idx_video_checklist_items_video_id_order_index
  ON public.video_checklist_items (video_id, order_index);

