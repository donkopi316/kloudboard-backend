const { createClient } = require('@supabase/supabase-js');
const dotenv = require('dotenv');
dotenv.config({ path: __dirname + '/../.env.local' });

const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!serviceKey || !url) {
  console.error('SUPABASE_SERVICE_ROLE_KEY or NEXT_PUBLIC_SUPABASE_URL missing in .env.local');
  process.exit(1);
}

const supabase = createClient(url, serviceKey);

async function check(userId) {
  console.log('Checking memberships for user:', userId);
  const { data, error, status } = await supabase
    .from('project_team_members')
    .select('project_id,role,user_id')
    .eq('user_id', userId);

  if (error) {
    console.error('Supabase error:', status, error.message);
    process.exit(2);
  }

  console.log('Membership rows:', data.length);
  console.log(JSON.stringify(data, null, 2));
}

const userId = process.argv[2];
if (!userId) {
  console.error('Usage: node check_member.js <user_id>');
  process.exit(1);
}

check(userId).catch((e) => {
  console.error(e);
  process.exit(3);
});
