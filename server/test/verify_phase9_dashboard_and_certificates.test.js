const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tnv-phase9-'));
process.env.TMP = tmp;
process.env.TEMP = tmp;
process.env.TMPDIR = tmp;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.VERCEL;

const handler = require('../server.js');
const certLinking = require('../lib/certificateLinking');
const { WINGS, DEPARTMENTS_BY_WING, DISTRICT_CONSTITUENCIES } = require('../data/constituencies');

let port;
function call(method, reqPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const rawBody = body !== undefined ? JSON.stringify(body) : null;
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
        const text = Buffer.concat(chunks).toString('utf8');
        let data = {};
        try { data = JSON.parse(text); } catch (_e) {}
        resolve({ status: res.statusCode, data, text });
      });
    });
    req.on('error', reject);
    if (rawBody !== null) req.write(rawBody);
    req.end();
  });
}

async function runUnitAndSourceChecks() {
  const dashSrc = fs.readFileSync(path.resolve(__dirname, '../../client/src/pages/Dashboard.jsx'), 'utf8');
  const fwSrc = fs.readFileSync(path.resolve(__dirname, '../../client/src/components/FieldWorkList.jsx'), 'utf8');
  const dh = await import(pathToFileURL(path.resolve(__dirname, '../../client/src/lib/dashboardHelpers.js')).href);

  // 1. Source polish checks
  assert.ok(!dashSrc.includes('fee not paid yet'), 'Old "fee not paid yet" text should be replaced');
  assert.ok(dashSrc.includes('items-stretch'), '3-column grid uses equal-height items-stretch');
  assert.ok(dashSrc.includes('More · View full details'), 'Profile card includes More expansion trigger');
  assert.ok(dashSrc.includes('Area / Village / Locality'), 'Location card uses simplified label');
  assert.ok(fwSrc.includes('Experience details'), 'Legacy Fresher contradiction suppresses Fresher chip');

  // 2. Unpaid vs Prior Paid / Renewal CTA logic
  const unpaid = dh.getMembershipCtaLabels({ isPaid: false, paymentHistory: [] });
  assert.strictEqual(unpaid.hasPriorPaid, false);
  assert.strictEqual(unpaid.actionLabel, 'Pay Membership Fee (₹365)');
  assert.strictEqual(unpaid.validityBadgeText, 'Membership fee unpaid');

  const expiredRenewal = dh.getMembershipCtaLabels({
    isPaid: false,
    paymentHistory: [{ valid_until: '15 Jun 2025' }]
  });
  assert.strictEqual(expiredRenewal.hasPriorPaid, true);
  assert.strictEqual(expiredRenewal.actionLabel, 'Renew Membership');
  assert.strictEqual(expiredRenewal.actionLabelWithAmount, 'Renew Membership (₹365)');
  assert.strictEqual(expiredRenewal.validityBadgeText, 'Valid until 15 Jun 2025');

  // 3. Concise Volunteer ID formatting
  assert.strictEqual(dh.formatDisplayMemberId({ id: 'usr_a1b2c3d4-5678-90ab-cdef-1234567890ef' }), 'TNV-7890EF');
  assert.strictEqual(dh.formatDisplayMemberId({ id: 'usr_abc12345', tnv_id: 'TNV-CHE-0009' }), 'TNV-CHE-0009');
  assert.strictEqual(dh.canonicalMemberId({ id: 'usr_a1b2c3d4-5678-90ab-cdef-1234567890ef' }), 'usr_a1b2c3d4-5678-90ab-cdef-1234567890ef');

  // 4. Legacy Fresher + experience mismatch detection
  assert.strictEqual(dh.hasFresherExperienceMismatch({ past_field_work: ['Fresher'], previous_works: '5 years flood relief' }), true);
  assert.strictEqual(dh.hasFresherExperienceMismatch({ past_field_work: ['Fresher'], previous_works: '' }), false);

  // 5. Phone normalization & certificate dedupe unit checks
  assert.strictEqual(certLinking.normalizePhoneKey('90872 93339'), '+919087293339');
  assert.strictEqual(certLinking.normalizePhoneKey('919087293339'), '+919087293339');
  assert.strictEqual(certLinking.phonesMatchNormalized('+91 90872 93339', '9087293339'), true);
}

(async () => {
  await runUnitAndSourceChecks();

  const srv = http.createServer(handler);
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  port = srv.address().port;

  try {
    // 6. Register volunteer with 10-digit Indian phone
    const wing = WINGS[0];
    const rawDept = (DEPARTMENTS_BY_WING[wing] || [])[0];
    const dept = typeof rawDept === 'string' ? rawDept : (rawDept?.name || 'District Operations');
    const volRes = await call('POST', '/api/register', {
      full_name: 'Aravind Natarajan',
      email: `aravind.p9.${Date.now()}@example.com`,
      phone: '9087293339',
      residency: 'tamil_nadu',
      country: 'India',
      state: 'Tamil Nadu',
      district_id: '2',
      native_same_as_volunteering: true,
      assembly_constituency: (DISTRICT_CONSTITUENCIES['2'] || [])[0] || '',
      city: 'Chengalpattu',
      pincode: '603001',
      address: 'No 14 Temple Street, Chengalpattu',
      dob: '1997-07-07',
      gender: 'Male',
      blood_group: 'O+',
      aadhaarNumber: '234567890123',
      id_consent: true,
      affiliation: 'Individual',
      occupation: 'Engineer',
      qualification: 'B.E.',
      company_area: 'Tambaram',
      past_field_work: ['Fresher'],
      motivation: 'Ready to contribute to community awards and medical camps.',
      wing_to_join: wing,
      department: dept,
      mode_of_work: 'Both',
      availability_days: 'Weekends',
      availability_hours: '4-6 hours/week',
      willing_to_lead: 'no',
      participation_type: 'volunteer',
      password: 'Password@123',
      confirm_password: 'Password@123'
    });
    assert.strictEqual(volRes.status, 201, `Expected 201, got ${volRes.status}: ${volRes.text}`);
    const volToken = volRes.data.session.access_token;

    // 7. Non-admin cannot call /api/certificates/link
    const forbiddenLink = await call('POST', '/api/certificates/link', {
      phone: '+919087293339',
      event_id: 'evt_sevai_2026',
      event_title: 'Sevai Chemmal Award function'
    }, { Authorization: `Bearer ${volToken}` });
    assert.strictEqual(forbiddenLink.status, 403);

    // Sign in as Master Admin
    const adminLogin = await call('POST', '/api/login', {
      username: 'masteradmin',
      password: process.env.ADMIN_PASSWORD || 'AdminPassword2026!'
    });
    assert.strictEqual(adminLogin.status, 200);
    const adminToken = adminLogin.data.session.access_token;

    // Invalid category rejected
    const badCat = await call('POST', '/api/certificates/link', {
      phone: '9087293339',
      event_id: 'evt_bad',
      event_title: 'Bad Category Event',
      event_category: 'Invalid Category'
    }, { Authorization: `Bearer ${adminToken}` });
    assert.strictEqual(badCat.status, 400);

    // 8. Import legacy 3rd Medical Camp + upcoming Sevai Chemmal Award function using varied phone styles
    const batch = [
      {
        phone: '919087293339',
        volunteer_name: 'Aravind Natarajan',
        event_id: 'evt_kunnathur_med_3',
        event_title: '3rd Medical Camp – Kunnathur',
        event_date: '2025-11-12',
        event_district: 'Tiruppur',
        event_category: 'Medical Camp',
        certificate_type: 'Appreciation'
      },
      {
        phone: '+91 90872 93339',
        volunteer_name: 'Aravind Natarajan',
        event_id: 'evt_sevai_chemmal_2026',
        event_title: 'Sevai Chemmal Award function',
        event_date: '2026-12-20',
        event_district: 'Chennai',
        event_category: 'Award Function',
        certificate_type: 'Award'
      }
    ];
    const link1 = await call('POST', '/api/certificates/link', { certificates: batch }, { Authorization: `Bearer ${adminToken}` });
    assert.strictEqual(link1.status, 200);
    assert.strictEqual(link1.data.imported_count, 2);
    assert.strictEqual(link1.data.skipped_duplicates, 0);

    // Re-import with slight phone formatting differences -> must dedupe via normalized_phone + event_id + certificate_type
    const linkDup = await call('POST', '/api/certificates/link', {
      certificates: [
        { ...batch[0], phone: '9087293339' },
        { ...batch[1], phone: '+919087293339' }
      ]
    }, { Authorization: `Bearer ${adminToken}` });
    assert.strictEqual(linkDup.status, 200);
    assert.strictEqual(linkDup.data.imported_count, 0);
    assert.strictEqual(linkDup.data.skipped_duplicates, 2);

    // 9. Volunteer fetches /api/certificates/my-certificates and gets both auto-linked certificates with categories
    const myCerts = await call('GET', '/api/certificates/my-certificates', undefined, {
      Authorization: `Bearer ${volToken}`
    });
    assert.strictEqual(myCerts.status, 200);
    assert.strictEqual(myCerts.data.certificates.length, 2);
    const med = myCerts.data.certificates.find(c => c.event_id === 'evt_kunnathur_med_3');
    const award = myCerts.data.certificates.find(c => c.event_id === 'evt_sevai_chemmal_2026');
    assert.strictEqual(med.event_category, 'Medical Camp');
    assert.strictEqual(award.event_title, 'Sevai Chemmal Award function');
    assert.strictEqual(award.event_category, 'Award Function');
    assert.strictEqual(award.certificate_type, 'Award');

    console.log('Phase 9 Dashboard polish, unpaid/renewal labels & certificate linking verification PASSED.');
  } finally {
    srv.close();
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
