/**
 * Check if wallet_funding_sources table exists; if not, print SQL to run in Supabase.
 * Run from backend dir: node scripts/apply-wallet-funding-sources-migration.js
 */

const { createClient } = require('@supabase/supabase-js');
const path = require('path');
const fs = require('fs');

const envPaths = [
  path.join(__dirname, '..', '.env.local'),
  path.join(__dirname, '..', '.env'),
  path.join(__dirname, '..', '..', 'kloudboard-frontend', '.env'),
];
for (const p of envPaths) {
  if (fs.existsSync(p)) {
    require('dotenv').config({ path: p });
    break;
  }
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const MIGRATION_SQL = `-- Saved payment methods for Add Funds (bank account or card placeholder).
CREATE TABLE IF NOT EXISTS public.wallet_funding_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('bank', 'card')),
  display_name text,
  last4 text,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS wallet_funding_sources_user_id_idx ON public.wallet_funding_sources(user_id);

COMMENT ON TABLE public.wallet_funding_sources IS 'User payment methods for wallet deposits (bank/card).';

ALTER TABLE public.wallet_funding_sources ENABLE ROW LEVEL SECURITY;

CREATE POLICY wallet_funding_sources_select_own ON public.wallet_funding_sources
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY wallet_funding_sources_insert_own ON public.wallet_funding_sources
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY wallet_funding_sources_delete_own ON public.wallet_funding_sources
  FOR DELETE USING (auth.uid() = user_id);
`;

async function checkAndPrint() {
  if (!supabaseUrl || !supabaseServiceKey) {
    console.error('❌ Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env\n');
    console.log('📋 Run this SQL in Supabase Dashboard → SQL Editor:\n');
    console.log('━'.repeat(60));
    console.log(MIGRATION_SQL);
    console.log('━'.repeat(60));
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey);
  console.log('🔍 Checking if wallet_funding_sources table exists...\n');

  try {
    const { error } = await supabase.from('wallet_funding_sources').select('id').limit(1);
    if (error) {
      if (error.message?.includes('could not find') || error.message?.includes('schema cache') || error.code === '42P01') {
        console.log('❌ wallet_funding_sources table does NOT exist.\n');
        console.log('📋 Run this SQL in Supabase Dashboard → SQL Editor:\n');
        console.log('━'.repeat(60));
        console.log(MIGRATION_SQL);
        console.log('━'.repeat(60));
        console.log('\n🌐 Supabase SQL Editor: https://supabase.com/dashboard/project/_/sql/new');
        console.log('\n✨ After running the SQL, try adding a bank account again.\n');
        process.exit(1);
      }
      throw error;
    }
    console.log('✅ wallet_funding_sources table exists! Add bank account should work.\n');
  } catch (err) {
    console.error('❌ Error:', err.message);
    console.log('\n📋 Run this SQL in Supabase Dashboard → SQL Editor:\n');
    console.log('━'.repeat(60));
    console.log(MIGRATION_SQL);
    console.log('━'.repeat(60));
    process.exit(1);
  }
}

checkAndPrint();
