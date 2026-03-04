-- Optimize calendar-related queries for meetings, calendar_events and economy.
-- These indexes help queries that filter by project_id and sort by date.

CREATE INDEX IF NOT EXISTS idx_meetings_project_scheduled_for
  ON public.meetings (project_id, scheduled_for);

CREATE INDEX IF NOT EXISTS idx_calendar_events_project_event_date
  ON public.calendar_events (project_id, event_date);

CREATE INDEX IF NOT EXISTS idx_expenses_project_date
  ON public.expenses (project_id, date);

CREATE INDEX IF NOT EXISTS idx_member_payout_configs_project
  ON public.member_payout_configs (project_id);

