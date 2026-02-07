/**
 * Script to apply the file_reviews table migration for drive file comments.
 * Run with: node scripts/apply-file-reviews-migration.js
 *
 * If the table doesn't exist, applies the migration via Supabase service client.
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

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('❌ Missing Supabase credentials. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);

const MIGRATION_SQL = `
-- Create table if missing
CREATE TABLE IF NOT EXISTS public.file_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id uuid NOT NULL,
  user_id uuid NOT NULL,
  content text NOT NULL,
  parent_id uuid REFERENCES public.file_reviews(id) ON DELETE CASCADE,
  timestamp_seconds numeric(10,3),
  position_x numeric(10,4),
  position_y numeric(10,4),
  marker_width numeric(10,4),
  marker_height numeric(10,4),
  annotations jsonb,
  resolved boolean NOT NULL DEFAULT false,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_file_reviews_file_id ON public.file_reviews (file_id);
CREATE INDEX IF NOT EXISTS idx_file_reviews_user_id ON public.file_reviews (user_id);
CREATE INDEX IF NOT EXISTS idx_file_reviews_parent_id ON public.file_reviews (parent_id);

-- Ensure all columns exist (fixes schema if table was created with fewer columns)
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS timestamp_seconds numeric(10,3);
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS position_x numeric(10,4);
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS position_y numeric(10,4);
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS marker_width numeric(10,4);
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS marker_height numeric(10,4);
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS annotations jsonb;
ALTER TABLE public.file_reviews ADD COLUMN IF NOT EXISTS resolved boolean DEFAULT false;

COMMENT ON TABLE public.file_reviews IS 'Review comments and annotations on drive files.';
`;

async function checkAndApply() {
  console.log('🔍 Checking if file_reviews table exists...\n');

  try {
    const { error } = await supabase.from('file_reviews').select('id').limit(1);
    if (error) {
      if (error.message?.includes('does not exist') || error.code === '42P01') {
        console.log('❌ file_reviews table does NOT exist.\n');
        console.log('📋 Run this SQL in Supabase Dashboard → SQL Editor:\n');
        console.log('━'.repeat(60));
        console.log(MIGRATION_SQL);
        console.log('━'.repeat(60));
        console.log('\n🌐 Supabase SQL Editor: https://supabase.com/dashboard/project/_/sql/new');
        console.log('\n✨ After running the SQL, try adding a comment again.\n');
        process.exit(1);
      }
      throw error;
    }
    console.log('✅ file_reviews table exists! Comments should work.\n');
  } catch (err) {
    console.error('❌ Error:', err.message);
    console.log('\n📋 Run this SQL in Supabase Dashboard → SQL Editor:\n');
    console.log('━'.repeat(60));
    console.log(MIGRATION_SQL);
    console.log('━'.repeat(60));
    console.log('\nThen try adding a comment again.\n');
    process.exit(1);
  }
}

checkAndApply();
