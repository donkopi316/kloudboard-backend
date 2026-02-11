-- Add general notification columns that may be missing from older deployments.
-- Safe to run multiple times; only creates columns that are not present yet.

ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS notif_chat_mentions boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS notif_payment_requests boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS notif_added_to_card boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS notif_deadline_reminders boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS notif_system_messages boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS notif_payment_confirmations boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS notif_meeting_invitations boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS notif_task_assignments boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS notif_project_updates boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS notif_payment_sent boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS notif_meeting_added boolean DEFAULT false;

COMMENT ON COLUMN public.notification_preferences.notif_chat_mentions IS 'Notify when someone @mentions you or your role';
COMMENT ON COLUMN public.notification_preferences.notif_payment_requests IS 'Notify about new payment requests';
COMMENT ON COLUMN public.notification_preferences.notif_added_to_card IS 'Notify when you are added to a card or task';
COMMENT ON COLUMN public.notification_preferences.notif_deadline_reminders IS 'Notify about upcoming deadlines';
COMMENT ON COLUMN public.notification_preferences.notif_system_messages IS 'Notify about important system announcements';
COMMENT ON COLUMN public.notification_preferences.notif_payment_confirmations IS 'Notify when payments have been sent';
COMMENT ON COLUMN public.notification_preferences.notif_meeting_invitations IS 'Notify when meeting invites are received';
COMMENT ON COLUMN public.notification_preferences.notif_task_assignments IS 'Notify when tasks are assigned to you';
COMMENT ON COLUMN public.notification_preferences.notif_project_updates IS 'Notify about important project changes';
COMMENT ON COLUMN public.notification_preferences.notif_payment_sent IS 'Notify when payment has been sent (legacy)';
COMMENT ON COLUMN public.notification_preferences.notif_meeting_added IS 'Notify when you are added to a meeting (legacy)';
