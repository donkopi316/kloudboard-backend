-- Allow authenticated users to insert their own notifications (e.g. event_created, meeting_created)
-- so the frontend can create inbox items when the backend service role is unavailable.
DROP POLICY IF EXISTS "Users can insert own notifications" ON public.notifications;
CREATE POLICY "Users can insert own notifications"
  ON public.notifications FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);
