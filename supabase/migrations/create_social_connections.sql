-- Create social_connections table for YouTube, Instagram, TikTok, etc. OAuth tokens.
-- Used by Connect Your Channels flow; backend saves tokens on OAuth callback.

CREATE TABLE IF NOT EXISTS public.social_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('youtube', 'instagram', 'tiktok', 'facebook', 'twitter')),
  access_token text,
  refresh_token text,
  token_expires_at timestamptz,
  platform_user_id text,
  platform_username text,
  platform_display_name text,
  platform_avatar_url text,
  channel_url text,
  is_connected boolean NOT NULL DEFAULT true,
  last_sync_at timestamptz,
  connection_error text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (user_id, platform)
);

CREATE INDEX IF NOT EXISTS idx_social_connections_user_id ON public.social_connections(user_id);
CREATE INDEX IF NOT EXISTS idx_social_connections_platform ON public.social_connections(platform);

COMMENT ON TABLE public.social_connections IS 'OAuth connections for social platforms (YouTube, Instagram, etc.)';

-- RLS: users can only read/update/delete their own connections. Inserts/updates by backend (service role).
ALTER TABLE public.social_connections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own social_connections"
  ON public.social_connections FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete own social_connections"
  ON public.social_connections FOR DELETE
  USING (auth.uid() = user_id);
