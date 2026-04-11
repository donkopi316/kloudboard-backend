-- Run this entire file in Supabase Dashboard → SQL Editor → New query → Run.
-- Fixes: "Could not find the 'nango_connection_id' column of 'social_connections' in the schema cache"
-- (Same as supabase/migrations/20260404120000_add_nango_to_social_connections.sql)

ALTER TABLE public.social_connections
  ADD COLUMN IF NOT EXISTS nango_connection_id text,
  ADD COLUMN IF NOT EXISTS nango_provider_config_key text;

COMMENT ON COLUMN public.social_connections.nango_connection_id IS 'Nango connection_id returned after Connect UI success; used to fetch OAuth access tokens from Nango API.';
COMMENT ON COLUMN public.social_connections.nango_provider_config_key IS 'Nango integration unique key (provider_config_key) for this connection.';
