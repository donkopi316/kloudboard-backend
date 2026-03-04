-- Optimize notifications lookups by user and created_at for inbox/dashboard.
-- Speeds up queries like:
--   select * from notifications
--   where user_id = ?
--   order by created_at desc
--   limit 50;

CREATE INDEX IF NOT EXISTS idx_notifications_user_id_created_at
  ON public.notifications (user_id, created_at DESC);

