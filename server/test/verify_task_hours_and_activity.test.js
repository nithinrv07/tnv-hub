const EventEmitter = require('events');
const serverApp = require('../server');
const { createPhase1 } = require('../routes/phase1');

function mockRequest(method, url, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = { 'content-type': 'application/json' };
    if (token) req.headers['authorization'] = `Bearer ${token}`;
    req.connection = { remoteAddress: '127.0.0.1' };
    req.socket = { remoteAddress: '127.0.0.1' };

    let statusCode = 200;
    const headers = {};
    let responseData = '';

    const res = {
      writeHead(code, h) {
        statusCode = code;
        if (h) Object.assign(headers, h);
      },
      setHeader(name, val) {
        headers[name.toLowerCase()] = val;
      },
      end(chunk) {
        if (chunk) responseData += chunk;
        let parsed;
        try {
          parsed = JSON.parse(responseData);
        } catch (_e) {
          parsed = responseData;
        }
        resolve({ status: statusCode, data: parsed, headers });
      }
    };

    try {
      serverApp(req, res);
      setImmediate(() => {
        if (body) req.emit('data', Buffer.from(JSON.stringify(body)));
        req.emit('end');
      });
    } catch (err) {
      reject(err);
    }
  });
}

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    process.exit(1);
  }
}

async function registerVolunteer(prefix, name, dept, adminToken) {
  const rand = Math.floor(100000 + Math.random() * 900000);
  const username = `${prefix.slice(0, 10)}_${rand}`;
  const email = `${username}@test.org`;
  const reg = await mockRequest('POST', '/api/register', {
    full_name: name,
    username,
    email,
    phone: `98765${String(rand).slice(0, 5)}`,
    aadhaarNumber: `234567${String(rand).slice(0, 6)}`,
    password: 'TestPassword123!',
    district_id: 3,
    district_name: 'Chennai',
    department: dept,
    previous_experience: 'none',
    past_field_work: 'No',
    blood_group: 'O+',
    id_consent: true,
    terms_accepted: true
  });
  const id = reg.data?.user?.id || reg.data?.profile?.id;
  assert((reg.status === 200 || reg.status === 201) && id, `Failed to register ${name}: ${JSON.stringify(reg.data)}`);

  await mockRequest('POST', '/api/admin/save-scores', {
    profile_id: id,
    scores: Array.from({ length: 10 }, (_, i) => ({ question_id: i + 1, score: 1 }))
  }, adminToken);

  const approve = await mockRequest('POST', '/api/admin/approve', {
    profile_id: id,
    role: 'volunteer',
    wing_id: 1
  }, adminToken);
  assert(approve.status === 200, `Failed to approve ${name}: ${JSON.stringify(approve.data)}`);

  const login = await mockRequest('POST', '/api/login', {
    username,
    password: 'TestPassword123!'
  });
  const token = login.data.session?.access_token || login.data.token;
  assert(login.status === 200 && token, `Failed to login ${name}`);

  return { id, name, username, email, department: dept, token };
}

async function runTests() {
  console.log('===============================================================');
  console.log('   TESTING TASK HOURS DIVISION & 36H / 3-MONTH ACTIVITY        ');
  console.log('===============================================================');

  const adminLogin = await mockRequest('POST', '/api/login', {
    username: 'masteradmin',
    password: process.env.ADMIN_PASSWORD || 'AdminPassword2026!'
  });
  const adminToken = adminLogin.data.session?.access_token || adminLogin.data.token;
  assert(adminLogin.status === 200 && adminToken, 'Admin login failed');
  console.log('✓ Master Admin signed in.');

  const vol1 = await registerVolunteer('hrs_v1', 'Ananya R', 'Field Operations Department', adminToken);
  const vol2 = await registerVolunteer('hrs_v2', 'Karthik M', 'Field Operations Department', adminToken);
  console.log('✓ Registered 2 test volunteers.');

  // Verify both start with 0h
  const me1Start = await mockRequest('GET', '/api/my-profile', null, vol1.token);
  assert(me1Start.data.profile.hours_90d === 0, 'Vol 1 should initially have 0h');
  console.log('✓ Verified initial 0h on /api/my-profile.');

  // TEST 1: Task without subtasks assigned to 2 people (30h -> 15h each)
  const task1Res = await mockRequest('POST', '/api/tasks', {
    title: 'Flood Relief Logistics',
    description: 'Coordinate relief kits',
    category: 'Logistics',
    departments: ['Field Operations Department'],
    assignees: [
      { id: vol1.id, name: vol1.name, username: vol1.username, email: vol1.email },
      { id: vol2.id, name: vol2.name, username: vol2.username, email: vol2.email }
    ],
    hours: 30,
    deadline: new Date(Date.now() + 86400000 * 5).toISOString()
  }, adminToken);
  assert(task1Res.status === 201 && task1Res.data.task.hours === 30, 'Task 1 creation with hours failed');

  const complete1 = await mockRequest('PATCH', `/api/tasks/${task1Res.data.task.id}/status`, {
    status: 'COMPLETED'
  }, adminToken);
  assert(complete1.status === 200, 'Completing Task 1 failed');

  const me1AfterT1 = await mockRequest('GET', '/api/my-profile', null, vol1.token);
  const me2AfterT1 = await mockRequest('GET', '/api/my-profile', null, vol2.token);
  assert(me1AfterT1.data.profile.hours_90d === 15, `Expected Vol 1 to have 15h, got ${me1AfterT1.data.profile.hours_90d}`);
  assert(me2AfterT1.data.profile.hours_90d === 15, `Expected Vol 2 to have 15h, got ${me2AfterT1.data.profile.hours_90d}`);
  console.log('✓ Verified 30h task divided equally among 2 assignees (15h each).');

  // TEST 2: Task with 48h and 2 subtasks (24h per subtask)
  // Subtask A -> assigned to vol1 only (24h)
  // Subtask B -> assigned to vol1 & vol2 (12h each)
  const task2Res = await mockRequest('POST', '/api/tasks', {
    title: 'District Survey Drive',
    description: 'House-to-house survey',
    category: 'Survey',
    departments: ['Field Operations Department'],
    assignees: [
      { id: vol1.id, name: vol1.name, username: vol1.username, email: vol1.email },
      { id: vol2.id, name: vol2.name, username: vol2.username, email: vol2.email }
    ],
    hours: 48,
    deadline: new Date(Date.now() + 86400000 * 5).toISOString()
  }, adminToken);
  assert(task2Res.status === 201, 'Task 2 creation failed');
  const t2Id = task2Res.data.task.id;

  const subARes = await mockRequest('POST', `/api/tasks/${t2Id}/subtasks`, {
    title: 'North Zone Survey',
    assignees: [{ id: vol1.id, name: vol1.name, username: vol1.username, email: vol1.email }]
  }, adminToken);
  assert(subARes.status === 201, 'Subtask A creation failed');

  const subBRes = await mockRequest('POST', `/api/tasks/${t2Id}/subtasks`, {
    title: 'South Zone Survey',
    assignees: [
      { id: vol1.id, name: vol1.name, username: vol1.username, email: vol1.email },
      { id: vol2.id, name: vol2.name, username: vol2.username, email: vol2.email }
    ]
  }, adminToken);
  assert(subBRes.status === 201, 'Subtask B creation failed');

  // Vol 1 completes Subtask A (24h) -> Total: 15 + 24 = 39h (>= 36h -> Active!)
  const markA = await mockRequest('PATCH', `/api/tasks/${t2Id}/subtasks/${subARes.data.subtask.id}/member-status`, {
    status: 'COMPLETED'
  }, vol1.token);
  assert(markA.status === 200, 'Vol 1 marking Subtask A failed');

  // Vol 2 completes Subtask B (12h) -> Total: 15 + 12 = 27h (< 36h -> Still Inactive!)
  const markB = await mockRequest('PATCH', `/api/tasks/${t2Id}/subtasks/${subBRes.data.subtask.id}/member-status`, {
    status: 'COMPLETED'
  }, vol2.token);
  assert(markB.status === 200, 'Vol 2 marking Subtask B failed');

  const me1AfterSub = await mockRequest('GET', '/api/my-profile', null, vol1.token);
  const me2AfterSub = await mockRequest('GET', '/api/my-profile', null, vol2.token);
  assert(me1AfterSub.data.profile.hours_90d === 39, `Expected Vol 1 to have 39h, got ${me1AfterSub.data.profile.hours_90d}`);
  assert(me1AfterSub.data.profile.task_hours_90d === 39, `Expected Vol 1 task_hours_90d=39`);
  assert(me2AfterSub.data.profile.hours_90d === 27, `Expected Vol 2 to have 27h, got ${me2AfterSub.data.profile.hours_90d}`);
  assert(me2AfterSub.data.profile.task_hours_90d === 27, `Expected Vol 2 task_hours_90d=27`);
  console.log('✓ Verified subtask hour division: Vol 1 = 39h, Vol 2 = 27h.');

  // TEST 3: Verify 36h / 3-month inactive flag via createPhase1 for >90d members
  const mockBridge = { isConfigured: () => false, getSupabaseSnapshot: async () => null, saveSupabaseSnapshot: async () => true };
  const completedTaskFor27h = {
    id: 't-old-check',
    status: 'COMPLETED',
    hours: 54,
    assignees: [{ id: vol1.id }, { id: vol2.id }],
    completed_at: new Date().toISOString()
  };
  const oldDate = new Date(Date.now() - 120 * 86400000).toISOString();
  const phase1Under = createPhase1({
    supabaseBridge: mockBridge,
    getAuthUser: async () => null,
    sendJson: () => {},
    inMemoryProfiles: [],
    secretKey: 'test-secret',
    events: { sync: async () => {}, list: () => [], registrations: () => [] },
    tasks: { sync: async () => {}, list: () => [completedTaskFor27h] },
    certificates: { sync: async () => {}, list: () => [] }
  });
  const actUnder = await phase1Under.memberActivity({ id: vol2.id, status: 'approved', role: 'volunteer', approved_at: oldDate });
  assert(actUnder.hours_90d === 27 && actUnder.inactive === true, `Expected 27h => inactive=true, got ${JSON.stringify(actUnder)}`);
  console.log('✓ Verified >90d member with 27h (< 36h) is marked inactive=true.');

  // TEST 4: Vol 2 completes another 10h task -> 37h >= 36h -> active!
  const task3Res = await mockRequest('POST', '/api/tasks', {
    title: 'Camp Setup',
    description: 'Solo camp setup',
    category: 'Logistics',
    assignees: [{ id: vol2.id, name: vol2.name, username: vol2.username, email: vol2.email }],
    hours: 10,
    deadline: new Date(Date.now() + 86400000 * 3).toISOString()
  }, adminToken);
  assert(task3Res.status === 201, 'Task 3 creation failed');
  await mockRequest('PATCH', `/api/tasks/${task3Res.data.task.id}/status`, { status: 'COMPLETED' }, adminToken);

  const me2Final = await mockRequest('GET', '/api/my-profile', null, vol2.token);
  assert(me2Final.data.profile.hours_90d === 37, `Expected Vol 2 to have 37h, got ${me2Final.data.profile.hours_90d}`);
  assert(me2Final.data.profile.inactive === false, 'Vol 2 should be active at 37h >= 36h');
  console.log('✓ Verified Vol 2 reached 37h (>= 36h) and remains active.');

  console.log('\n===============================================================');
  console.log('   ALL TASK HOURS & 36H/3-MONTH ACTIVITY TESTS PASSED (100%)!  ');
  console.log('===============================================================');
}

runTests().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
