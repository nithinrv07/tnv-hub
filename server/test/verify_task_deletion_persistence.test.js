const assert = require('assert');
const { createServer } = require('http');
const EventEmitter = require('events');
const server = require('../server');
const supabaseBridge = require('../supabase_bridge');

function mockReqRes(method, path, body = null, headers = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.url = path;
  req.headers = {
    'content-type': 'application/json',
    ...headers
  };
  req.connection = { remoteAddress: '127.0.0.1' };
  req.socket = { remoteAddress: '127.0.0.1' };

  let statusCode = 200;
  let resHeaders = {};
  let resData = '';

  const res = new EventEmitter();
  res.writeHead = (status, hdrs) => {
    statusCode = status;
    resHeaders = { ...resHeaders, ...hdrs };
  };
  res.setHeader = (k, v) => { resHeaders[k] = v; };
  res.getHeader = (k) => resHeaders[k];
  res.end = (chunk) => {
    if (chunk) resData += chunk;
    res.emit('finish');
  };

  const promise = new Promise((resolve, reject) => {
    res.on('finish', () => {
      let parsed = null;
      try {
        parsed = JSON.parse(resData);
      } catch (_e) {
        parsed = resData;
      }
      resolve({ status: statusCode, headers: resHeaders, data: parsed });
    });
  });

  try {
    server(req, res);
    setImmediate(() => {
      if (body) {
        req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)));
      }
      req.emit('end');
    });
  } catch (err) {
    reject(err);
  }

  return promise;
}

async function runTest() {
  console.log('--- Testing Task Deletion Persistence & Idempotency ---');

  // 1. Login as Master Admin
  const adminLogin = await mockReqRes('POST', '/api/login', {
    username: 'masteradmin',
    password: process.env.ADMIN_PASSWORD || 'AdminPassword2026!'
  });
  assert(adminLogin.status === 200, 'Admin login failed');
  const token = adminLogin.data.session?.access_token || adminLogin.data.token;
  const authHdr = { authorization: `Bearer ${token}` };

  // 2. Create Task 1
  const createRes1 = await mockReqRes('POST', '/api/tasks', {
    title: 'Test Task for ID Deletion',
    description: 'Testing task deletion by internal id',
    category: 'Logistics',
    departments: ['Field Operations Department'],
    priority: 'HIGH',
    deadline: new Date(Date.now() + 86400000 * 5).toISOString()
  }, authHdr);
  assert(createRes1.status === 201, 'Create task 1 failed: ' + createRes1.status + ' ' + JSON.stringify(createRes1.data));
  const task1 = createRes1.data.task;
  assert(task1.id, 'Task 1 must have an id');
  assert(task1.task_id, 'Task 1 must have a task_id');
  console.log('✓ Created Task 1:', task1.id, task1.task_id);

  // 3. Verify it appears in GET /api/tasks
  const listRes1 = await mockReqRes('GET', '/api/tasks', null, authHdr);
  assert(listRes1.status === 200, 'GET /api/tasks failed');
  const found1 = listRes1.data.tasks.some(t => t.id === task1.id);
  assert(found1, 'Task 1 must be present in task list');
  console.log('✓ Verified Task 1 is listed');

  // 4. Delete Task 1 by task.id
  const delRes1 = await mockReqRes('DELETE', `/api/tasks/${encodeURIComponent(task1.id)}`, null, authHdr);
  assert(delRes1.status === 200, 'Delete task 1 failed');
  assert(delRes1.data.ok === true, 'Delete response ok must be true');
  console.log('✓ Deleted Task 1 by id successfully');

  // 5. Verify it is GONE in GET /api/tasks (simulating page refresh)
  const listRes2 = await mockReqRes('GET', '/api/tasks', null, authHdr);
  assert(listRes2.status === 200, 'GET /api/tasks after delete failed');
  const stillFound1 = listRes2.data.tasks.some(t => t.id === task1.id || t.task_id === task1.task_id);
  assert(!stillFound1, 'Task 1 MUST NOT appear after deletion and page refresh!');
  console.log('✓ Verified Task 1 does NOT show up after page refresh');

  // 6. Delete again (Idempotent check - must NOT return 404 or "Task not found with ID")
  const delResAgain = await mockReqRes('DELETE', `/api/tasks/${encodeURIComponent(task1.id)}`, null, authHdr);
  assert(delResAgain.status === 200, `Second delete should be idempotent 200, got ${delResAgain.status}: ${JSON.stringify(delResAgain.data)}`);
  assert(delResAgain.data.ok === true, 'Second delete ok must be true');
  console.log('✓ Deleting already-deleted task returned graceful 200 (no 404 error)');

  // 7. Create Task 2 and test deletion by task_id (e.g., TNV-TSK-2026-XXXX)
  const createRes2 = await mockReqRes('POST', '/api/tasks', {
    title: 'Test Task for TNV-TSK Formatted Deletion',
    description: 'Testing task deletion by formatted task_id',
    category: 'Field Operations',
    departments: ['Field Operations Department'],
    priority: 'MEDIUM',
    deadline: new Date(Date.now() + 86400000 * 3).toISOString()
  }, authHdr);
  assert(createRes2.status === 201, 'Create task 2 failed');
  const task2 = createRes2.data.task;
  console.log('✓ Created Task 2:', task2.id, task2.task_id);

  // 8. Delete Task 2 using its task_id (formatted identifier)
  const delRes2 = await mockReqRes('DELETE', `/api/tasks/${encodeURIComponent(task2.task_id)}`, null, authHdr);
  assert(delRes2.status === 200, `Delete by task_id failed: ${JSON.stringify(delRes2.data)}`);
  assert(delRes2.data.ok === true, 'Delete by task_id ok must be true');
  console.log('✓ Successfully deleted Task 2 using its formatted task_id');

  // 9. Verify Task 2 is GONE in GET /api/tasks
  const listRes3 = await mockReqRes('GET', '/api/tasks', null, authHdr);
  const stillFound2 = listRes3.data.tasks.some(t => t.id === task2.id || t.task_id === task2.task_id);
  assert(!stillFound2, 'Task 2 MUST NOT appear after deletion by task_id');
  console.log('✓ Verified Task 2 is gone after deletion by task_id');

  // 10. Verify snapshot preservation in supabase_bridge
  const snap = await supabaseBridge.getSupabaseSnapshot('sync_tasks');
  if (snap && snap.deleted) {
    assert(Array.isArray(snap.deleted), 'Snapshot deleted field must be preserved as an Array');
    assert(snap.deleted.includes(task1.id), 'Snapshot deleted must include task1.id');
    console.log('✓ Verified snapshot retains deleted IDs array');
  }

  console.log('\n======================================================');
  console.log('   TASK DELETION PERSISTENCE & IDEMPOTENCY PASSED!    ');
  console.log('======================================================');
}

runTest().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
