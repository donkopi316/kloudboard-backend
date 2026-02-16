-- Allow event_created and meeting_created in notifications.type (fixes check constraint violation).
-- Drop existing type check if present and add one that includes these values.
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
    'meeting_created'
  ));
