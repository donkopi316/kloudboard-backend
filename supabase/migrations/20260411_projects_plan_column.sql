-- ============================================================================
-- PROJECTS: per-workspace Pro billing
-- ============================================================================
-- Pro subscriptions are moving from a per-user model (users.subscription_status)
-- to a per-workspace (project) model. The frontend's pricing page asks the user
-- which workspace to upgrade, and the sidebar shows a PRO badge per workspace.
--
-- These columns let the Stripe webhook record the subscription against the
-- upgraded project row instead of the owner's user row.
-- ============================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'free'
    CHECK (plan IN ('free', 'pro', 'enterprise'));

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS stripe_subscription_id text;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS subscription_status text;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS subscription_interval text
    CHECK (subscription_interval IN ('monthly', 'annual') OR subscription_interval IS NULL);

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS seat_count integer NOT NULL DEFAULT 0;

-- Used by the webhook to find the project a Stripe subscription belongs to
-- without scanning every row.
CREATE INDEX IF NOT EXISTS idx_projects_stripe_subscription_id
  ON public.projects (stripe_subscription_id)
  WHERE stripe_subscription_id IS NOT NULL;

COMMENT ON COLUMN public.projects.plan IS
  'Billing plan for this workspace: free | pro | enterprise. Set by Stripe webhook.';
COMMENT ON COLUMN public.projects.stripe_subscription_id IS
  'Stripe subscription id that upgraded this workspace to pro.';
COMMENT ON COLUMN public.projects.seat_count IS
  'Billable seat count (owner + non-guest members) at last Stripe sync.';
