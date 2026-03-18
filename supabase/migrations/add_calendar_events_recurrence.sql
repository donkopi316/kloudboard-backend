-- Add recurrence support for calendar events (reminders).
-- Stored as a JSON rule in `recurrence_rule` and activated via `is_recurring`.

ALTER TABLE public.calendar_events
  ADD COLUMN IF NOT EXISTS is_recurring boolean NOT NULL DEFAULT false;

ALTER TABLE public.calendar_events
  ADD COLUMN IF NOT EXISTS recurrence_rule jsonb;

