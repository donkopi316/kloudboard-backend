-- ============================================================================
-- BOARD_MEMBERS: users assigned to specific boards
-- ============================================================================
-- Used by the Edit Board modal to control which project members are assigned
-- to a given board.

DROP TABLE IF EXISTS public.board_members CASCADE;

CREATE TABLE public.board_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id uuid NOT NULL REFERENCES public.boards(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (board_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_board_members_board_id
  ON public.board_members (board_id);

CREATE INDEX IF NOT EXISTS idx_board_members_user_id
  ON public.board_members (user_id);

COMMENT ON TABLE public.board_members IS 'Members assigned to specific kanban boards.';

-- RLS: project owners and project_members can manage board members
ALTER TABLE public.board_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Project members can select board_members" ON public.board_members;
CREATE POLICY "Project members can select board_members"
  ON public.board_members FOR SELECT TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.boards b
      JOIN public.projects p ON p.id = b.project_id
      LEFT JOIN public.project_members pm
        ON pm.project_id = b.project_id
       AND pm.user_id = auth.uid()
      WHERE b.id = board_id
        AND (p.user_id = auth.uid() OR pm.id IS NOT NULL)
    )
  );

DROP POLICY IF EXISTS "Project members can insert board_members" ON public.board_members;
CREATE POLICY "Project members can insert board_members"
  ON public.board_members FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.boards b
      JOIN public.projects p ON p.id = b.project_id
      LEFT JOIN public.project_members pm
        ON pm.project_id = b.project_id
       AND pm.user_id = auth.uid()
      WHERE b.id = board_id
        AND (p.user_id = auth.uid() OR pm.id IS NOT NULL)
    )
  );

DROP POLICY IF EXISTS "Project members can delete board_members" ON public.board_members;
CREATE POLICY "Project members can delete board_members"
  ON public.board_members FOR DELETE TO authenticated
  USING (
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.boards b
      JOIN public.projects p ON p.id = b.project_id
      LEFT JOIN public.project_members pm
        ON pm.project_id = b.project_id
       AND pm.user_id = auth.uid()
      WHERE b.id = board_id
        AND (p.user_id = auth.uid() OR pm.id IS NOT NULL)
    )
  );

