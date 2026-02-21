-- White-label payout infrastructure for multiple payout services (Cash App, bank transfers, PayPal, etc.).
-- Instead of a single payout_method column on users, we support multiple providers and destinations.

CREATE TABLE IF NOT EXISTS public.payout_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- e.g. 'cash_app', 'bank_transfer', 'paypal'
  type text NOT NULL,
  -- User-facing label, e.g. 'Instant Wallet', 'Bank (3–5 days)'
  display_name text NOT NULL,
  config jsonb,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS payout_providers_type_key
  ON public.payout_providers(type);

COMMENT ON TABLE public.payout_providers IS
  'Catalog of payout rails (Cash App, bank transfer, etc.) used in a white-label fashion.';
COMMENT ON COLUMN public.payout_providers.type IS
  'Internal provider type identifier, e.g. cash_app, bank_transfer.';

CREATE TABLE IF NOT EXISTS public.payout_destinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES public.payout_providers(id) ON DELETE RESTRICT,
  -- Redundant but convenient for querying, e.g. ''cash_app'', ''bank_account''
  type text NOT NULL,
  -- e.g. ''$cashtag'', masked IBAN, last4, email
  external_handle text,
  -- Provider-specific account identifier/token
  external_account_id text,
  is_default boolean NOT NULL DEFAULT false,
  -- e.g. ''pending_verification'', ''active'', ''disabled''
  status text NOT NULL DEFAULT 'active',
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payout_destinations_user_id_idx
  ON public.payout_destinations(user_id);

CREATE INDEX IF NOT EXISTS payout_destinations_provider_id_idx
  ON public.payout_destinations(provider_id);

COMMENT ON TABLE public.payout_destinations IS
  'User-specific payout endpoints (e.g. Cash App cashtag, bank account) mapped to providers.';

CREATE TABLE IF NOT EXISTS public.payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  destination_id uuid NOT NULL REFERENCES public.payout_destinations(id) ON DELETE RESTRICT,
  -- Store amounts as integer cents to avoid floating-point issues
  amount_cents bigint NOT NULL,
  currency text NOT NULL DEFAULT 'USD',
  -- e.g. ''created'', ''queued'', ''processing'', ''succeeded'', ''failed''
  status text NOT NULL DEFAULT 'created',
  provider_payout_id text,
  provider_response jsonb,
  error_code text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payouts_user_id_idx
  ON public.payouts(user_id);

CREATE INDEX IF NOT EXISTS payouts_destination_id_idx
  ON public.payouts(destination_id);

CREATE INDEX IF NOT EXISTS payouts_status_idx
  ON public.payouts(status);

COMMENT ON TABLE public.payouts IS
  'Payout instructions routed through white-label providers to specific user destinations.';
