// In-process comprehensive test suite for Restructured TNV Task Management
// Tests: Multi-department assignment, Category field, Multi-lead & Multi-assignee,
// Autocomplete search, Subtask multi-assignee & individual status, Pre-deadline & Warnings
const EventEmitter = require('events');
const serverApp = require('../server.js');

function mockRequest(method, urlPath, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = urlPath;
    req.headers = {
      host: 'localhost:3000',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {})
    };

    let statusCode = 200;
    let headers = {};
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
        if (body) {
          req.emit('data', Buffer.from(JSON.stringify(body)));
        }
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

async function registerTestVolunteer(usernamePrefix, fullName, department, adminToken) {
  const randSeq = Math.floor(100000 + Math.random() * 900000);
  const uName = `${usernamePrefix.slice(0, 10)}_${randSeq}`;
  const email = `${uName}@test.org`;
  const regPayload = {
    full_name: fullName,
    username: uName,
    email,
    password: 'TestPassword123!',
    phone: `98${Math.floor(10000000 + Math.random() * 90000000)}`,
    gender: 'Male',
    dob: '1995-05-15',
    blood_group: 'O+',
    id_consent: true,
    aadhaar: `89${Math.floor(1000000000 + Math.random() * 9000000000)}`,
    district_id: 3,
    district_name: 'Chennai',
    wing_name: 'Youth Wing',
    wing_to_join: 'Youth Wing - Operations',
    department,
    preferred_designation: 'Volunteer',
    address: 'Anna Salai, Chennai',
    pincode: '600002',
    previous_experience: 'Fresher / First time volunteer',
    past_field_work: ['fresher'],
    terms_accepted: true
  };

  const regRes = await mockRequest('POST', '/api/register', regPayload);
  const volunteerId = regRes.data?.user?.id || regRes.data?.profile?.id;
  assert((regRes.status === 200 || regRes.status === 201) && volunteerId, `Failed to register ${fullName}: ` + JSON.stringify(regRes.data));

  // Save interview scores (1 to 10)
  const scorePayload = {
    profile_id: volunteerId,
    scores: Array.from({ length: 10 }, (_, i) => ({ question_id: i + 1, score: 1 }))
  };
  await mockRequest('POST', '/api/admin/save-scores', scorePayload, adminToken);

  const approveRes = await mockRequest('POST', '/api/admin/approve', {
    profile_id: volunteerId,
    role: 'volunteer',
    wing_id: 1
  }, adminToken);
  assert(approveRes.status === 200, `Failed to approve ${fullName}: ` + JSON.stringify(approveRes.data));

  // Sign in to get volunteer auth token
  const loginRes = await mockRequest('POST', '/api/login', {
    username: regPayload.username,
    password: 'TestPassword123!'
  });
  const volToken = loginRes.data.session?.access_token || loginRes.data.token;
  assert(loginRes.status === 200 && volToken, `Failed to login ${fullName}: ` + JSON.stringify(loginRes.data));

  return {
    id: volunteerId,
    name: fullName,
    username: regPayload.username,
    email,
    department,
    token: volToken
  };
}

async function runTests() {
  console.log('===============================================================');
  console.log('   TESTING RESTRUCTURED TNV TASK MANAGEMENT (V2 SPEC)          ');
  console.log('===============================================================');

  // 1. Sign in as Master Admin
  console.log('\n[TEST 1] Logging in as Master Admin...');
  const adminLogin = await mockRequest('POST', '/api/login', {
    username: 'masteradmin',
    password: process.env.ADMIN_PASSWORD || 'AdminPassword2026!'
  });
  const adminToken = adminLogin.data.session?.access_token || adminLogin.data.token;
  assert(adminLogin.status === 200 && adminToken, 'Master Admin failed to log in: ' + JSON.stringify(adminLogin.data));
  console.log('✓ Master Admin signed in successfully.');

  // 2. Register 3 Volunteers across different departments
  console.log('\n[TEST 2] Registering 3 volunteers in distinct departments...');
  const vol1 = await registerTestVolunteer('lead_ravi', 'Ravi Kumar', 'Field Operations Department', adminToken);
  const vol2 = await registerTestVolunteer('mem_priya', 'Priya S', 'Technology & Digital Systems Department', adminToken);
  const vol3 = await registerTestVolunteer('mem_karthik', 'Karthik N', 'Health & Wellness Department', adminToken);
  console.log(`✓ Vol 1: ${vol1.name} (${vol1.department})`);
  console.log(`✓ Vol 2: ${vol2.name} (${vol2.department})`);
  console.log(`✓ Vol 3: ${vol3.name} (${vol3.department})`);

  // 3. Autocomplete Volunteer Search
  console.log('\n[TEST 3] Testing Autocomplete Search API (?search=)...');
  const searchRes = await mockRequest('GET', `/api/tasks/volunteers?search=${encodeURIComponent('Ravi')}`, null, adminToken);
  assert(searchRes.status === 200, 'Search request failed');
  assert(searchRes.data.volunteers.some(v => v.name.includes('Ravi')), 'Search did not find Ravi');
  console.log('✓ Autocomplete search correctly returned matching volunteer.');

  // 4. Pre-deadline vs Deadline validation
  console.log('\n[TEST 4] Testing Pre-deadline validation (pre_deadline must be < deadline)...');
  const invalidTaskRes = await mockRequest('POST', '/api/tasks', {
    title: 'Invalid Date Task',
    description: 'Testing pre-deadline validation',
    deadline: '2026-12-10T12:00:00Z',
    pre_deadline: '2026-12-12T12:00:00Z', // Invalid: pre_deadline is AFTER deadline
    departments: ['Field Operations Department']
  }, adminToken);
  assert(invalidTaskRes.status === 400, 'Server should reject pre_deadline >= deadline with 400');
  console.log('✓ Verified: Pre-deadline >= deadline correctly rejected.');

  // 5. Create Task with Multi-Departments, Custom Category, Leads, Assignees, Files, Links
  console.log('\n[TEST 5] Master Admin creates task with departments, category, leads, files & links...');
  const now = Date.now();
  const preDeadlineDate = new Date(now + 3 * 24 * 60 * 60 * 1000).toISOString();
  const deadlineDate = new Date(now + 5 * 24 * 60 * 60 * 1000).toISOString();

  const createRes = await mockRequest('POST', '/api/tasks', {
    title: 'Coastal Relief Supply Chain Setup',
    category: 'Coastal Flood Relief',
    description: 'Deploy relief supply dispatch units across coastal buffer zones.',
    departments: ['Field Operations Department', 'Technology & Digital Systems Department'],
    leads: [{ id: vol1.id, name: vol1.name, email: vol1.email, department: vol1.department }],
    assignees: [{ id: vol2.id, name: vol2.name, email: vol2.email, department: vol2.department }],
    pre_deadline: preDeadlineDate,
    deadline: deadlineDate,
    priority: 'HIGH',
    points: 75,
    files: [{ name: 'Relief_Protocol.pdf', size: 102400, type: 'application/pdf', data: 'data:application/pdf;base64,JVBERi...' }],
    links: [{ title: 'Cuddalore Buffer Map', url: 'https://maps.example.com/cuddalore' }]
  }, adminToken);

  assert(createRes.status === 201, 'Failed to create task: ' + JSON.stringify(createRes.data));
  const createdTask = createRes.data.task;
  assert(createdTask.category === 'Coastal Flood Relief', 'Category mismatch');
  assert(createdTask.departments.length === 2, 'Departments count mismatch');
  assert(createdTask.leads.length === 1 && createdTask.leads[0].name === 'Ravi Kumar', 'Leads mismatch');
  assert(createdTask.assignees.length === 1 && createdTask.assignees[0].name === 'Priya S', 'Assignees mismatch');
  assert(createdTask.files.length === 1, 'Files mismatch');
  assert(createdTask.links.length === 1, 'Links mismatch');
  console.log(`✓ Task created: "${createdTask.title}" (ID: ${createdTask.id}, Task ID: ${createdTask.task_id})`);

  // 6. Department Scoping & Dashboard Visibility
  console.log('\n[TEST 6] Verifying Department Visibility & Scoping for Volunteers...');
  // Vol 1 (Field Operations Dept & Lead) should see task
  const vol1Tasks = await mockRequest('GET', '/api/tasks', null, vol1.token);
  assert(vol1Tasks.status === 200 && vol1Tasks.data.tasks.some(t => t.id === createdTask.id), 'Vol 1 should see task');

  // Vol 2 (Tech Dept & Direct Assignee) should see task
  const vol2Tasks = await mockRequest('GET', '/api/tasks', null, vol2.token);
  assert(vol2Tasks.status === 200 && vol2Tasks.data.tasks.some(t => t.id === createdTask.id), 'Vol 2 should see task');

  // Vol 3 (Health & Wellness Dept, not in task) should NOT see task initially
  const vol3Tasks = await mockRequest('GET', '/api/tasks', null, vol3.token);
  assert(vol3Tasks.status === 200 && !vol3Tasks.data.tasks.some(t => t.id === createdTask.id), 'Vol 3 should NOT see task initially');
  console.log('✓ Verified: Volunteers in assigned departments and leads see the task, unassigned volunteers do not.');

  // 7. Task Lead Assigns Members to Task (POST /api/tasks/:id/assignees)
  console.log('\n[TEST 7] Task Lead assigns additional volunteer to the task...');
  const leadAssignRes = await mockRequest('POST', `/api/tasks/${createdTask.id}/assignees`, {
    assignees: [{ id: vol3.id, name: vol3.name, email: vol3.email, department: vol3.department }]
  }, vol1.token);
  assert(leadAssignRes.status === 200, 'Task Lead failed to assign member: ' + JSON.stringify(leadAssignRes.data));

  // Now Vol 3 should see the task
  const vol3TasksAfter = await mockRequest('GET', '/api/tasks', null, vol3.token);
  assert(vol3TasksAfter.data.tasks.some(t => t.id === createdTask.id), 'Vol 3 should now see task after Task Lead assignment');
  console.log('✓ Verified: Task Lead successfully assigned Vol 3, who now sees the task.');

  // 8. Task Lead Creates Subtask with Multi-Assignees
  console.log('\n[TEST 8] Task Lead creates subtask with multi-member assignment...');
  const subtaskCreateRes = await mockRequest('POST', `/api/tasks/${createdTask.id}/subtasks`, {
    title: 'Coordinate Food Packet Distribution in Ward 4',
    description: 'Assemble packets and hand over to local relief coordinators.',
    points: 25,
    assignees: [
      { id: vol2.id, name: vol2.name, username: vol2.username },
      { id: vol3.id, name: vol3.name, username: vol3.username }
    ]
  }, vol1.token);

  assert(subtaskCreateRes.status === 201, 'Task Lead failed to create subtask: ' + JSON.stringify(subtaskCreateRes.data));
  const newSubtask = subtaskCreateRes.data.subtask;
  assert(newSubtask.assignees.length === 2, 'Subtask assignees count mismatch');
  console.log(`✓ Subtask created: "${newSubtask.title}" with 2 assignees.`);

  // 9. Individual Member Subtask Status Updates
  console.log('\n[TEST 9] Member 2 and Member 3 independently update their subtask status...');
  // Vol 2 marks status IN_PROGRESS
  const vol2StatusRes = await mockRequest('PATCH', `/api/tasks/${createdTask.id}/subtasks/${newSubtask.id}/member-status`, {
    status: 'IN_PROGRESS'
  }, vol2.token);
  assert(vol2StatusRes.status === 200, 'Vol 2 failed to update status');
  assert(vol2StatusRes.data.member_status.status === 'IN_PROGRESS', 'Member status mismatch for Vol 2');
  assert(vol2StatusRes.data.subtask.status === 'IN_PROGRESS', 'Subtask status should be IN_PROGRESS');

  // Vol 3 marks status COMPLETED
  const vol3StatusRes = await mockRequest('PATCH', `/api/tasks/${createdTask.id}/subtasks/${newSubtask.id}/member-status`, {
    status: 'COMPLETED'
  }, vol3.token);
  assert(vol3StatusRes.status === 200, 'Vol 3 failed to update status');
  assert(vol3StatusRes.data.member_status.status === 'COMPLETED', 'Member status mismatch for Vol 3');
  // Since Vol 2 is still IN_PROGRESS, subtask should remain IN_PROGRESS
  assert(vol3StatusRes.data.subtask.status === 'IN_PROGRESS', 'Subtask should remain IN_PROGRESS until all complete');

  // Vol 2 now marks COMPLETED
  const vol2CompleteRes = await mockRequest('PATCH', `/api/tasks/${createdTask.id}/subtasks/${newSubtask.id}/member-status`, {
    status: 'COMPLETED'
  }, vol2.token);
  assert(vol2CompleteRes.status === 200, 'Vol 2 complete update failed');
  // Now that all assignees are COMPLETED, overall subtask status rolls up to COMPLETED!
  assert(vol2CompleteRes.data.subtask.status === 'COMPLETED' && vol2CompleteRes.data.subtask.completed === true,
    'Subtask should roll up to COMPLETED when all assignees complete');
  console.log('✓ Verified: Individual member subtask status tracking and dynamic rollup to COMPLETED works perfectly.');

  // 10. Dynamic Warning Calculations
  console.log('\n[TEST 10] Testing Dynamic Multi-Tier Warning Calculations...');
  // A) 1st Warning: pre_deadline is in past, deadline > 2 days ahead
  const firstWarnTask = await mockRequest('POST', '/api/tasks', {
    title: 'Pre-Deadline Reached Task',
    description: 'Testing 1st warning calculation',
    pre_deadline: new Date(now - 3600000).toISOString(), // 1 hour ago
    deadline: new Date(now + 4 * 24 * 3600000).toISOString(), // 4 days ahead
    departments: ['Field Operations Department']
  }, adminToken);
  assert(firstWarnTask.data.task.warning_level === 'FIRST_WARNING', 'Should calculate FIRST_WARNING');

  // B) Yellow Warning: <= 48 hours to deadline
  const yellowWarnTask = await mockRequest('POST', '/api/tasks', {
    title: 'Yellow Warning Task',
    description: 'Testing yellow warning calculation (2 days left)',
    deadline: new Date(now + 36 * 3600000).toISOString(), // 36 hours ahead
    departments: ['Field Operations Department']
  }, adminToken);
  assert(yellowWarnTask.data.task.warning_level === 'YELLOW_WARNING', 'Should calculate YELLOW_WARNING');

  // C) Red Warning: <= 24 hours to deadline
  const redWarnTask = await mockRequest('POST', '/api/tasks', {
    title: 'Red Warning Task',
    description: 'Testing red warning calculation (1 day left)',
    deadline: new Date(now + 12 * 3600000).toISOString(), // 12 hours ahead
    departments: ['Field Operations Department']
  }, adminToken);
  assert(redWarnTask.data.task.warning_level === 'RED_WARNING', 'Should calculate RED_WARNING');

  // D) Overdue: deadline is in past
  const overdueTask = await mockRequest('POST', '/api/tasks', {
    title: 'Overdue Task',
    description: 'Testing overdue calculation',
    deadline: new Date(now - 3600000).toISOString(), // 1 hour ago
    departments: ['Field Operations Department']
  }, adminToken);
  assert(overdueTask.data.task.warning_level === 'OVERDUE', 'Should calculate OVERDUE');

  console.log('✓ 1st Warning (Pre-deadline): Verified');
  console.log('✓ Yellow Warning (2 days before deadline): Verified');
  console.log('✓ Red Warning (1 day before deadline): Verified');
  console.log('✓ Overdue (past deadline): Verified');

  // Cleanup test tasks
  await mockRequest('DELETE', `/api/tasks/${createdTask.id}`, null, adminToken);
  await mockRequest('DELETE', `/api/tasks/${firstWarnTask.data.task.id}`, null, adminToken);
  await mockRequest('DELETE', `/api/tasks/${yellowWarnTask.data.task.id}`, null, adminToken);
  await mockRequest('DELETE', `/api/tasks/${redWarnTask.data.task.id}`, null, adminToken);
  await mockRequest('DELETE', `/api/tasks/${overdueTask.data.task.id}`, null, adminToken);

  console.log('\n===============================================================');
  console.log('   ALL RESTRUCTURED TASK MANAGEMENT TESTS PASSED (100%)!       ');
  console.log('===============================================================');
}

runTests().catch(err => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
