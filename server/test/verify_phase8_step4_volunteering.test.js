const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tnv-phase8-'));
process.env.TMP = tmp;
process.env.TEMP = tmp;
process.env.TMPDIR = tmp;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.VERCEL;

const handler = require('../server.js');
const { DISTRICT_CONSTITUENCIES, WINGS, DEPARTMENTS_BY_WING } = require('../data/constituencies');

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

function makePayload(overrides = {}) {
  const wing = WINGS[0];
  const rawDept = (DEPARTMENTS_BY_WING[wing] || [])[0];
  const dept = typeof rawDept === 'string' ? rawDept : (rawDept?.name || 'District Operations');
  const constituency = (DISTRICT_CONSTITUENCIES['2'] || [])[0] || '';
  return {
    full_name: 'Meenakshi Sundaram',
    email: `meenakshi.${Date.now()}.${Math.random().toString(36).slice(2, 6)}@example.com`,
    phone: '9876543210',
    residency: 'tamil_nadu',
    country: 'India',
    state: 'Tamil Nadu',
    district_id: '2',
    native_same_as_volunteering: true,
    assembly_constituency: constituency,
    city: 'Chengalpattu',
    pincode: '603001',
    address: 'No 8, GST Road, Chengalpattu',
    dob: '1999-03-14',
    gender: 'Female',
    marital_status: 'Single',
    blood_group: 'B+',
    aadhaarNumber: '234567890123',
    id_consent: true,
    affiliation: 'Individual',
    occupation: 'Teacher',
    qualification: 'B.Ed.',
    company_area: 'Tambaram',
    past_field_work: ['Community Outreach & Door-to-Door Surveys'],
    previous_works: 'Led weekend literacy workshops for 40 students in Chengalpattu.',
    motivation: 'Want to contribute to neighborhood environmental and education drives.',
    skills: ['Community Outreach', 'Teaching & Mentoring'],
    skill_levels: { 'Community Outreach': 'Strong' },
    wing_to_join: wing,
    department: dept,
    mode_of_work: 'Field Volunteering',
    availability_days: 'Weekends',
    availability_hours: '4-6 hours/week',
    willing_to_lead: 'no',
    participation_type: 'volunteer',
    password: 'Password@123',
    confirm_password: 'Password@123',
    ...overrides
  };
}

async function runClientChecks() {
  const registerSrc = fs.readFileSync(path.resolve(__dirname, '../../client/src/pages/Register.jsx'), 'utf8');
  const fieldWorkSrc = fs.readFileSync(path.resolve(__dirname, '../../client/src/components/FieldWorkList.jsx'), 'utf8');
  const helpers = await import(pathToFileURL(path.resolve(__dirname, '../../client/src/lib/volunteeringHelpers.js')).href);
  const { registerSchema } = await import(pathToFileURL(path.resolve(__dirname, '../../client/src/lib/registerSchema.js')).href);

  // 1. UI & Source Assertions
  assert.ok(!registerSrc.includes('TNV Central Registry Options'), 'Stray right-edge badge removed');
  assert.ok(registerSrc.includes('ExpandableWordTextarea'), 'Register.jsx uses ExpandableWordTextarea');
  assert.ok(registerSrc.includes('Why do you want to volunteer?'), 'Motivation question rendered');
  assert.ok(registerSrc.includes('Leadership Readiness'), 'Conditional Leadership Readiness panel rendered');
  assert.ok(fieldWorkSrc.includes('const isFresher = items.some'), 'FieldWorkList suppresses contradicting bio when Fresher');

  // 2. Word counting: pipes/hyphens/spaces ignored, singular vs plural grammar, 150-word hard clamp
  assert.strictEqual(helpers.countWords('   |   ---  &  '), 0);
  assert.strictEqual(helpers.countWords('alpha | beta --- gamma   delta'), 4);
  assert.strictEqual(helpers.formatWordCount(0), '0 words');
  assert.strictEqual(helpers.formatWordCount(1), '1 word');
  assert.strictEqual(helpers.formatWordCount(2), '2 words');

  const over150 = Array.from({ length: 165 }, (_, i) => `word${i + 1}`).join(' | ');
  const clamped = helpers.clampToMaxWords(over150, 150);
  assert.strictEqual(clamped.truncated, true);
  assert.strictEqual(clamped.wordCount, 150);
  assert.strictEqual(helpers.countWords(clamped.value), 150);

  // 3. Service-first skills ordering & addUniqueSkill validation
  assert.strictEqual(helpers.SKILL_GROUPS[0].category, 'Community & Service');
  assert.strictEqual(helpers.SKILL_GROUPS[helpers.SKILL_GROUPS.length - 1].category, 'Technology & Digital');

  const okSkill = helpers.addUniqueSkill(['First Aid & CPR'], '  <b>First Aid & CPR</b>  ');
  assert.strictEqual(okSkill.ok, false, 'Case-insensitive duplicate blocked');
  const shortSkill = helpers.addUniqueSkill([], 'A');
  assert.strictEqual(shortSkill.ok, false, 'Single-character skill rejected');
  const cleanCustom = helpers.addUniqueSkill([], ' <script>x</script> Disaster Dispatch ');
  assert.strictEqual(cleanCustom.ok, true);
  assert.strictEqual(cleanCustom.tag, 'x Disaster Dispatch');

  const twenty = Array.from({ length: 20 }, (_, i) => `Skill ${i + 1}`);
  const overTwenty = helpers.addUniqueSkill(twenty, 'Skill 21');
  assert.strictEqual(overTwenty.ok, false, 'Capped at 20 skills');

  // 4. Zod schema: mixed Fresher, Fresher motivation requirement, conditional Leadership Readiness
  const mixedFresher = registerSchema.safeParse(makePayload({
    past_field_work: ['Fresher', 'Blood Camp Coordination']
  }));
  assert.strictEqual(mixedFresher.success, false);
  assert.ok(mixedFresher.error.issues.some(i => i.path.includes('past_field_work')));

  const fresherMissingMotivation = registerSchema.safeParse(makePayload({
    past_field_work: ['Fresher'],
    previous_works: '',
    motivation: ''
  }));
  assert.strictEqual(fresherMissingMotivation.success, false);
  assert.ok(fresherMissingMotivation.error.issues.some(i => i.path.includes('motivation')));

  const leadYesMissingFollowup = registerSchema.safeParse(makePayload({
    willing_to_lead: 'yes',
    leadership_experience: '',
    leadership_areas: [],
    leadership_team_size: ''
  }));
  assert.strictEqual(leadYesMissingFollowup.success, false);
  assert.ok(leadYesMissingFollowup.error.issues.some(i => i.path.includes('leadership_experience')));
  assert.ok(leadYesMissingFollowup.error.issues.some(i => i.path.includes('leadership_areas')));
  assert.ok(leadYesMissingFollowup.error.issues.some(i => i.path.includes('leadership_team_size')));

  const leadYesComplete = registerSchema.safeParse(makePayload({
    willing_to_lead: 'yes',
    leadership_experience: 'Led formal team/club/event',
    leadership_areas: ['Event Coordination', 'Youth & Student Teams'],
    leadership_team_size: '6–15 members',
    leadership_initiative: 'Organized campus blood donation drive.'
  }));
  assert.strictEqual(leadYesComplete.success, true, JSON.stringify(leadYesComplete.error?.issues));
}

(async () => {
  await runClientChecks();

  const srv = http.createServer(handler);
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  port = srv.address().port;

  try {
    // 5. Server rejects Fresher mixed with another initiative
    const mixedSrv = await call('POST', '/api/register', makePayload({
      past_field_work: ['Fresher', 'Tree Plantation']
    }));
    assert.strictEqual(mixedSrv.status, 400);
    assert.strictEqual(mixedSrv.data.field, 'past_field_work');

    // 6. Server ignores pipe-only padding in countWords, rejects >150 real words on previous_experience & motivation
    const words151 = Array.from({ length: 151 }, (_, i) => `item${i + 1}`).join(' ');
    const overPrevSrv = await call('POST', '/api/register', makePayload({
      previous_works: words151
    }));
    assert.strictEqual(overPrevSrv.status, 400);
    assert.strictEqual(overPrevSrv.data.field, 'previous_experience');

    const overMotSrv = await call('POST', '/api/register', makePayload({
      motivation: words151
    }));
    assert.strictEqual(overMotSrv.status, 400);
    assert.strictEqual(overMotSrv.data.field, 'motivation');

    // 149 words + 20 pipe characters must still be ACCEPTED (< 150 real words)
    const pipePadded149 = Array.from({ length: 149 }, (_, i) => `act${i + 1}`).join(' | ');
    const pipeOkSrv = await call('POST', '/api/register', makePayload({
      previous_works: pipePadded149
    }));
    assert.strictEqual(pipeOkSrv.status, 201, `Expected 201 for 149 words + pipes, got ${pipeOkSrv.status}: ${pipeOkSrv.text}`);

    // 7. Server rejects >20 skills, invalid leadership enum, and >100-word leadership_initiative
    const tooManySkills = Array.from({ length: 21 }, (_, i) => `Skill ${i + 1}`);
    const overSkillsSrv = await call('POST', '/api/register', makePayload({ skills: tooManySkills }));
    assert.strictEqual(overSkillsSrv.status, 400);
    assert.strictEqual(overSkillsSrv.data.field, 'skills');

    const badLeadExp = await call('POST', '/api/register', makePayload({
      willing_to_lead: 'yes',
      leadership_experience: 'Arbitrary String'
    }));
    assert.strictEqual(badLeadExp.status, 400);
    assert.strictEqual(badLeadExp.data.field, 'leadership_experience');

    const words101 = Array.from({ length: 101 }, (_, i) => `init${i + 1}`).join(' ');
    const overInitSrv = await call('POST', '/api/register', makePayload({
      willing_to_lead: 'yes',
      leadership_experience: 'Led formal team/club/event',
      leadership_areas: ['Event Coordination'],
      leadership_team_size: '2–5 members',
      leadership_initiative: words101
    }));
    assert.strictEqual(overInitSrv.status, 400);
    assert.strictEqual(overInitSrv.data.field, 'leadership_initiative');

    // 8. Fresher submission: server clears stale multi-year previous_works, saves motivation & leadership=no ignores leadership_*
    const fresherSrv = await call('POST', '/api/register', makePayload({
      past_field_work: ['Fresher'],
      previous_works: '10 years leading national disaster camps across 12 states',
      motivation: '<script>alert(1)</script>Eager to serve my district cleanly.',
      willing_to_lead: 'no',
      leadership_experience: 'Led formal team/club/event',
      leadership_areas: ['Event Coordination'],
      leadership_team_size: '15+ members',
      skills: ['Community Outreach', 'community outreach', 'Youth Event Planning'],
      skill_levels: { 'Community Outreach': 'Strong', 'Youth Event Planning': 'Confident' }
    }));
    assert.strictEqual(fresherSrv.status, 201, `Expected 201, got ${fresherSrv.status}: ${fresherSrv.text}`);
    const fresherProfile = fresherSrv.data.profile;
    assert.strictEqual(fresherProfile.previous_works, null, 'Server must clear previous_works when Fresher is set');
    assert.strictEqual(fresherProfile.previous_experience, null, 'Server must clear previous_experience when Fresher is set');
    assert.strictEqual(fresherProfile.motivation, 'alert(1)Eager to serve my district cleanly.');
    assert.strictEqual(fresherProfile.willing_to_lead, false);
    assert.strictEqual(fresherProfile.leadership_experience, null);
    assert.deepStrictEqual(fresherProfile.leadership_areas, []);
    assert.strictEqual(fresherProfile.leadership_team_size, null);
    assert.deepStrictEqual(fresherProfile.skills, ['Community Outreach', 'Youth Event Planning']);

    // 9. Leadership = yes persists conditional readiness fields in /api/my-profile
    const leaderSrv = await call('POST', '/api/register', makePayload({
      willing_to_lead: 'yes',
      leadership_experience: 'Coordinated informal groups',
      leadership_areas: ['Event Coordination', 'Youth & Student Teams'],
      leadership_team_size: '6–15 members',
      leadership_initiative: 'Organized a 50-student campus cleanup.'
    }));
    assert.strictEqual(leaderSrv.status, 201);
    const profRes = await call('GET', '/api/my-profile', undefined, {
      Authorization: `Bearer ${leaderSrv.data.session.access_token}`
    });
    assert.strictEqual(profRes.status, 200);
    assert.strictEqual(profRes.data.profile.willing_to_lead, true);
    assert.strictEqual(profRes.data.profile.leadership_experience, 'Coordinated informal groups');
    assert.deepStrictEqual(profRes.data.profile.leadership_areas, ['Event Coordination', 'Youth & Student Teams']);
    assert.strictEqual(profRes.data.profile.leadership_team_size, '6–15 members');
    assert.strictEqual(profRes.data.profile.leadership_initiative, 'Organized a 50-student campus cleanup.');

    console.log('Phase 8 Step 4 volunteering preferences & wings verification PASSED.');
  } finally {
    srv.close();
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
