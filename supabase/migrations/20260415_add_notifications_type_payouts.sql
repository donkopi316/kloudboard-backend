-- Allow payout notification types used by economy flows.
-- Fixes notifications_type_check violations for payout notifications.
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN (
    'project_invitation',
    'task_assigned',
    'task_completed',
    'comment_mention',
    'deadline_reminder',
    'project_update',
    'system_announcement',
    'payment_request',
    'card_added',
    'payment_sent',
    'meeting_added',
    'meeting_invitation',
    'chat_mention',
    'image_review',
    'file_review',
    'review_reply',
    'added_to_card',
    'event_created',
    'meeting_created',
    'payout_pending_approval',
    'payout_link_sent',
    'payout_received'
  ));
