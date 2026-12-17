const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tnv-phase5-'));
process.env.TMP = tmp;
process.env.TEMP = tmp;
process.env.TMPDIR = tmp;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.VERCEL;
process.env.PAYMENT_WEBHOOK_SECRET = 'tnv-webhook-dev-secret';

const handler = require('../server.js');
const {
  deriveMemberVerificationRecord,
  queryVerificationQueue,
  VERIFICATION_BULK_LIMIT
} = require('../lib/verificationQueue');

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

let port;
function call(method, reqPath, body, headersOrToken = '') {
  const extraHeaders = typeof headersOrToken === 'string'
    ? (headersOrToken ? { Authorization: `Bearer ${headersOrToken}` } : {})
    : headersOrToken;
  return new Promise((resolve, reject) => {
    const rawBody = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      headers: {
        ...(rawBody !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(rawBody) } : {}),
        ...extraHeaders
      }
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let data = {};
        try { data = JSON.parse(text); } catch (_e) {}
        resolve({ status: res.statusCode, data, text, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (rawBody !== null) req.write(rawBody);
    req.end();
  });
}

function signWebhookPayload(payloadObj) {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET || 'tnv-webhook-dev-secret';
  const raw = JSON.stringify(payloadObj);
  const sig = crypto.createHmac('sha256', secret).update(raw).digest('hex');
  return { raw, sig };
}

(async () => {
  const srv = http.createServer(handler);
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  port = srv.address().port;

  try {
    // ---- 1. Unit checks: SLA, FIFO vs Newest sorting, and bucket separation ----
    const now = Date.parse('2026-12-17T12:00:00.000Z');
    const unitProfiles = [
      {
        id: 'p_paid_old',
        full_name: 'Paid Oldest',
        district_name: 'Chennai',
        membership_paid: true,
        payment_status: 'paid',
        payment_confirmed_at: '2026-12-17T01:00:00.000Z', // 11h ago -> > 8h SLA -> OVERDUE!
        created_at: '2026-12-17T00:30:00.000Z',
        status: 'pending'
      },
      {
        id: 'p_paid_new',
        full_name: 'Paid Newer',
        district_name: 'Madurai',
        membership_paid: true,
        payment_status: 'paid',
        payment_confirmed_at: '2026-12-17T10:30:00.000Z', // 1.5h ago -> on_track
        created_at: '2026-12-17T10:00:00.000Z',
        status: 'pending'
      },
      {
        id: 'p_pending_pay',
        full_name: 'Incomplete Pay',
        district_name: 'Coimbatore',
        membership_paid: false,
        payment_status: 'pending_verification',
        created_at: '2026-12-17T08:00:00.000Z',
        status: 'pending'
      },
      {
        id: 'p_free_old',
        full_name: 'Free Oldest',
        district_name: 'Salem',
        membership_paid: false,
        payment_status: 'not_applicable',
        registered_at: '2026-12-14T10:00:00.000Z', // > 48h -> OVERDUE!
        created_at: '2026-12-14T10:00:00.000Z',
        status: 'pending'
      },
      {
        id: 'p_free_new',
        full_name: 'Free Newer',
        district_name: 'Trichy',
        membership_paid: false,
        payment_status: 'not_applicable',
        registered_at: '2026-12-17T11:00:00.000Z',
        created_at: '2026-12-17T11:00:00.000Z',
        status: 'pending'
      }
    ];

    // Default tab chooses paid_supporting when paid_unverified > 0, FIFO oldest first
    const paidRes = queryVerificationQueue(unitProfiles, [], { verification_status: 'unverified' }, now);
    assert.strictEqual(paidRes.valid, true);
    assert.strictEqual(paidRes.active_tab, 'paid_supporting');
    assert.deepStrictEqual(paidRes.items.map(x => x.id), ['p_paid_old', 'p_paid_new']);
    assert.strictEqual(paidRes.items[0].sla_state, 'overdue');
    assert.strictEqual(paidRes.items[1].sla_state, 'on_track');
    assert.strictEqual(paidRes.kpis.paid_unverified, 2);
    assert.strictEqual(paidRes.kpis.free_unverified, 2);
    assert.strictEqual(paidRes.kpis.overdue_past_sla, 2);
    assert.strictEqual(paidRes.kpis.payment_incomplete, 1);

    // Incomplete payment attempts excluded from Paid Supporting AND Free Volunteers
    const freeRes = queryVerificationQueue(unitProfiles, [], { tab: 'free_volunteer', verification_status: 'unverified' }, now);
    assert.deepStrictEqual(freeRes.items.map(x => x.id), ['p_free_old', 'p_free_new']);
    assert.strictEqual(freeRes.items[0].is_overdue, true);

    const incRes = queryVerificationQueue(unitProfiles, [], { tab: 'payment_incomplete', verification_status: 'unverified' }, now);
    assert.deepStrictEqual(incRes.items.map(x => x.id), ['p_pending_pay']);
    assert.strictEqual(incRes.items[0].payment_status, 'pending');
    assert.strictEqual(incRes.items[0].membership_tier, 'volunteer_free');

    // Protected field overwrite rejection helper test
    const spoiled = deriveMemberVerificationRecord({
      id: 'spoof',
      created_at: '2026-12-17T00:00:00.000Z',
      membership_paid: false,
      payment_status: 'not_applicable',
      membership_tier: 'supporting_member' // client tried to spoof tier without payment!
    }, [], now);
    assert.strictEqual(spoiled.membership_tier, 'volunteer_free');
    assert.strictEqual(spoiled.payment_status, 'not_applicable');

    // ---- 2. Live API integration & RBAC ----
    const adminLogin = await call('POST', '/api/login', {
      username: 'masteradmin',
      password: process.env.ADMIN_PASSWORD || 'AdminPassword2026!'
    });
    assert.strictEqual(adminLogin.status, 200);
    const masterToken = adminLogin.data.session.access_token;

    // Register Partner Org first to link free volunteer + test 403 RBAC + partner badges
    const ngoReg = await call('POST', '/api/collab/register', {
      logo: TINY_PNG,
      organisation_name: 'Phase Five Civic Society',
      category: 'NGO / Trust',
      starting_year: 2019,
      is_registered: 'no',
      org_email: 'phase5ngo@example.org',
      org_phone: '9876543210',
      residency: 'tamil_nadu',
      country: 'India',
      state: 'Tamil Nadu',
      district_id: 3,
      zone: 13,
      ward: 170,
      assembly_constituency: 'Velachery',
      pincode: '600032',
      address: '12 Greams Road Chennai 600032',
      city: 'Chennai',
      volunteer_strength: 25,
      participation_type: 'volunteer',
      interests: ['Environment & Tree Plantation'],
      proposal: 'Community green drives across Chennai zones.',
      authority_persons: [{ name: 'Arun Kumar', designation: 'Secretary', phone: '9876543212', email: 'arun@example.org' }],
      pocs: [{ name: 'Meena S', designation: 'Coordinator', phone: '9876543211', email: 'meena@example.org' }],
      password: 'Password123!'
    });
    assert.strictEqual(ngoReg.status, 201, ngoReg.text);
    const ngoId = ngoReg.data.profile.id;
    const ngoToken = ngoReg.data.session.access_token;

    // Register Free Volunteer linked to NGO + attempt protected field injection (must be ignored!)
    const baseVol = {
      dob: '1998-05-10',
      gender: 'Female',
      blood_group: 'O+',
      work_study_status: 'Working',
      company_area: 'Anna Salai',
      address: '10 Anna Salai Chennai',
      district_id: 3,
      zone: 13,
      ward: 173,
      assembly_constituency: 'Velachery',
      pincode: '600020',
      wing_to_join: 'Education',
      department: 'Field Operations Department',
      mode_of_work: 'Hybrid',
      past_field_work: ['Fresher'],
      country: 'India',
      state: 'Tamil Nadu',
      id_consent: true,
      affiliation: 'Individual',
      password: 'Password123!',
      confirm_password: 'Password123!'
    };

    const freeReg = await call('POST', '/api/register', {
      ...baseVol,
      username: 'freevol_p5',
      full_name: 'Kavitha Free',
      email: 'kavitha.p5@example.org',
      phone: '9876543201',
      aadhaarNumber: '123456789012',
      participation_type: 'volunteer',
      ngo_id: ngoId,
      // spoof attempts:
      membership_tier: 'supporting_member',
      verification_status: 'verified',
      verified_by: 'usr_hacker',
      sla_due_at: '2020-01-01T00:00:00.000Z'
    });
    assert.strictEqual(freeReg.status, 201, freeReg.text);
    const freeId = freeReg.data.user.id;
    const freeToken = freeReg.data.session.access_token;
    assert.strictEqual(freeReg.data.profile.membership_tier, 'volunteer_free');
    assert.strictEqual(freeReg.data.profile.verification_status, 'unverified');
    assert.strictEqual(freeReg.data.profile.verified_by, null);

    // Upgrade same Free Volunteer -> Supporting Member without duplicate account (remains pending until webhook!)
    const smReg = await call('POST', '/api/supporting-member/register', {
      full_name: 'Kavitha Free',
      email: 'kavitha.p5@example.org',
      phone: '9876543201',
      residency: 'tamil_nadu',
      country: 'India',
      state: 'Tamil Nadu',
      district_id: 3,
      zone: 13,
      ward: 173,
      assembly_constituency: 'Velachery',
      pincode: '600020',
      consent: true,
      dedicate_for: 'other',
      honoree_name: 'Subramanian Iyer',
      occasion: 'In Memory',
      note: 'Remembering service to rural schools',
      amount_inr: 1, // ignored server-side
      payment_status: 'paid' // ignored server-side
    }, freeToken);
    assert.strictEqual(smReg.status, 201, smReg.text);
    assert.strictEqual(smReg.data.amount_inr, 365);

    // Register a second fresh Supporting Member to test paid notification & queue ordering
    const sm2Reg = await call('POST', '/api/supporting-member/register', {
      full_name: 'Vignesh TNV',
      email: 'vignesh.p5@example.org',
      phone: '9876500112',
      password: 'Password123!',
      confirm_password: 'Password123!',
      residency: 'tamil_nadu',
      country: 'India',
      state: 'Tamil Nadu',
      district_id: 2,
      assembly_constituency: 'Alandur',
      pincode: '625001',
      consent: true,
      dedicate_for: 'self'
    });
    assert.strictEqual(sm2Reg.status, 201, sm2Reg.text);
    const sm2Id = sm2Reg.data.profile.id;
    const sm2Token = sm2Reg.data.session.access_token;

    // Webhook confirms Vignesh paid ₹365 -> enters paid_supporting queue & triggers admin notification
    const hookBody = {
      profile_id: sm2Id,
      gateway_ref: 'PAY_P5_365_001',
      amount_inr: 365,
      currency: 'INR',
      status: 'paid',
      event: 'payment.captured'
    };
    const { sig } = signWebhookPayload(hookBody);
    const hookRes = await call('POST', '/api/payments/webhook', hookBody, { 'x-webhook-signature': sig });
    assert.strictEqual(hookRes.status, 200, hookRes.text);
    assert.strictEqual(hookRes.data.status, 'paid');

    // Member self-service dashboard reflects Same-Day verification message while unverified
    const sm2Me = await call('GET', '/api/my-profile', undefined, sm2Token);
    assert.strictEqual(sm2Me.status, 200);
    assert.strictEqual(sm2Me.data.profile.membership_tier, 'supporting_member');
    assert.strictEqual(sm2Me.data.profile.verification_status, 'unverified');
    assert.strictEqual(sm2Me.data.profile.payment_status, 'paid');

    // RBAC 403 enforcement: Free Volunteer, Paid Supporting Member, AND Partner Org must be refused
    const rbacFree = await call('GET', '/api/admin/verification-queue', undefined, freeToken);
    assert.strictEqual(rbacFree.status, 403);
    const rbacPaid = await call('POST', '/api/admin/verification/transition', { profile_id: sm2Id, next_status: 'verified' }, sm2Token);
    assert.strictEqual(rbacPaid.status, 403);
    const rbacNgo = await call('GET', '/api/admin/verification-queue', undefined, ngoToken);
    assert.strictEqual(rbacNgo.status, 403);

    // Filter validation checks (invalid enum / bad date range)
    const badFilter = await call('GET', '/api/admin/verification-queue?verification_status=hacked', undefined, masterToken);
    assert.strictEqual(badFilter.status, 400);
    const badDate = await call('GET', '/api/admin/verification-queue?date_from=2026-12-20&date_to=2026-12-01', undefined, masterToken);
    assert.strictEqual(badDate.status, 400);

    // Admin fetches paid_supporting queue -> sees Vignesh + paid notification
    const adminQueuePaid = await call('GET', '/api/admin/verification-queue', undefined, masterToken);
    assert.strictEqual(adminQueuePaid.status, 200);
    assert.strictEqual(adminQueuePaid.data.active_tab, 'paid_supporting');
    assert.ok(adminQueuePaid.data.items.some(i => i.id === sm2Id && i.membership_tier === 'supporting_member'));
    assert.ok(adminQueuePaid.data.notifications.some(n => n.profile_id === sm2Id && n.priority === 'same_day'));
    assert.ok(!adminQueuePaid.data.items.some(i => i.id === freeId), 'Unpaid upgraded attempt must NOT leak into Paid Supporting queue');

    // Kavitha (pending payment proof) sits in payment_incomplete
    const adminQueueInc = await call('GET', '/api/admin/verification-queue?tab=payment_incomplete&verification_status=unverified', undefined, masterToken);
    assert.strictEqual(adminQueueInc.status, 200);
    assert.ok(adminQueueInc.data.items.some(i => i.id === freeId));

    // ---- 3. State machine, Mandatory Reason, Concurrency 409, Revert RBAC & Bulk Idempotency ----
    const vigneshRow = adminQueuePaid.data.items.find(i => i.id === sm2Id);

    // Reject needs_info without reason or too short (< 10 chars)
    const shortReason = await call('POST', '/api/admin/verification/transition', {
      profile_id: sm2Id,
      next_status: 'needs_info',
      reason: 'too short',
      version: vigneshRow.version
    }, masterToken);
    assert.strictEqual(shortReason.status, 400);

    // Valid transition unverified -> needs_info (with XSS stripped)
    const toNeedsInfo = await call('POST', '/api/admin/verification/transition', {
      profile_id: sm2Id,
      next_status: 'needs_info',
      reason: '<script>alert(1)</script>Please confirm Chennai ward details over call.',
      version: vigneshRow.version
    }, masterToken);
    assert.strictEqual(toNeedsInfo.status, 200);
    assert.strictEqual(toNeedsInfo.data.member.verification_status, 'needs_info');
    assert.ok(!toNeedsInfo.data.member.verification_note.includes('<script>'));

    // Stale version -> 409 Conflict!
    const staleVersionCall = await call('POST', '/api/admin/verification/transition', {
      profile_id: sm2Id,
      next_status: 'verified',
      version: vigneshRow.version
    }, masterToken);
    assert.strictEqual(staleVersionCall.status, 409);

    // Verify with latest version -> verified
    const verifyOk = await call('POST', '/api/admin/verification/transition', {
      profile_id: sm2Id,
      next_status: 'verified',
      version: toNeedsInfo.data.member.version
    }, masterToken);
    assert.strictEqual(verifyOk.status, 200);
    assert.strictEqual(verifyOk.data.member.verification_status, 'verified');
    assert.ok(verifyOk.data.member.verified_at);

    // Create dept_admin -> cannot revert a verified member (403)
    const deptReg = await call('POST', '/api/register', {
      ...baseVol,
      username: 'deptadm_p5',
      full_name: 'Dept Admin',
      email: 'dept.p5@example.org',
      phone: '9876543288',
      aadhaarNumber: '123456789099',
      gender: 'Male',
      participation_type: 'volunteer'
    });
    assert.strictEqual(deptReg.status, 201, deptReg.text);
    const deptApprove = await call('POST', '/api/admin/verification/transition', {
      profile_id: deptReg.data.user.id,
      next_status: 'verified',
      role: 'dept_admin'
    }, masterToken);
    assert.strictEqual(deptApprove.status, 200);
    const deptLogin = await call('POST', '/api/login', { username: 'dept.p5@example.org', password: 'Password123!' });
    const deptToken = deptLogin.data.session.access_token;

    const deptRevert = await call('POST', '/api/admin/verification/transition', {
      profile_id: sm2Id,
      next_status: 'unverified',
      reason: 'Testing if non-super-admin can revert verification.'
    }, deptToken);
    assert.strictEqual(deptRevert.status, 403);

    // Master Admin CAN revert verified member with valid reason
    const masterRevert = await call('POST', '/api/admin/verification/transition', {
      profile_id: sm2Id,
      next_status: 'unverified',
      reason: 'Master admin reverting to re-check tree dedication.',
      version: verifyOk.data.member.version
    }, masterToken);
    assert.strictEqual(masterRevert.status, 200);
    assert.strictEqual(masterRevert.data.member.verification_status, 'unverified');

    // Audit log captured full transition chain
    const auditRes = await call('GET', `/api/admin/verification/audit-logs?target_user_id=${sm2Id}`, undefined, masterToken);
    assert.strictEqual(auditRes.status, 200);
    assert.ok(auditRes.data.logs.length >= 3);

    // Bulk cap check (> 25 IDs -> 400) & idempotency replay check
    const tooManyIds = Array.from({ length: VERIFICATION_BULK_LIMIT + 1 }, (_, idx) => `fake_${idx}`);
    const bulkOver = await call('POST', '/api/admin/verification/bulk', { profile_ids: tooManyIds }, masterToken);
    assert.strictEqual(bulkOver.status, 400);

    const bulk1 = await call('POST', '/api/admin/verification/bulk', {
      profile_ids: [freeId, sm2Id],
      next_status: 'verified',
      idempotency_key: 'p5_bulk_once'
    }, masterToken);
    assert.strictEqual(bulk1.status, 200, bulk1.text);
    assert.strictEqual(bulk1.data.count, 2);

    const bulkReplay = await call('POST', '/api/admin/verification/bulk', {
      profile_ids: [freeId, sm2Id],
      next_status: 'verified',
      idempotency_key: 'p5_bulk_once'
    }, masterToken);
    assert.strictEqual(bulkReplay.status, 200);
    assert.strictEqual(bulkReplay.data.idempotent, true);

    // ---- 4. Partner Portal Badge & Strict Privacy Preservation ----
    const partnerRes = await call('GET', '/api/ngo/volunteers', undefined, ngoToken);
    assert.strictEqual(partnerRes.status, 200);
    const kavithaPartnerRow = partnerRes.data.members.find(m => m.id === freeId);
    assert.ok(kavithaPartnerRow, 'Linked member should appear in Partner Portal');
    assert.strictEqual(kavithaPartnerRow.verification_status, 'verified');
    assert.strictEqual(kavithaPartnerRow.verification_badge, 'Verified');
    assert.strictEqual(kavithaPartnerRow.phone, undefined, 'phone must still be stripped from Partner API');
    assert.strictEqual(kavithaPartnerRow.email, undefined, 'email must still be stripped from Partner API');
    assert.strictEqual(kavithaPartnerRow.gateway_ref, undefined, 'payment refs must never leak to Partner API');
    assert.strictEqual(kavithaPartnerRow.receipt_no, undefined, 'receipt_no must never leak to Partner API');

    console.log('ALL PHASE 5 TESTS PASSED');
  } finally {
    srv.close();
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
