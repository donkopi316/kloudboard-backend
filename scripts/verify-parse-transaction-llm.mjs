/**
 * One-off script to verify Meta Llama (via Groq) works for parse-transaction.
 * Run from backend root: node scripts/verify-parse-transaction-llm.mjs
 * Loads .env.local so GROQ_API_KEY is available.
 */
import { config } from 'dotenv';
import { resolve } from 'path';
import { createGroq } from '@ai-sdk/groq';
import { generateText } from 'ai';

// Load .env.local from backend root
config({ path: resolve(process.cwd(), '.env.local') });
const apiKey = process.env.GROQ_API_KEY;
if (!apiKey?.trim()) {
  console.error('GROQ_API_KEY not set in .env.local');
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);

async function main() {
  const groq = createGroq({ apiKey });
  const testMessage = '500 for Adobe subscription monthly';
  const type = 'expense';

  console.log('Calling Groq (Meta Llama) with:', testMessage);
  const { text } = await generateText({
    model: groq('llama-3.1-8b-instant'),
    system: `Extract transaction fields. Reply with ONLY a JSON object. Use "${today}" for date if not specified. Type: ${type}. Keys: name, amount, date, is_recurring, recurring_interval (if recurring).`,
    prompt: `Parse this ${type}: "${testMessage}"`,
    maxRetries: 1,
  });

  const raw = text.trim().replace(/^```json\s*/i, '').replace(/\s*```\s*$/i, '').trim();
  const object = JSON.parse(raw);
  console.log('Result:', JSON.stringify(object, null, 2));

  const ok = object && typeof object.amount === 'number' && object.name && object.date;
  if (ok) {
    console.log('\nMeta text model (Llama via Groq) is working correctly.');
  } else {
    console.log('\nUnexpected shape from model.');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Error:', err.message || err);
  process.exit(1);
});
