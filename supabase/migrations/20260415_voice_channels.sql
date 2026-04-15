-- Voice channel participant tracking
-- Rows inserted on join, deleted on leave/disconnect.
-- Frontend sidebar subscribes via Supabase Realtime.

CREATE TABLE IF NOT EXISTS public.voice_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES public.chat_channels(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  is_muted BOOLEAN NOT NULL DEFAULT false,
  is_deafened BOOLEAN NOT NULL DEFAULT false,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(channel_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_voice_participants_channel
  ON public.voice_participants(channel_id);

-- Enable realtime so the sidebar can subscribe to participant changes
ALTER PUBLICATION supabase_realtime ADD TABLE public.voice_participants;

-- RLS: users can see participants in channels they belong to
ALTER TABLE public.voice_participants ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Project members can view voice participants"
  ON public.voice_participants FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.chat_channels cc
      JOIN public.project_members pm ON pm.project_id = cc.project_id
      WHERE cc.id = voice_participants.channel_id
        AND pm.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.chat_channels cc
      JOIN public.projects p ON p.id = cc.project_id
      WHERE cc.id = voice_participants.channel_id
        AND p.user_id = auth.uid()
    )
  );

CREATE POLICY "Service role full access on voice_participants"
  ON public.voice_participants
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

-- Allow 'voice' as a channel type
ALTER TABLE public.chat_channels DROP CONSTRAINT IF EXISTS chat_channels_type_check;
ALTER TABLE public.chat_channels ADD CONSTRAINT chat_channels_type_check
  CHECK (type = ANY (ARRAY['general'::text, 'channel'::text, 'dm'::text, 'voice'::text]));
