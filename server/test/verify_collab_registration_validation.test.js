const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tnv-collab-val-'));
process.env.TMP = tmp;
process.env.TEMP = tmp;
process.env.TMPDIR = tmp;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.VERCEL;

const handler = require('../server.js');
const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

let port;
function call(method, reqPath, body) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      headers: payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let data = {};
        try { data = JSON.parse(raw); } catch (_e) {}
        resolve({ status: res.statusCode, data });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const validPayload = (overrides = {}) => ({
  organisation_name: '  <script>alert(1)</script> Cauvery   Youth Trust  ',
  category: 'NGO / Trust',
  is_registered: 'yes',
  reg_number: 'TN/2020/123.A-1',
  starting_year: '2020',
  website: 'cauverytrust.org',
  volunteer_strength: '250',
  logo: LOGO,
  org_email: '  Office@CauveryTrust.org  ',
  org_phone: '919087293339',
  authority_persons: [
    { name: "Dr. A. P. O'Connor", designation: 'Managing Trustee', phone: '+91 98400 11111', email: 'Chair@CauveryTrust.org' }
  ],
  same_as_authority: false,
  pocs: [
    { name: 'S. Meenakshi', designation: 'Program Coordinator', phone: '9840022222', email: 'poc@cauverytrust.org' }
  ],
  residency: 'tamil_nadu',
  country: 'India',
  state: 'Tamil Nadu',
  district_id: 3,
  district_name: 'Chennai',
  zone: 13,
  ward: 170,
  assembly_constituency: 'Velachery',
  panchayat: 'Guindy',
  city: 'Chennai',
  pincode: '600032',
  address: 'No. 12, Anna Salai,\nGuindy, Chennai',
  interests: ['Mega Tree Plantation (1 Crore Palm Mission)'],
  proposal: 'Organising urban tree planting and youth civic workshops across Chennai.',
  participation_type: 'volunteer',
  password: 'Password@123',
  ...overrides
});

async function runClientModuleChecks() {
  const phoneMod = await import(pathToFileURL(path.resolve(__dirname, '../../client/src/lib/phone.js')).href);
  const valMod = await import(pathToFileURL(path.resolve(__dirname, '../../client/src/lib/collabValidation.js')).href);

  // 5-digit grouping
  assert.strictEqual(phoneMod.formatGrouped5('9087293339'), '90872 93339');

  // Extraction without duplicating +91
  const p1 = phoneMod.parsePhoneInput('+919087293339', '+91', 'IN');
  assert.deepStrictEqual(p1, { countryCode: '+91', countryIso: 'IN', nationalNumber: '9087293339', e164: '+919087293339' });
  const p2 = phoneMod.parsePhoneInput('919087293339', '+91', 'IN');
  assert.deepStrictEqual(p2, { countryCode: '+91', countryIso: 'IN', nationalNumber: '9087293339', e164: '+919087293339' });
  const p3 = phoneMod.parsePhoneInput('9087293339', '+91', 'IN');
  assert.deepStrictEqual(p3, { countryCode: '+91', countryIso: 'IN', nationalNumber: '9087293339', e164: '+919087293339' });
  const pIntl = phoneMod.parsePhoneInput('+971501234567', '+91', 'IN');
  assert.strictEqual(pIntl.countryCode, '+971');
  assert.strictEqual(pIntl.nationalNumber, '501234567');
  assert.strictEqual(pIntl.e164, '+971501234567');

  // Phone validation
  assert.notStrictEqual(phoneMod.validatePhoneValue({ countryCode: '+91', nationalNumber: '90872' }), '');
  assert.notStrictEqual(phoneMod.validatePhoneValue({ countryCode: '+91', nationalNumber: '5087293339' }), '');
  assert.strictEqual(phoneMod.validatePhoneValue({ countryCode: '+91', nationalNumber: '9087293339' }), '');
  assert.strictEqual(phoneMod.validatePhoneValue({ countryCode: '+971', nationalNumber: '501234567' }), '');

  // PIN warning
  assert.ok(valMod.getPincodeMismatchWarning({ country: 'India', state: 'Tamil Nadu', districtName: 'Chennai', pincode: '641001' }));
  assert.strictEqual(valMod.getPincodeMismatchWarning({ country: 'India', state: 'Tamil Nadu', districtName: 'Chennai', pincode: '600032' }), '');

  // Duplicate contact warning suppressed when sameAsAuthority=true
  const auth = [{ name: 'A', designation: 'Trustee', phone: p1, email: 'a@b.org' }];
  const poc = [{ name: 'A', designation: 'Trustee', phone: p1, email: 'a@b.org' }];
  assert.strictEqual(valMod.findDuplicateContactWarnings(auth, poc, false).length, 2);
  assert.strictEqual(valMod.findDuplicateContactWarnings(auth, poc, true).length, 0);
  console.log('  ✓ Client phone & validation module checks passed');
}

async function runServerChecks() {
  const server = http.createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;

  try {
    // Rejections mirroring client validations
    const badCases = [
      ['invalid logo mime (svg)', { logo: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }, 'logo'],
      ['whitespace-only org name', { organisation_name: '   ' }, 'organisation_name'],
      ['missing category', { category: '' }, 'category'],
      ['year below 1800', { starting_year: '1799' }, 'starting_year'],
      ['year in future', { starting_year: String(new Date().getFullYear() + 1) }, 'starting_year'],
      ['invalid reg number', { is_registered: 'yes', reg_number: 'REG@2020!' }, 'reg_number'],
      ['bare domain email rejected', { org_email: 'tamilnaduvolunteers.org' }, 'org_email'],
      ['incomplete India phone rejected', { org_phone: '+91 90872' }, 'org_phone'],
      ['India phone starting <6 rejected', { org_phone: '+91 5087293339' }, 'org_phone'],
      ['non-integer count rejected', { volunteer_strength: '500 - 1,000' }, 'volunteer_strength'],
      ['invalid authority name with digits', { authority_persons: [{ name: 'John 123', designation: 'Trustee', phone: '9840011111', email: 'c@x.org' }] }, 'authority_0_name'],
      ['too many authority persons (>2)', {
        authority_persons: [
          { name: 'One', designation: 'Trustee', phone: '9840011111', email: 'a@x.org' },
          { name: 'Two', designation: 'Trustee', phone: '9840011112', email: 'b@x.org' },
          { name: 'Three', designation: 'Trustee', phone: '9840011113', email: 'c@x.org' }
        ]
      }, 'authority_0_name'],
      ['invalid poc email', { pocs: [{ name: 'S. Priya', designation: 'Secretary', phone: '9840022222', email: 'bad-domain' }] }, 'poc_0_email'],
      ['invalid pincode', { pincode: '60003A' }, 'pincode'],
      ['short street address', { address: '12 Main' }, 'address'],
      ['invalid website', { website: 'not a url' }, 'website'],
      ['missing participation type', { participation_type: '' }, 'participation_type']
    ];

    for (const [label, patch, expectedField] of badCases) {
      const res = await call('POST', '/api/collab/register', validPayload(patch));
      assert.strictEqual(res.status, 400, `${label}: expected 400, got ${res.status} (${JSON.stringify(res.data)})`);
      assert.strictEqual(res.data.field, expectedField, `${label}: expected field ${expectedField}, got ${res.data.field}`);
    }
    console.log(`  ✓ ${badCases.length} backend validation rejection checks passed`);

    // Valid submission with normalization & sanitization
    const okRes = await call('POST', '/api/collab/register', validPayload());
    assert.strictEqual(okRes.status, 201, `Valid registration failed: ${JSON.stringify(okRes.data)}`);

    const ngoMe = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/api/ngo/me',
        method: 'GET',
        headers: { Authorization: `Bearer ${okRes.data.session.access_token}` }
      }, res => {
        let raw = '';
        res.on('data', c => { raw += c; });
        res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(raw) }));
      });
      req.on('error', reject);
      req.end();
    });
    assert.strictEqual(ngoMe.status, 200);
    const org = ngoMe.data.organisation;
    assert.strictEqual(org.organisation_name, 'alert(1) Cauvery Youth Trust');
    assert.strictEqual(org.org_email, 'office@cauverytrust.org');
    assert.strictEqual(org.org_phone, '+919087293339');
    assert.strictEqual(org.org_phone_country_code, '+91');
    assert.strictEqual(org.org_phone_national, '9087293339');
    assert.strictEqual(org.website, 'https://cauverytrust.org/');
    assert.strictEqual(org.volunteer_strength, 250);
    assert.strictEqual(org.authority_persons[0].designation, 'Managing Trustee');
    assert.strictEqual(org.authority_persons[0].phone, '+919840011111');
    assert.strictEqual(org.nodal_person, null);
    console.log('  ✓ Normalization, XSS sanitization, and phone storage checks passed');

    // International phone + Not Registered clearing reg_number
    const intlRes = await call('POST', '/api/collab/register', validPayload({
      org_email: 'intl@globaltrust.org',
      is_registered: 'no',
      reg_number: 'SHOULD_BE_CLEARED',
      org_phone: '+971501234567',
      residency: 'abroad',
      country: 'United Arab Emirates',
      nationality: 'Indian',
      state: 'Dubai',
      home_district: 'Dubai',
      district_id: 4,
      district_name: 'Coimbatore',
      zone: null,
      ward: null,
      pincode: '00000',
      authority_persons: [
        { name: 'R. Vikram', designation: 'Director', phone: '+971 50 987 6543', email: 'vikram@globaltrust.org' },
        { name: 'N. Divya', designation: 'Trustee', phone: '+91 98400 33333', email: 'divya@globaltrust.org' }
      ],
      pocs: [
        { name: 'R. Vikram', designation: 'Director', phone: '+971509876543', email: 'vikram@globaltrust.org' },
        { name: 'K. Arun', designation: 'Nodal Officer', phone: '+91 98400 44444', email: 'arun@globaltrust.org' }
      ],
      same_as_authority: true
    }));
    assert.strictEqual(intlRes.status, 201, `Intl registration failed: ${JSON.stringify(intlRes.data)}`);
    console.log('  ✓ International E.164 phone & dynamic 2nd entries check passed');
  } finally {
    server.close();
  }
}

(async () => {
  try {
    console.log('Running Collab Registration Validation Tests...');
    await runClientModuleChecks();
    await runServerChecks();
    console.log('\nALL COLLAB REGISTRATION VALIDATION CHECKS PASSED');
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(0);
  } catch (err) {
    console.error('\nFAILED:', err);
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(1);
  }
})();
