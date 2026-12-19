// Phase 1 feature routes, kept out of server.js so the main handler stays readable
// and merges with parallel work stay small.
//
//  - Institution / NGO / Organisation registration, NGO sign-in and the NGO portal
//  - Registered-NGO search for the individual volunteer form
//  - Member extras that have no profiles column: Chennai zone and ward, linked NGO,
//    and the programme a ₹365 member is assigned to (food distribution / tree planting)
//  - Admin access scopes that the Master Admin grants (districts and modules)
//  - Sent-message log for the admin "Send Message" tool
//  - Event attendance: volunteers mark themselves present or absent on the event day
//
// Everything is stored with the same snapshot mechanism the events and tasks use
// (supabase_bridge get/saveSupabaseSnapshot: Supabase audit_log when hosted, a /tmp
// file locally), so no new tables or columns are needed.

const crypto = require('crypto');
const { membershipPeriod } = require('../lib/membership');
const mailTemplates = require('../mail/templates');
const { CHENNAI_DISTRICT_ID, CHENNAI_ZONES, validateZoneWard } = require('../data/chennaiZones');
const { EMAIL_RE, validateCollabRegistration } = require('../lib/collabValidation');
const { normalizeVerificationStatus } = require('../lib/verificationQueue');
const ORG = require('../data/org');
const {
  nextOrgCode,
  ensureOrgCodes,
  collaborationLetterMeta,
  validateRosterQuery,
  validatePartnerActivity,
  validatePartnerRequest
} = require('../lib/partnerValidation');

const KEYS = {
  collab: 'sync_collab',
  extras: 'sync_member_extras',
  access: 'sync_admin_access',
  messages: 'sync_messages',
  attendance: 'sync_event_attendance',
  orgActivities: 'sync_org_activities',
  orgRequests: 'sync_org_requests'
};

const ADMIN_ROLES = ['master_admin', 'dept_admin'];
// Admin modules the Master Admin can hand out
const ADMIN_MODULES = ['members', 'collab', 'payments', 'birthdays', 'messages', 'calls', 'events', 'tasks', 'certificates', 'donations', 'questions'];
const PROGRAMMES = ['food', 'tree'];
const PHONE_RE = /^[6-9]\d{9}$/;
const NGO_TOKEN_PREFIX = 'tnvngo.';
const NGO_TOKEN_TTL_MS = 7 * 24 * 3600 * 1000;

function createPhase1({ writing = false, supabaseBridge, getAuthUser, sendJson, inMemoryProfiles, secretKey, events, tasks, certificates, districts = [], notify = async () => {}, latestPaidAt = async () => null, generateCollaborationLetterPdf = null }) {
  // ---------------------------------------------------------------------------
  // Storage helpers
  // ---------------------------------------------------------------------------
  const versions = new Map();
  const read = key => supabaseBridge.getSupabaseSnapshot(key, { versions, strict: true, bypassCache: writing });
  async function saveList(key, list) {
    const saved = await supabaseBridge.saveSupabaseSnapshot(key, list, versions);
    if (saved === false) throw new Error('Changes could not be saved. Reload and retry.');
  }

  async function loadList(key) {
    const snap = await read(key);
    if (Array.isArray(snap)) return snap;
    if (snap && Array.isArray(snap.items)) return snap.items;
    return [];
  }

  async function loadMap(key) {
    const snap = await read(key);
    if (snap && typeof snap === 'object' && !Array.isArray(snap) && snap.records && typeof snap.records === 'object') {
      return snap.records;
    }
    return {};
  }
  const saveMap = (key, map) => saveList(key, { records: map });

  function readJson(req, limit = 3 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
      let size = 0;
      let raw = '';
      req.on('data', chunk => {
        size += chunk.length;
        if (size > limit) {
          reject(Object.assign(new Error('Request is too large.'), { status: 413 }));
          req.destroy();
          return;
        }
        raw += chunk;
      });
      req.on('end', () => {
        try {
          resolve(raw ? JSON.parse(raw) : {});
        } catch (_e) {
          reject(Object.assign(new Error('Invalid request body.'), { status: 400 }));
        }
      });
      req.on('error', reject);
    });
  }

  const str = v => (typeof v === 'string' ? v.trim() : '');
  const isAdmin = user => Boolean(user) && ADMIN_ROLES.includes(user.role);

  // Today as YYYY-MM-DD in India, so an event turns live at local midnight
  function todayIST() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  }

  // ---------------------------------------------------------------------------
  // Passwords and NGO session tokens (stateless, so they work across serverless instances)
  // ---------------------------------------------------------------------------
  function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt$${salt}$${hash}`;
  }

  function verifyPassword(password, stored) {
    if (typeof stored !== 'string' || !stored.startsWith('scrypt$')) return false;
    const [, salt, hash] = stored.split('$');
    const candidate = crypto.scryptSync(String(password || ''), salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return expected.length === candidate.length && crypto.timingSafeEqual(expected, candidate);
  }

  const sign = data => crypto.createHmac('sha256', `${secretKey}:ngo-session`).update(data).digest('base64url');

  function issueNgoToken(id) {
    const payload = Buffer.from(JSON.stringify({ id, exp: Date.now() + NGO_TOKEN_TTL_MS })).toString('base64url');
    return `${NGO_TOKEN_PREFIX}${payload}.${sign(payload)}`;
  }

  function readNgoToken(token) {
    if (typeof token !== 'string' || !token.startsWith(NGO_TOKEN_PREFIX)) return null;
    const [payload, sig] = token.slice(NGO_TOKEN_PREFIX.length).split('.');
    if (!payload || !sig) return null;
    const expected = sign(payload);
    if (expected.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!data.id || !data.exp || data.exp < Date.now()) return null;
      return data;
    } catch (_e) {
      return null;
    }
  }

  const isNgoToken = token => typeof token === 'string' && token.startsWith(NGO_TOKEN_PREFIX);

  async function loadCollabList() {
    const list = await loadList(KEYS.collab);
    if (ensureOrgCodes(list)) {
      try { await saveList(KEYS.collab, list); } catch (_e) {}
    }
    return list;
  }

  // What an NGO (or an admin) may see of an application: never the password hash
  function publicOrg(item) {
    if (!item) return null;
    const { password_hash: _, ...rest } = item;
    const verified = Boolean(rest.status === 'approved' && rest.is_verified !== false);
    return {
      ...rest,
      org_code: rest.org_code || '',
      referral_code: rest.referral_code || rest.org_code || '',
      is_verified: verified,
      collaboration_letter_status: verified ? 'verified' : 'pending_verification',
      contact_access_granted: Boolean(rest.contact_access_granted)
    };
  }

  function ngoProfile(item) {
    const verified = Boolean(item.status === 'approved' && item.is_verified !== false);
    return {
      id: item.id,
      org_code: item.org_code || '',
      referral_code: item.referral_code || item.org_code || '',
      role: 'ngo',
      username: item.email,
      email: item.email,
      full_name: item.organisation_name,
      organisation_name: item.organisation_name,
      status: item.status || 'pending',
      is_verified: verified,
      collaboration_letter_status: verified ? 'verified' : 'pending_verification',
      district_name: item.district_name,
      participation_type: item.participation_type || 'membership',
      contact_access_granted: Boolean(item.contact_access_granted),
      logo: item.logo || null,
      created_at: item.created_at
    };
  }

  async function ngoUserFromToken(token) {
    const data = readNgoToken(token);
    if (!data) return null;
    const list = await loadCollabList();
    const item = list.find(x => x.id === data.id);
    return item ? ngoProfile(item) : null;
  }

  async function emailTakenByMember(email) {
    if (supabaseBridge.isConfigured()) {
      try {
        return !(await supabaseBridge.checkEmailAvailable(email));
      } catch (_e) {
        // Fall through to the local list
      }
    }
    return inMemoryProfiles.some(p => (p.email || '').toLowerCase() === email);
  }

  // Sign-in for NGO accounts. Returns the login response body, or null when the
  // email is not an NGO account (the caller then tries volunteer/admin sign-in).
  async function tryNgoLogin(identifier, password) {
    const email = str(identifier).toLowerCase();
    if (!EMAIL_RE.test(email)) return null;
    const list = await loadCollabList();
    const item = list.find(x => (x.email || '').toLowerCase() === email);
    if (!item) return null;
    if (!verifyPassword(password, item.password_hash)) return { error: 'Invalid email or password.', status: 401 };
    return {
      status: 200,
      body: {
        message: 'Sign in successful',
        session: { access_token: issueNgoToken(item.id), token_type: 'bearer', expires_in: NGO_TOKEN_TTL_MS / 1000 },
        profile: ngoProfile(item)
      }
    };
  }

  // ---------------------------------------------------------------------------
  // Member extras
  // ---------------------------------------------------------------------------

  // Checks the Chennai zone / ward and the linked NGO before a volunteer is created.
  // Returns { field, error } or null.
  async function validateRegistrationExtras(body, districtId) {
    // The form requires zone and ward for Chennai. Here they are checked when sent,
    // so older clients and scripts that don't know about them keep working.
    if (Number(districtId) === CHENNAI_DISTRICT_ID && (body.zone || body.ward)) {
      const problem = validateZoneWard(body.zone, body.ward);
      if (problem) return problem;
    }
    if (body.ngo_id) {
      const list = await loadCollabList();
      const key = String(body.ngo_id).trim();
      const ngo = list.find(x => (x.id === key || (x.org_code && x.org_code.toUpperCase() === key.toUpperCase())) && x.status !== 'rejected');
      if (!ngo) return { field: 'organization_name', error: 'That organisation is no longer registered. Type its name instead.' };
    }
    return null;
  }

  async function saveRegistrationExtras(profileId, body, districtId) {
    if (!profileId) return;
    const record = {};
    const clean = (v, n = 80) => String(v || '').replace(/<[^>]*>/g, '').replace(/[<>]/g, '').trim().slice(0, n) || null;
    // Where they live (Tamil Nadu, another state, abroad) and which ID they gave
    const residency = ['tamil_nadu', 'india', 'abroad'].includes(body.residency) ? body.residency : 'tamil_nadu';
    record.residency = residency;
    record.id_type = residency === 'abroad' ? 'passport' : 'aadhaar';
    if (body.id_consent === true) {
      record.id_consent = true;
      record.id_consent_at = new Date().toISOString();
    }
    if (body.country) record.country = clean(body.country);
    if (body.state) record.state = clean(body.state);
    if (body.home_district) record.home_district = clean(body.home_district);
    if (body.nationality) record.nationality = clean(body.nationality);
    if (body.city) record.city = clean(body.city, 80);
    if (body.panchayat !== undefined) record.panchayat = clean(body.panchayat, 120);
    if (body.address) record.address = clean(body.address, 300);
    if (body.pincode) record.pincode = clean(body.pincode, 20);
    record.native_same_as_volunteering = body.native_same_as_volunteering !== false;
    if (record.native_same_as_volunteering === false) {
      if (body.native_state) record.native_state = clean(body.native_state, 80);
      if (body.native_district) record.native_district = clean(body.native_district, 120);
    } else {
      record.native_state = null;
      record.native_district = null;
    }
    if (body.dob) record.dob = clean(body.dob, 20);
    if (body.gender) record.gender = clean(body.gender, 30);
    if (body.marital_status) record.marital_status = clean(body.marital_status, 30);
    if (residency === 'abroad' && !record.nationality && record.country) {
      record.nationality = record.country;
    }
    // Volunteer or TNV Club member, and whether they would lead a team
    record.registration_type = body.registration_type === 'club' ? 'club' : 'volunteer';
    if (body.participation_type === 'volunteer' || body.participation_type === 'membership') {
      record.participation_type = body.participation_type;
    }
    if (body.willing_to_lead === 'yes' || body.willing_to_lead === 'no') record.willing_to_lead = body.willing_to_lead === 'yes';
    if (body.availability_days) record.availability_days = clean(body.availability_days, 60);
    if (body.availability_hours) record.availability_hours = clean(body.availability_hours, 60);
    if (body.study_standard) record.study_standard = clean(body.study_standard, 40);
    if (body.degree) record.degree = clean(body.degree, 100);
    if (body.year_of_study) record.year_of_study = clean(body.year_of_study, 40);
    if (body.subject) record.subject = clean(body.subject, 100);
    if (body.qualification) record.qualification = clean(body.qualification, 120);
    if (Array.isArray(body.mode_of_work_list) && body.mode_of_work_list.length) {
      record.mode_of_work_list = body.mode_of_work_list.map(m => String(m || '').trim()).filter(Boolean).slice(0, 4);
    }
    if (Array.isArray(body.skills) && body.skills.length) {
      record.skills = body.skills.map(s => clean(s, 40)).filter(Boolean).slice(0, 20);
    }
    if (body.skill_levels && typeof body.skill_levels === 'object' && !Array.isArray(body.skill_levels)) {
      const levels = {};
      for (const [k, v] of Object.entries(body.skill_levels)) {
        if (['Familiar', 'Confident', 'Strong'].includes(v)) levels[clean(k, 40)] = v;
      }
      if (Object.keys(levels).length) record.skill_levels = levels;
    }
    if (body.motivation !== undefined) {
      record.motivation = clean(body.motivation, 2000);
    }
    if (body.willing_to_lead === 'yes' || body.willing_to_lead === true) {
      if (body.leadership_experience) record.leadership_experience = clean(body.leadership_experience, 80);
      if (Array.isArray(body.leadership_areas)) record.leadership_areas = body.leadership_areas.map(a => clean(a, 60)).filter(Boolean).slice(0, 6);
      if (body.leadership_team_size) record.leadership_team_size = clean(body.leadership_team_size, 40);
      if (body.leadership_initiative) record.leadership_initiative = clean(body.leadership_initiative, 1200);
    } else if (body.willing_to_lead === 'no' || body.willing_to_lead === false) {
      record.leadership_experience = null;
      record.leadership_areas = [];
      record.leadership_team_size = null;
      record.leadership_initiative = null;
    }
    if (Number(districtId) === CHENNAI_DISTRICT_ID && body.zone) {
      const zone = CHENNAI_ZONES.find(z => z.no === Number(body.zone));
      record.zone = zone ? zone.no : null;
      record.zone_name = zone ? zone.name : null;
      record.ward = Number(body.ward) || null;
    }
    if (body.ngo_id) {
      const list = await loadCollabList();
      const key = String(body.ngo_id).trim();
      const ngo = list.find(x => x.status !== 'rejected' &&
        (x.id === key || (x.org_code && x.org_code.toUpperCase() === key.toUpperCase())));
      if (ngo) {
        record.ngo_id = ngo.id;
        record.ngo_name = ngo.organisation_name;
      }
    }
    if (!Object.keys(record).length) return;
    try {
      const map = await loadMap(KEYS.extras);
      map[profileId] = { ...(map[profileId] || {}), ...record, updated_at: new Date().toISOString() };
      await saveMap(KEYS.extras, map);
    } catch (err) {
      console.error('Saving member extras failed:', err.message);
    }
  }

  // Payment decisions (approve / reject, and any later change with its remark)
  async function paymentDecisions(profileId) {
    try {
      const map = await loadMap(KEYS.extras);
      return (map[profileId] && map[profileId].payment_decisions) || [];
    } catch (_e) {
      return [];
    }
  }

  async function recordPaymentDecision(profileId, decision) {
    const entry = { ...decision, at: new Date().toISOString() };
    try {
      const map = await loadMap(KEYS.extras);
      const prev = (map[profileId] && map[profileId].payment_decisions) || [];
      const list = [entry, ...prev].slice(0, 20);
      map[profileId] = { ...(map[profileId] || {}), payment_decisions: list, updated_at: entry.at };
      await saveMap(KEYS.extras, map);
      return list;
    } catch (err) {
      console.error('Saving the payment decision failed:', err.message);
      return [entry];
    }
  }

  // Who approved a member and when, shown in the admin lists and the call log
  async function recordApproval(profileId, admin) {
    if (!profileId || !admin) return null;
    const record = {
      approved_by_name: admin.full_name || admin.username || 'Admin',
      approved_by_id: admin.id || null,
      approved_at: new Date().toISOString()
    };
    try {
      const map = await loadMap(KEYS.extras);
      map[profileId] = { ...(map[profileId] || {}), ...record, updated_at: record.approved_at };
      await saveMap(KEYS.extras, map);
    } catch (err) {
      console.error('Saving approval details failed:', err.message);
    }
    return record;
  }

  // Adds the extras to the admin queue, and narrows it to the districts a
  // district admin was given access to
  async function decorateQueue(queue, user, { includeActivity = true } = {}) {
    if (!Array.isArray(queue)) return queue;
    let extras = {};
    let access = {};
    try {
      [extras, access] = await Promise.all([loadMap(KEYS.extras), loadMap(KEYS.access)]);
    } catch (err) {
      if (!includeActivity) throw err;
    }
    let list = queue.map(row => (row && extras[row.id] ? { ...row, ...extras[row.id], updated_at: row.updated_at } : row));
    if (includeActivity) try {
      await Promise.all([events.sync(), tasks && tasks.sync ? tasks.sync() : Promise.resolve()]);
      const attendance = await loadList(KEYS.attendance);
      list = list.map(row => (row ? { ...row, ...activityStatus(row, attendance) } : row));
    } catch (_e) {}
    const scope = user && user.role === 'dept_admin' ? access[user.id] : null;
    if (scope && Array.isArray(scope.districts) && scope.districts.length) {
      const allowed = new Set(scope.districts.map(d => String(d).toLowerCase()));
      list = list.filter(row => row && allowed.has(String(row.district_name || '').toLowerCase()));
    }
    // Narrowed further to chosen assembly constituencies, when the Master Admin set them
    if (scope && Array.isArray(scope.constituencies) && scope.constituencies.length) {
      const allowed = new Set(scope.constituencies.map(c => String(c).toLowerCase()));
      list = list.filter(row => row && allowed.has(String(row.assembly_constituency || '').toLowerCase()));
    }
    return list;
  }

  // ---------------------------------------------------------------------------
  // Admin access
  // ---------------------------------------------------------------------------
  async function setRole(profileId, role) {
    if (supabaseBridge.isConfigured() && supabaseBridge.setProfileRole) {
      const ok = await supabaseBridge.setProfileRole(profileId, role);
      if (ok) return true;
    }
    const p = inMemoryProfiles.find(x => x.id === profileId);
    if (!p) return false;
    p.role = role;
    return true;
  }

  async function findMember(profileId) {
    if (supabaseBridge.isConfigured()) {
      const p = await supabaseBridge.getProfileById(profileId);
      if (p) return p;
    }
    return inMemoryProfiles.find(x => x.id === profileId) || null;
  }

  // ---------------------------------------------------------------------------
  // Event attendance
  // ---------------------------------------------------------------------------

  // Members must give 36 hours every 3 months. Hours come from event check-in/out,
  // or the event's own start/end time when only attendance was marked. Derived on
  // every read, so a member turns active again as soon as they log the hours.
  const ACTIVE_WINDOW_DAYS = 90;
  const ACTIVE_MIN_HOURS = 36;
  const toMinutes = t => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  function eventHours(e) {
    const start = toMinutes(e.start_time), end = toMinutes(e.end_time);
    const perDay = start !== null && end !== null && end > start ? Math.min(12, (end - start) / 60) : 0;
    const days = e.end_date && e.start_date ? Math.max(1, Math.round((Date.parse(e.end_date) - Date.parse(e.start_date)) / 86400000) + 1) : 1;
    return perDay * Math.min(days, 30);
  }
  function userMatchesEntry(p, entry) {
    if (!p || !entry) return false;
    const pid = String(p.id || '');
    const puser = String(p.username || '').toLowerCase();
    const pmail = String(p.email || '').toLowerCase();
    const eid = String(entry.id || '');
    const euser = String(entry.username || '').toLowerCase();
    const email = String(entry.email || '').toLowerCase();
    return Boolean(
      (pid && eid && pid === eid) ||
      (puser && euser && puser === euser) ||
      (pmail && email && pmail === email)
    );
  }
  function dedupeParticipants(list) {
    const seen = new Set();
    const out = [];
    for (const item of list) {
      if (!item) continue;
      const key = String(item.id || item.username || item.email || '').toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  }
  function taskParticipants(t) {
    if (Array.isArray(t.assignees) && t.assignees.length > 0) {
      return dedupeParticipants(t.assignees);
    }
    if (Array.isArray(t.leads) && t.leads.length > 0) {
      return dedupeParticipants(t.leads);
    }
    if (t.assignee_id) {
      return [{ id: t.assignee_id, email: t.assignee_email || '' }];
    }
    if (Array.isArray(t.departments) && t.departments.length > 0 && Array.isArray(inMemoryProfiles)) {
      const deptSet = new Set(t.departments.map(d => String(d || '').toLowerCase().trim()).filter(Boolean));
      const deptMembers = inMemoryProfiles.filter(
        prof => prof && prof.status === 'approved' && !prof.blocked && prof.department && deptSet.has(String(prof.department).toLowerCase().trim())
      );
      return dedupeParticipants(deptMembers);
    }
    return [];
  }
  function activityStatus(p, attendance) {
    const since = Date.now() - ACTIVE_WINDOW_DAYS * 86400000;
    const present = new Set(attendance.filter(a => a.user_id === p.id && a.status === 'present').map(a => a.event_id));
    let eventHoursTotal = 0;
    for (const r of events.registrations()) {
      if (!registrationMatches(p, r)) continue;
      const e = events.list().find(x => x.id === r.event_id);
      if (!e || !(Date.parse(e.start_date) >= since)) continue;
      const scans = [r, ...(Array.isArray(r.attendees) ? r.attendees : [])].filter(a => a && a.checked_in_at && a.checked_out_at);
      const scanned = scans.length ? Math.max(...scans.map(a => (Date.parse(a.checked_out_at) - Date.parse(a.checked_in_at)) / 3600000)) : 0;
      const attended = r.checked_in || r.status === 'ATTENDED' || present.has(e.id);
      eventHoursTotal += scanned > 0 ? Math.min(scanned, eventHours(e) || 12) : (attended ? eventHours(e) : 0);
    }

    let taskHoursTotal = 0;
    const allTasks = tasks && typeof tasks.list === 'function' ? tasks.list() : [];
    for (const t of allTasks) {
      if (!t || t.approval_status === 'draft') continue;
      const totalTaskHours = Math.max(0, Number(t.hours) || 0);
      if (totalTaskHours <= 0) continue;

      const subtasks = Array.isArray(t.subtasks) ? t.subtasks : [];
      if (subtasks.length > 0) {
        const perSubtaskHours = totalTaskHours / subtasks.length;
        for (const sub of subtasks) {
          if (!sub || sub.approval_status === 'draft') continue;
          const subAssignees = Array.isArray(sub.assignees) ? sub.assignees : [];
          if (subAssignees.length > 0) {
            const match = subAssignees.find(a => userMatchesEntry(p, a));
            if (match && match.status === 'COMPLETED') {
              const completedTs = Date.parse(match.completed_at || sub.completed_at || t.completed_at || t.updated_at);
              if (!Number.isNaN(completedTs) && completedTs >= since) {
                taskHoursTotal += perSubtaskHours / subAssignees.length;
              }
            }
          } else if (sub.completed || sub.status === 'COMPLETED') {
            const completedTs = Date.parse(sub.completed_at || t.completed_at || t.updated_at);
            if (!Number.isNaN(completedTs) && completedTs >= since) {
              const participants = taskParticipants(t);
              if (participants.length > 0 && participants.some(part => userMatchesEntry(p, part))) {
                taskHoursTotal += perSubtaskHours / participants.length;
              }
            }
          }
        }
      } else if (t.status === 'COMPLETED') {
        const completedTs = Date.parse(t.completed_at || t.updated_at);
        if (!Number.isNaN(completedTs) && completedTs >= since) {
          const participants = taskParticipants(t);
          if (participants.length > 0 && participants.some(part => userMatchesEntry(p, part))) {
            taskHoursTotal += totalTaskHours / participants.length;
          }
        }
      }
    }

    const event_hours_90d = Math.round(eventHoursTotal * 10) / 10;
    const task_hours_90d = Math.round(taskHoursTotal * 10) / 10;
    const hours = Math.round((eventHoursTotal + taskHoursTotal) * 10) / 10;
    // Only judged once they have been a member for a full window
    const memberSince = Date.parse(p.approved_at || p.created_at);
    const isAdminRole = p.role === 'master_admin' || p.role === 'admin';
    const inactive = p.status === 'approved' && !p.blocked && !isAdminRole && memberSince < since && hours < ACTIVE_MIN_HOURS;
    return { hours_90d: hours, event_hours_90d, task_hours_90d, inactive };
  }
  async function memberExtras(profileId) {
    if (!profileId) return {};
    try {
      const map = await loadMap(KEYS.extras);
      return (map && map[profileId]) || {};
    } catch (_e) {
      return {};
    }
  }

  async function memberActivity(p) {
    if (!p || !p.id) return {};
    try {
      await Promise.all([events.sync(), tasks && tasks.sync ? tasks.sync() : Promise.resolve()]);
      return activityStatus(p, await loadList(KEYS.attendance));
    } catch (_e) {
      return {};
    }
  }
  function registrationMatches(user, reg) {
    if (!user || !reg) return false;
    const uid = String(user.id || '');
    const tnv = String(user.tnv_id || '');
    const mail = String(user.email || '').toLowerCase();
    const rid = String(reg.user_id || '');
    return Boolean(
      (uid && rid && uid === rid) ||
      (tnv && rid && tnv === rid) ||
      (mail && String(reg.volunteer_email || '').toLowerCase() === mail)
    );
  }

  // Attendance can be marked from the event date until the day after it ends
  function attendanceWindow(evt) {
    const start = String(evt.start_date || '').slice(0, 10);
    const endBase = String(evt.end_date || evt.start_date || '').slice(0, 10);
    if (!start) return { open: false, reason: 'This event has no date yet.' };
    const end = new Date(`${endBase}T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 1);
    const lastDay = end.toISOString().slice(0, 10);
    const today = todayIST();
    if (evt.status === 'Cancelled') return { open: false, reason: 'This event was cancelled.' };
    if (today < start) return { open: false, reason: 'You can mark attendance from the event day.' };
    if (today > lastDay) return { open: false, reason: 'Attendance for this event has closed.' };
    return { open: true };
  }

  // ---------------------------------------------------------------------------
  // Public volunteer portfolio
  // Every approved member has one at /volunteer/<name>-<tnv id>, unless they hide it.
  // Only public-safe fields leave the server: never phone, email, address, Aadhaar,
  // date of birth, blood group or ward.
  // ---------------------------------------------------------------------------
  const districtName = p => p.district_name || (districts.find(d => d.id === Number(p.district_id)) || {}).name || 'Tamil Nadu';
  const ROLE_NAMES = { master_admin: 'Master Admin', dept_admin: 'District Admin', district_coordinator: 'District Coordinator', wing_lead: 'Wing Lead', volunteer: 'Volunteer' };

  async function findApprovedByTnvId(tnvId) {
    const key = String(tnvId || '').trim().toLowerCase();
    if (!/^tnv-[a-z0-9]+-\d+$/.test(key)) return null;
    let p = null;
    if (supabaseBridge.isConfigured() && supabaseBridge.getProfileByTnvId) {
      try { p = await supabaseBridge.getProfileByTnvId(key); } catch (_e) {}
    }
    if (!p) p = inMemoryProfiles.find(x => String(x.tnv_id || '').toLowerCase() === key) || null;
    return p && p.status === 'approved' && !p.blocked ? p : null;
  }

  // ---------------------------------------------------------------------------
  // ID card QR: each member's card links to /verify/member/<TNV ID>-<signature>.
  // The signature (HMAC with the server secret) means a code cannot be guessed or
  // made up for another member.
  // ---------------------------------------------------------------------------
  const verifySignature = tnvId => crypto
    .createHmac('sha256', `${secretKey}:member-verify`)
    .update(String(tnvId).toUpperCase())
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();

  function memberVerifyCode(tnvId) {
    if (!tnvId) return null;
    const id = String(tnvId).toUpperCase();
    return `${id}-${verifySignature(id)}`;
  }

  // "TNV-CHE-0001-1A2B3C4D" -> "TNV-CHE-0001" when the signature matches
  function tnvIdFromVerifyCode(code) {
    const m = String(code || '').trim().toUpperCase().match(/^(TNV-[A-Z0-9]+-\d+)-([0-9A-F]{8})$/);
    if (!m) return null;
    const expected = Buffer.from(verifySignature(m[1]));
    const given = Buffer.from(m[2]);
    return expected.length === given.length && crypto.timingSafeEqual(expected, given) ? m[1] : null;
  }

  async function findByTnvId(tnvId) {
    const key = String(tnvId || '').trim().toLowerCase();
    let p = null;
    if (supabaseBridge.isConfigured() && supabaseBridge.getProfileByTnvId) {
      try { p = await supabaseBridge.getProfileByTnvId(key); } catch (_e) {}
    }
    return p || inMemoryProfiles.find(x => String(x.tnv_id || '').toLowerCase() === key) || null;
  }


  async function approvedInDistrict(p, limit) {
    if (supabaseBridge.isConfigured() && supabaseBridge.listApprovedProfiles) {
      try {
        const rows = await supabaseBridge.listApprovedProfiles({ districtId: p.district_id, limit });
        if (Array.isArray(rows) && rows.length) return rows;
      } catch (_e) {}
    }
    return inMemoryProfiles.filter(x => x.status === 'approved' && x.tnv_id && !x.blocked && Number(x.district_id) === Number(p.district_id));
  }

  async function buildPortfolio(p, extras) {
    const mine = extras[p.id] || {};
    await Promise.all([events.sync(), tasks ? tasks.sync() : null, certificates ? certificates.sync() : null]);
    const attendance = (await loadList(KEYS.attendance)).filter(a => a.user_id === p.id);
    const attendanceByEvent = Object.fromEntries(attendance.map(a => [a.event_id, a.status]));
    const templates = certificates ? certificates.list() : [];

    const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    const evts = events.registrations()
      .filter(r => registrationMatches(p, r))
      .map(r => {
        const e = events.list().find(x => x.id === r.event_id);
        if (!e || e.status === 'Draft' || e.status === 'Cancelled' || e.status === 'Rejected') return null;
        const certified = templates.some(t => t.event_id === e.id && String(t.status || '').toUpperCase() === 'PUBLISHED');
        const scannedIn = Boolean(
          r.checked_in ||
          r.status === 'ATTENDED' ||
          (Array.isArray(r.attendees) && r.attendees.some(a => a && (a.checked_in || a.checked_out)))
        );
        const attended = scannedIn || attendanceByEvent[e.id] === 'present';
        const endDate = String(e.end_date || e.start_date || '').slice(0, 10);
        const isCompleted = e.status === 'Completed' || (Boolean(endDate) && todayIst > endDate && e.status !== 'Pending Approval');
        const eventPts = (isCompleted && attended)
          ? (e.points !== undefined ? Math.max(0, Number(e.points) || 0) : 50)
          : 0;
        return {
          id: e.id,
          title: e.title,
          category: e.category || (Array.isArray(e.tags) && e.tags[0]) || '',
          district: e.district || '',
          start_date: e.start_date || '',
          end_date: e.end_date || e.start_date || '',
          status: isCompleted ? 'Completed' : e.status,
          attendance: attended ? 'present' : (attendanceByEvent[e.id] || null),
          certificate: certified,
          points_earned: eventPts
        };
      })
      .filter(Boolean)
      .sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)));

    const taskAssignedTo = (t, p) =>
      t.assignee_id === p.id ||
      (Array.isArray(t.assignees) && t.assignees.some(a => a && (a.id === p.id || (p.username && a.username === p.username))));

    const myTasks = (tasks ? tasks.list() : []).filter(t => taskAssignedTo(t, p));
    const doneTasks = myTasks.filter(t => t.status === 'COMPLETED');
    const taskPoints = doneTasks.reduce((sum, t) => sum + (Number(t.points) || 0), 0);
    const eventPoints = evts.reduce((sum, e) => sum + (Number(e.points_earned) || 0), 0);

    const others = (await approvedInDistrict(p, 13))
      .filter(x => x.id !== p.id && !(extras[x.id] && extras[x.id].portfolio_hidden))
      .slice(0, 6)
      .map(x => ({
        full_name: x.full_name,
        tnv_id: x.tnv_id,
        photo_path: x.photo_path || null,
        district_name: districtName(x),
        since: x.approved_at || x.created_at || null
      }));

    const orgName = mine.ngo_name || (p.affiliation && p.affiliation !== 'Individual' ? p.organization_name : null);

    return {
      full_name: p.full_name,
      tnv_id: p.tnv_id,
      photo_path: p.photo_path || p.photo_url || null,
      role: ROLE_NAMES[p.role] || p.role || p.preferred_designation || 'Volunteer',
      preferred_designation: p.preferred_designation || null,
      wing: p.wing_name || (p.wing_to_join ? String(p.wing_to_join).split('—')[0].trim() : null),
      department: p.department || null,
      mode_of_work: p.mode_of_work || null,
      district_name: districtName(p),
      assembly_constituency: p.assembly_constituency || null,
      zone: mine.zone_name ? `Zone ${mine.zone} – ${mine.zone_name}` : null,
      organisation: orgName || null,
      organisation_linked: Boolean(mine.ngo_id),
      past_field_work: Array.isArray(p.past_field_work) ? p.past_field_work.filter(x => x && x !== 'Fresher') : [],
      member_since: p.created_at || null,
      approved_at: p.approved_at || null,
      programme: mine.programme || null,
      events: evts,
      stats: {
        events: evts.length,
        present: evts.filter(e => e.attendance === 'present').length,
        certificates: evts.filter(e => e.certificate).length,
        tasks_completed: doneTasks.length,
        tasks_total: myTasks.length,
        points: taskPoints + eventPoints,
        task_points: taskPoints,
        event_points: eventPoints,
        districts_served: new Set(evts.map(e => e.district).filter(Boolean)).size
      },
      peers: others
    };
  }

  // ---------------------------------------------------------------------------
  // Route handler. Returns true when it answered the request.
  // ---------------------------------------------------------------------------
  async function handle(req, res, pathname, query) {
    const method = req.method;
    const fail = (status, error, extra = {}) => sendJson(res, status, { ok: false, error, ...extra });

    try {
      // ---- Public: Institution / NGO / Organisation registration ----
      if (method === 'POST' && pathname === '/api/collab/register') {
        const body = await readJson(req, 7 * 1024 * 1024);
        const result = validateCollabRegistration(body, districts);
        if (!result.ok) return fail(400, result.error, { field: result.field });

        const { org, logo } = result;
        const list = await loadCollabList();
        if (list.some(x => (x.email || '').toLowerCase() === org.email) || (await emailTakenByMember(org.email))) {
          return fail(409, 'An account already uses this organisation email. Sign in instead, or contact us.', { field: 'org_email' });
        }

        const createdAt = new Date().toISOString();
        const orgCode = nextOrgCode(list, createdAt);
        const item = {
          id: `org_${crypto.randomUUID().slice(0, 12)}`,
          org_code: orgCode,
          referral_code: orgCode,
          ...org,
          logo,
          password_hash: hashPassword(body.password),
          status: 'pending',
          is_verified: false,
          collaboration_letter_status: 'pending_verification',
          collaboration_letter_issued_at: null,
          contact_access_granted: false,
          remarks: '',
          created_at: createdAt
        };
        list.unshift(item);
        await saveList(KEYS.collab, list);
        await notify({ to: org.email, toName: org.poc_name, ...mailTemplates.ngoReceived({ ...org, org_code: orgCode }), kind: 'ngo', meta: { org_id: item.id, org_code: orgCode } });

        return sendJson(res, 201, {
          ok: true,
          message: 'Application received. Our team reviews every application within 72 hours.',
          profile: ngoProfile(item),
          session: { access_token: issueNgoToken(item.id), token_type: 'bearer', expires_in: NGO_TOKEN_TTL_MS / 1000 }
        }), true;
      }

      // ---- Public: search registered organisations (individual registration dropdown) ----
      if (method === 'GET' && pathname === '/api/collab/search') {
        const q = str(query.q).toLowerCase();
        const list = await loadCollabList();
        const results = list
          .filter(x => x.status !== 'rejected')
          .filter(x => !q || (x.organisation_name || '').toLowerCase().includes(q) || (x.org_code || '').toLowerCase().includes(q))
          .sort((a, b) => (a.organisation_name || '').localeCompare(b.organisation_name || ''))
          .slice(0, 15)
          .map(x => ({
            id: x.id,
            org_code: x.org_code || '',
            is_verified: Boolean(x.status === 'approved' && x.is_verified !== false),
            organisation_name: x.organisation_name,
            district_id: x.district_id || null,
            district_name: x.district_name || '',
            home_district: x.home_district || '',
            category: x.category || '',
            address: x.address || '',
            city: x.city || '',
            panchayat: x.panchayat || '',
            assembly_constituency: x.assembly_constituency || '',
            zone: x.zone || null,
            zone_name: x.zone_name || '',
            ward: x.ward || null,
            state: x.state || '',
            country: x.country || '',
            pincode: x.pincode || ''
          }));
        return sendJson(res, 200, { ok: true, results }), true;
      }

      // ---- Public: verify a member from the QR on their ID card ----
      if (method === 'GET' && pathname.startsWith('/api/verify/member/')) {
        const code = decodeURIComponent(pathname.slice('/api/verify/member/'.length));
        const tnvId = tnvIdFromVerifyCode(code);
        const p = tnvId ? await findByTnvId(tnvId) : null;
        if (!p || !p.tnv_id) {
          return fail(404, 'This ID card could not be verified. It may be damaged, copied or not issued by Tamil Nadu Volunteers.', { verified: false }), true;
        }
        // The same dates the card prints: one year from the latest verified payment
        const period = membershipPeriod(p, new Date(), { paidAt: await latestPaidAt(p) });
        const status = p.blocked
          ? 'suspended'
          : p.status !== 'approved'
            ? 'not_active'
            : !period.paid
              ? 'unpaid'
              : period.expired
                ? 'expired'
                : 'active';
        const extras = await loadMap(KEYS.extras);
        const portfolioPublic = status === 'active' && !(extras[p.id] && extras[p.id].portfolio_hidden);
        const slug = String(p.full_name || 'volunteer').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'volunteer';
        return sendJson(res, 200, {
          ok: true,
          verified: status === 'active',
          status,
          member: {
            full_name: p.full_name,
            tnv_id: p.tnv_id,
            // A suspended card shows who it belongs to and nothing more
            ...(status === 'suspended' ? {} : {
              photo_path: p.photo_path || p.photo_url || null,
              role: ROLE_NAMES[p.role] || p.preferred_designation || 'Volunteer',
              district_name: districtName(p),
              wing: p.wing_name || (p.wing_to_join ? String(p.wing_to_join).split('—')[0].trim() : null),
              member_since: period.iso.joined,
              valid_from: period.iso.start,
              valid_until: period.iso.end,
              membership_year: period.yearLabel
            }),
            portfolio_path: portfolioPublic ? `/volunteer/${slug}-${String(p.tnv_id).toLowerCase()}` : null
          },
          checked_at: new Date().toISOString()
        }), true;
      }

      // ---- Public: an approved institution/NGO portfolio ----
      if (method === 'GET' && pathname.startsWith('/api/ngo-portfolio/')) {
        const key = decodeURIComponent(pathname.slice('/api/ngo-portfolio/'.length)).trim();
        const list = await loadCollabList();
        const item = list.find(x =>
          x.id === key ||
          (x.org_code && key.toUpperCase() === x.org_code.toUpperCase()) ||
          key.endsWith(`-${x.id}`) ||
          key.endsWith(x.id)
        );
        if (!item || item.status !== 'approved') {
          return fail(404, 'No public portfolio was found for this institution.'), true;
        }
        const extras = await loadMap(KEYS.extras);
        const memberIds = Object.keys(extras).filter(id => extras[id] && extras[id].ngo_id === item.id);
        let profiles = [];
        if (memberIds.length) {
          if (supabaseBridge.isConfigured()) {
            try {
              const queue = await supabaseBridge.getAdminQueue(null);
              profiles = (queue || []).filter(p => memberIds.includes(p.id));
            } catch (_e) {}
          }
          if (!profiles.length) profiles = inMemoryProfiles.filter(p => memberIds.includes(p.id));
        }
        const volunteers = profiles
          .filter(p => p.status === 'approved' && p.tnv_id && !(extras[p.id] && extras[p.id].portfolio_hidden))
          .map(p => ({
            full_name: p.full_name,
            tnv_id: p.tnv_id,
            district_name: p.district_name || null,
            photo_path: p.photo_path || null,
            wing_name: p.wing_to_join || p.wing_name || null
          }));
        const org = publicOrg(item);
        return sendJson(res, 200, {
          ok: true,
          portfolio: {
            id: org.id,
            org_code: org.org_code,
            is_verified: Boolean(org.is_verified),
            organisation_name: org.organisation_name,
            org_type: org.category || org.org_type || 'Institution / NGO',
            is_registered: org.is_registered || null,
            reg_number: org.reg_number || null,
            starting_year: org.starting_year || null,
            years_running: org.years_running || null,
            website: org.website || null,
            logo: org.logo || org.logo_path || null,
            chairperson_name: org.chairperson_name || null,
            chairperson_designation: org.chairperson_designation || null,
            authority_persons: Array.isArray(org.authority_persons)
              ? org.authority_persons.map(a => ({ name: a.name, designation: a.designation }))
              : [],
            poc_name: org.poc_name || null,
            poc_designation: org.poc_designation || null,
            nodal_name: org.nodal_name || null,
            nodal_designation: org.nodal_designation || null,
            district_name: org.district_name || null,
            zone_name: org.zone_name || null,
            ward: org.ward || null,
            assembly_constituency: org.assembly_constituency || null,
            panchayat: org.panchayat || null,
            city: org.city || null,
            state: org.state || null,
            country: org.country || null,
            pincode: org.pincode || null,
            address: org.address || null,
            volunteer_strength: org.volunteer_strength || null,
            participation_type: org.participation_type || null,
            interests: Array.isArray(org.interests) ? org.interests : [],
            proposal: org.proposal || null,
            approved_at: org.approved_at || org.created_at || null,
            volunteer_count: memberIds.length,
            volunteers
          }
        }), true;
      }

      // ---- Public: a volunteer's portfolio ----
      if (method === 'GET' && pathname.startsWith('/api/portfolio/')) {
        const key = decodeURIComponent(pathname.slice('/api/portfolio/'.length));
        const p = await findApprovedByTnvId(key);
        if (!p) return fail(404, 'No public portfolio was found for this volunteer.'), true;
        const extras = await loadMap(KEYS.extras);
        if (extras[p.id] && extras[p.id].portfolio_hidden) {
          return fail(404, 'This volunteer has chosen to keep their portfolio private.', { private: true }), true;
        }
        return sendJson(res, 200, { ok: true, portfolio: await buildPortfolio(p, extras) }), true;
      }

      // ---- Signed-in member: their own portfolio link and whether it is public ----
      if (pathname === '/api/my-portfolio') {
        const user = await getAuthUser(req);
        if (!user || user.role === 'ngo') return fail(401, 'Please sign in.'), true;
        const extras = await loadMap(KEYS.extras);
        if (method === 'POST') {
          const body = await readJson(req);
          extras[user.id] = { ...(extras[user.id] || {}), portfolio_hidden: !body.public, updated_at: new Date().toISOString() };
          await saveMap(KEYS.extras, extras);
        }
        if (method === 'GET' || method === 'POST') {
          return sendJson(res, 200, {
            ok: true,
            available: user.status === 'approved' && Boolean(user.tnv_id),
            tnv_id: user.tnv_id || null,
            full_name: user.full_name,
            public: !(extras[user.id] && extras[user.id].portfolio_hidden)
          }), true;
        }
      }

      async function requirePartnerAuth() {
        const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
        const data = readNgoToken(token);
        if (!data) return { ok: false, status: 401, error: 'Please sign in again.' };
        const list = await loadCollabList();
        const item = list.find(x => x.id === data.id);
        if (!item) return { ok: false, status: 404, error: 'Organisation not found.' };
        return { ok: true, org: item, list };
      }

      async function loadOrgVolunteerData(org) {
        const extras = await loadMap(KEYS.extras);
        const memberIds = Object.keys(extras).filter(id => extras[id] && extras[id].ngo_id === org.id);
        let profiles = [];
        if (memberIds.length) {
          if (supabaseBridge.isConfigured()) {
            try {
              const queue = await supabaseBridge.getAdminQueue(null);
              profiles = (queue || []).filter(p => memberIds.includes(p.id));
            } catch (_e) {}
          }
          if (!profiles.length) profiles = inMemoryProfiles.filter(p => memberIds.includes(p.id));
        }
        const allTasks = tasks ? tasks.list() : [];
        const allEvents = events ? events.list() : [];
        const eventsById = new Map(allEvents.map(event => [event.id, event]));
        const allRegs = events ? events.registrations() : [];
        const todayIst = todayIST();
        const contactAccessGranted = Boolean(org.contact_access_granted);

        const members = profiles.map(p => {
          const taskPts = allTasks
            .filter(t => (t.assignee_id === p.id || (Array.isArray(t.assignees) && t.assignees.some(a => a && (a.id === p.id || (p.username && a.username === p.username))))) && t.status === 'COMPLETED')
            .reduce((sum, t) => sum + (Number(t.points) || 0), 0);
          const pEmail = (p.email || '').toLowerCase();
          const pPhone = String(p.phone || '').replace(/\D/g, '');
          const evtPts = allRegs.reduce((sum, r) => {
            const matches = r.user_id === p.id ||
              (pEmail && (r.volunteer_email || '').toLowerCase() === pEmail) ||
              (pPhone && String(r.volunteer_phone || '').replace(/\D/g, '') === pPhone);
            if (!matches) return sum;
            const e = eventsById.get(r.event_id);
            if (!e) return sum;
            const endDate = String(e.end_date || e.start_date || '').slice(0, 10);
            const isCompleted = e.status === 'Completed' || (Boolean(endDate) && todayIst > endDate && e.status !== 'Pending Approval');
            const attended = Boolean(r.checked_in || r.status === 'ATTENDED' || (Array.isArray(r.attendees) && r.attendees.some(a => a && (a.checked_in || a.checked_out))));
            return sum + (isCompleted && attended ? (e.points !== undefined ? Math.max(0, Number(e.points) || 0) : 50) : 0);
          }, 0);
          // Strict allowlist serializer: strips phone, email, and all payment/ID fields unless admin explicitly granted contact access
          const verStatus = normalizeVerificationStatus(p);
          const badgeMap = {
            verified: 'Verified',
            needs_info: 'Needs Info',
            rejected: 'Rejected',
            unverified: 'Pending Verification'
          };
          return {
            id: p.id,
            full_name: p.full_name,
            district_name: p.district_name,
            wing_name: p.wing_to_join || p.wing_name || null,
            department: p.department || null,
            status: p.status || 'pending',
            verification_status: verStatus,
            verification_badge: badgeMap[verStatus] || 'Pending Verification',
            is_supporting_member: Boolean(p.membership_paid || p.payment_status === 'paid' || p.membership_tier === 'supporting_member'),
            tnv_id: p.tnv_id || null,
            photo_path: p.photo_path || null,
            points: taskPts + evtPts,
            created_at: p.created_at || null,
            ...(contactAccessGranted ? { phone: p.phone || null, email: p.email || null } : {})
          };
        });
        return { members, memberIds: new Set(profiles.map(p => p.id)), contactAccessGranted };
      }

      // ---- NGO portal: the organisation's own application and its linked members ----
      if (method === 'GET' && (pathname === '/api/ngo/me' || pathname === '/api/ngo/volunteers')) {
        const auth = await requirePartnerAuth();
        if (!auth.ok) return fail(auth.status, auth.error), true;
        const item = auth.org;

        const rosterFilter = validateRosterQuery(query);
        if (!rosterFilter.ok) return fail(400, rosterFilter.error, { field: rosterFilter.field }), true;

        const [{ members, contactAccessGranted }, allActivities, allRequests] = await Promise.all([
          loadOrgVolunteerData(item),
          loadList(KEYS.orgActivities),
          loadList(KEYS.orgRequests)
        ]);

        const q = rosterFilter.search.toLowerCase();
        const filteredMembers = members.filter(m => {
          if (rosterFilter.status === 'active' && m.status !== 'approved') return false;
          if (rosterFilter.status === 'pending' && m.status === 'approved') return false;
          if (rosterFilter.wing !== 'all' && m.wing_name !== rosterFilter.wing) return false;
          if (!q) return true;
          return [m.full_name, m.tnv_id, m.district_name, m.wing_name, m.department]
            .some(v => v && String(v).toLowerCase().includes(q));
        }).sort((a, b) => {
          if (rosterFilter.sort === 'points') return (Number(b.points) || 0) - (Number(a.points) || 0);
          if (rosterFilter.sort === 'name') return String(a.full_name || '').localeCompare(String(b.full_name || ''));
          return new Date(b.created_at || 0) - new Date(a.created_at || 0);
        });

        const orgActivities = allActivities.filter(a => a && a.org_id === item.id);
        const orgRequests = allRequests.filter(r => r && r.org_id === item.id);
        const letter = collaborationLetterMeta(item, { enable80g: ORG.ENABLE_80G_TAX_BENEFIT });

        return sendJson(res, 200, {
          ok: true,
          organisation: publicOrg(item),
          members: filteredMembers,
          total_members: members.length,
          contact_access_granted: contactAccessGranted,
          collaboration_letter: letter,
          referral: {
            org_code: item.org_code,
            join_path: `/register?type=individual&org=${encodeURIComponent(item.org_code || item.id)}`
          },
          summary: {
            total_volunteers: members.length,
            active_volunteers: members.filter(m => m.status === 'approved').length,
            upcoming_activities: orgActivities.filter(a => !['Completed', 'Cancelled'].includes(a.status)).slice(0, 5),
            pending_requests_count: orgRequests.filter(r => r.status === 'Pending' || r.status === 'Needs Info').length
          }
        }), true;
      }

      // ---- NGO portal: Collaboration Letter JSON, PDF & Email dispatch ----
      if (method === 'GET' && pathname === '/api/ngo/collaboration-letter') {
        const auth = await requirePartnerAuth();
        if (!auth.ok) return fail(auth.status, auth.error), true;
        return sendJson(res, 200, {
          ok: true,
          letter: collaborationLetterMeta(auth.org, { enable80g: ORG.ENABLE_80G_TAX_BENEFIT })
        }), true;
      }

      if (method === 'GET' && pathname === '/api/ngo/collaboration-letter/pdf') {
        const auth = await requirePartnerAuth();
        if (!auth.ok) return fail(auth.status, auth.error), true;
        if (!generateCollaborationLetterPdf) return fail(501, 'PDF generator unavailable.'), true;
        const letter = collaborationLetterMeta(auth.org, { enable80g: ORG.ENABLE_80G_TAX_BENEFIT });
        const pdfBuf = generateCollaborationLetterPdf(letter);
        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="TNV-Collaboration-Letter-${(auth.org.org_code || auth.org.id).replace(/[^A-Za-z0-9_-]/g, '')}.pdf"`,
          'Content-Length': pdfBuf.length
        });
        res.end(pdfBuf);
        return true;
      }

      if (method === 'POST' && pathname === '/api/ngo/collaboration-letter/email') {
        const auth = await requirePartnerAuth();
        if (!auth.ok) return fail(auth.status, auth.error), true;
        const item = auth.org;
        const to = item.org_email || item.email;
        if (!to) return fail(400, 'No organisation email on file.'), true;
        const letter = collaborationLetterMeta(item, { enable80g: ORG.ENABLE_80G_TAX_BENEFIT });
        await notify({
          to,
          toName: item.poc_name || item.organisation_name,
          ...mailTemplates.collaborationLetter(letter),
          kind: 'ngo_letter',
          meta: { org_id: item.id, org_code: item.org_code }
        });
        return sendJson(res, 200, { ok: true, message: `Collaboration letter emailed to ${to}.` }), true;
      }

      // ---- NGO portal: Org-scoped Tasks & Events ----
      if (pathname === '/api/ngo/activities' || pathname.startsWith('/api/ngo/activities/')) {
        const auth = await requirePartnerAuth();
        if (!auth.ok) return fail(auth.status, auth.error), true;
        const org = auth.org;
        const activityId = pathname.startsWith('/api/ngo/activities/') ? decodeURIComponent(pathname.slice('/api/ngo/activities/'.length)).trim() : null;
        const list = await loadList(KEYS.orgActivities);

        if (method === 'GET' && !activityId) {
          const mine = list
            .filter(a => a && a.org_id === org.id)
            .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
          return sendJson(res, 200, { ok: true, activities: mine }), true;
        }

        if (method === 'POST' && !activityId) {
          const body = await readJson(req);
          const { memberIds } = await loadOrgVolunteerData(org);
          const check = validatePartnerActivity(body, { isNew: true, linkedMemberIds: memberIds, districts });
          if (!check.ok) return fail(400, check.error, { field: check.field }), true;

          const now = new Date().toISOString();
          const record = {
            id: `orgact_${crypto.randomUUID().slice(0, 12)}`,
            org_id: org.id,
            org_code: org.org_code,
            organisation_name: org.organisation_name,
            ...check.activity,
            moderation_notes: '',
            created_at: now,
            updated_at: now
          };
          list.unshift(record);
          await saveList(KEYS.orgActivities, list);
          return sendJson(res, 201, { ok: true, activity: record }), true;
        }

        if ((method === 'PATCH' || method === 'PUT') && activityId) {
          const idx = list.findIndex(a => a && a.id === activityId);
          if (idx === -1) return fail(404, 'Activity not found.'), true;
          const existing = list[idx];
          if (existing.org_id !== org.id) {
            return fail(403, 'You do not have permission to modify another organisation’s activity.'), true;
          }
          const body = await readJson(req);
          // Quick status-only cancel/complete transition if requested without full form resend
          if (body.status && Object.keys(body).every(k => k === 'status' || k === 'org_id')) {
            if (!['Draft', 'Pending Review', 'Cancelled', 'Completed'].includes(body.status)) {
              return fail(400, 'Invalid status transition for partner.', { field: 'status' }), true;
            }
            const updated = { ...existing, status: body.status, updated_at: new Date().toISOString() };
            list[idx] = updated;
            await saveList(KEYS.orgActivities, list);
            return sendJson(res, 200, { ok: true, activity: updated }), true;
          }

          const { memberIds } = await loadOrgVolunteerData(org);
          const check = validatePartnerActivity(body, {
            isNew: false,
            linkedMemberIds: memberIds,
            districts,
            existingStatus: existing.status
          });
          if (!check.ok) return fail(400, check.error, { field: check.field }), true;

          const updated = {
            ...existing,
            ...check.activity,
            id: existing.id,
            org_id: existing.org_id,
            org_code: existing.org_code,
            organisation_name: existing.organisation_name,
            updated_at: new Date().toISOString()
          };
          list[idx] = updated;
          await saveList(KEYS.orgActivities, list);
          return sendJson(res, 200, { ok: true, activity: updated }), true;
        }

        if (method === 'DELETE' && activityId) {
          const existing = list.find(a => a && a.id === activityId);
          if (!existing) return fail(404, 'Activity not found.'), true;
          if (existing.org_id !== org.id) {
            return fail(403, 'You do not have permission to delete another organisation’s activity.'), true;
          }
          const next = list.filter(a => a.id !== activityId);
          await saveList(KEYS.orgActivities, next);
          return sendJson(res, 200, { ok: true }), true;
        }
      }

      // ---- NGO portal: Requests to TNV ----
      if (pathname === '/api/ngo/requests') {
        const auth = await requirePartnerAuth();
        if (!auth.ok) return fail(auth.status, auth.error), true;
        const org = auth.org;
        const list = await loadList(KEYS.orgRequests);

        if (method === 'GET') {
          const mine = list
            .filter(r => r && r.org_id === org.id)
            .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
          return sendJson(res, 200, { ok: true, requests: mine }), true;
        }

        if (method === 'POST') {
          const body = await readJson(req, 7 * 1024 * 1024);
          const [{ memberIds }, allActivities] = await Promise.all([
            loadOrgVolunteerData(org),
            loadList(KEYS.orgActivities)
          ]);
          const ownedRefIds = new Set([org.id, org.org_code].filter(Boolean));
          memberIds.forEach(id => ownedRefIds.add(id));
          allActivities.filter(a => a && a.org_id === org.id).forEach(a => ownedRefIds.add(a.id));

          const check = validatePartnerRequest(body, { ownedRefIds });
          if (!check.ok) return fail(check.status || 400, check.error, { field: check.field }), true;

          const now = new Date().toISOString();
          const record = {
            id: `orgreq_${crypto.randomUUID().slice(0, 12)}`,
            org_id: org.id,
            org_code: org.org_code,
            organisation_name: org.organisation_name,
            ...check.request,
            status: 'Pending',
            admin_notes: '',
            reviewed_by: null,
            reviewed_at: null,
            created_at: now,
            updated_at: now
          };
          list.unshift(record);
          await saveList(KEYS.orgRequests, list);
          return sendJson(res, 201, { ok: true, request: record }), true;
        }
      }

      // Everything below needs a signed-in admin
      const isAdminRoute = pathname.startsWith('/api/admin/collab') || pathname.startsWith('/api/admin/access') ||
        pathname === '/api/admin/my-access' || pathname.startsWith('/api/admin/messages') || pathname === '/api/admin/member-programme';
      if (isAdminRoute) {
        const user = await getAuthUser(req);
        if (!isAdmin(user)) return fail(403, 'Admin sign-in required.'), true;
        const isMaster = user.role === 'master_admin';

        // ---- Collaboration applications ----
        if (method === 'GET' && pathname === '/api/admin/collab') {
          const [list, extras] = await Promise.all([loadCollabList(), loadMap(KEYS.extras)]);
          const counts = {};
          Object.values(extras).forEach(e => { if (e && e.ngo_id) counts[e.ngo_id] = (counts[e.ngo_id] || 0) + 1; });
          return sendJson(res, 200, { ok: true, applications: list.map(x => ({ ...publicOrg(x), member_count: counts[x.id] || 0 })) }), true;
        }

        if (method === 'POST' && pathname === '/api/admin/collab/decision') {
          const body = await readJson(req);
          if (!['approved', 'rejected', 'pending'].includes(body.decision)) return fail(400, 'Choose approve or reject.'), true;
          const remarks = str(body.remarks);
          if (body.decision === 'rejected' && !remarks) return fail(400, 'Add a remark explaining why the application is rejected.'), true;
          const list = await loadCollabList();
          const item = list.find(x => x.id === body.id);
          if (!item) return fail(404, 'Application not found.'), true;
          const now = new Date().toISOString();
          item.status = body.decision;
          item.remarks = remarks;
          item.decided_at = now;
          item.decided_by = user.full_name || user.username || 'Admin';
          if (body.decision === 'approved') {
            item.is_verified = true;
            item.collaboration_letter_status = 'verified';
            item.collaboration_letter_issued_at = item.collaboration_letter_issued_at || now;
          } else {
            item.is_verified = false;
            item.collaboration_letter_status = 'pending_verification';
          }
          await saveList(KEYS.collab, list);
          if (body.decision !== 'pending') {
            await notify({ to: item.email || item.org_email, toName: item.poc_name, ...mailTemplates.ngoDecision({ organisation_name: item.organisation_name, org_code: item.org_code, decision: item.status, remarks }), kind: 'ngo', meta: { org_id: item.id, org_code: item.org_code, decision: item.status } });
          }
          return sendJson(res, 200, { ok: true, application: publicOrg(item) }), true;
        }

        // ---- Admin: explicitly verify/unverify Partner & Collaboration Letter ----
        if (method === 'POST' && pathname === '/api/admin/collab/verify') {
          const body = await readJson(req);
          const list = await loadCollabList();
          const item = list.find(x => x.id === body.id);
          if (!item) return fail(404, 'Organisation not found.'), true;
          const verified = Boolean(body.is_verified);
          if (verified && item.status !== 'approved') {
            return fail(400, 'Approve the organisation application before verifying the Collaboration Letter.'), true;
          }
          const now = new Date().toISOString();
          item.is_verified = verified;
          item.collaboration_letter_status = verified ? 'verified' : 'pending_verification';
          if (verified) item.collaboration_letter_issued_at = item.collaboration_letter_issued_at || now;
          await saveList(KEYS.collab, list);
          return sendJson(res, 200, { ok: true, application: publicOrg(item) }), true;
        }

        // ---- Admin: Partner Requests to TNV review & Contact Access grants ----
        if (method === 'GET' && pathname === '/api/admin/collab-requests') {
          const requests = await loadList(KEYS.orgRequests);
          return sendJson(res, 200, { ok: true, requests }), true;
        }

        if (method === 'POST' && pathname === '/api/admin/collab-requests/decision') {
          const body = await readJson(req);
          if (!['Pending', 'Approved', 'Rejected', 'Needs Info'].includes(body.status)) {
            return fail(400, 'Invalid request status.'), true;
          }
          const adminNotes = str(body.admin_notes).slice(0, 1000);
          if (['Rejected', 'Needs Info'].includes(body.status) && !adminNotes) {
            return fail(400, 'Add an admin note explaining what is needed or why it was rejected.'), true;
          }
          const list = await loadList(KEYS.orgRequests);
          const item = list.find(r => r && r.id === body.id);
          if (!item) return fail(404, 'Partner request not found.'), true;
          const now = new Date().toISOString();
          item.status = body.status;
          item.admin_notes = adminNotes;
          item.reviewed_by = user.full_name || user.username || 'Admin';
          item.reviewed_at = now;
          item.updated_at = now;
          await saveList(KEYS.orgRequests, list);

          if (item.request_type === 'Volunteer Contact Access') {
            const collabs = await loadCollabList();
            const org = collabs.find(c => c.id === item.org_id);
            if (org) {
              org.contact_access_granted = body.status === 'Approved';
              await saveList(KEYS.collab, collabs);
            }
          }
          return sendJson(res, 200, { ok: true, request: item }), true;
        }

        // ---- Admin: Partner Tasks & Events moderation ----
        if (method === 'GET' && pathname === '/api/admin/collab-activities') {
          const activities = await loadList(KEYS.orgActivities);
          return sendJson(res, 200, { ok: true, activities }), true;
        }

        if (method === 'POST' && pathname === '/api/admin/collab-activities/decision') {
          const body = await readJson(req);
          if (!['Draft', 'Pending Review', 'Published', 'Completed', 'Cancelled'].includes(body.status)) {
            return fail(400, 'Invalid activity status.'), true;
          }
          const list = await loadList(KEYS.orgActivities);
          const item = list.find(a => a && a.id === body.id);
          if (!item) return fail(404, 'Partner activity not found.'), true;
          item.status = body.status;
          item.moderation_notes = str(body.moderation_notes).slice(0, 500);
          item.reviewed_by = user.full_name || user.username || 'Admin';
          item.updated_at = new Date().toISOString();
          await saveList(KEYS.orgActivities, list);
          return sendJson(res, 200, { ok: true, activity: item }), true;
        }

        // ---- What the signed-in admin may see ----
        if (method === 'GET' && pathname === '/api/admin/my-access') {
          if (isMaster) return sendJson(res, 200, { ok: true, master: true, districts: [], constituencies: [], modules: ADMIN_MODULES }), true;
          const access = await loadMap(KEYS.access);
          const scope = access[user.id];
          return sendJson(res, 200, {
            ok: true,
            master: false,
            districts: scope && Array.isArray(scope.districts) ? scope.districts : [],
            constituencies: scope && Array.isArray(scope.constituencies) ? scope.constituencies : [],
            // A district admin without a saved scope keeps the full menu, as before
            modules: scope && Array.isArray(scope.modules) && scope.modules.length ? scope.modules : ADMIN_MODULES
          }), true;
        }

        // ---- Admin access: Master Admin only ----
        if (pathname.startsWith('/api/admin/access')) {
          if (!isMaster) return fail(403, 'Only the Master Admin can manage admin access.'), true;
          const access = await loadMap(KEYS.access);

          if (method === 'GET') {
            return sendJson(res, 200, { ok: true, modules: ADMIN_MODULES, admins: Object.entries(access).map(([id, r]) => ({ profile_id: id, ...r })) }), true;
          }

          if (method === 'POST') {
            const body = await readJson(req);
            const districts = Array.isArray(body.districts) ? body.districts.map(str).filter(Boolean) : [];
            const modules = Array.isArray(body.modules) ? body.modules.filter(m => ADMIN_MODULES.includes(m)) : [];
            const constituencies = Array.isArray(body.constituencies) ? body.constituencies.map(str).filter(Boolean).slice(0, 234) : [];
            if (!body.profile_id) return fail(400, 'Choose a member.'), true;
            if (!modules.length) return fail(400, 'Give access to at least one section.'), true;
            if (body.profile_id === user.id) return fail(400, "You can't change your own access."), true;
            const member = await findMember(body.profile_id);
            if (!member) return fail(404, 'Member not found.'), true;
            if (member.role === 'master_admin') return fail(400, 'The Master Admin already has full access.'), true;
            if (member.status !== 'approved') return fail(400, 'Only approved members can be made admins.'), true;
            const existing = access[body.profile_id];
            const ok = await setRole(body.profile_id, 'dept_admin');
            if (!ok) return fail(500, 'Could not update this member’s role. Please try again.'), true;
            access[body.profile_id] = {
              full_name: member.full_name,
              email: member.email,
              district_name: member.district_name || null,
              previous_role: existing ? existing.previous_role : (member.role && member.role !== 'dept_admin' ? member.role : 'volunteer'),
              districts,
              constituencies,
              modules,
              granted_by: user.full_name || user.username || 'Master Admin',
              granted_at: existing ? existing.granted_at : new Date().toISOString(),
              updated_at: new Date().toISOString()
            };
            await saveMap(KEYS.access, access);
            return sendJson(res, 200, { ok: true, admin: { profile_id: body.profile_id, ...access[body.profile_id] } }), true;
          }

          if (method === 'DELETE') {
            const profileId = str(query.profile_id);
            const record = access[profileId];
            if (!record) return fail(404, 'This member has no admin access.'), true;
            await setRole(profileId, record.previous_role || 'volunteer');
            delete access[profileId];
            await saveMap(KEYS.access, access);
            return sendJson(res, 200, { ok: true }), true;
          }
        }

        // ---- Sent-message log ----
        if (pathname === '/api/admin/messages') {
          if (method === 'GET') {
            const list = await loadList(KEYS.messages);
            return sendJson(res, 200, { ok: true, messages: list.slice(0, 200) }), true;
          }
          if (method === 'POST') {
            const body = await readJson(req);
            const text = str(body.body);
            const recipients = Array.isArray(body.recipients) ? body.recipients.slice(0, 5000) : [];
            if (!text) return fail(400, 'Write the message.'), true;
            if (!recipients.length) return fail(400, 'Choose who should receive it.'), true;
            const record = {
              id: `msg_${crypto.randomUUID().slice(0, 12)}`,
              channel: ['whatsapp', 'email', 'sms'].includes(body.channel) ? body.channel : 'whatsapp',
              audience: str(body.audience) || 'Selected members',
              subject: str(body.subject),
              body: text,
              recipient_count: recipients.length,
              recipients: recipients.map(r => ({ id: r.id, name: str(r.name) })).slice(0, 500),
              sent_by: user.full_name || user.username || 'Admin',
              created_at: new Date().toISOString()
            };
            const list = await loadList(KEYS.messages);
            list.unshift(record);
            await saveList(KEYS.messages, list.slice(0, 500));
            return sendJson(res, 201, { ok: true, message: record }), true;
          }
        }

        // ---- ₹365 members: food distribution or tree planting ----
        if (method === 'POST' && pathname === '/api/admin/member-programme') {
          const body = await readJson(req);
          const programme = body.programme ? String(body.programme) : '';
          if (!body.profile_id) return fail(400, 'Choose a member.'), true;
          if (programme && !PROGRAMMES.includes(programme)) return fail(400, 'Unknown programme.'), true;
          const map = await loadMap(KEYS.extras);
          map[body.profile_id] = { ...(map[body.profile_id] || {}), programme: programme || null, updated_at: new Date().toISOString() };
          await saveMap(KEYS.extras, map);
          return sendJson(res, 200, { ok: true, profile_id: body.profile_id, programme: programme || null }), true;
        }

        return false;
      }

      // ---- Event attendance ----
      if (pathname === '/api/event-attendance' || pathname === '/api/event-attendance/mine') {
        const user = await getAuthUser(req);
        if (!user || user.role === 'ngo') return fail(401, 'Please sign in to mark attendance.', { require_login: true }), true;
        const list = await loadList(KEYS.attendance);

        if (method === 'GET' && pathname === '/api/event-attendance/mine') {
          return sendJson(res, 200, { ok: true, attendance: list.filter(a => a.user_id === user.id) }), true;
        }

        if (method === 'GET') {
          if (!isAdmin(user)) return fail(403, 'Admin sign-in required.'), true;
          const eventId = str(query.event_id);
          return sendJson(res, 200, { ok: true, attendance: eventId ? list.filter(a => a.event_id === eventId) : list }), true;
        }

        if (method === 'POST') {
          const body = await readJson(req);
          const status = body.status === 'absent' ? 'absent' : body.status === 'present' ? 'present' : null;
          if (!status) return fail(400, 'Choose present or absent.'), true;
          await events.sync();
          const evt = events.list().find(e => e.id === body.event_id);
          if (!evt) return fail(404, 'Event not found.'), true;
          if (!events.registrations().some(r => r.event_id === evt.id && registrationMatches(user, r))) {
            return fail(403, 'Only volunteers registered for this event can mark attendance.'), true;
          }
          const win = attendanceWindow(evt);
          if (!win.open) return fail(400, win.reason), true;
          const existing = list.find(a => a.event_id === evt.id && a.user_id === user.id);
          const record = {
            id: existing ? existing.id : `att_${crypto.randomUUID().slice(0, 12)}`,
            event_id: evt.id,
            user_id: user.id,
            volunteer_name: user.full_name || user.username,
            status,
            marked_at: new Date().toISOString()
          };
          const next = [record, ...list.filter(a => a !== existing)];
          await saveList(KEYS.attendance, next);
          return sendJson(res, 200, { ok: true, attendance: record }), true;
        }
      }
    } catch (err) {
      if (!res.headersSent) fail(err.status || 500, err.status ? err.message : 'Something went wrong. Please try again.');
      if (!err.status) console.error('[phase1]', err);
      return true;
    }

    return false;
  }

  async function deleteMemberExtras(profileId) {
    const map = await loadMap(KEYS.extras);
    if (map && map[profileId]) {
      delete map[profileId];
      await saveMap(KEYS.extras, map);
    }
  }

  return {
    handle,
    memberVerifyCode,
    isNgoToken,
    ngoUserFromToken,
    tryNgoLogin,
    validateRegistrationExtras,
    saveRegistrationExtras,
    recordApproval,
    paymentDecisions,
    recordPaymentDecision,
    decorateQueue,
    memberExtras,
    deleteMemberExtras,
    memberActivity,
    ADMIN_MODULES
  };
}

module.exports = { createPhase1, ADMIN_MODULES };
