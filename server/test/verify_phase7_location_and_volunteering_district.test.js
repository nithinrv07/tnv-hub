const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tnv-phase7-'));
process.env.TMP = tmp;
process.env.TEMP = tmp;
process.env.TMPDIR = tmp;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.VERCEL;

const handler = require('../server.js');
const { DISTRICT_CONSTITUENCIES, WINGS, DEPARTMENTS_BY_WING, PAST_FIELD_WORK_DEPARTMENTS } = require('../data/constituencies');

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

function makeVolunteerPayload(overrides = {}) {
  const wing = WINGS[0];
  const rawDept = (DEPARTMENTS_BY_WING[wing] || [])[0];
  const dept = typeof rawDept === 'string' ? rawDept : (rawDept?.name || rawDept?.label || 'District Operations');
  const rawPfw = PAST_FIELD_WORK_DEPARTMENTS[0];
  const pfw = typeof rawPfw === 'string' ? rawPfw : (rawPfw?.name || rawPfw?.label || 'Fresher');
  const constituency = (DISTRICT_CONSTITUENCIES['2'] || [])[0] || '';
  return {
    full_name: 'Karthik Subramanian',
    email: `karthik.${Date.now()}.${Math.random().toString(36).slice(2, 6)}@example.com`,
    phone: '9876543210',
    residency: 'tamil_nadu',
    country: 'India',
    state: 'Tamil Nadu',
    district_id: '2',
    native_same_as_volunteering: true,
    native_state: '',
    native_district: '',
    assembly_constituency: constituency,
    panchayat: 'RS Puram',
    city: 'Coimbatore',
    pincode: '641002',
    address: 'No 12, DB Road, RS Puram, Coimbatore',
    dob: '1997-04-12',
    gender: 'Male',
    marital_status: 'Single',
    blood_group: 'O+',
    aadhaarNumber: '234567890123',
    id_consent: true,
    affiliation: 'Individual',
    occupation: 'Software Engineer',
    qualification: 'B.E.',
    company_area: 'Race Course',
    past_field_work: [pfw],
    previous_works: 'Volunteered for local lake cleanups in Coimbatore district',
    motivation: 'Want to support district community initiatives.',
    wing_to_join: wing,
    department: dept,
    mode_of_work: 'Both',
    availability_days: 'Weekends',
    availability_hours: '4-6 hours/week',
    willing_to_lead: 'no',
    participation_type: 'volunteer',
    password: 'Password@123',
    confirm_password: 'Password@123',
    ...overrides
  };
}

async function runSourceAndSchemaChecks() {
  const registerSrc = fs.readFileSync(path.resolve(__dirname, '../../client/src/pages/Register.jsx'), 'utf8');
  const smSrc = fs.readFileSync(path.resolve(__dirname, '../../client/src/pages/SupportingMember.jsx'), 'utf8');
  const dashSrc = fs.readFileSync(path.resolve(__dirname, '../../client/src/pages/Dashboard.jsx'), 'utf8');
  const adminSrc = fs.readFileSync(path.resolve(__dirname, '../../client/src/pages/Admin.jsx'), 'utf8');

  // 1. Removed old Panchayat / Ward labels & kept Aadhaar Step 1 untouched
  for (const [name, src] of [['Register.jsx', registerSrc], ['SupportingMember.jsx', smSrc], ['Dashboard.jsx', dashSrc], ['Admin.jsx', adminSrc]]) {
    assert.ok(!src.includes('Panchayat / Ward'), `${name} should not contain old "Panchayat / Ward" label`);
    assert.ok(!src.includes('Panchayat / Local Ward'), `${name} should not contain old "Panchayat / Local Ward" label`);
  }

  assert.ok(registerSrc.includes('Volunteering District *'));
  assert.ok(registerSrc.includes('Where you plan to volunteer — determines your profile district and district volunteer WhatsApp chapter.'));
  assert.ok(registerSrc.includes('My native district is the same as my volunteering district'));
  assert.ok(registerSrc.includes('Area / Village / Locality'));
  assert.ok(registerSrc.includes('Door No., Street Name, Landmark'));
  assert.ok(registerSrc.includes('pb-24') && registerSrc.includes('sm:pb-28'), 'Register.jsx should reserve bottom padding for FeedbackFab');
  assert.ok(!registerSrc.includes('type="file" name="aadhaar'), 'Step 1 Aadhaar must remain number-only (no Aadhaar file upload)');

  assert.ok(smSrc.includes('Volunteering District'));
  assert.ok(smSrc.includes('Area / Village / Locality'));
  assert.ok(smSrc.includes('pb-24') && smSrc.includes('sm:pb-28'), 'SupportingMember.jsx should reserve bottom padding for FeedbackFab');

  assert.ok(dashSrc.includes('Volunteering District'));
  assert.ok(dashSrc.includes('Native District'));
  assert.ok(dashSrc.includes('Area / Village / Locality'));
  assert.ok(dashSrc.includes("profile.panchayat || '—'"));
  assert.ok(adminSrc.includes('Volunteering District'));
  assert.ok(adminSrc.includes('Area / Village / Locality'));

  // 2. Client Zod & collabValidation unit checks
  const { registerSchema } = await import(pathToFileURL(path.resolve(__dirname, '../../client/src/lib/registerSchema.js')).href);
  const collabVal = await import(pathToFileURL(path.resolve(__dirname, '../../client/src/lib/collabValidation.js')).href);

  assert.strictEqual(collabVal.AREA_LOCALITY_HELPER, 'Village, panchayat, or neighbourhood name (optional)');
  assert.strictEqual(collabVal.validateLocalityName(''), '');
  assert.strictEqual(collabVal.validateLocalityName('Adyar'), '');
  assert.ok(collabVal.validateLocalityName('@@@###').includes('letters or numbers'));
  assert.ok(collabVal.validateLocalityName('A'.repeat(121)).includes('120'));

  const badVol = registerSchema.safeParse({ ...makeVolunteerPayload(), district_id: '' });
  assert.strictEqual(badVol.success, false);
  assert.ok(badVol.error.issues.some(i => i.path.includes('district_id') && i.message.includes('volunteering district')));

  const badSymPanchayat = registerSchema.safeParse({ ...makeVolunteerPayload(), panchayat: '!!!---' });
  assert.strictEqual(badSymPanchayat.success, false);
  assert.ok(badSymPanchayat.error.issues.some(i => i.path.includes('panchayat')));

  const badLongCity = registerSchema.safeParse({ ...makeVolunteerPayload(), city: 'C'.repeat(81) });
  assert.strictEqual(badLongCity.success, false);
  assert.ok(badLongCity.error.issues.some(i => i.path.includes('city')));

  const validDiffNative = registerSchema.safeParse({
    ...makeVolunteerPayload(),
    native_same_as_volunteering: false,
    native_state: 'Tamil Nadu',
    native_district: 'Madurai'
  });
  assert.strictEqual(validDiffNative.success, true, JSON.stringify(validDiffNative.error?.issues));
}

(async () => {
  await runSourceAndSchemaChecks();

  const srv = http.createServer(handler);
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  port = srv.address().port;

  try {
    // 3. Reject invalid location payloads on server
    const badPanchayatRes = await call('POST', '/api/register', makeVolunteerPayload({ panchayat: '###***' }));
    assert.strictEqual(badPanchayatRes.status, 400);
    assert.strictEqual(badPanchayatRes.data.field, 'panchayat');

    const badLongPanchayat = await call('POST', '/api/register', makeVolunteerPayload({ panchayat: 'X'.repeat(121) }));
    assert.strictEqual(badLongPanchayat.status, 400);
    assert.strictEqual(badLongPanchayat.data.field, 'panchayat');

    const badCityRes = await call('POST', '/api/register', makeVolunteerPayload({ city: '@' }));
    assert.strictEqual(badCityRes.status, 400);
    assert.strictEqual(badCityRes.data.field, 'city');

    const badAddrRes = await call('POST', '/api/register', makeVolunteerPayload({ address: 'No 1' }));
    assert.strictEqual(badAddrRes.status, 400);
    assert.strictEqual(badAddrRes.data.field, 'address');

    const badNativeDist = await call('POST', '/api/register', makeVolunteerPayload({
      native_same_as_volunteering: false,
      native_state: 'Tamil Nadu',
      native_district: '!!!'
    }));
    assert.strictEqual(badNativeDist.status, 400);
    assert.strictEqual(badNativeDist.data.field, 'native_district');

    // 4. Register with native_same_as_volunteering = true (default) & blank optional panchayat
    const sameRes = await call('POST', '/api/register', makeVolunteerPayload({
      panchayat: '',
      native_same_as_volunteering: true
    }));
    assert.strictEqual(sameRes.status, 201, `Expected 201, got ${sameRes.status}: ${sameRes.text}`);
    assert.strictEqual(sameRes.data.profile.district_name, 'Chengalpattu');
    assert.strictEqual(sameRes.data.profile.volunteering_district, 'Chengalpattu');
    assert.strictEqual(sameRes.data.profile.native_same_as_volunteering, true);
    assert.strictEqual(sameRes.data.profile.native_district, null);
    assert.strictEqual(sameRes.data.profile.panchayat, null);

    // 5. Register with different native district + XSS payload stripped from address
    const diffRes = await call('POST', '/api/register', makeVolunteerPayload({
      district_id: '2', // Chengalpattu volunteering district
      native_same_as_volunteering: false,
      native_state: 'Tamil Nadu',
      native_district: 'Madurai',
      panchayat: 'Tambaram East',
      address: '<script>alert(1)</script>14 GST Road, Chengalpattu'
    }));
    assert.strictEqual(diffRes.status, 201, `Expected 201, got ${diffRes.status}: ${diffRes.text}`);
    const token = diffRes.data.session.access_token;

    const myProf = await call('GET', '/api/my-profile', undefined, { Authorization: `Bearer ${token}` });
    assert.strictEqual(myProf.status, 200);
    assert.strictEqual(myProf.data.profile.volunteering_district, 'Chengalpattu');
    assert.strictEqual(myProf.data.profile.district_name, 'Chengalpattu');
    assert.strictEqual(myProf.data.profile.native_same_as_volunteering, false);
    assert.strictEqual(myProf.data.profile.native_state, 'Tamil Nadu');
    assert.strictEqual(myProf.data.profile.native_district, 'Madurai');
    assert.strictEqual(myProf.data.profile.panchayat, 'Tambaram East');
    assert.ok(!String(myProf.data.profile.address || '').includes('<script>'), 'Address should sanitize HTML/script tags');

    console.log('Phase 7 location simplification & volunteering district verification PASSED.');
  } finally {
    srv.close();
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
