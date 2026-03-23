-- Add project_id to social_connections so connections are project-scoped.

ALTER TABLE public.social_connections
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_social_connections_project_id
  ON public.social_connections(project_id);

-- Update unique constraint: same user+platform can exist per project.
ALTER TABLE public.social_connections
  DROP CONSTRAINT IF EXISTS social_connections_user_id_platform_key;

ALTER TABLE public.social_connections
  ADD CONSTRAINT social_connections_user_id_platform_project_key
  UNIQUE (user_id, platform, project_id);
