const assert = require('node:assert/strict');
process.env.SUPABASE_URL = 'https://mock.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'offline';
process.env.AADHAAR_ENCRYPTION_KEY = 'offline';
const bridge = require('../supabase_bridge');

async function run() {
  const key = 'sync_events';
  let requests = 0;
  global.fetch = async url => {
    requests++;
    await new Promise(resolve => setTimeout(resolve, 10));
    return Response.json(url.includes('select=detail')
      ? [{ detail: { events: [{ title: 'Drive' }] } }]
      : [{ id: 'saved' }]);
  };
  const results = await Promise.all(Array.from({ length: 50 }, () => bridge.getSupabaseSnapshot(key)));
  assert.equal(requests, 2);
  results[0].events[0].title = 'Unsaved';
  assert.equal(results[1].events[0].title, 'Drive');
  await bridge.getSupabaseSnapshot(key, { bypassCache: true });
  assert.equal(requests, 3);
  global.fetch = async () => new Response('', { status: 503 });
  assert.equal(await bridge.saveSupabaseSnapshot(key, results[0]), false);
  assert.equal((await bridge.getSupabaseSnapshot(key)).events[0].title, 'Drive');
  await assert.rejects(bridge.getSupabaseSnapshot(key, { bypassCache: true, strict: true }));
  assert.equal((await bridge.refreshSession('offline')).unavailable, true);
}

run().catch(err => { console.error(err); process.exitCode = 1; });
