const assert = require('node:assert/strict');

async function run() {
  const store = new Map();
  global.localStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key)
  };
  const { api } = await import('../../client/src/lib/api.js');
  const session = await import('../../client/src/lib/session.js');
  session.saveToken('old', 'refresh');
  const request = signal => api('/api/my-profile', { token: 'old', signal });
  let refreshes = 0;
  global.fetch = async (path, options) => {
    if (path === '/api/auth/refresh') {
      refreshes++;
      return Response.json({ ok: true, session: { access_token: 'new', refresh_token: 'next' } });
    }
    return Response.json({}, { status: options.headers.Authorization === 'Bearer new' ? 200 : 401 });
  };
  const responses = await Promise.all([request(), request()]);
  assert(responses.every(r => r.ok));
  assert.equal(refreshes, 1);
  assert.equal(session.getRefreshToken(), 'next');

  session.saveToken('old', 'refresh');
  global.fetch = async path => Response.json({}, { status: path.endsWith('refresh') ? 503 : 401 });
  assert.equal((await request()).status, 0);
  assert.equal(session.getToken(), 'old');
  global.fetch = async () => Response.json({}, { status: 401 });
  assert((await request()).sessionExpired);
  assert.equal(session.getRefreshToken(), null);

  session.saveToken('old', 'refresh');
  global.fetch = async path => {
    if (!path.endsWith('refresh')) return Response.json({}, { status: 401 });
    session.clearToken();
    return Response.json({ ok: true, session: { access_token: 'stale' } });
  };
  assert.equal((await request()).ok, false);
  assert.equal(session.getToken(), null);
  global.fetch = async () => new Response('incomplete JSON');
  assert.equal((await request()).ok, false);
  let calls = 0;
  global.fetch = async () => { calls++; };
  await request(AbortSignal.abort());
  assert.equal(calls, 0);

  const { generateEventReportPdf } = await import('../../client/src/lib/eventReportPdf.js');
  const doc = await generateEventReportPdf({ event: { title: 'Beach cleanup' }, report: { attendees: [{ name: 'Priya' }] } });
  const pdf = doc.output();
  assert(pdf.startsWith('%PDF-') && pdf.includes('Priya'));
}

run().catch(err => { console.error(err); process.exitCode = 1; });
