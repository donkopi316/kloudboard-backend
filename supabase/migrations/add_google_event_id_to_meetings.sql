-- Store Google Calendar event ID so we can sync deletions (Google -> Kloudboard).
ALTER TABLE public.meetings
  ADD COLUMN IF NOT EXISTS google_event_id text;

COMMENT ON COLUMN public.meetings.google_event_id IS 'Google Calendar event id when created via Google; used to sync deletions from Google back to Kloudboard.';

CREATE INDEX IF NOT EXISTS idx_meetings_google_event_id ON public.meetings (google_event_id) WHERE google_event_id IS NOT NULL;
