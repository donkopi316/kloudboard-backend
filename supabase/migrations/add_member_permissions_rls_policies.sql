-- RLS policies required by the NestJS member-permissions endpoint, which
-- reads `projects` and `project_members` through an auth-scoped client
-- (no service role). Without these, authenticated members would see empty
-- results and the frontend would degrade every user to "freelancer" tier.

-- projects: a user can read a project row if they own it or are a member.
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own or member projects" ON public.projects;
CREATE POLICY "Users can read own or member projects"
  ON public.projects FOR SELECT
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.project_members pm
      WHERE pm.project_id = projects.id
        AND pm.user_id = auth.uid()
    )
  );

-- project_members: a user can read their OWN member row on any project.
-- (Admin/owner visibility into other members is handled by separate endpoints
-- that continue to use RLS-scoped queries or explicit ownership checks.)
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own project_members row" ON public.project_members;
CREATE POLICY "Users can read own project_members row"
  ON public.project_members FOR SELECT
  USING (user_id = auth.uid());
