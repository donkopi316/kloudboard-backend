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

CREATE POLICY "Users can view voice participants in their channels"
  ON public.voice_participants FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.channel_members cm
      WHERE cm.channel_id = voice_participants.channel_id
        AND cm.user_id = auth.uid()
    )
  );

CREATE POLICY "Service role full access on voice_participants"
  ON public.voice_participants
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
