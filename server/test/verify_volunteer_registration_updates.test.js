const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tnv-vol-reg-'));
process.env.TMP = tmp;
process.env.TEMP = tmp;
process.env.TMPDIR = tmp;
delete process.env.SUPABASE_URL;
delete process.env.VERCEL;

const handler = require('../server.js');

const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

let port;
function call(method, url, body, token) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: url,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    }, res => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => {
        let data = {};
        try { data = JSON.parse(raw); } catch (_e) { data = { raw }; }
        resolve({ status: res.statusCode, data });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

function baseVolunteer(overrides = {}) {
  return {
    full_name: 'Arjun Karthik',
    phone: '9876543210',
    email: 'arjun.k@example.com',
    dob: '2004-06-15',
    gender: 'Male',
    blood_group: 'O+',
    affiliation: 'Individual',
    company_area: 'T. Nagar, Chennai',
    address: '10 North Usman Road',
    district_id: 3,
    zone: 9,
    ward: 117,
    assembly_constituency: 'Thiyagarayanagar',
    pincode: '600017',
    wing_to_join: 'Operations Wing — Programs, Public Service & Social Impact',
    department: '6. Environment, Sustainability & Ecological Restoration Department',
    mode_of_work: 'Online Volunteering, Supporting Sponsor',
    mode_of_work_list: ['Online Volunteering', 'Supporting Sponsor'],
    availability_days: 'Daily',
    availability_hours: '3 to 6 hours',
    willing_to_lead: 'yes',
    past_field_work: ['Fresher'],
    skills: ['Web Development', 'Tree Plantation & Ecology'],
    previous_works: 'Helped coordinate local tree plantation drive',
    aadhaarNumber: '123456789012',
    id_consent: true,
    password: 'password123',
    confirm_password: 'password123',
    registration_type: 'volunteer',
    participation_type: 'volunteer',
    ...overrides
  };
}

async function run() {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;

  try {
    // 1. Check /api/options
    const optRes = await call('GET', '/api/options');
    assert.strictEqual(optRes.status, 200);
    assert(optRes.data.occupations.includes('School Student'), 'occupations includes School Student');
    assert(optRes.data.occupations.includes('College Student'), 'occupations includes College Student');
    assert(!optRes.data.occupations.includes('Student'), 'generic Student removed from occupations');
    assert.deepStrictEqual(
      optRes.data.volunteer_modes_of_work,
      ['Online Volunteering', 'Field Volunteering', 'Supporting Sponsor', 'All Three']
    );
    assert(optRes.data.modes_of_work.includes('Both'), 'club modes_of_work stays unchanged');

    // 2. Collab register with full new NGO fields (chairperson, nodal, additional contacts, starting_year, location)
    const collabRes = await call('POST', '/api/collab/register', {
      organisation_name: 'Sunrise Engineering College',
      category: 'College',
      is_registered: 'yes',
      reg_number: 'REG-TN-2010-4455',
      starting_year: '2010',
      volunteer_strength: '5,000 - 10,000',
      logo: LOGO,
      org_email: 'office@sunrise.edu',
      org_phone: '9444011122',
      chairperson_name: 'Dr. Ramesh Babu',
      chairperson_phone: '9444011120',
      chairperson_email: 'chair@sunrise.edu',
      poc_name: 'Dr. Kavitha',
      poc_designation: 'Principal',
      poc_phone: '9444011123',
      poc_email: 'poc@sunrise.edu',
      additional_pocs: [
        { name: 'Prof. Senthil', designation: 'Vice Principal', phone: '9444011124', email: 'vp@sunrise.edu' }
      ],
      nodal_person: {
        name: 'Ms. Anitha',
        designation: 'NSS Coordinator',
        phone: '9444011125',
        email: 'nss@sunrise.edu'
      },
      additional_nodal_persons: [
        { name: 'Mr. Vignesh', designation: 'Co-Coordinator', phone: '9444011126', email: 'co@sunrise.edu' }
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
      address: 'Guindy Industrial Estate, Chennai',
      interests: [
        'Campus Volunteer Chapter & Youth Leadership',
        'Women Empowerment, Safety & Self-Help Groups'
      ],
      proposal: 'Starting a campus volunteer chapter with 150 students.',
      password: 'password123'
    });
    assert.strictEqual(collabRes.status, 201);

    const ngoMe = await call('GET', '/api/ngo/me', undefined, collabRes.data.session.access_token);
    assert.strictEqual(ngoMe.status, 200);
    assert.strictEqual(ngoMe.data.organisation.category, 'College');
    assert.strictEqual(ngoMe.data.organisation.is_registered, 'yes');
    assert.strictEqual(ngoMe.data.organisation.reg_number, 'REG-TN-2010-4455');
    assert.strictEqual(ngoMe.data.organisation.starting_year, 2010);
    assert.strictEqual(ngoMe.data.organisation.years_running, new Date().getFullYear() - 2010);
    assert.strictEqual(ngoMe.data.organisation.chairperson_name, 'Dr. Ramesh Babu');
    assert.strictEqual(ngoMe.data.organisation.additional_pocs.length, 1);
    assert.strictEqual(ngoMe.data.organisation.nodal_person.name, 'Ms. Anitha');
    assert.strictEqual(ngoMe.data.organisation.additional_nodal_persons.length, 1);
    assert.strictEqual(ngoMe.data.organisation.pincode, '600032');
    assert.strictEqual(ngoMe.data.organisation.participation_type, 'membership');

    const searchRes = await call('GET', '/api/collab/search?q=sunrise');
    assert.strictEqual(searchRes.status, 200);
    assert.strictEqual(searchRes.data.results.length, 1);
    assert.strictEqual(searchRes.data.results[0].address, 'Guindy Industrial Estate, Chennai');
    assert.strictEqual(searchRes.data.results[0].city, 'Chennai');
    assert.strictEqual(searchRes.data.results[0].pincode, '600032');
    assert.strictEqual(searchRes.data.results[0].state, 'Tamil Nadu');

    // 2b. NGO registration with volunteer participation_type and 500-gap strength
    const ngoVolRes = await call('POST', '/api/collab/register', {
      organisation_name: 'Green Valley Club',
      category: 'University',
      is_registered: 'no',
      starting_year: '2018',
      volunteer_strength: '1,500 - 2,000',
      participation_type: 'volunteer',
      logo: LOGO,
      org_email: 'hello@greenvalley.edu',
      org_phone: '9444022211',
      chairperson_name: 'Dr. Anand',
      chairperson_phone: '9444022212',
      chairperson_email: 'anand@greenvalley.edu',
      poc_name: 'S. Priya',
      poc_designation: 'Coordinator',
      poc_phone: '9444022213',
      nodal_person: { name: 'R. Kumar', designation: 'Nodal Officer', phone: '9444022214', email: 'nodal@greenvalley.edu' },
      residency: 'tamil_nadu',
      country: 'India',
      state: 'Tamil Nadu',
      district_id: 4,
      district_name: 'Coimbatore',
      city: 'Coimbatore',
      pincode: '641001',
      address: '100 Avinashi Road',
      interests: ['Mega Tree Plantation (1 Crore Palm Mission)'],
      proposal: 'Coordinating university students for plantation and blood camps.',
      password: 'password123'
    });
    assert.strictEqual(ngoVolRes.status, 201);
    assert.strictEqual(ngoVolRes.data.profile.participation_type, 'volunteer');

    // 3. School Student volunteer (no work_study_status sent, participation_type=volunteer)
    const schoolRes = await call('POST', '/api/register', baseVolunteer({
      email: 'school1@example.com',
      phone: '9876500001',
      aadhaarNumber: '223456789011',
      occupation: 'School Student',
      study_standard: '11th Standard',
      participation_type: 'volunteer'
    }));
    assert.strictEqual(schoolRes.status, 201);
    const schoolToken = schoolRes.data.session.access_token;
    const schoolMe = await call('GET', '/api/my-profile', undefined, schoolToken);
    assert.strictEqual(schoolMe.status, 200);
    assert.strictEqual(schoolMe.data.profile.work_study_status, 'Student');
    assert.strictEqual(schoolMe.data.profile.study_standard, '11th Standard');
    assert.strictEqual(schoolMe.data.profile.participation_type, 'volunteer');
    assert.strictEqual(schoolMe.data.profile.availability_days, 'Daily');
    assert.deepStrictEqual(schoolMe.data.profile.mode_of_work_list, ['Online Volunteering', 'Supporting Sponsor']);

    // 4. College Student membership + linked college locality
    const collegeRes = await call('POST', '/api/register', baseVolunteer({
      email: 'college1@example.com',
      phone: '9876500002',
      aadhaarNumber: '223456789012',
      affiliation: 'College',
      organization_name: 'Sunrise Engineering College',
      ngo_id: searchRes.data.results[0].id,
      company_area: searchRes.data.results[0].address,
      occupation: 'College Student',
      degree: 'B.E. / B.Tech',
      year_of_study: '3rd Year',
      subject: 'Computer Science',
      availability_days: 'Monthly activities only',
      participation_type: 'membership'
    }));
    assert.strictEqual(collegeRes.status, 201);
    const collegeMe = await call('GET', '/api/my-profile', undefined, collegeRes.data.session.access_token);
    assert.strictEqual(collegeMe.status, 200);
    assert.strictEqual(collegeMe.data.profile.degree, 'B.E. / B.Tech');
    assert.strictEqual(collegeMe.data.profile.year_of_study, '3rd Year');
    assert.strictEqual(collegeMe.data.profile.subject, 'Computer Science');
    assert.strictEqual(collegeMe.data.profile.company_area, 'Guindy Industrial Estate, Chennai');
    assert.strictEqual(collegeMe.data.profile.participation_type, 'membership');

    // 5. Working volunteer (employer_name + qualification + All Three mode)
    const workRes = await call('POST', '/api/register', baseVolunteer({
      email: 'work1@example.com',
      phone: '9876500003',
      aadhaarNumber: '223456789013',
      occupation: 'Software / IT Professional',
      employer_name: 'Civic Tech Pvt Ltd',
      qualification: 'M.Tech',
      mode_of_work: 'All Three',
      mode_of_work_list: ['All Three'],
      participation_type: 'volunteer'
    }));
    assert.strictEqual(workRes.status, 201);
    const workMe = await call('GET', '/api/my-profile', undefined, workRes.data.session.access_token);
    assert.strictEqual(workMe.status, 200);
    assert.strictEqual(workMe.data.profile.work_study_status, 'Working');
    assert.strictEqual(workMe.data.profile.employer_name, 'Civic Tech Pvt Ltd');
    assert.strictEqual(workMe.data.profile.qualification, 'M.Tech');
    assert.strictEqual(workMe.data.profile.mode_of_work, 'All Three');

    // 6. TNV Club uses the exact same fields & volunteer option
    const clubRes = await call('POST', '/api/register', baseVolunteer({
      registration_type: 'club',
      email: 'club1@example.com',
      phone: '9876500004',
      aadhaarNumber: '223456789014',
      occupation: 'College Student',
      degree: 'B.Sc.',
      year_of_study: '2nd Year',
      subject: 'Mathematics',
      participation_type: 'volunteer'
    }));
    assert.strictEqual(clubRes.status, 201);
    const clubMe = await call('GET', '/api/my-profile', undefined, clubRes.data.session.access_token);
    assert.strictEqual(clubMe.status, 200);
    assert.strictEqual(clubMe.data.profile.registration_type, 'club');
    assert.strictEqual(clubMe.data.profile.degree, 'B.Sc.');
    assert.strictEqual(clubMe.data.profile.participation_type, 'volunteer');

    // 7. Master Admin queue includes all registration fields & Aadhaar unlock validates admin password
    const adminLogin = await call('POST', '/api/login', {
      username: 'masteradmin',
      password: process.env.ADMIN_PASSWORD || 'AdminPassword2026!'
    });
    assert.strictEqual(adminLogin.status, 200);
    const adminToken = adminLogin.data.session.access_token;

    const queueRes = await call('GET', '/api/admin/queue', undefined, adminToken);
    assert.strictEqual(queueRes.status, 200);
    const schoolRow = queueRes.data.queue.find(q => q.email === 'school1@example.com');
    assert(schoolRow, 'school1 must appear in admin queue');
    assert.strictEqual(schoolRow.study_standard, '11th Standard');
    assert.strictEqual(schoolRow.address, '10 North Usman Road');
    assert.strictEqual(schoolRow.participation_type, 'volunteer');
    assert.strictEqual(schoolRow.id_consent, true);

    const badUnlock = await call('POST', '/api/admin/reveal-aadhaar', {
      profile_id: schoolRow.id,
      admin_password: 'WrongPassword!',
      require_password: true
    }, adminToken);
    assert.strictEqual(badUnlock.status, 403);

    const goodUnlock = await call('POST', '/api/admin/reveal-aadhaar', {
      profile_id: schoolRow.id,
      admin_password: process.env.ADMIN_PASSWORD || 'AdminPassword2026!',
      require_password: true
    }, adminToken);
    assert.strictEqual(goodUnlock.status, 200);
    assert.strictEqual(goodUnlock.data.aadhaar, '223456789011');

    console.log('ALL VOLUNTEER REGISTRATION UPDATE CHECKS PASSED');
  } finally {
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
