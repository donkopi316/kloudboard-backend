/**
 * Script to verify/apply the social_connections table migration for YouTube OAuth.
 * Run with: node scripts/apply-social-connections-migration.js
 *
 * If the table doesn't exist, this prints the SQL to run in Supabase SQL Editor.
 */

const { createClient } = require('@supabase/supabase-js');
const path = require('path');
const fs = require('fs');

// Try .env.local first (backend), then .env (frontend)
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

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('❌ Missing Supabase credentials. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);

const MIGRATION_SQL = `
-- Create social_connections table for YouTube OAuth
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

ALTER TABLE public.social_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own social_connections" ON public.social_connections;
CREATE POLICY "Users can read own social_connections"
  ON public.social_connections FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own social_connections" ON public.social_connections;
CREATE POLICY "Users can delete own social_connections"
  ON public.social_connections FOR DELETE
  USING (auth.uid() = user_id);
`;

async function checkAndApply() {
  console.log('🔍 Checking if social_connections table exists...\n');

  try {
    const { data, error } = await supabase.from('social_connections').select('id').limit(1);
    if (error) {
      if (error.message?.includes('does not exist') || error.code === '42P01') {
        console.log('❌ social_connections table does NOT exist.\n');
        console.log('📋 Run this SQL in Supabase Dashboard → SQL Editor:\n');
        console.log('━'.repeat(60));
        console.log(MIGRATION_SQL);
        console.log('━'.repeat(60));
        console.log('\n🌐 Supabase SQL Editor: https://supabase.com/dashboard/project/_/sql/new');
        console.log('\n✨ After running the SQL, try connecting YouTube again.\n');
        process.exit(1);
      }
      throw error;
    }
    console.log('✅ social_connections table exists! YouTube connect should work.\n');
  } catch (err) {
    console.error('❌ Error:', err.message);
    console.log('\n📋 If the table is missing, run this SQL in Supabase SQL Editor:\n');
    console.log(MIGRATION_SQL);
    process.exit(1);
  }
}

checkAndApply();
