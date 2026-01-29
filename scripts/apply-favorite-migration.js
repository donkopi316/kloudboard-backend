/**
 * Script to apply the is_starred column migration to the database
 * Run with: node scripts/apply-favorite-migration.js
 */

const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: '.env.local' });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('❌ Missing Supabase credentials in .env.local');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);

async function applyMigration() {
  console.log('🚀 Starting migration to add is_starred column...\n');

  try {
    // Execute the migration SQL
    const { data, error } = await supabase.rpc('exec_sql', {
      sql: `
        -- Add is_starred column to channel_members table
        ALTER TABLE channel_members
        ADD COLUMN IF NOT EXISTS is_starred BOOLEAN DEFAULT FALSE;

        -- Create an index for better query performance
        CREATE INDEX IF NOT EXISTS idx_channel_members_starred
        ON channel_members(user_id, is_starred)
        WHERE is_starred = TRUE;

        SELECT 'Migration completed successfully!' as result;
      `
    });

    if (error) {
      // Try alternative method using raw SQL
      console.log('⚠️  First method failed, trying direct SQL execution...\n');

      const { error: directError } = await supabase
        .from('channel_members')
        .select('is_starred')
        .limit(1);

      if (directError && directError.message.includes('column')) {
        console.error('❌ Column does not exist. Please apply migration manually.\n');
        console.log('📋 Copy and paste this SQL into your Supabase SQL Editor:');
        console.log('━'.repeat(60));
        console.log(`
ALTER TABLE channel_members
ADD COLUMN IF NOT EXISTS is_starred BOOLEAN DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_channel_members_starred
ON channel_members(user_id, is_starred)
WHERE is_starred = TRUE;
        `);
        console.log('━'.repeat(60));
        console.log('\n🌐 Go to: https://supabase.com/dashboard/project/yzaobuirnzzvxyeelutf/sql/new');
        process.exit(1);
      } else {
        console.log('✅ Column already exists or migration was successful!');
      }
    } else {
      console.log('✅ Migration applied successfully!');
      console.log(data);
    }

    console.log('\n✨ Next steps:');
    console.log('1. Clear browser localStorage cache');
    console.log('2. Run this in browser console:');
    console.log('   localStorage.removeItem("channel_members_is_starred_exists");');
    console.log('3. Refresh the page\n');

  } catch (error) {
    console.error('❌ Error applying migration:', error.message);
    console.log('\n📋 Please apply this SQL manually in Supabase Dashboard:');
    console.log('━'.repeat(60));
    console.log(`
ALTER TABLE channel_members
ADD COLUMN IF NOT EXISTS is_starred BOOLEAN DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_channel_members_starred
ON channel_members(user_id, is_starred)
WHERE is_starred = TRUE;
    `);
    console.log('━'.repeat(60));
    console.log('\n🌐 Supabase SQL Editor: https://supabase.com/dashboard/project/yzaobuirnzzvxyeelutf/sql/new\n');
    process.exit(1);
  }
}

applyMigration();
