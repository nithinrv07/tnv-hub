// In-process mock test suite for TNV Event Management & Volunteer Coordination
const EventEmitter = require('events');
const serverApp = require('../server.js');

function mockRequest(method, urlPath, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = urlPath;
    req.headers = {
      host: 'localhost:3000',
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...headers
    };

    let statusCode = 200;
    let resHeaders = {};
    let responseData = '';
    const chunks = [];

    const res = {
      writeHead(code, h) {
        statusCode = code;
        if (h) {
          Object.entries(h).forEach(([k, v]) => {
            resHeaders[String(k).toLowerCase()] = v;
          });
        }
      },
      setHeader(name, val) {
        resHeaders[name.toLowerCase()] = val;
      },
      end(chunk) {
        if (chunk) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
          chunks.push(buf);
          responseData += buf.toString('utf8');
        }
        let parsed;
        try {
          parsed = JSON.parse(responseData);
        } catch (_e) {
          parsed = responseData;
        }
        resolve({ status: statusCode, data: parsed, headers: resHeaders, raw: Buffer.concat(chunks) });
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

async function runTests() {
  console.log('===============================================================');
  console.log('   TESTING TNV EVENT MANAGEMENT & VOLUNTEER COORDINATION       ');
  console.log('===============================================================');

  // Ensure clean test isolation
  const os = require('os');
  const path = require('path');
  const fs = require('fs');
  const tmpEventsFile = path.join(os.tmpdir(), 'tnv_sync_events.json');
  if (fs.existsSync(tmpEventsFile)) {
    try { fs.unlinkSync(tmpEventsFile); } catch (_e) {}
  }

  // 1. Initial State: Zero dummy seed data
  console.log('\n[TEST 1] Verifying ZERO dummy seed data in events...');
  const initialRes = await mockRequest('GET', '/api/events');
  if (initialRes.status !== 200 || !initialRes.data.ok || initialRes.data.events.length !== 0) {
    throw new Error(`Expected exactly 0 initial events, found ${initialRes.data?.events?.length}`);
  }
  console.log('✓ inMemoryEvents is completely empty (zero dummy seed data).');

  // 2. Set up Master Admin & Volunteer sessions
  console.log('\n[TEST 2] Setting up Master Admin & Volunteer authentication sessions...');
  // Master Admin login
  const adminLogin = await mockRequest('POST', '/api/login', {
    username: 'masteradmin',
    password: process.env.ADMIN_PASSWORD || 'AdminPassword2026!'
  });
  const adminToken = adminLogin.data.session?.access_token || adminLogin.data.token;
  if (adminLogin.status !== 200 || !adminToken) {
    throw new Error(`Master admin login failed: ${JSON.stringify(adminLogin)}`);
  }
  const adminHeaders = { authorization: `Bearer ${adminToken}` };
  console.log('✓ Master Admin logged in successfully.');

  // Create & approve Volunteer 1
  const vol1Username = 'kavitha_' + Math.floor(1000 + Math.random() * 9000);
  const reg1 = await mockRequest('POST', '/api/register', {
    full_name: 'Kavitha S',
    username: vol1Username,
    email: `${vol1Username}@tnv.org`,
    phone: '9840111111',
    password: 'VolunteerPass2026!',
    id_consent: true,
    company_area: 'Adyar',
    aadhaar: '123412341234',
    district_id: 3,
    district_name: 'Chennai',
    wing_name: 'Youth Wing',
    wing_to_join: 'Youth Wing - Environmental & Tree Plantation',
    preferred_designation: 'Active Volunteer',
    dob: '1998-05-15',
    blood_group: 'O+',
    gender: 'Female',
    marital_status: 'Single',
    occupation: 'Teacher',
    address: '12 Anna Salai, Chennai',
    pincode: '600002',
    previous_experience: 'Fresher / First time volunteer',
    past_field_work: ['fresher'],
    terms_accepted: true
  });
  if ((reg1.status !== 200 && reg1.status !== 201) || !reg1.data?.user?.id) {
    throw new Error(`Volunteer 1 registration failed: ${JSON.stringify(reg1)}`);
  }
  await mockRequest('POST', '/api/admin/approve', {
    profile_id: reg1.data.user.id,
    role: 'volunteer',
    wing_id: 1
  }, adminHeaders);

  const vol1Login = await mockRequest('POST', '/api/login', {
    username: vol1Username,
    password: 'VolunteerPass2026!'
  });
  const vol1Token = vol1Login.data.session?.access_token || vol1Login.data.token;
  const vol1Headers = { authorization: `Bearer ${vol1Token}` };

  // Create & approve Volunteer 2
  const vol2Username = 'sarav_' + Math.floor(1000 + Math.random() * 9000);
  const reg2 = await mockRequest('POST', '/api/register', {
    full_name: 'Saravanan M',
    username: vol2Username,
    email: `${vol2Username}@tnv.org`,
    phone: '9840222222',
    password: 'VolunteerPass2026!',
    id_consent: true,
    company_area: 'Adyar',
    aadhaar: '567856785678',
    district_id: 3,
    district_name: 'Chennai',
    wing_name: 'Youth Wing',
    wing_to_join: 'Youth Wing - Environmental & Tree Plantation',
    preferred_designation: 'Active Volunteer',
    dob: '1995-08-20',
    blood_group: 'A+',
    gender: 'Male',
    marital_status: 'Single',
    occupation: 'Engineer',
    address: '44 T Nagar, Chennai',
    pincode: '600017',
    previous_experience: 'Fresher / First time volunteer',
    past_field_work: ['fresher'],
    terms_accepted: true
  });
  if ((reg2.status !== 200 && reg2.status !== 201) || !reg2.data?.user?.id) {
    throw new Error(`Volunteer 2 registration failed: ${JSON.stringify(reg2)}`);
  }
  await mockRequest('POST', '/api/admin/approve', {
    profile_id: reg2.data.user.id,
    role: 'volunteer',
    wing_id: 1
  }, adminHeaders);

  const vol2Login = await mockRequest('POST', '/api/login', {
    username: vol2Username,
    password: 'VolunteerPass2026!'
  });
  const vol2Token = vol2Login.data.session?.access_token || vol2Login.data.token;
  const vol2Headers = { authorization: `Bearer ${vol2Token}` };
  console.log('✓ Volunteer 1 and Volunteer 2 accounts created and authenticated.');

  // 3. Master Admin creates an event
  console.log('\n[TEST 3] Master Admin creates Event (Capacity: 2, Status: Published)...');
  const createEvt = await mockRequest('POST', '/api/events', {
    title: 'Marina Beach Eco Cleaning Drive',
    description: 'Cleanliness and plastic abatement rally at Marina Beach.',
    district: 'Chennai',
    venue: 'Marina Beach Service Road, Chennai',
    wing: 'Youth Wing',
    start_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    end_date: new Date(Date.now() + 86400000 * 2).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    start_time: '06:30',
    end_time: '23:59',
    capacity: 2,
    status: 'Published',
    organizer_name: 'Master Administrator',
    organizer_contact: '+91 98401 99999'
  }, adminHeaders);

  if (createEvt.status !== 201 || !createEvt.data.event?.id) {
    throw new Error(`Event creation failed: ${JSON.stringify(createEvt)}`);
  }
  const eventId = createEvt.data.event.id;
  console.log(`✓ Event created successfully with ID: ${eventId}`);

  // 4. Registered Member proposes an event -> Created with status 'Pending Approval'
  console.log('\n[TEST 4] Registered Volunteer creates event proposal -> Pending Approval...');
  const memberProposal = await mockRequest('POST', '/api/events', {
    title: 'Beach Cleanup & Turtle Protection Drive',
    category: 'Climate and environment',
    department: 'Environment, Sustainability & Ecological Restoration Department',
    description: 'Volunteer beach cleaning drive in Besant Nagar.',
    district: 'Chennai',
    venue: 'Besant Nagar Beach, Chennai',
    start_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    end_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    start_time: '06:00',
    end_time: '23:59',
    organisers: [
      { name: 'Kavitha S', designation: 'Lead Coordinator', phone: '9840111111', email: `${vol1Username}@tnv.org` },
      { name: 'Ravi Kumar', designation: 'Co-Lead', phone: '9840222222', email: 'ravi@tnv.org' }
    ],
    guests: [
      { name: 'Dr. S. Sundar', designation: 'District Forest Officer' }
    ]
  }, vol1Headers);

  if (memberProposal.status !== 201 || memberProposal.data.event?.status !== 'Pending Approval') {
    throw new Error(`Expected 201 Pending Approval for member proposal, got status=${memberProposal.status}, body=${JSON.stringify(memberProposal.data)}`);
  }
  const propEventId = memberProposal.data.event.id;
  console.log(`✓ Member event created with status Pending Approval (ID: ${propEventId}).`);

  // 4b. Master Admin reviews and approves the proposal
  console.log('\n[TEST 4b] Master Admin approves event proposal -> Generates scanner credentials & publishes...');
  const approveRes = await mockRequest('PATCH', `/api/events/${propEventId}/review`, {
    action: 'approve'
  }, adminHeaders);

  if (approveRes.status !== 200 || !approveRes.data.ok) {
    throw new Error(`Approval failed: ${JSON.stringify(approveRes)}`);
  }
  const approvedEvt = approveRes.data.event;
  if (!approvedEvt.scanner_username || !approvedEvt.scanner_password) {
    throw new Error(`Scanner credentials were not generated upon approval: ${JSON.stringify(approvedEvt)}`);
  }
  console.log(`✓ Proposal approved. Scanner Login: ${approvedEvt.scanner_username} / ${approvedEvt.scanner_password}`);

  // 4c. Master Admin tests rejection on another proposal
  console.log('\n[TEST 4c] Testing Master Admin rejection with reason on a secondary proposal...');
  const prop2 = await mockRequest('POST', '/api/events', {
    title: 'Duplicate Marathon Drive',
    district: 'Chennai',
    venue: 'Island Grounds, Chennai',
    description: 'Secondary marathon coordination drive across central Chennai.',
    start_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    organisers: [
      { name: 'Kavitha S', phone: '9840111111' },
      { name: 'Ravi Kumar', phone: '9840222222' }
    ]
  }, vol1Headers);
  const prop2Id = prop2.data.event?.id;
  const rejectRes = await mockRequest('PATCH', `/api/events/${prop2Id}/review`, {
    action: 'reject',
    reason: 'Schedule conflict with state youth convention'
  }, adminHeaders);
  if (rejectRes.status !== 200 || rejectRes.data.event?.status !== 'Rejected' || rejectRes.data.event?.rejection_reason !== 'Schedule conflict with state youth convention') {
    throw new Error(`Rejection test failed: ${JSON.stringify(rejectRes)}`);
  }
  console.log('✓ Rejection properly recorded reason and status "Rejected".');

  // 5. Volunteer 1 views events feed (checking is_registered: false on eventId)
  console.log('\n[TEST 5] Volunteer 1 views events feed (checking is_registered: false)...');
  const feedBefore = await mockRequest('GET', '/api/events', null, vol1Headers);
  if (feedBefore.status !== 200) {
    throw new Error(`Feed fetch failed: ${JSON.stringify(feedBefore)}`);
  }
  const evtBefore = feedBefore.data.events.find(e => e.id === eventId);
  if (!evtBefore || evtBefore.is_registered !== false || evtBefore.registered_count !== 0) {
    throw new Error(`Expected is_registered: false and registered_count: 0, got: ${JSON.stringify(evtBefore)}`);
  }
  console.log('✓ Event is listed with is_registered: false and registered_count: 0.');

  // 6. Volunteer 1 clicks "Volunteer Now" (POST /api/events/:id/register)
  console.log('\n[TEST 6] Volunteer 1 registers by clicking "Volunteer Now"...');
  const reg1Res = await mockRequest('POST', `/api/events/${eventId}/register`, {
    name: 'Kavitha S',
    email: `${vol1Username}@tnv.org`,
    phone: '9840111111'
  }, vol1Headers);
  if (reg1Res.status !== 200 || !reg1Res.data.ok || reg1Res.data.registered_count !== 1 || reg1Res.data.is_registered !== true) {
    throw new Error(`Volunteer 1 registration failed: ${JSON.stringify(reg1Res)}`);
  }
  console.log(`✓ Volunteer 1 registered: count=${reg1Res.data.registered_count}, is_registered=true`);

  // 7. Volunteer 1 queries events feed again -> is_registered should be true
  console.log('\n[TEST 7] Volunteer 1 queries feed after registering...');
  const feedAfter = await mockRequest('GET', '/api/events', null, vol1Headers);
  const evtAfter = feedAfter.data.events.find(e => e.id === eventId);
  if (!evtAfter || evtAfter.is_registered !== true || evtAfter.registered_count !== 1) {
    throw new Error(`Expected is_registered: true and count: 1, got: ${JSON.stringify(evtAfter)}`);
  }
  console.log('✓ Volunteer 1 feed now reflects is_registered: true and registered_count: 1.');

  // 8. Volunteer 2 queries feed -> is_registered should be false
  console.log('\n[TEST 8] Volunteer 2 queries feed (should be is_registered: false)...');
  const feedVol2 = await mockRequest('GET', '/api/events', null, vol2Headers);
  const evtVol2 = feedVol2.data.events.find(e => e.id === eventId);
  if (!evtVol2 || evtVol2.is_registered !== false || evtVol2.registered_count !== 1) {
    throw new Error(`Expected is_registered: false for Vol 2, got: ${JSON.stringify(evtVol2)}`);
  }
  console.log('✓ Volunteer 2 feed correctly shows is_registered: false, while count: 1.');

  // 9. Volunteer 1 attempts duplicate registration -> should be rejected with 409 Conflict
  console.log('\n[TEST 9] Volunteer 1 attempts duplicate registration...');
  const dupReg = await mockRequest('POST', `/api/events/${eventId}/register`, {
    name: 'Kavitha S',
    email: `${vol1Username}@tnv.org`,
    phone: '9840111111'
  }, vol1Headers);
  if (dupReg.status !== 409 || dupReg.data.ok !== false) {
    throw new Error(`Expected 409 Conflict for duplicate registration, got: ${JSON.stringify(dupReg)}`);
  }
  console.log('✓ Duplicate registration correctly rejected with 409 Conflict.');

  // 10. Volunteer 2 registers -> fills event to capacity (2 / 2)
  console.log('\n[TEST 10] Volunteer 2 registers (fills event to capacity 2/2)...');
  const reg2Res = await mockRequest('POST', `/api/events/${eventId}/register`, {
    name: 'Saravanan M',
    email: `${vol2Username}@tnv.org`,
    phone: '9840222222'
  }, vol2Headers);
  if (reg2Res.status !== 200 || reg2Res.data.registered_count !== 2) {
    throw new Error(`Volunteer 2 registration failed: ${JSON.stringify(reg2Res)}`);
  }
  console.log('✓ Volunteer 2 registered successfully. Event is now at capacity.');

  // 11a. Missing required registration fields returns 400
  console.log('\n[TEST 11a] Incomplete temporary registration returns 400 Bad Request...');
  const incompleteReg = await mockRequest('POST', `/api/events/${eventId}/register`, {});
  if (incompleteReg.status !== 400) {
    throw new Error(`Expected 400 Bad Request for incomplete registration, got: ${JSON.stringify(incompleteReg)}`);
  }
  console.log('✓ Missing fields rejected with 400.');

  // 11b. Third volunteer attempts registration on full event -> rejected
  console.log('\n[TEST 11b] Third registration attempts on full event...');
  const vol3Username = 'anand_' + Math.floor(1000 + Math.random() * 9000);
  const fullReg = await mockRequest('POST', `/api/events/${eventId}/register`, {
    name: 'Anand Kumar',
    email: `${vol3Username}@tnv.org`,
    phone: '9840333333',
    district: 'Chennai'
  });
  if (fullReg.status !== 400 || !fullReg.data.error.includes('capacity')) {
    throw new Error(`Expected 400 Bad Request capacity reached, got: ${JSON.stringify(fullReg)}`);
  }
  console.log('✓ Capacity limit enforced correctly: rejected with 400 Bad Request.');

  // 11c. Multi-ticket visitor registration on the approved proposal event
  console.log('\n[TEST 11c] Registering temporary visitor with district, emergency phone, address, and 2 extra members with emails...');
  const badEmergency = await mockRequest('POST', `/api/events/${propEventId}/register`, {
    name: 'Deepak Raj',
    email: 'deepak.raj@example.com',
    phone: '9840999888',
    district: 'Chennai',
    emergency_phone: '9840999888'
  });
  if (badEmergency.status !== 400) {
    throw new Error(`Expected 400 when emergency_phone equals primary phone, got: ${JSON.stringify(badEmergency)}`);
  }

  const multiReg = await mockRequest('POST', `/api/events/${propEventId}/register`, {
    name: 'Deepak Raj',
    email: 'deepak.raj@example.com',
    phone: '9840999888',
    district: 'Chennai',
    emergency_phone: '9840888111',
    address: '10 Cathedral Road, Chennai',
    extra_members: [
      { name: 'Karthik Raj', phone: '9840999777', email: 'karthik@example.com' },
      { name: 'Meena Raj', phone: '9840999666', email: 'meena@example.com' }
    ]
  });
  if (multiReg.status !== 200 || multiReg.data.attendees?.length !== 3) {
    throw new Error(`Expected 3 tickets generated, got: ${JSON.stringify(multiReg)}`);
  }
  const primaryTicket = multiReg.data.attendees[0];
  if (multiReg.data.attendees[1].email !== 'karthik@example.com') {
    throw new Error(`Expected extra member email karthik@example.com, got ${multiReg.data.attendees[1].email}`);
  }
  console.log(`✓ Generated 3 tickets with district/emergency/address/extra emails. Primary Ticket: ${primaryTicket.ticket_id}`);

  // 11d. Pass lookup by phone number ("Show QR if already registered")
  console.log('\n[TEST 11d] Looking up QR passes by registered phone number...');
  const passLookup = await mockRequest('GET', `/api/events/${propEventId}/pass-lookup?phone=9840999888`);
  if (passLookup.status !== 200 || !passLookup.data.ok || passLookup.data.attendees?.length !== 3) {
    throw new Error(`Pass lookup by phone failed: ${JSON.stringify(passLookup)}`);
  }
  console.log('✓ Pass lookup returned all 3 QR tickets for registered phone.');

  // 12. Scanner Login & Check-in using generated credentials
  console.log('\n[TEST 12] Scanner login & QR ticket check-in...');
  const scannerLoginRes = await mockRequest('POST', `/api/events/${propEventId}/scanner-login`, {
    username: approvedEvt.scanner_username,
    password: approvedEvt.scanner_password
  });
  if (scannerLoginRes.status !== 200 || !scannerLoginRes.data.scanner_token) {
    throw new Error(`Scanner login failed: ${JSON.stringify(scannerLoginRes)}`);
  }
  const scannerHeaders = { authorization: `Bearer ${scannerLoginRes.data.scanner_token}` };
  console.log('✓ Scanner credentials authenticated successfully.');

  const checkinRes = await mockRequest('POST', `/api/events/${propEventId}/checkin`, {
    ticket_id: primaryTicket.ticket_id
  }, scannerHeaders);
  if (
    checkinRes.status !== 200 ||
    !checkinRes.data.attendee?.checked_in ||
    checkinRes.data.attendee?.email !== 'deepak.raj@example.com' ||
    checkinRes.data.attendee?.emergency_phone !== '9840888111' ||
    checkinRes.data.attendee?.group_attendees?.length !== 3
  ) {
    throw new Error(`Check-in failed or missing contact/group fields: ${JSON.stringify(checkinRes)}`);
  }
  const liveRosterAfterScan = await mockRequest('GET', `/api/events/${propEventId}/participants`, null, adminHeaders);
  if (liveRosterAfterScan.status !== 200 || liveRosterAfterScan.data.checked_in_count !== 1) {
    throw new Error(`Expected checked_in_count=1 immediately on Master Admin participants roster, got: ${JSON.stringify(liveRosterAfterScan)}`);
  }
  console.log(`✓ Participant ${primaryTicket.name} checked in with email/emergency contact and reflected immediately in admin roster!`);

  // 13. Checkout flow with Star Rating & Feedback
  console.log('\n[TEST 13] Participant Checkout with 5-star rating & feedback...');
  // Open checkout manually via scanner
  await mockRequest('POST', `/api/events/${propEventId}/checkout-toggle`, { open: true }, scannerHeaders);

  const checkoutRes = await mockRequest('POST', `/api/events/${propEventId}/checkout`, {
    phone: '9840999888',
    rating: 5,
    feedback: 'Incredible initiative! Well organised.'
  });
  if (checkoutRes.status !== 200 || !checkoutRes.data.ok) {
    throw new Error(`Checkout failed: ${JSON.stringify(checkoutRes)}`);
  }
  console.log('✓ Participant checkout and feedback recorded successfully.');

  // 13b. Strict Checkout Window test (closing checkout blocks submissions)
  console.log('\n[TEST 13b] Strict Checkout Window: closing toggle blocks checkouts...');
  const secondTicket = multiReg.data.attendees[1];
  await mockRequest('POST', `/api/events/${propEventId}/checkout-toggle`, { open: false }, scannerHeaders);
  const checkoutClosed = await mockRequest('POST', `/api/events/${propEventId}/checkout`, {
    ticket_id: secondTicket.ticket_id,
    rating: 4,
    feedback: 'Good'
  });
  if (checkoutClosed.status !== 400) {
    throw new Error(`Expected 400 when checkout is closed, got: ${JSON.stringify(checkoutClosed)}`);
  }
  console.log('✓ Checkout strictly blocked when checkout window is closed (400).');

  // Re-open checkout and complete second ticket
  await mockRequest('POST', `/api/events/${propEventId}/checkout-toggle`, { open: true }, scannerHeaders);
  const checkoutReopened = await mockRequest('POST', `/api/events/${propEventId}/checkout`, {
    ticket_id: secondTicket.ticket_id,
    rating: 4,
    feedback: 'Great coordination!'
  });
  if (checkoutReopened.status !== 200 || !checkoutReopened.data.ok) {
    throw new Error(`Expected successful checkout on reopen, got: ${JSON.stringify(checkoutReopened)}`);
  }
  console.log(`✓ Reopened checkout succeeded. Event average rating: ${checkoutReopened.data.average_rating}`);

  // 14. Organiser uploads completion report
  console.log('\n[TEST 14] Organiser uploads event completion report with 4 photos...');
  const reportRes = await mockRequest('POST', `/api/events/${propEventId}/report`, {
    photos: ['data:image/png;base64,mock1', 'data:image/png;base64,mock2', 'data:image/png;base64,mock3', 'data:image/png;base64,mock4'],
    overview: 'The beach cleanup gathered over 300kg of marine debris with passionate volunteers.'
  }, vol1Headers);
  if (reportRes.status !== 200 || !reportRes.data.report) {
    throw new Error(`Report upload failed: ${JSON.stringify(reportRes)}`);
  }
  console.log('✓ Event completion report and metrics saved successfully.');

  // 14b. Master Admin configures and publishes certificate template, then verifies participant lookup
  console.log('\n[TEST 14b] Master Admin publishes certificate template & tests dual participant lookup...');
  const tRes = await mockRequest('POST', '/api/certificates/templates', {
    eventId: propEventId,
    imageBase64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    imageName: 'test-template.png',
    namePosition: { x: 50, y: 50, fontSize: 24, fontColor: '#000000' },
    qrPosition: { x: 200, y: 200, size: 80 }
  }, adminHeaders);
  if (tRes.status !== 200) {
    throw new Error(`Failed to save certificate template: ${JSON.stringify(tRes)}`);
  }
  const pRes = await mockRequest('POST', `/api/certificates/templates/${propEventId}/publish`, {}, adminHeaders);
  if (pRes.status !== 200) {
    throw new Error(`Failed to publish certificate template: ${JSON.stringify(pRes)}`);
  }

  // Checked-out Deepak Raj should be eligible
  const certEligible = await mockRequest('GET', `/api/events/${propEventId}/certificates/lookup?ticket_id=${primaryTicket.ticket_id}`);
  if (certEligible.status !== 200 || !certEligible.data.eligible) {
    throw new Error(`Expected eligible certificate for checked-out participant, got: ${JSON.stringify(certEligible)}`);
  }
  console.log('✓ Checked-out attendee is eligible for certificate download.');

  // Unchecked-out third ticket (Manoj Raj) should be rejected with 403
  const thirdTicket = multiReg.data.attendees[2];
  const certBlocked = await mockRequest('GET', `/api/events/${propEventId}/certificates/lookup?ticket_id=${thirdTicket.ticket_id}`);
  if (certBlocked.status !== 403) {
    throw new Error(`Expected 403 for unchecked-out participant, got: ${JSON.stringify(certBlocked)}`);
  }
  console.log('✓ Unchecked-out attendee correctly blocked from certificate download (403).');

  // Concluded event checkout verification (Rule: checkout NEVER open after event end date/time or after completion)
  console.log('\n[TEST 14c] Verifying completed & past events strictly forbid opening checkout...');
  const toggleCompleted = await mockRequest('POST', `/api/events/${propEventId}/checkout-toggle`, { open: true }, scannerHeaders);
  if (toggleCompleted.status !== 400) {
    throw new Error(`Expected 400 when toggling open checkout on completed event, got: ${toggleCompleted.status}`);
  }
  console.log('✓ Toggling open checkout on completed event correctly rejected with 400.');

  const pastEventRes = await mockRequest('POST', '/api/events', {
    title: 'Past Concluded Event',
    category: 'Education',
    department: 'Education & Skill Development Department',
    district: 'Chennai',
    venue: 'Anna University',
    description: 'Archival completed volunteer leadership seminar.',
    status: 'Completed',
    start_date: '2026-11-10',
    end_date: '2026-11-10',
    start_time: '09:00',
    end_time: '12:00',
    capacity: 50,
    organisers: [
      { name: 'Leader One', phone: '9840111111' },
      { name: 'Leader Two', phone: '9840222222' }
    ]
  }, adminHeaders);
  const pastEventId = pastEventRes.data.event.id;

  const pastEvtCheck = await mockRequest('GET', `/api/events/${pastEventId}`);
  if (pastEvtCheck.data.event.is_checkout_open) {
    throw new Error(`Expected is_checkout_open: false for past event, got true`);
  }
  if (pastEvtCheck.data.event.status !== 'Completed') {
    throw new Error(`Expected status: Completed for past event, got ${pastEvtCheck.data.event.status}`);
  }

  const togglePast = await mockRequest('POST', `/api/events/${pastEventId}/checkout-toggle`, { open: true }, adminHeaders);
  if (togglePast.status !== 400) {
    throw new Error(`Expected 400 when toggling open checkout on completed event, got: ${togglePast.status}`);
  }

  const checkoutPast = await mockRequest('POST', `/api/events/${pastEventId}/checkout`, {
    ticket_id: 'tkt-test-past',
    rating: 5,
    feedback: 'Past'
  });
  if (checkoutPast.status !== 400) {
    throw new Error(`Expected 400 when submitting checkout on past event, got: ${checkoutPast.status}`);
  }
  console.log('✓ Past concluded event strictly closes and rejects checkout.');

  // 14d. Minimum 2 organizers required for member proposal
  console.log('\n[TEST 14d] Rule 4: Event creation requires at least 2 organizers...');
  const singleOrgProposal = await mockRequest('POST', '/api/events', {
    title: 'Solo Organizer Event',
    district: 'Chennai',
    venue: 'TNV Hall, Chennai',
    description: 'Single organizer test event proposal description.',
    start_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    organisers: [{ name: 'Solo Leader', phone: '9840111111' }]
  }, vol1Headers);
  if (singleOrgProposal.status !== 400 || !singleOrgProposal.data.error.includes('2 organisers')) {
    throw new Error(`Expected 400 requiring 2 organizers, got: ${JSON.stringify(singleOrgProposal)}`);
  }
  console.log('✓ Proposal with fewer than 2 organizers correctly rejected with 400.');

  // 14e. Capacity 0 (unlimited), Google Drive URL normalization, Organiser Search & Portfolio Points
  console.log('\n[TEST 14e] Verifying capacity=0 unlimited, Google Drive normalization, organiser search & portfolio points...');
  const orgSearch = await mockRequest('GET', `/api/events/organisers/search?search=Kavitha`, null, adminHeaders);
  if (orgSearch.status !== 200 || !Array.isArray(orgSearch.data.volunteers) || orgSearch.data.volunteers.length === 0) {
    throw new Error(`Organiser search failed: ${JSON.stringify(orgSearch)}`);
  }

  const tomorrowStr = new Date(Date.now() + 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const unlimitedEvtRes = await mockRequest('POST', '/api/events', {
    title: 'Unlimited Drive with Points',
    district: 'Madurai',
    venue: 'Race Course Grounds, Madurai',
    description: 'Statewide unlimited volunteer drive with portfolio completion points.',
    capacity: 0,
    points: 75,
    image_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
    start_date: tomorrowStr,
    end_date: tomorrowStr,
    start_time: '09:00',
    end_time: '17:00',
    organisers: [
      { name: 'Kavitha S', phone: '9840111111', email: `${vol1Username}@tnv.org` },
      { name: 'Saravanan M', phone: '9840222222', email: `${vol2Username}@tnv.org` }
    ]
  }, adminHeaders);
  if (unlimitedEvtRes.status !== 201 || unlimitedEvtRes.data.event?.capacity !== 0) {
    throw new Error(`Expected capacity=0 on unlimited event, got: ${JSON.stringify(unlimitedEvtRes)}`);
  }
  if (!unlimitedEvtRes.data.event.image_url.includes('drive.google.com/thumbnail?id=1AbCdEfGhIjKlMnOpQrStUvWxYz')) {
    throw new Error(`Expected normalized Google Drive thumbnail URL, got: ${unlimitedEvtRes.data.event.image_url}`);
  }
  const unlimitedEvtId = unlimitedEvtRes.data.event.id;

  const vol1UnlimReg = await mockRequest('POST', `/api/events/${unlimitedEvtId}/register`, {
    name: 'Kavitha S',
    email: `${vol1Username}@tnv.org`,
    phone: '9840111111',
    district: 'Madurai'
  }, vol1Headers);
  if (vol1UnlimReg.status !== 200 || !vol1UnlimReg.data.attendees?.[0]?.ticket_id) {
    throw new Error(`Failed registration on unlimited event: ${JSON.stringify(vol1UnlimReg)}`);
  }
  await mockRequest('POST', `/api/events/${unlimitedEvtId}/checkin`, {
    ticket_id: vol1UnlimReg.data.attendees[0].ticket_id
  }, adminHeaders);
  await mockRequest('PATCH', `/api/events/${unlimitedEvtId}/status`, { status: 'Completed' }, adminHeaders);

  const vol1ProfileRes = await mockRequest('GET', '/api/me', null, vol1Headers);
  const vol1TnvId = vol1ProfileRes.data?.profile?.tnv_id;
  if (vol1TnvId) {
    const slug = `kavitha-s-${String(vol1TnvId).toLowerCase()}`;
    const portRes = await mockRequest('GET', `/api/portfolio/${slug}`);
    if (portRes.status !== 200 || (portRes.data.portfolio?.stats?.points || 0) < 75) {
      throw new Error(`Expected >= 75 event points on portfolio, got: ${JSON.stringify(portRes)}`);
    }
  }
  console.log('✓ Capacity=0, Drive URL normalization, organiser search, and completion points verified.');

  // 15. Master Admin views volunteer roster
  console.log('\n[TEST 15] Master Admin inspects registered volunteers roster...');
  const rosterRes = await mockRequest('GET', `/api/events/${eventId}/participants`, null, adminHeaders);
  if (rosterRes.status !== 200 || !rosterRes.data.ok || rosterRes.data.total !== 2) {
    throw new Error(`Failed to get participants roster: ${JSON.stringify(rosterRes)}`);
  }
  console.log('✓ Master Admin retrieved roster with 2 registered volunteers.');

  // 16. Delete event and verify cascade deletion of registrations
  console.log('\n[TEST 16] Master Admin deletes event (cascading registrations)...');
  const delRes = await mockRequest('DELETE', `/api/events/${eventId}`, null, adminHeaders);
  if (delRes.status !== 200 || !delRes.data.ok) {
    throw new Error(`Event deletion failed: ${JSON.stringify(delRes)}`);
  }
  const check404 = await mockRequest('GET', `/api/events/${eventId}`);
  if (check404.status !== 404) {
    throw new Error(`Expected 404 after deletion, got ${check404.status}`);
  }
  console.log('✓ Event deleted and 404 verified.');

  // 17. Master Admin Bulk Excel Import, Email Dispatch, Capacity Enforcement & Full Flow
  console.log('\n[TEST 17] Master Admin bulk Excel import + emails + check-in/checkout/certificate...');
  const bulkEvtRes = await mockRequest('POST', '/api/events', {
    title: 'Bulk Excel Imported Event',
    district: 'Coimbatore',
    venue: 'CODISSIA Grounds',
    description: 'Regional community coordination summit in Coimbatore.',
    capacity: 4,
    start_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    end_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    start_time: '00:05',
    end_time: '23:59',
    organisers: [
      { name: 'Kavitha S', phone: '9840111111', email: `${vol1Username}@tnv.org` },
      { name: 'Saravanan M', phone: '9840222222', email: `${vol2Username}@tnv.org` }
    ]
  }, adminHeaders);
  if (bulkEvtRes.status !== 201 || !bulkEvtRes.data.event?.id) {
    throw new Error(`Failed creating bulk test event: ${JSON.stringify(bulkEvtRes)}`);
  }
  const bulkEvtId = bulkEvtRes.data.event.id;

  // Non-admin must be blocked (403)
  const nonAdminBulk = await mockRequest('POST', `/api/events/${bulkEvtId}/bulk-import`, {
    registrations: [{ name: 'Unauth', phone: '9000011111', email: 'u@test.com', district: 'Chennai' }]
  }, vol1Headers);
  if (nonAdminBulk.status !== 403) {
    throw new Error(`Expected 403 for non-admin bulk import, got: ${nonAdminBulk.status}`);
  }

  // Upload batch: 1 TNV member + 1 companion (distinct email), 1 non-member, 1 duplicate
  const bulkRes = await mockRequest('POST', `/api/events/${bulkEvtId}/bulk-import`, {
    registrations: [
      {
        rowNumber: 2,
        name: 'Saravanan Member',
        phone: '9840222222',
        email: `${vol2Username}@tnv.org`,
        district: 'Coimbatore',
        emergency_phone: '9840999888',
        address: 'RS Puram, Coimbatore',
        extra_members: [
          { name: 'Priya Excel', phone: '9888001122', email: 'priya.excel@example.com' }
        ]
      },
      {
        rowNumber: 3,
        name: 'Suresh Guest',
        phone: '9777001122',
        email: 'suresh.guest@example.com',
        district: 'Erode',
        emergency_phone: '9777009988',
        address: 'Perundurai Rd, Erode'
      },
      {
        rowNumber: 4,
        name: 'Duplicate Row',
        phone: '9840222222',
        email: `${vol2Username}@tnv.org`,
        district: 'Coimbatore'
      }
    ]
  }, adminHeaders);

  if (
    bulkRes.status !== 200 ||
    bulkRes.data.added_registrations !== 2 ||
    bulkRes.data.added_attendees !== 3 ||
    bulkRes.data.linked_members !== 1 ||
    bulkRes.data.skipped_duplicates?.length !== 1 ||
    bulkRes.data.email_summary?.total !== 3
  ) {
    throw new Error(`Bulk import counts mismatch: ${JSON.stringify(bulkRes)}`);
  }

  // Strict capacity enforcement: remaining capacity is 4 - 3 = 1; uploading 2 spots must fail with 400
  const capOverflowRes = await mockRequest('POST', `/api/events/${bulkEvtId}/bulk-import`, {
    registrations: [
      { rowNumber: 2, name: 'Extra 1', phone: '9666001122', email: 'e1@example.com', district: 'Salem' },
      { rowNumber: 3, name: 'Extra 2', phone: '9666001133', email: 'e2@example.com', district: 'Salem' }
    ]
  }, adminHeaders);
  if (capOverflowRes.status !== 400) {
    throw new Error(`Expected 400 for bulk capacity overflow, got: ${capOverflowRes.status}`);
  }

  // Verify roster retrieval & distinct ticket_ids -> Check-In -> Checkout -> Certificate Lookup
  const bulkRosterRes = await mockRequest('GET', `/api/events/${bulkEvtId}/participants`, null, adminHeaders);
  const compReg = bulkRosterRes.data.participants.find(p => p.volunteer_email === `${vol2Username}@tnv.org`);
  const priyaAtt = compReg?.attendees?.find(a => a.name === 'Priya Excel');
  if (!compReg || !compReg.user_id || compReg.is_temporary !== false || !priyaAtt?.ticket_id) {
    throw new Error(`Expected linked member & companion ticket in roster: ${JSON.stringify(compReg)}`);
  }

  const bulkCheckin = await mockRequest('POST', `/api/events/${bulkEvtId}/checkin`, {
    ticket_id: priyaAtt.ticket_id
  }, adminHeaders);
  if (bulkCheckin.status !== 200 || bulkCheckin.data.attendee?.email !== 'priya.excel@example.com') {
    throw new Error(`Bulk companion check-in failed: ${JSON.stringify(bulkCheckin)}`);
  }

  await mockRequest('POST', `/api/events/${bulkEvtId}/checkout-toggle`, { open: true }, adminHeaders);
  const bulkCheckout = await mockRequest('POST', `/api/events/${bulkEvtId}/checkout`, {
    ticket_id: priyaAtt.ticket_id,
    rating: 5,
    feedback: 'Seamless Excel onboarding!'
  });
  if (bulkCheckout.status !== 200 || !bulkCheckout.data.ok) {
    throw new Error(`Bulk companion checkout failed: ${JSON.stringify(bulkCheckout)}`);
  }

  // Publish certificate template for bulkEvtId and look up certificate
  const bulkTmplRes = await mockRequest('POST', '/api/certificates/templates', {
    eventId: bulkEvtId,
    imageBase64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    imageName: 'bulk-template.png',
    namePosition: { x: 50, y: 50, fontSize: 24, fontColor: '#000000' },
    qrPosition: { x: 200, y: 200, size: 80 }
  }, adminHeaders);
  if (bulkTmplRes.status !== 200) {
    throw new Error(`Failed to create certificate template for bulkEvtId: ${JSON.stringify(bulkTmplRes)}`);
  }
  const bulkPubRes = await mockRequest('POST', `/api/certificates/templates/${bulkEvtId}/publish`, {}, adminHeaders);
  if (bulkPubRes.status !== 200) {
    throw new Error(`Failed to publish certificate template for bulkEvtId: ${JSON.stringify(bulkPubRes)}`);
  }

  const bulkCertLookup = await mockRequest(
    'GET',
    `/api/events/${bulkEvtId}/certificates/lookup?ticket_id=${encodeURIComponent(priyaAtt.ticket_id)}`
  );
  if (bulkCertLookup.status !== 200 || !bulkCertLookup.data.eligible) {
    throw new Error(`Bulk companion certificate lookup failed: ${JSON.stringify(bulkCertLookup)}`);
  }
  console.log('✓ Bulk Excel import, member auto-linking, email dispatch, strict capacity, check-in, checkout, and certificate lookup verified.');

  // 18. Comprehensive Input Validation Enforcement (Event Creation, Update & Registration)
  console.log('\n[TEST 18] Enforcing comprehensive input validation on Event Creation and Registration...');
  const baseValidEvt = {
    title: 'Validation Suite Drive',
    category: 'Climate and environment',
    department: 'Field Operations Department',
    district: 'Salem',
    venue: 'Salem Stadium Ground',
    description: 'Organized civic plantation drive across Salem wards.',
    start_date: tomorrowStr,
    end_date: tomorrowStr,
    start_time: '09:00',
    end_time: '13:00',
    capacity: 25,
    organisers: [
      { name: 'Arun Kumar', phone: '9840111222', email: 'arun@tnv.org' },
      { name: 'Divya S', phone: '9840111333', email: 'divya@tnv.org' }
    ]
  };

  const invalidEventCases = [
    { label: 'short title', patch: { title: 'Hi' } },
    { label: 'missing venue', patch: { venue: '  ' } },
    { label: 'short description', patch: { description: 'Short' } },
    { label: 'end_date < start_date', patch: { start_date: '2099-05-10', end_date: '2099-05-09' } },
    { label: 'same-day end_time <= start_time', patch: { start_time: '14:00', end_time: '10:00' } },
    { label: 'past start_date for Published', patch: { start_date: '2020-01-01', end_date: '2020-01-01', status: 'Published' } },
    { label: 'invalid location_url', patch: { location_url: 'ftp://maps.example.com' } },
    { label: 'negative capacity', patch: { capacity: -5 } },
    {
      label: 'invalid organiser phone',
      patch: {
        organisers: [
          { name: 'Arun Kumar', phone: '902' },
          { name: 'Divya S', phone: '9840111333' }
        ]
      }
    },
    {
      label: 'duplicate organiser phone',
      patch: {
        organisers: [
          { name: 'Arun Kumar', phone: '9840111333' },
          { name: 'Divya S', phone: '9840111333' }
        ]
      }
    },
    {
      label: 'invalid organiser email',
      patch: {
        organisers: [
          { name: 'Arun Kumar', phone: '9840111222', email: 'bad-email' },
          { name: 'Divya S', phone: '9840111333' }
        ]
      }
    }
  ];

  for (const tc of invalidEventCases) {
    const r = await mockRequest('POST', '/api/events', { ...baseValidEvt, ...tc.patch }, adminHeaders);
    if (r.status !== 400 || r.data.ok !== false) {
      throw new Error(`Expected 400 for invalid event case (${tc.label}), got: ${JSON.stringify(r)}`);
    }
  }

  // Create valid event for registration negative cases
  const valEvtRes = await mockRequest('POST', '/api/events', baseValidEvt, adminHeaders);
  if (valEvtRes.status !== 201) {
    throw new Error(`Expected valid event creation to succeed, got: ${JSON.stringify(valEvtRes)}`);
  }
  const valEvtId = valEvtRes.data.event.id;

  const invalidRegCases = [
    { label: 'short mobile 902', body: { name: 'Ramesh S', phone: '902', email: 'r@example.com', district: 'Salem' } },
    { label: 'non-6-9 mobile', body: { name: 'Ramesh S', phone: '1234567890', email: 'r@example.com', district: 'Salem' } },
    { label: 'bad email', body: { name: 'Ramesh S', phone: '9840777888', email: 'not-valid', district: 'Salem' } },
    { label: 'bad emergency phone', body: { name: 'Ramesh S', phone: '9840777888', email: 'r@example.com', district: 'Salem', emergency_phone: '902' } },
    { label: 'companion bad phone', body: { name: 'Ramesh S', phone: '9840777888', email: 'r@example.com', district: 'Salem', extra_members: [{ name: 'Companion A', phone: '12345', email: '' }] } },
    { label: 'companion bad email', body: { name: 'Ramesh S', phone: '9840777888', email: 'r@example.com', district: 'Salem', extra_members: [{ name: 'Companion A', phone: '9840777999', email: 'badmail' }] } }
  ];

  for (const rc of invalidRegCases) {
    const r = await mockRequest('POST', `/api/events/${valEvtId}/register`, rc.body);
    if (r.status !== 400 || r.data.ok !== false) {
      throw new Error(`Expected 400 for invalid registration case (${rc.label}), got: ${JSON.stringify(r)}`);
    }
  }
  console.log('✓ All 11 invalid Event Creation & 6 invalid Registration rules verified with 400 responses.');

  // 19. Email Links, Inline CID Images, QR PNG Endpoint, Pass Lookup by ticket_id & Email Status
  console.log('\n[TEST 19] Verifying email portal URLs, inline CID images, pass QR PNG endpoint & email_status...');
  const validRegRes = await mockRequest('POST', `/api/events/${valEvtId}/register`, {
    name: 'Karthik Rajan',
    phone: '9840777111',
    email: 'karthik.rajan@example.com',
    district: 'Salem'
  });
  if (![200, 201].includes(validRegRes.status) || !validRegRes.data.ok) {
    throw new Error(`Expected 200/201 for valid registration, got: ${JSON.stringify(validRegRes)}`);
  }
  const emailStatus = validRegRes.data.email_status;
  if (!emailStatus || typeof emailStatus.provider !== 'string' || typeof emailStatus.configured !== 'boolean' || emailStatus.total < 1) {
    throw new Error(`Expected valid email_status on registration response, got: ${JSON.stringify(emailStatus)}`);
  }
  const createdTicketId = validRegRes.data.attendees?.[0]?.ticket_id;
  if (!createdTicketId) {
    throw new Error(`Missing ticket_id on registration response: ${JSON.stringify(validRegRes.data)}`);
  }

  // Pass lookup by ticket_id
  const ticketLookupRes = await mockRequest(
    'GET',
    `/api/events/${valEvtId}/pass-lookup?ticket_id=${encodeURIComponent(createdTicketId)}`
  );
  if (ticketLookupRes.status !== 200 || !ticketLookupRes.data.ok || ticketLookupRes.data.attendees?.[0]?.ticket_id !== createdTicketId) {
    throw new Error(`Pass lookup by ticket_id failed: ${JSON.stringify(ticketLookupRes)}`);
  }

  // Public pass QR PNG endpoint
  const qrImgRes = await mockRequest(
    'GET',
    `/api/events/pass-qr.png?code=${encodeURIComponent(createdTicketId)}`
  );
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (qrImgRes.status !== 200 || qrImgRes.headers['content-type'] !== 'image/png' || !qrImgRes.raw.slice(0, 8).equals(pngSig)) {
    throw new Error(`Expected valid PNG binary from /api/events/pass-qr.png, got status=${qrImgRes.status}, ct=${qrImgRes.headers['content-type']}`);
  }

  // Template + SMTP inline CID verification
  const mailTemplates = require('../mail/templates');
  const smtp = require('../mail/smtp');
  const tpl = mailTemplates.eventTicketsConfirmation({
    primary_name: 'Karthik Rajan',
    event_id: valEvtId,
    event_title: baseValidEvt.title,
    event_date: baseValidEvt.start_date,
    event_time: '09:00 - 13:00',
    venue: baseValidEvt.venue,
    district: baseValidEvt.district,
    attendees: validRegRes.data.attendees,
    is_temporary: true
  });
  if (!tpl.html.includes('https://tnv-hub-official.vercel.app/')) {
    throw new Error('Expected tnv-hub-official.vercel.app links in rendered email template');
  }
  if (/https:\/\/tnv-hub(-client)?\.vercel\.app/i.test(tpl.html)) {
    throw new Error('Found a link to an old TNV site in rendered email template');
  }
  if (/data:image\//i.test(tpl.html)) {
    throw new Error('Found data:image URI in rendered email template HTML (blocked by Gmail)');
  }
  if (!tpl.html.includes(`event=${encodeURIComponent(valEvtId)}&amp;pass=${encodeURIComponent(createdTicketId)}`) &&
      !tpl.html.includes(`event=${encodeURIComponent(valEvtId)}&pass=${encodeURIComponent(createdTicketId)}`)) {
    throw new Error('Expected View Pass deep-link with both event and pass query params in email template');
  }
  if (!Array.isArray(tpl.inlineImages) || tpl.inlineImages.length !== 1 || !Buffer.isBuffer(tpl.inlineImages[0].buffer)) {
    throw new Error(`Expected 1 inline PNG QR image buffer on template, got: ${JSON.stringify(tpl.inlineImages)}`);
  }

  const rawMime = smtp.buildMessage({
    fromAddress: 'noreply@tnv.org',
    fromName: 'Tamil Nadu Volunteers',
    to: 'karthik.rajan@example.com',
    toName: 'Karthik Rajan',
    subject: tpl.subject,
    text: tpl.text,
    html: tpl.html,
    inlineImages: tpl.inlineImages
  });
  const htmlMatch = rawMime.match(/Content-Type: text\/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--tnv_alt_/);
  const decodedHtml = htmlMatch ? Buffer.from(htmlMatch[1].replace(/\r\n/g, ''), 'base64').toString('utf8') : '';
  if (!rawMime.includes('multipart/related') ||
      !rawMime.includes('Content-ID: <tnv-brand-logo@tnv>') ||
      !rawMime.includes(`Content-ID: <${tpl.inlineImages[0].cid}>`) ||
      !decodedHtml.includes('cid:tnv-brand-logo@tnv') ||
      !decodedHtml.includes(`cid:${tpl.inlineImages[0].cid}`)) {
    throw new Error('Expected SMTP MIME message to embed inline CID logo and QR PNG via multipart/related');
  }
  console.log('✓ Email portal URLs, inline CID logo/QR embedding, QR PNG endpoint, ticket_id pass lookup, and email_status verified.');

  // 20. Participant Category Dropdown, Checkout 1-Star Default & Mandatory Feedback, Banner & OG Share Preview
  console.log('\n[TEST 20] Verifying Participant Category, Mandatory Feedback + 1-Star Checkout, Event Banner & OG Share Meta...');
  const bannerSample = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const shareEvtRes = await mockRequest('POST', '/api/events', {
    ...baseValidEvt,
    title: 'Banner & Category Verification Drive',
    image_url: bannerSample,
    start_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    end_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    start_time: '00:05',
    end_time: '23:59'
  }, adminHeaders);
  if (shareEvtRes.status !== 201 || !shareEvtRes.data.event?.id) {
    throw new Error(`Failed creating banner/share verification event: ${JSON.stringify(shareEvtRes)}`);
  }
  const shareEvtId = shareEvtRes.data.event.id;

  // Invalid participant category must return 400
  const badCatReg = await mockRequest('POST', `/api/events/${shareEvtId}/register`, {
    name: 'Meenakshi Sundaram',
    phone: '9840777222',
    email: 'meenakshi.s@example.com',
    district: 'Salem',
    category: 'Alien Astronaut'
  });
  if (badCatReg.status !== 400) {
    throw new Error(`Expected 400 for invalid participant category, got: ${JSON.stringify(badCatReg)}`);
  }

  // Valid category registration (primary + companion)
  const catRegRes = await mockRequest('POST', `/api/events/${shareEvtId}/register`, {
    name: 'Meenakshi Sundaram',
    phone: '9840777222',
    email: 'meenakshi.s@example.com',
    district: 'Salem',
    category: 'Student',
    extra_members: [
      { name: 'Sundaram R', phone: '9840777333', email: 'sundaram@example.com', category: 'Working' }
    ]
  });
  if (![200, 201].includes(catRegRes.status) ||
      catRegRes.data.registration?.participant_category !== 'Student' ||
      catRegRes.data.attendees?.[1]?.participant_category !== 'Working') {
    throw new Error(`Failed participant category persistence: ${JSON.stringify(catRegRes)}`);
  }
  const catTicketId = catRegRes.data.attendees[0].ticket_id;

  // Open checkout & verify mandatory feedback + 1-star default rating
  await mockRequest('POST', `/api/events/${shareEvtId}/checkout-toggle`, { open: true }, adminHeaders);
  const noFeedbackCheckout = await mockRequest('POST', `/api/events/${shareEvtId}/checkout`, {
    ticket_id: catTicketId,
    rating: 4,
    feedback: '   '
  });
  if (noFeedbackCheckout.status !== 400) {
    throw new Error(`Expected 400 for missing checkout feedback, got: ${JSON.stringify(noFeedbackCheckout)}`);
  }
  const defaultStarCheckout = await mockRequest('POST', `/api/events/${shareEvtId}/checkout`, {
    ticket_id: catTicketId,
    feedback: 'Clear organization and impactful work!'
  });
  if (defaultStarCheckout.status !== 200 || defaultStarCheckout.data.attendee?.rating !== 1) {
    throw new Error(`Expected checkout default rating=1 when omitted, got: ${JSON.stringify(defaultStarCheckout)}`);
  }

  // Public banner binary endpoint (decodes uploaded data:image/png banner)
  const bannerRes = await mockRequest('GET', `/api/events/${shareEvtId}/banner`);
  if (bannerRes.status !== 200 || bannerRes.headers['content-type'] !== 'image/png' || !bannerRes.raw.slice(0, 8).equals(pngSig)) {
    throw new Error(`Expected valid PNG binary from /api/events/:id/banner, got status=${bannerRes.status}, ct=${bannerRes.headers['content-type']}`);
  }

  // Dynamic OG share-page HTML metadata injection (both /api/events/share-page and /events?event= Vercel rewrite path)
  for (const sharePath of [
    `/api/events/share-page?event=${encodeURIComponent(shareEvtId)}`,
    `/events?event=${encodeURIComponent(shareEvtId)}`
  ]) {
    const ogRes = await mockRequest('GET', sharePath);
    const ogHtml = String(ogRes.data || '');
    if (ogRes.status !== 200 ||
        !ogHtml.includes('property="og:title"') ||
        !ogHtml.includes('Banner &amp; Category Verification Drive') ||
        !ogHtml.includes(`/api/events/${encodeURIComponent(shareEvtId)}/banner`) ||
        !ogHtml.includes('name="twitter:card" content="summary_large_image"')) {
      throw new Error(`Expected dynamic OG meta tags pointing to event banner on ${sharePath}, got: ${ogHtml.slice(0, 500)}`);
    }
  }
  console.log('✓ Participant Category validation/persistence, mandatory checkout feedback + 1-star default, event banner endpoint, and OG share meta verified.');

  // 21. Admin-Only Average Star Rating Visibility (Hidden by Default)
  console.log('\n[TEST 21] Verifying average star rating defaults to hidden and only Master Admin can toggle visibility...');
  if (shareEvtRes.data.event.show_average_rating !== false) {
    throw new Error(`Expected new event to default show_average_rating=false, got: ${JSON.stringify(shareEvtRes.data.event.show_average_rating)}`);
  }

  // Public feed & detail must hide average_rating while show_average_rating === false
  const pubFeedHidden = await mockRequest('GET', '/api/events?public=true');
  const pubEvtHidden = (pubFeedHidden.data.events || []).find(e => e.id === shareEvtId);
  const pubDetailHidden = await mockRequest('GET', `/api/events/${shareEvtId}`);
  if (!pubEvtHidden || pubEvtHidden.show_average_rating !== false || pubEvtHidden.average_rating !== null ||
      pubDetailHidden.data.event?.show_average_rating !== false || pubDetailHidden.data.event?.average_rating !== null) {
    throw new Error(`Expected public rating to be masked when hidden: feed=${JSON.stringify(pubEvtHidden)}, detail=${JSON.stringify(pubDetailHidden)}`);
  }

  // Admin list still sees computed rating alongside show_average_rating=false
  const adminListHidden = await mockRequest('GET', '/api/events', null, adminHeaders);
  const adminEvtHidden = (adminListHidden.data.events || []).find(e => e.id === shareEvtId);
  if (!adminEvtHidden || adminEvtHidden.average_rating !== 1 || adminEvtHidden.show_average_rating !== false) {
    throw new Error(`Expected admin list to still see computed average_rating=1 with show_average_rating=false, got: ${JSON.stringify(adminEvtHidden)}`);
  }

  // Volunteer cannot toggle rating visibility (403)
  const nonAdminToggle = await mockRequest('POST', `/api/events/${shareEvtId}/rating-toggle`, { show: true }, vol1Headers);
  if (nonAdminToggle.status !== 403) {
    throw new Error(`Expected 403 for non-admin rating-toggle, got: ${JSON.stringify(nonAdminToggle)}`);
  }

  // Admin enables public star rating visibility -> public feed exposes rating
  const adminEnableRating = await mockRequest('POST', `/api/events/${shareEvtId}/rating-toggle`, { show: true }, adminHeaders);
  if (adminEnableRating.status !== 200 || adminEnableRating.data.show_average_rating !== true) {
    throw new Error(`Failed admin rating-toggle enable: ${JSON.stringify(adminEnableRating)}`);
  }
  const pubFeedShown = await mockRequest('GET', '/api/events?public=true');
  const pubEvtShown = (pubFeedShown.data.events || []).find(e => e.id === shareEvtId);
  if (!pubEvtShown || pubEvtShown.show_average_rating !== true || pubEvtShown.average_rating !== 1 || pubEvtShown.rating_count !== 1) {
    throw new Error(`Expected public feed to expose rating once admin enabled it, got: ${JSON.stringify(pubEvtShown)}`);
  }
  console.log('✓ Default hidden rating, public masking, 403 non-admin guard, and Admin show/hide toggle verified.');

  // 22. Optional Additional Person Email & Strict Individual Pass Isolation
  console.log('\n[TEST 22] Verifying optional companion email and isolated individual email/pass lookup...');
  const compAttWithMail = catRegRes.data.attendees[1];
  const compLookupRes = await mockRequest(
    'GET',
    `/api/events/${shareEvtId}/pass-lookup?ticket_id=${encodeURIComponent(compAttWithMail.ticket_id)}`
  );
  if (compLookupRes.status !== 200 ||
      compLookupRes.data.attendees?.length !== 1 ||
      compLookupRes.data.attendees[0].ticket_id !== compAttWithMail.ticket_id ||
      compLookupRes.data.attendees[0].name !== 'Sundaram R') {
    throw new Error(`Expected companion ticket lookup to return ONLY that companion's pass, got: ${JSON.stringify(compLookupRes)}`);
  }

  const compMail = mailTemplates.eventTicketsConfirmation({
    primary_name: compAttWithMail.name,
    event_id: shareEvtId,
    event_title: baseValidEvt.title,
    event_date: baseValidEvt.start_date,
    event_time: '09:00 - 13:00',
    venue: baseValidEvt.venue,
    district: baseValidEvt.district,
    attendees: [compAttWithMail],
    is_temporary: true
  });
  if (compMail.html.includes('Meenakshi Sundaram') ||
      compMail.html.includes('Accompanying Member #0') ||
      compMail.html.includes('Total Passes') ||
      !compMail.html.includes('Sundaram R') ||
      !compMail.html.includes(compAttWithMail.ticket_id)) {
    throw new Error('Expected companion individual email to show ONLY their own details & QR pass');
  }

  const blankEmailCompRes = await mockRequest('POST', `/api/events/${shareEvtId}/register`, {
    name: 'Lakshmi Narayanan',
    phone: '9840777444',
    email: 'lakshmi.n@example.com',
    district: 'Salem',
    category: 'Working',
    extra_members: [
      { name: 'Ragu L', phone: '9840777555', email: '', category: 'Student' }
    ]
  });
  if (blankEmailCompRes.status !== 200 ||
      blankEmailCompRes.data.attendees?.[1]?.email !== '' ||
      blankEmailCompRes.data.email_status?.total !== 1) {
    throw new Error(`Expected blank optional companion email to stay empty and send 1 email, got: ${JSON.stringify(blankEmailCompRes)}`);
  }
  console.log('✓ Optional companion email and strict single-person details/QR isolation verified.');

  console.log('\n===============================================================');
  console.log('   ALL 22 EVENT MANAGEMENT & EMAIL TESTS PASSED!               ');
  console.log('===============================================================');
}

runTests().catch(err => {
  console.error('\n❌ Test Suite Failed:', err);
  process.exit(1);
});
