-- Add recurrence support for meetings.
-- Recurrence is expanded in the backend list endpoints into virtual occurrences.

ALTER TABLE public.meetings
  ADD COLUMN IF NOT EXISTS is_recurring boolean NOT NULL DEFAULT false;

ALTER TABLE public.meetings
  ADD COLUMN IF NOT EXISTS recurrence_rule jsonb;

