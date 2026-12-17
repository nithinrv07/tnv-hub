const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tnv-phase3-'));
process.env.TMP = tmp;
process.env.TEMP = tmp;
process.env.TMPDIR = tmp;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.VERCEL;
delete process.env.ENABLE_80G_TAX_BENEFIT;

const handler = require('../server.js');
const { ensureOrgCodes } = require('../lib/partnerValidation');

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

let port;
function call(method, reqPath, body, token = '') {
  return new Promise((resolve, reject) => {
    const rawBody = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      headers: {
        ...(rawBody !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(rawBody) } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks);
        const text = raw.toString('utf8');
        let data = {};
        try { data = JSON.parse(text); } catch (_e) {}
        resolve({ status: res.statusCode, data, raw, text, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (rawBody !== null) req.write(rawBody);
    req.end();
  });
}

function orgPayload(suffix, overrides = {}) {
  return {
    logo: TINY_PNG,
    organisation_name: `Green Earth Trust ${suffix}`,
    category: 'NGO / Trust',
    starting_year: 2018,
    is_registered: 'yes',
    reg_number: `TN-REG-${suffix}`,
    org_email: `contact-${suffix}@greenearth.example.org`,
    org_phone: '9840011223',
    residency: 'tamil_nadu',
    country: 'India',
    state: 'Tamil Nadu',
    district_id: 3,
    zone: 13,
    ward: 170,
    assembly_constituency: 'Velachery',
    pincode: '600032',
    address: '42 Besant Avenue, Adyar, Chennai',
    city: 'Chennai',
    volunteer_strength: 120,
    participation_type: 'volunteer',
    interests: ['Environment & Tree Plantation'],
    proposal: 'Mobilize youth volunteers for coastal and urban sapling care across Chennai.',
    authority_persons: [
      { name: 'Meenakshi Sundaram', designation: 'Chairperson', phone: '9840011224', email: `chair-${suffix}@greenearth.example.org` }
    ],
    pocs: [
      { name: 'Karthik Subramanian', designation: 'Coordinator', phone: '9840011225', email: `poc-${suffix}@greenearth.example.org` }
    ],
    password: 'Password123!',
    ...overrides
  };
}

async function run() {
  console.log('Running Phase 3 Partner Portal Tests...');

  // 1. Backfill helper test
  const legacyList = [
    { id: 'org_old1', organisation_name: 'Legacy One', created_at: '2025-05-01T00:00:00Z', status: 'approved' },
    { id: 'org_old2', organisation_name: 'Legacy Two', created_at: '2025-06-01T00:00:00Z', status: 'pending' }
  ];
  assert.strictEqual(ensureOrgCodes(legacyList), true);
  assert.strictEqual(legacyList[0].org_code, 'TNV-ORG-2025-0001');
  assert.strictEqual(legacyList[1].org_code, 'TNV-ORG-2025-0002');
  assert.strictEqual(legacyList[0].is_verified, true);
  assert.strictEqual(legacyList[1].is_verified, false);
  console.log('  ✓ Legacy Org ID backfill and verification defaults passed');

  const server = http.createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;

  try {
    // Login as admin
    const adminLogin = await call('POST', '/api/login', { username: 'masteradmin', password: 'AdminPassword2026!' });
    assert.strictEqual(adminLogin.status, 200);
    const adminToken = adminLogin.data.session.access_token;

    // Register Org A and Org B
    const regA = await call('POST', '/api/collab/register', orgPayload('alpha', {
      org_code: 'TNV-ORG-HACK-9999',
      is_verified: true
    }));
    assert.strictEqual(regA.status, 201, `Org A failed: ${JSON.stringify(regA.data)}`);
    const orgA = regA.data.profile;
    const tokenA = regA.data.session.access_token;
    assert.match(orgA.org_code, /^TNV-ORG-\d{4}-\d{4,}$/, 'Server must generate immutable Org ID');
    assert.notStrictEqual(orgA.org_code, 'TNV-ORG-HACK-9999');
    assert.strictEqual(orgA.is_verified, false);

    const regB = await call('POST', '/api/collab/register', orgPayload('beta', {
      org_email: 'beta@example.org',
      authority_persons: [{ name: 'Raja Krishnan', designation: 'Secretary', phone: '9840033224', email: 'raja@example.org' }],
      pocs: [{ name: 'Nandini Devi', designation: 'Manager', phone: '9840033225', email: 'nandini@example.org' }],
      org_phone: '9840033223'
    }));
    assert.strictEqual(regB.status, 201);
    const orgB = regB.data.profile;
    const tokenB = regB.data.session.access_token;
    assert.notStrictEqual(orgA.org_code, orgB.org_code);

    // Link volunteer 1 to Org A (via org_code!) and volunteer 2 to Org B
    const baseVol = {
      dob: '1996-05-12',
      gender: 'Female',
      blood_group: 'O+',
      work_study_status: 'Working',
      company_area: 'Adyar',
      address: '12 Main Road, Adyar, Chennai',
      assembly_constituency: 'Velachery',
      wing_to_join: 'Operations Wing',
      department: 'Field Operations Department',
      mode_of_work: 'Hybrid',
      past_field_work: ['Fresher'],
      country: 'India',
      state: 'Tamil Nadu',
      id_consent: true,
      password: 'secret123',
      confirm_password: 'secret123'
    };

    const volA = await call('POST', '/api/register', {
      ...baseVol,
      full_name: 'Priya Dharshini',
      phone: '9840088111',
      email: 'priya.orga@example.org',
      district_id: 3, zone: 13, ward: 173,
      pincode: '600020',
      affiliation: 'NGO / Trust',
      organization_name: orgA.organisation_name,
      ngo_id: orgA.org_code,
      aadhaarNumber: '789012340011'
    });
    assert.strictEqual(volA.status, 201, `volA failed: ${JSON.stringify(volA.data)}`);
    const volAId = volA.data.profile.id;

    const volB = await call('POST', '/api/register', {
      ...baseVol,
      full_name: 'Arun Prakash',
      gender: 'Male',
      phone: '9840088222',
      email: 'arun.orgb@example.org',
      district_id: 4,
      assembly_constituency: 'Coimbatore South',
      pincode: '641001',
      affiliation: 'NGO / Trust',
      organization_name: orgB.organisation_name,
      ngo_id: orgB.id,
      aadhaarNumber: '789012340022'
    });
    assert.strictEqual(volB.status, 201);
    const volBId = volB.data.profile.id;

    // 2. Privacy & roster filter checks on /api/ngo/me
    const meABefore = await call('GET', '/api/ngo/me', undefined, tokenA);
    assert.strictEqual(meABefore.status, 200);
    assert.strictEqual(meABefore.data.members.length, 1);
    const mA = meABefore.data.members[0];
    assert.strictEqual(mA.full_name, 'Priya Dharshini');
    assert.strictEqual('phone' in mA, false, 'phone MUST be stripped from Partner API response');
    assert.strictEqual('email' in mA, false, 'email MUST be stripped from Partner API response');
    assert.strictEqual('payment_status' in mA, false, 'payment fields MUST be stripped');
    assert.strictEqual('aadhaar' in mA, false, 'ID fields MUST be stripped');
    assert.strictEqual(meABefore.data.contact_access_granted, false);

    // Invalid roster filter whitelist check
    const badFilter = await call('GET', '/api/ngo/volunteers?status=hacked&sort=password', undefined, tokenA);
    assert.strictEqual(badFilter.status, 400);

    // 3. Collaboration Letter gating (Pending Verification vs Verified Partner, zero 80G)
    const letterPending = await call('GET', '/api/ngo/collaboration-letter', undefined, tokenA);
    assert.strictEqual(letterPending.status, 200);
    assert.strictEqual(letterPending.data.letter.is_verified, false);
    assert.strictEqual(letterPending.data.letter.status_label, 'Pending Verification');

    const pdfPending = await call('GET', '/api/ngo/collaboration-letter/pdf', undefined, tokenA);
    assert.strictEqual(pdfPending.status, 200);
    assert.strictEqual(pdfPending.headers['content-type'], 'application/pdf');
    const pdfPendingStr = pdfPending.raw.toString('latin1');
    assert.ok(pdfPendingStr.includes('PENDING VERIFICATION'));
    assert.ok(!pdfPendingStr.includes('VERIFIED PARTNER OF TAMIL NADU VOLUNTEERS'));
    assert.ok(!/80G/i.test(pdfPendingStr), 'Must exclude 80G when ENABLE_80G_TAX_BENEFIT=false');

    // Approve Org A as admin -> letter becomes Verified Partner
    const approveOrgA = await call('POST', '/api/admin/collab/decision', { id: orgA.id, decision: 'approved', remarks: 'Verified docs' }, adminToken);
    assert.strictEqual(approveOrgA.status, 200);
    assert.strictEqual(approveOrgA.data.application.is_verified, true);

    const pdfVerified = await call('GET', '/api/ngo/collaboration-letter/pdf', undefined, tokenA);
    assert.strictEqual(pdfVerified.status, 200);
    const pdfVerifiedStr = pdfVerified.raw.toString('latin1');
    assert.ok(pdfVerifiedStr.includes('VERIFIED PARTNER OF TAMIL NADU VOLUNTEERS'));
    assert.ok(pdfVerifiedStr.includes(orgA.org_code));
    assert.ok(!/80G/i.test(pdfVerifiedStr));
    console.log('  ✓ API privacy stripping, roster whitelist, and Collaboration Letter gating passed');

    // 4. Org Tasks & Events validation + cross-org IDOR
    const futureStart = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const futureEnd = new Date(Date.now() + 26 * 3600 * 1000).toISOString();
    const pastStart = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

    const pastAct = await call('POST', '/api/ngo/activities', {
      title: 'Past Event', activity_type: 'Event', description: 'At least ten chars description here.',
      mode: 'Online', start_at: pastStart, end_at: futureEnd, meeting_url: 'https://meet.example.org/room'
    }, tokenA);
    assert.strictEqual(pastAct.status, 400);
    assert.strictEqual(pastAct.data.field, 'start_at');

    const badUrlAct = await call('POST', '/api/ngo/activities', {
      title: 'Insecure URL Event', activity_type: 'Workshop', description: 'Valid description length here.',
      mode: 'Online', start_at: futureStart, end_at: futureEnd, meeting_url: 'http://insecure.example.org/room'
    }, tokenA);
    assert.strictEqual(badUrlAct.status, 400);
    assert.strictEqual(badUrlAct.data.field, 'meeting_url');

    const badPinAct = await call('POST', '/api/ngo/activities', {
      title: 'Physical Chennai Event', activity_type: 'Campaign', description: 'Valid description length here.',
      mode: 'In-person', start_at: futureStart, end_at: futureEnd,
      venue: 'Community Hall, Besant Nagar', district_id: 3, zone: 13, ward: 170, pincode: '6000'
    }, tokenA);
    assert.strictEqual(badPinAct.status, 400);
    assert.strictEqual(badPinAct.data.field, 'pincode');

    // Cross-org volunteer assignment rejected
    const crossVolAct = await call('POST', '/api/ngo/activities', {
      title: 'Cross Org Team', activity_type: 'Task', description: 'Should reject volunteer from Org B.',
      mode: 'Online', start_at: futureStart, end_at: futureEnd, meeting_url: 'https://meet.example.org/tnv',
      assignment_mode: 'selected', assigned_member_ids: [volBId]
    }, tokenA);
    assert.strictEqual(crossVolAct.status, 400);
    assert.strictEqual(crossVolAct.data.field, 'assigned_member_ids');

    // Partner cannot self-publish
    const selfPubAct = await call('POST', '/api/ngo/activities', {
      title: 'Self Publish Attempt', activity_type: 'Task', description: 'Should block partner Published status.',
      mode: 'Online', start_at: futureStart, end_at: futureEnd, meeting_url: 'https://meet.example.org/tnv',
      status: 'Published'
    }, tokenA);
    assert.strictEqual(selfPubAct.status, 400);

    // Valid activity creation scoped to Org A with own volunteer
    const goodAct = await call('POST', '/api/ngo/activities', {
      title: '<b>Adyar Beach Clean-up</b>', activity_type: 'Event', description: 'Coastal clean-up drive <script>xss()</script> for Adyar volunteers.',
      mode: 'Hybrid', start_at: futureStart, end_at: futureEnd,
      venue: 'Elliot Beach Promenade, Adyar', district_id: 3, zone: 13, ward: 173, pincode: '600020',
      meeting_url: 'https://meet.example.org/adyar-briefing',
      target_count: 30, assignment_mode: 'selected', assigned_member_ids: [volAId],
      org_id: orgB.id // Attempted org_id spoof must be ignored
    }, tokenA);
    assert.strictEqual(goodAct.status, 201, `goodAct failed: ${JSON.stringify(goodAct.data)}`);
    const actA = goodAct.data.activity;
    assert.strictEqual(actA.org_id, orgA.id);
    assert.strictEqual(actA.status, 'Pending Review');
    assert.ok(!actA.title.includes('<b>'));
    assert.ok(!actA.description.includes('<script>'));

    // Cross-org PATCH/DELETE IDOR rejected with 403
    const patchAsB = await call('PATCH', `/api/ngo/activities/${actA.id}`, { status: 'Cancelled' }, tokenB);
    assert.strictEqual(patchAsB.status, 403);
    const delAsB = await call('DELETE', `/api/ngo/activities/${actA.id}`, undefined, tokenB);
    assert.strictEqual(delAsB.status, 403);
    console.log('  ✓ Partner Tasks & Events validation and cross-org IDOR rejection passed');

    // 5. Requests to TNV validation, IDOR & Contact Access unlock
    const idorReq = await call('POST', '/api/ngo/requests', {
      request_type: 'Event Support / Approval',
      subject: 'Need sound system support',
      details: 'Requesting TNV support for an upcoming volunteer orientation.',
      reference_id: volBId
    }, tokenA);
    assert.strictEqual(idorReq.status, 403, 'Referencing volunteer from Org B must fail with 403');

    const badAttReq = await call('POST', '/api/ngo/requests', {
      request_type: 'Other',
      subject: 'Bad attachment test',
      details: 'Testing invalid mime rejection on request attachment upload.',
      attachment: { name: 'evil.html', type: 'text/html', data: 'data:text/html;base64,PGgxPkhlbGxvPC9oMT4=' }
    }, tokenA);
    assert.strictEqual(badAttReq.status, 400);
    assert.strictEqual(badAttReq.data.field, 'attachment');

    const contactReqRes = await call('POST', '/api/ngo/requests', {
      request_type: 'Volunteer Contact Access',
      subject: 'Need contact access for flood dispatch',
      details: 'Requesting temporary contact access to coordinate verified volunteers in Zone 13.',
      reference_id: actA.id,
      status: 'Approved', // Spoofed status must be ignored!
      attachment: { name: 'letter.png', type: 'image/png', data: TINY_PNG }
    }, tokenA);
    assert.strictEqual(contactReqRes.status, 201, `contactReqRes failed: ${JSON.stringify(contactReqRes.data)}`);
    assert.strictEqual(contactReqRes.data.request.status, 'Pending');
    assert.strictEqual(contactReqRes.data.request.org_id, orgA.id);

    // Org B cannot see Org A's requests or activities
    const listBReqs = await call('GET', '/api/ngo/requests', undefined, tokenB);
    assert.strictEqual(listBReqs.data.requests.length, 0);
    const listBActs = await call('GET', '/api/ngo/activities', undefined, tokenB);
    assert.strictEqual(listBActs.data.activities.length, 0);

    // Admin approves Org A's Volunteer Contact Access request -> unlocks phone & email
    const decRes = await call('POST', '/api/admin/collab-requests/decision', {
      id: contactReqRes.data.request.id,
      status: 'Approved',
      admin_notes: 'Approved for Zone 13 clean-up coordination.'
    }, adminToken);
    assert.strictEqual(decRes.status, 200);
    assert.strictEqual(decRes.data.request.status, 'Approved');

    const meAAfter = await call('GET', '/api/ngo/me', undefined, tokenA);
    assert.strictEqual(meAAfter.status, 200);
    assert.strictEqual(meAAfter.data.contact_access_granted, true);
    assert.strictEqual(meAAfter.data.members[0].phone, '9840088111');
    assert.strictEqual(meAAfter.data.members[0].email, 'priya.orga@example.org');
    assert.strictEqual('aadhaar' in meAAfter.data.members[0], false);
    console.log('  ✓ Requests to TNV validation, IDOR rejection, and Admin Contact Access grant passed');

    console.log('\nALL PHASE 3 PARTNER PORTAL CHECKS PASSED');
  } finally {
    server.close();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_e) {}
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
