const assert = require('assert');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tnv-phase2-'));
process.env.TMP = tmp;
process.env.TEMP = tmp;
process.env.TMPDIR = tmp;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.VERCEL;
delete process.env.ENABLE_80G_TAX_BENEFIT;

const handler = require('../server.js');
const mailTemplates = require('../mail/templates');
const ORG = require('../data/org');
const { SECRET_KEY } = require('../supabase_bridge');

let port;
function call(method, reqPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const rawBody = body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      headers: {
        ...(rawBody !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(rawBody) } : {}),
        ...headers
      }
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const text = buf.toString('utf8');
        let data = {};
        try { data = JSON.parse(text); } catch (_e) {}
        resolve({ status: res.statusCode, data, raw: buf, text, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (rawBody !== null) req.write(rawBody);
    req.end();
  });
}

async function runModuleAndFlagChecks() {
  const cfg = await import(pathToFileURL(path.resolve(__dirname, '../../client/src/lib/membershipConfig.js')).href);
  const treeCompSrc = fs.readFileSync(path.resolve(__dirname, '../../client/src/components/form/TreeDedicationFields.jsx'), 'utf8');
  const joinSrc = fs.readFileSync(path.resolve(__dirname, '../../client/src/components/JoinChoiceSection.jsx'), 'utf8');

  assert.strictEqual(cfg.ENABLE_80G_TAX_BENEFIT, false, 'Client ENABLE_80G_TAX_BENEFIT defaults to false');
  assert.strictEqual(ORG.ENABLE_80G_TAX_BENEFIT, false, 'Server ENABLE_80G_TAX_BENEFIT defaults to false');
  assert.strictEqual(cfg.ENABLE_TNV_365_BANNER, true, 'TNV 365 banner toggle defaults to true');
  assert.strictEqual(cfg.SUPPORTING_MEMBERSHIP_PLAN.amountInr, 365);

  // Two-card copy & zero third-party BPI/ayala branding
  assert.ok(joinSrc.includes('Join Tamil Nadu Volunteers'));
  assert.ok(joinSrc.includes('தமிழ்நாடு தன்னார்வலர்களுடன் இணையுங்கள்'));
  assert.ok(joinSrc.includes('TNV 365'));
  assert.ok(joinSrc.includes('One Year. One Contribution. One Movement.'));
  assert.ok(joinSrc.includes('365 Days – 365 Rupees – One Supporting Member – One Stronger Tamil Nadu.'));
  assert.ok(joinSrc.includes('Both categories are part of the same TNV community. General volunteering opportunities remain accessible to everyone.'));
  assert.ok(!/ayalafoundation|bpi/i.test(joinSrc), 'No third-party branding in JoinChoiceSection');

  // Occasion-agnostic tree copy
  assert.strictEqual(cfg.TREE_PLANTATION_COPY.en, 'A tree will be planted in their name.');
  assert.strictEqual(cfg.TREE_PLANTATION_COPY.ta, 'அவர்கள் பெயரில் ஒரு மரம் நடப்படும்.');
  assert.ok(treeCompSrc.includes('Tree Plantation Dedication'));

  // Email templates suppress 80G when flag is false
  const donEmail = mailTemplates.donationReceipt({
    donor_name: 'Karthik',
    amount: 500,
    receipt_no: 'TNV-DON-2026-0001',
    receipt_url: 'https://tnv.example/r.pdf',
    verify_url: 'https://tnv.example/verify'
  });
  assert.ok(!/80G/i.test(donEmail.subject + donEmail.html + donEmail.text), '80G omitted from donation email when flag is false');
  assert.ok(/Payment Acknowledgment Receipt/i.test(donEmail.html));

  console.log('  ✓ Flags, Two-Card copy, tree-plantation copy, and 80G email gate checks passed');
}

async function runHttpChecks() {
  const server = http.createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;

  try {
    // 1. Validation rejections on /api/supporting-member/register
    const badEmail = await call('POST', '/api/supporting-member/register', {
      full_name: 'Anitha Sundar',
      email: 'tamilnaduvolunteers.org',
      phone: '9840012345',
      district_id: 3, zone: 13, ward: 170, pincode: '600032',
      consent: true, password: 'secret123'
    });
    assert.strictEqual(badEmail.status, 400);
    assert.strictEqual(badEmail.data.field, 'email');

    const badHonoree = await call('POST', '/api/supporting-member/register', {
      full_name: 'Anitha Sundar',
      email: 'anitha@example.org',
      phone: '+91 98400 12345',
      country: 'India', state: 'Tamil Nadu', district_id: 4, pincode: '641001',
      tree_dedication: { dedicate_for: 'other', honoree_name: '123', occasion: 'Birthday' },
      consent: true, password: 'secret123'
    });
    assert.strictEqual(badHonoree.status, 400);
    assert.strictEqual(badHonoree.data.field, 'honoree_name');

    const badOtherOcc = await call('POST', '/api/supporting-member/register', {
      full_name: 'Anitha Sundar',
      email: 'anitha@example.org',
      phone: '+91 98400 12345',
      country: 'India', state: 'Tamil Nadu', district_id: 4, pincode: '641001',
      tree_dedication: { dedicate_for: 'other', honoree_name: 'Lakshmi Devi', occasion: 'Other', custom_occasion: 'A' },
      consent: true, password: 'secret123'
    });
    assert.strictEqual(badOtherOcc.status, 400);
    assert.strictEqual(badOtherOcc.data.field, 'custom_occasion');

    const noConsent = await call('POST', '/api/supporting-member/register', {
      full_name: 'Anitha Sundar',
      email: 'anitha@example.org',
      phone: '+91 98400 12345',
      country: 'India', state: 'Tamil Nadu', district_id: 4, pincode: '641001',
      tree_dedication: { dedicate_for: 'self' },
      consent: false, password: 'secret123'
    });
    assert.strictEqual(noConsent.status, 400);
    assert.strictEqual(noConsent.data.field, 'consent');

    // 2. Server-derived ₹365 pricing (ignores client tampered amount/currency) + idempotency
    const idemKey = 'idem-sm-001';
    const smRes = await call('POST', '/api/supporting-member/register', {
      full_name: 'Anitha Sundar',
      email: 'anitha@example.org',
      phone: '919840012345',
      country: 'India', state: 'Tamil Nadu',
      district_id: 3, zone: 13, ward: 170, pincode: '600032',
      amount: 1,
      amount_inr: 1,
      currency: 'USD',
      tree_dedication: {
        dedicate_for: 'other',
        honoree_name: '<b>Meenakshi</b> Sundar',
        occasion: 'Other',
        custom_occasion: 'Teacher Tribute',
        note: '  For inspiring our district students!  '
      },
      consent: true,
      password: 'secret123'
    }, { 'Idempotency-Key': idemKey });

    assert.strictEqual(smRes.status, 201);
    assert.strictEqual(smRes.data.amount_inr, 365, 'Server must derive 365 INR regardless of client amount');
    assert.strictEqual(smRes.data.currency, 'INR');
    assert.strictEqual(smRes.data.profile.phone, '+919840012345');
    assert.strictEqual(smRes.data.profile.membership_paid, false, 'Unpaid until webhook/admin verifies');
    assert.strictEqual(smRes.data.profile.tree_dedication.honoree_name, 'Meenakshi Sundar');

    // Idempotent replay does not create a duplicate order/user
    const replayRes = await call('POST', '/api/supporting-member/register', {
      full_name: 'Anitha Sundar',
      email: 'anitha@example.org',
      phone: '919840012345',
      district_id: 3, zone: 13, ward: 170, pincode: '600032',
      consent: true, password: 'secret123'
    }, { 'Idempotency-Key': idemKey });
    assert.strictEqual(replayRes.status, 200);
    assert.strictEqual(replayRes.data.idempotent, true);
    assert.strictEqual(replayRes.data.order_id, smRes.data.order_id);

    // 3. Gateway webhook signature verification & tampered amount rejection
    const webhookBody = JSON.stringify({
      profile_id: smRes.data.profile.id,
      gateway_ref: 'RZP_PAY_99887766',
      amount_inr: 365,
      currency: 'INR',
      status: 'paid'
    });
    const badSig = await call('POST', '/api/payments/webhook', webhookBody, { 'X-TNV-Signature': 'deadbeef' });
    assert.strictEqual(badSig.status, 401, 'Invalid webhook signature must fail with 401');

    const tamperedBody = JSON.stringify({
      profile_id: smRes.data.profile.id,
      gateway_ref: 'RZP_PAY_TAMPER',
      amount_inr: 1,
      currency: 'INR',
      status: 'paid'
    });
    const tamperedSig = crypto.createHmac('sha256', SECRET_KEY).update(tamperedBody).digest('hex');
    const tamperedRes = await call('POST', '/api/payments/webhook', tamperedBody, { 'X-TNV-Signature': tamperedSig });
    assert.strictEqual(tamperedRes.status, 400, 'Tampered webhook amount must be rejected');

    const validSig = crypto.createHmac('sha256', SECRET_KEY).update(webhookBody).digest('hex');
    const okWebhook = await call('POST', '/api/payments/webhook', webhookBody, { 'X-TNV-Signature': validSig });
    assert.strictEqual(okWebhook.status, 200);
    assert.strictEqual(okWebhook.data.status, 'paid');
    assert.ok(okWebhook.data.receipt_no.startsWith('TNV-R-'));
    assert.ok(okWebhook.data.tnv_id.startsWith('TNV-CHE-'));
    assert.strictEqual(okWebhook.data.tree_plantation.status, 'queued');
    assert.strictEqual(okWebhook.data.tree_plantation.honoree_name, 'Meenakshi Sundar');

    // Membership PDF receipt contains Payment Acknowledgment Receipt and NO 80G wording
    const pdfRes = await call('GET', okWebhook.data.signed_url);
    assert.strictEqual(pdfRes.status, 200);
    assert.ok(pdfRes.text.includes('ANNUAL SUPPORTING MEMBERSHIP CONTRIBUTION RECEIPT'));
    assert.ok(pdfRes.text.includes('Payment Acknowledgment Receipt'));
    assert.ok(!/80G/i.test(pdfRes.text), 'Membership receipt must omit 80G when flag is false');

    // 4. Existing free volunteer links to paid membership without creating duplicate user
    const freeVol = await call('POST', '/api/register', {
      full_name: 'Suresh Kumar',
      email: 'suresh.free@example.org',
      phone: '9840055555',
      aadhaarNumber: '667788990011',
      id_consent: true,
      district_id: 4,
      pincode: '641001',
      blood_group: 'O+',
      affiliation: 'Individual',
      company_area: 'RS Puram',
      occupation: 'Working',
      qualification: 'B.E.',
      wing_to_join: 'Management',
      department: 'Tech',
      mode_of_work: 'Hybrid',
      availability_days: 'Weekends',
      availability_hours: '3 to 6 hours',
      willing_to_lead: 'yes',
      participation_type: 'volunteer',
      past_field_work: ['Fresher'],
      password: 'password123',
      confirm_password: 'password123'
    });
    assert.strictEqual(freeVol.status, 201);
    const volId = freeVol.data.profile.id;
    const volToken = freeVol.data.session.access_token;

    const upgradeRes = await call('POST', '/api/supporting-member/register', {
      full_name: 'Suresh Kumar',
      email: 'suresh.free@example.org',
      phone: '+91 98400 55555',
      country: 'India',
      state: 'Tamil Nadu',
      district_id: 4,
      pincode: '641001',
      tree_dedication: { dedicate_for: 'self' },
      consent: true
    }, { Authorization: `Bearer ${volToken}`, 'Idempotency-Key': 'idem-upgrade-001' });
    assert.strictEqual(upgradeRes.status, 201);
    assert.strictEqual(upgradeRes.data.linked_existing, true);
    assert.strictEqual(upgradeRes.data.profile.id, volId, 'Linked Supporting Membership must reuse existing volunteer ID');

    console.log('  ✓ Supporting Member validation, server ₹365 pricing, webhook HMAC, PDF gate & volunteer linking passed');
  } finally {
    server.close();
  }
}

(async () => {
  try {
    console.log('Running Phase 2 Membership & Compliance Tests...');
    await runModuleAndFlagChecks();
    await runHttpChecks();
    console.log('\nALL PHASE 2 MEMBERSHIP & COMPLIANCE CHECKS PASSED');
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(0);
  } catch (err) {
    console.error('\nFAILED:', err);
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(1);
  }
})();
