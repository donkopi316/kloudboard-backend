-- ============================================================================
-- GUEST REVIEWERS: store name/email on the review row (no insert into public.users)
-- ============================================================================
-- public.users is tied to auth; guest commenters are not in auth, so we store
-- their name/email on file_reviews and allow user_id to be null for guests.

ALTER TABLE public.file_reviews
  ADD COLUMN IF NOT EXISTS guest_name text,
  ADD COLUMN IF NOT EXISTS guest_email text;

-- Allow null user_id for guest-only reviews (display uses guest_name/guest_email)
ALTER TABLE public.file_reviews
  ALTER COLUMN user_id DROP NOT NULL;

COMMENT ON COLUMN public.file_reviews.guest_name IS 'Display name for guest (unauthenticated) reviewers; used when user_id is null.';
COMMENT ON COLUMN public.file_reviews.guest_email IS 'Email for guest reviewers; used when user_id is null.';
