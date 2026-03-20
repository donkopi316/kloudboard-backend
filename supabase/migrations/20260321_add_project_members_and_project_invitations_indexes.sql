-- Speed up modal/team retrieval:
-- - project_members listing ordered by created_at
-- - project_invitations pending lookup for team endpoint

CREATE INDEX IF NOT EXISTS idx_project_members_project_created_at
  ON public.project_members (project_id, created_at);

CREATE INDEX IF NOT EXISTS idx_project_invitations_project_status
  ON public.project_invitations (project_id, status);

