-- Nango-managed OAuth for YouTube: store Nango connection id + integration key; tokens live in Nango.
ALTER TABLE public.social_connections
  ADD COLUMN IF NOT EXISTS nango_connection_id text,
  ADD COLUMN IF NOT EXISTS nango_provider_config_key text;

COMMENT ON COLUMN public.social_connections.nango_connection_id IS 'Nango connection_id returned after Connect UI success; used to fetch OAuth access tokens from Nango API.';
COMMENT ON COLUMN public.social_connections.nango_provider_config_key IS 'Nango integration unique key (provider_config_key) for this connection.';
