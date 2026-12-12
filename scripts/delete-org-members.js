#!/usr/bin/env node
// Dry-run by default: lists/deletes Supabase members matching an organization/college name.
// Usage:
//   node scripts/delete-org-members.js "Chennai Institute of Technology"
//   node scripts/delete-org-members.js "Chennai Institute of Technology" --confirm

const fs = require('fs');
const path = require('path');

for (const envPath of [path.resolve('.env'), path.resolve('server/.env')]) {
  if (!fs.existsSync(envPath)) continue;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const args = process.argv.slice(2);
const confirm = args.includes('--confirm');
const query = args.find(a => !a.startsWith('--')) || 'Chennai Institute of Technology';

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment or .env');
  process.exit(1);
}

const headers = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  'Content-Type': 'application/json'
};

async function main() {
  const filter = `or=(organization_name.ilike.*${encodeURIComponent(query)}*,employer_name.ilike.*${encodeURIComponent(query)}*)`;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?${filter}&select=id,full_name,email,organization_name,employer_name`, { headers });
  if (!res.ok) {
    console.error('Query failed:', res.status, await res.text());
    process.exit(1);
  }
  const rows = await res.json();
  console.log(`Found ${rows.length} profile(s) matching "${query}":`);
  rows.forEach(r => console.log(`- ${r.id} | ${r.full_name} | ${r.email} | org=${r.organization_name || ''} | emp=${r.employer_name || ''}`));

  if (!confirm || rows.length === 0) {
    if (rows.length > 0) console.log('\nDry run only. Re-run with --confirm to delete these records.');
    return;
  }

  for (const r of rows) {
    const delProf = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(r.id)}`, { method: 'DELETE', headers });
    const delAuth = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(r.id)}`, { method: 'DELETE', headers });
    console.log(`Deleted ${r.id}: profile=${delProf.status}, auth=${delAuth.status}`);
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
