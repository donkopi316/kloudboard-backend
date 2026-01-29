-- Create notification_preferences table for account notification settings.
-- One row per user; used by GET/PUT /api/notifications/preferences.

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,

  chat_audio_preference text DEFAULT 'all' CHECK (chat_audio_preference IN ('all', 'mentions_replies', 'none')),
  chat_audio_all_messages boolean DEFAULT false,
  chat_audio_replies boolean DEFAULT true,
  chat_audio_mentions boolean DEFAULT true,
  chat_audio_starred_channels boolean DEFAULT true,
  chat_audio_direct_messages boolean DEFAULT true,
  chat_desktop_enabled boolean DEFAULT true,

  notif_chat_mentions boolean DEFAULT true,
  notif_payment_requests boolean DEFAULT true,
  notif_added_to_card boolean DEFAULT true,
  notif_deadline_reminders boolean DEFAULT true,
  notif_system_messages boolean DEFAULT true,
  notif_payment_confirmations boolean DEFAULT true,
  notif_meeting_invitations boolean DEFAULT true,
  notif_task_assignments boolean DEFAULT true,
  notif_project_updates boolean DEFAULT true,
  notif_payment_sent boolean DEFAULT false,
  notif_meeting_added boolean DEFAULT false,

  email_high_priority boolean DEFAULT true,
  email_medium_priority boolean DEFAULT true,
  email_low_priority boolean DEFAULT false,
  email_digest_frequency text DEFAULT 'daily' CHECK (email_digest_frequency IN ('immediate', 'daily', 'weekly', 'never')),
  email_payment_requests boolean DEFAULT false,
  email_added_to_card boolean DEFAULT false,
  email_payment_sent boolean DEFAULT false,
  email_meeting_added boolean DEFAULT false,
  email_system_announcement boolean DEFAULT false,

  audio_enabled boolean DEFAULT true,
  audio_volume numeric(3,2) DEFAULT 0.25 CHECK (audio_volume >= 0 AND audio_volume <= 1),

  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Index for lookups by user_id (unique already creates an index; optional comment)
COMMENT ON TABLE public.notification_preferences IS 'Per-user notification and audio preferences for account settings';

-- RLS: users can only read/insert/update their own row
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own notification_preferences"
  ON public.notification_preferences FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own notification_preferences"
  ON public.notification_preferences FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own notification_preferences"
  ON public.notification_preferences FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
