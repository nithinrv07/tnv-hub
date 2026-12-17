const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tnv-phase4-'));
process.env.TMP = tmp;
process.env.TEMP = tmp;
process.env.TMPDIR = tmp;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.VERCEL;
delete process.env.ENABLE_80G_TAX_BENEFIT;

const handler = require('../server.js');
const { createSupportRoutes } = require('../routes/support');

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

async function run() {
  console.log('Running Phase 4 SupportInquiryBox Tests...');

  const server = http.createServer(handler);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;

  try {
    // 1. Setup Admin, Volunteer A, Supporting Member B, Organisation C
    const adminLogin = await call('POST', '/api/login', { username: 'masteradmin', password: 'AdminPassword2026!' });
    assert.strictEqual(adminLogin.status, 200);
    const adminToken = adminLogin.data.session.access_token;

    const baseVol = {
      dob: '1996-05-12', gender: 'Female', blood_group: 'O+',
      work_study_status: 'Working', company_area: 'Adyar', address: '12 Main Rd, Adyar',
      district_id: 3, zone: 13, ward: 173, assembly_constituency: 'Velachery', pincode: '600020',
      wing_to_join: 'Operations Wing', department: 'Field Operations Department',
      mode_of_work: 'Hybrid', past_field_work: ['Fresher'],
      country: 'India', state: 'Tamil Nadu', id_consent: true,
      affiliation: 'Individual', password: 'secret123', confirm_password: 'secret123'
    };
    const volA = await call('POST', '/api/register', {
      ...baseVol,
      full_name: 'Kavya Natarajan', phone: '9840077111', email: 'kavya.sup@example.org', aadhaarNumber: '789012341111'
    });
    assert.strictEqual(volA.status, 201);
    const tokenA = volA.data.session.access_token;
    const idA = volA.data.profile.id;

    const volB = await call('POST', '/api/register', {
      ...baseVol,
      full_name: 'Manoj Selvam', phone: '9840077222', email: 'manoj.sup@example.org', aadhaarNumber: '789012342222'
    });
    assert.strictEqual(volB.status, 201);
    const tokenB = volB.data.session.access_token;
    const idB = volB.data.profile.id;

    const orgC = await call('POST', '/api/collab/register', {
      logo: TINY_PNG,
      organisation_name: 'Cauvery Civic Alliance',
      category: 'NGO / Trust',
      starting_year: 2019,
      is_registered: 'yes',
      reg_number: 'TN-SUP-2019',
      org_email: 'cauvery.sup@example.org',
      org_phone: '9840077333',
      residency: 'tamil_nadu', country: 'India', state: 'Tamil Nadu',
      district_id: 3, zone: 13, ward: 170, assembly_constituency: 'Velachery', pincode: '600032',
      address: '42 Besant Avenue, Adyar, Chennai', city: 'Chennai',
      volunteer_strength: 100, participation_type: 'volunteer',
      interests: ['Environment & Tree Plantation'],
      proposal: 'Community green drives across Chennai zones.',
      authority_persons: [{ name: 'Meenakshi Sundaram', designation: 'Chairperson', phone: '9840077334', email: 'chair@cauvery.example.org' }],
      pocs: [{ name: 'Karthik S', designation: 'Lead', phone: '9840077335', email: 'poc@cauvery.example.org' }],
      password: 'Password123!'
    });
    assert.strictEqual(orgC.status, 201);
    const tokenC = orgC.data.session.access_token;
    const orgCodeC = orgC.data.profile.org_code;

    // 2. Unauthenticated rejection
    const unauth = await call('POST', '/api/support/tickets', { inquiry_type: 'Query', subject: 'Hello world', message: 'Need help with portal access.' });
    assert.strictEqual(unauth.status, 401);

    // 3. Input validation rejections
    const badType = await call('POST', '/api/support/tickets', {
      inquiry_type: 'HackType', subject: 'Valid subject here', message: 'Valid message length here.'
    }, tokenA);
    assert.strictEqual(badType.status, 400);
    assert.strictEqual(badType.data.field, 'inquiry_type');

    const badSubject = await call('POST', '/api/support/tickets', {
      inquiry_type: 'Query', subject: '    ', message: 'Valid message length here.'
    }, tokenA);
    assert.strictEqual(badSubject.status, 400);
    assert.strictEqual(badSubject.data.field, 'subject');

    const badMsg = await call('POST', '/api/support/tickets', {
      inquiry_type: 'Complaint', subject: 'Valid subject here', message: 'Too short'
    }, tokenA);
    assert.strictEqual(badMsg.status, 400);
    assert.strictEqual(badMsg.data.field, 'message');

    const badEmail = await call('POST', '/api/support/tickets', {
      inquiry_type: 'Enquiry', subject: 'Valid subject here', message: 'Valid detailed inquiry message.',
      callback_email: 'tamilnaduvolunteers.org'
    }, tokenA);
    assert.strictEqual(badEmail.status, 400);
    assert.strictEqual(badEmail.data.field, 'callback_email');

    const badPhone = await call('POST', '/api/support/tickets', {
      inquiry_type: 'Enquiry', subject: 'Valid subject here', message: 'Valid detailed inquiry message.',
      callback_phone: '+91 1234567890'
    }, tokenA);
    assert.strictEqual(badPhone.status, 400);
    assert.strictEqual(badPhone.data.field, 'callback_phone');

    const badAttMime = await call('POST', '/api/support/tickets', {
      inquiry_type: 'Query', subject: 'Attachment mime test', message: 'Testing invalid html upload rejection.',
      attachment: { name: 'evil.html', data: 'data:text/html;base64,PGgxPnhzczwvaDE+' }
    }, tokenA);
    assert.strictEqual(badAttMime.status, 400);
    assert.strictEqual(badAttMime.data.field, 'attachment');

    const bigBuf = Buffer.alloc(5 * 1024 * 1024 + 50, 1).toString('base64');
    const badAttSize = await call('POST', '/api/support/tickets', {
      inquiry_type: 'Query', subject: 'Attachment size test', message: 'Testing 5MB cap rejection cleanly.',
      attachment: { name: 'huge.png', data: `data:image/png;base64,${bigBuf}` }
    }, tokenA);
    assert.strictEqual(badAttSize.status, 400);
    assert.strictEqual(badAttSize.data.field, 'attachment');

    // Cross-user IDOR on reference_id rejected with 403
    const crossRef = await call('POST', '/api/support/tickets', {
      inquiry_type: 'Query', subject: 'Cross user ref test', message: 'Trying to reference another org code.',
      reference_id: orgCodeC
    }, tokenA);
    assert.strictEqual(crossRef.status, 403);
    console.log('  ✓ Support ticket validation, attachment checks & reference IDOR passed');

    // 4. Valid ticket creation with XSS sanitization, E.164 normalization & private attachment
    const createA = await call('POST', '/api/support/tickets', {
      inquiry_type: 'Complaint',
      subject: '<b>ID card district mismatch</b>',
      message: '<script>alert(1)</script>Please update my district details on the volunteer card.',
      reference_id: idA,
      callback_email: 'KAVYA.SUP@EXAMPLE.ORG ',
      callback_phone: '9087293339',
      attachment: { name: 'proof.png', data: TINY_PNG },
      status: 'Resolved' // Spoofed status must be ignored!
    }, tokenA);
    assert.strictEqual(createA.status, 201, `createA failed: ${JSON.stringify(createA.data)}`);
    const tktA = createA.data.ticket;
    assert.match(tktA.ticket_number, /^TNV-SUP-\d{4}-\d{4,}$/);
    assert.strictEqual(tktA.status, 'Open');
    assert.strictEqual(tktA.subject, 'ID card district mismatch');
    assert.ok(!tktA.message.includes('<script>'));
    assert.strictEqual(tktA.callback_email, 'kavya.sup@example.org');
    assert.strictEqual(tktA.callback_phone, '+919087293339');
    assert.ok(tktA.attachment?.download_path.endsWith('/attachment'));

    const createC = await call('POST', '/api/support/tickets', {
      inquiry_type: 'Enquiry',
      subject: 'Partner event verification question',
      message: 'When will our submitted Adyar coastal drive event be reviewed?',
      reference_id: orgCodeC
    }, tokenC);
    assert.strictEqual(createC.status, 201);
    assert.strictEqual(createC.data.ticket.owner_role, 'ngo');
    assert.match(createC.data.ticket.ticket_number, /^TNV-SUP-\d{4}-0002$/);

    // 5. Cross-user & cross-org isolation (403 on ticket & attachment)
    const listB = await call('GET', '/api/support/tickets', undefined, tokenB);
    assert.strictEqual(listB.status, 200);
    assert.strictEqual(listB.data.items.length, 0);

    const getAasB = await call('GET', `/api/support/tickets/${tktA.ticket_number}`, undefined, tokenB);
    assert.strictEqual(getAasB.status, 403);
    const getAasC = await call('GET', `/api/support/tickets/${tktA.ticket_number}`, undefined, tokenC);
    assert.strictEqual(getAasC.status, 403);

    const attAsB = await call('GET', tktA.attachment.download_path, undefined, tokenB);
    assert.strictEqual(attAsB.status, 403);
    const attAsA = await call('GET', tktA.attachment.download_path, undefined, tokenA);
    assert.strictEqual(attAsA.status, 200);
    assert.strictEqual(attAsA.headers['content-type'], 'image/png');
    console.log('  ✓ TNV-SUP-YYYY-XXXX generation, XSS/phone normalization & cross-user 403 isolation passed');

    // 6. Admin queue filters & mandatory reply validation
    const nonAdminReply = await call('POST', `/api/support/admin/tickets/${tktA.ticket_number}/reply`, {
      status: 'Resolved', admin_reply: 'Trying to resolve my own ticket.'
    }, tokenA);
    assert.strictEqual(nonAdminReply.status, 403);

    const emptyReplyResolve = await call('POST', `/api/support/admin/tickets/${tktA.ticket_number}/reply`, {
      status: 'Resolved', admin_reply: ''
    }, adminToken);
    assert.strictEqual(emptyReplyResolve.status, 400);
    assert.strictEqual(emptyReplyResolve.data.field, 'admin_reply');

    const adminFilterNgo = await call('GET', '/api/support/tickets?role=ngo&type=Enquiry&status=Open', undefined, adminToken);
    assert.strictEqual(adminFilterNgo.status, 200);
    assert.strictEqual(adminFilterNgo.data.items.length, 1);
    assert.strictEqual(adminFilterNgo.data.items[0].ticket_number, createC.data.ticket.ticket_number);

    const resolveA = await call('POST', `/api/support/admin/tickets/${tktA.ticket_number}/reply`, {
      status: 'Resolved',
      admin_reply: '<b>Updated</b> your district record cleanly.'
    }, adminToken);
    assert.strictEqual(resolveA.status, 200);
    assert.strictEqual(resolveA.data.ticket.status, 'Resolved');
    assert.strictEqual(resolveA.data.ticket.admin_reply, 'Updated your district record cleanly.');

    const ownerViewA = await call('GET', `/api/support/tickets/${tktA.ticket_number}`, undefined, tokenA);
    assert.strictEqual(ownerViewA.status, 200);
    assert.strictEqual(ownerViewA.data.ticket.display_status, 'Resolved');
    console.log('  ✓ Admin ticket filters, mandatory resolution note & reply workflow passed');

    // 7. Rate limit check (using clean low-cap unit test of createSupportRoutes)
    const rlSupport = createSupportRoutes({
      supabaseBridge: { getSupabaseSnapshot: async () => null, saveSupabaseSnapshot: async () => {} },
      getAuthUser: async () => ({ id: 'u_rate', role: 'volunteer', full_name: 'Rate Test' }),
      sendJson: (res, code, data) => { res._code = code; res._data = data; },
      rateLimitMax: 2,
      rateLimitWindowMs: 60000
    });
    const postTicket = async () => {
      const fakeRes = {};
      await rlSupport.handle(
        { method: 'POST', headers: {}, socket: { remoteAddress: '10.0.0.99' }, body: { inquiry_type: 'Query', subject: 'Rate limit test', message: 'Testing rate limiter behavior cleanly.' } },
        fakeRes,
        '/api/support/tickets',
        {}
      );
      return fakeRes;
    };
    assert.strictEqual((await postTicket())._code, 201);
    assert.strictEqual((await postTicket())._code, 201);
    assert.strictEqual((await postTicket())._code, 429);
    console.log('  ✓ Rate limiting (429 Too Many Requests) passed');

    console.log('\nALL PHASE 4 SUPPORT INQUIRY BOX CHECKS PASSED');
  } finally {
    server.close();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_e) {}
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
