CREATE TABLE IF NOT EXISTS public.dm_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES public.chat_channels(id) ON DELETE CASCADE,
  caller_id UUID NOT NULL,
  recipient_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing', 'active', 'ended', 'declined', 'missed')),
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dm_calls_channel ON public.dm_calls(channel_id);
CREATE INDEX IF NOT EXISTS idx_dm_calls_recipient_status ON public.dm_calls(recipient_id, status);

ALTER PUBLICATION supabase_realtime ADD TABLE public.dm_calls;

ALTER TABLE public.dm_calls ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own calls"
  ON public.dm_calls FOR SELECT
  USING (caller_id = auth.uid() OR recipient_id = auth.uid());

CREATE POLICY "Service role full access on dm_calls"
  ON public.dm_calls
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
