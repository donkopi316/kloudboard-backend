-- Facebook app-scoped user id for Meta deauthorize / data-deletion callbacks (Instagram Graph via Facebook Login).
-- Not the same as platform_user_id (Instagram Business Account id).

ALTER TABLE public.social_connections
  ADD COLUMN IF NOT EXISTS meta_facebook_user_id text;

CREATE INDEX IF NOT EXISTS idx_social_connections_instagram_meta_fb_user
  ON public.social_connections (meta_facebook_user_id)
  WHERE platform = 'instagram' AND meta_facebook_user_id IS NOT NULL;

COMMENT ON COLUMN public.social_connections.meta_facebook_user_id IS 'Facebook app-scoped user id from Graph /me; used for Meta signed_request deauthorize and data deletion.';
