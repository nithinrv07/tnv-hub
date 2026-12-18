// Projects (Admin > Project Management).
//
// TEMPORARY STORAGE: projects are kept as one JSON snapshot ('sync_projects'), the
// same way tasks and events are stored today. The planned schema (see "TNV Hub
// Projects Section Plan") moves this to proper tables: projects, project_members,
// tools, project_tools and department_fields. The API below is the one the
// screens use, so the storage can change without touching the client.
//
//   GET    /api/project-config?department=   departments, statuses, tool presets, extra fields
//   GET    /api/projects                     list (admins: all; others: projects they are on)
//   POST   /api/projects                     create (admins)
//   GET    /api/projects/:id                 one project (admins, lead, members)
//   PATCH  /api/projects/:id                 edit (admins, the project lead)
//   DELETE /api/projects/:id                 archive (admins)

const crypto = require('crypto');

const SNAPSHOT_KEY = 'sync_projects';
const STATUSES = ['planning', 'active', 'on_hold', 'completed', 'cancelled'];
const STATUS_LABELS = { planning: 'Planning', active: 'Active', on_hold: 'On Hold', completed: 'Completed', cancelled: 'Cancelled' };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Tool presets. `for` lists keywords of the departments that see the tool as a
// suggestion; an empty list means every department.
const TOOLS = [
  { name: 'Google Sheets', category: 'docs', for: [] },
  { name: 'Google Docs', category: 'docs', for: [] },
  { name: 'WhatsApp Groups', category: 'comms', for: [] },
  { name: 'Vercel', category: 'hosting', for: ['technology'] },
  { name: 'Cloudflare', category: 'hosting', for: ['technology'] },
  { name: 'Supabase', category: 'database', for: ['technology'] },
  { name: 'GitHub', category: 'code', for: ['technology'] },
  { name: 'Figma', category: 'design', for: ['technology', 'communication'] },
  { name: 'Canva', category: 'design', for: ['communication', 'partnerships', 'awareness'] },
  { name: 'CapCut', category: 'media', for: ['communication'] },
  { name: 'Adobe Premiere', category: 'media', for: ['communication'] },
  { name: 'Instagram', category: 'media', for: ['communication', 'awareness'] },
  { name: 'YouTube', category: 'media', for: ['communication', 'awareness'] },
  { name: 'Google Forms', category: 'field', for: ['field', 'online', 'administration', 'health', 'education', 'community', 'emergency', 'environment', 'awareness'] },
  { name: 'Google Maps', category: 'field', for: ['field', 'emergency', 'environment', 'community'] },
  { name: 'Tally', category: 'finance', for: ['finance'] },
  { name: 'Razorpay', category: 'finance', for: ['finance'] },
  { name: 'Gmail', category: 'comms', for: ['partnerships', 'administration'] },
  { name: 'Google Meet', category: 'comms', for: ['online', 'administration', 'partnerships'] }
];

// Optional extra fields per department (matched by keyword). Values are saved in project.extra.
const FIELD_SETS = {
  technology: [
    { key: 'repo_url', label: 'Code repository', type: 'url' },
    { key: 'live_url', label: 'Live site', type: 'url' },
    { key: 'environment', label: 'Environment', type: 'select', options: ['Development', 'Staging', 'Production'] }
  ],
  communication: [
    { key: 'platform', label: 'Platform', type: 'text' },
    { key: 'publish_date', label: 'Publish date', type: 'date' },
    { key: 'deliverable', label: 'Deliverable', type: 'select', options: ['Poster', 'Reel', 'Video', 'Press release', 'Website content', 'Other'] }
  ],
  finance: [
    { key: 'budget', label: 'Budget (₹)', type: 'number' },
    { key: 'funding_source', label: 'Funding source', type: 'text' }
  ],
  partnerships: [
    { key: 'partner', label: 'Partner organisation', type: 'text' },
    { key: 'mou_signed', label: 'MoU signed', type: 'select', options: ['Yes', 'No', 'In progress'] },
    { key: 'csr_value', label: 'CSR value (₹)', type: 'number' }
  ],
  administration: [
    { key: 'onboard_target', label: 'Volunteers to onboard', type: 'number' },
    { key: 'training_dates', label: 'Training dates', type: 'text' }
  ],
  // Field and programme departments (Field Operations and the Operations Wing)
  field: [
    { key: 'districts', label: 'Districts covered', type: 'text' },
    { key: 'venue', label: 'Venue', type: 'text' },
    { key: 'volunteers_needed', label: 'Volunteers needed', type: 'number' },
    { key: 'beneficiaries_target', label: 'Beneficiaries target', type: 'number' }
  ]
};

const FIELD_SET_FOR = [
  ['technology', 'technology'],
  ['communication', 'communication'],
  ['finance', 'finance'],
  ['partnerships', 'partnerships'],
  ['administration', 'administration'],
  ['field', 'field'], ['online', 'field'], ['awareness', 'field'], ['health', 'field'],
  ['education', 'field'], ['community', 'field'], ['emergency', 'field'], ['environment', 'field']
];

const deptKey = department => String(department || '').toLowerCase();

function toolsFor(department) {
  const d = deptKey(department);
  return TOOLS.filter(t => !t.for.length || t.for.some(k => d.includes(k))).map(t => ({ name: t.name, category: t.category }));
}

function fieldsFor(department) {
  const d = deptKey(department);
  const hit = FIELD_SET_FOR.find(([k]) => d.includes(k));
  return hit ? FIELD_SETS[hit[1]] : [];
}

function readBody(req, limit = 512 * 1024) {
  return new Promise(resolve => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > limit) req.destroy();
    });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch (_e) { resolve(null); }
    });
    req.on('error', () => resolve(null));
  });
}

function createProjectsRoutes({ supabaseBridge, getAuthUser, sendJson, departmentsByWing = {} }) {

  const departments = Object.entries(departmentsByWing).flatMap(([wing, list]) =>
    (list || []).map(d => ({ name: typeof d === 'string' ? d : d.name, wing })));
  const wingOf = name => (departments.find(d => d.name === name) || {}).wing || '';

  const isAdmin = user => user && (user.role === 'master_admin' || user.role === 'admin');
  const isMember = (p, user) => (p.members || []).some(m => m.id === user.id);
  const isLead = (p, user) => p.lead && p.lead.id === user.id;
  const canSee = (p, user) => isAdmin(user) || isLead(p, user) || isMember(p, user);
  const canEdit = (p, user) => isAdmin(user) || isLead(p, user);

  const person = v => (v && v.id ? { id: String(v.id), name: String(v.name || v.full_name || 'Member').slice(0, 120), tnv_id: v.tnv_id ? String(v.tnv_id).slice(0, 40) : undefined } : null);

  // Checks and cleans an incoming project. `current` is the saved project when editing.
  function clean(body, current) {
    const errors = {};
    const pick = (k, fallback) => (body[k] !== undefined ? body[k] : fallback);

    const name = String(pick('name', current && current.name) || '').trim();
    if (name.length < 3 || name.length > 120) errors.name = 'Enter a project name of 3 to 120 characters.';

    const department = String(pick('department', current && current.department) || '').trim();
    if (!departments.some(d => d.name === department)) errors.department = 'Choose a department.';

    const status = String(pick('status', (current && current.status) || 'planning'));
    if (!STATUSES.includes(status)) errors.status = 'Choose a status.';

    const start = String(pick('start_date', (current && current.start_date) || '') || '');
    const end = String(pick('end_date', (current && current.end_date) || '') || '');
    if (start && !DATE_RE.test(start)) errors.start_date = 'Enter a valid start date.';
    if (end && !DATE_RE.test(end)) errors.end_date = 'Enter a valid end date.';
    if (start && end && end < start) errors.end_date = 'The end date cannot be before the start date.';
    if (status !== 'planning' && !start) errors.start_date = 'Add a start date once the project is past Planning.';

    const lead = person(pick('lead', current && current.lead));
    if (!lead) errors.lead = 'Choose a project lead.';

    const description = String(pick('description', (current && current.description) || '') || '').trim().slice(0, 4000);

    // Team: unique people; the lead is always on the team
    const seen = new Set();
    const members = (Array.isArray(pick('members', current && current.members)) ? pick('members', current && current.members) : [])
      .map(person).filter(Boolean)
      .filter(m => (seen.has(m.id) ? false : seen.add(m.id)))
      .slice(0, 200)
      .map(m => ({ ...m, role: lead && m.id === lead.id ? 'lead' : 'member' }));
    if (lead && !seen.has(lead.id)) members.unshift({ ...lead, role: 'lead' });

    const toolSeen = new Set();
    const tools = (Array.isArray(pick('tools', current && current.tools)) ? pick('tools', current && current.tools) : [])
      .map(t => String(t || '').trim().slice(0, 40)).filter(Boolean)
      .filter(t => (toolSeen.has(t.toLowerCase()) ? false : toolSeen.add(t.toLowerCase())))
      .slice(0, 25);

    // Extra fields: only the ones this department has
    const allowed = fieldsFor(department);
    const rawExtra = pick('extra', (current && current.extra) || {}) || {};
    const extra = {};
    for (const f of allowed) {
      const v = rawExtra[f.key];
      if (v === undefined || v === null || v === '') continue;
      const s = String(v).trim().slice(0, 500);
      if (f.type === 'number' && s && isNaN(Number(s))) { errors[`extra.${f.key}`] = `${f.label} must be a number.`; continue; }
      if (f.type === 'url' && s && !/^https?:\/\/\S+$/i.test(s)) { errors[`extra.${f.key}`] = `${f.label} must be a link starting with https://`; continue; }
      if (f.type === 'date' && s && !DATE_RE.test(s)) { errors[`extra.${f.key}`] = `${f.label} must be a date.`; continue; }
      if (f.type === 'select' && f.options && !f.options.includes(s)) continue;
      extra[f.key] = s;
    }

    const statusNote = String(body.status_note || '').trim().slice(0, 300);

    return {
      errors,
      value: { name, department, wing: wingOf(department), status, start_date: start || null, end_date: end || null, lead, description, members, tools, extra },
      statusNote
    };
  }

  const summary = p => ({ ...p, member_count: (p.members || []).length });

  async function handle(req, res, pathname, query = {}) {
    if (pathname !== '/api/project-config' && pathname !== '/api/projects' && !pathname.startsWith('/api/projects/')) return false;

    const user = await getAuthUser(req);
    if (!user) {
      sendJson(res, 401, { ok: false, error: 'Please sign in to see projects.' });
      return true;
    }

    // --- Config: departments, statuses, presets for a department ---
    if (req.method === 'GET' && pathname === '/api/project-config') {
      const department = String(query.department || '');
      sendJson(res, 200, {
        ok: true,
        departments,
        statuses: STATUSES.map(id => ({ id, label: STATUS_LABELS[id] })),
        tools: department ? toolsFor(department) : TOOLS.map(t => ({ name: t.name, category: t.category })),
        fields: department ? fieldsFor(department) : []
      });
      return true;
    }

    const versions = new Map();
    const snap = await supabaseBridge.getSupabaseSnapshot(SNAPSHOT_KEY, {
      strict: true, bypassCache: req.method !== 'GET', versions
    });
    const projects = Array.isArray(snap) ? snap : snap?.items ?? [];
    async function save() {
      const saved = await supabaseBridge.saveSupabaseSnapshot(SNAPSHOT_KEY, { items: projects }, versions);
      if (!saved) sendJson(res, 503, { ok: false, error: 'Could not save the project. Reload and retry.' });
      return saved;
    }

    // --- List ---
    if (req.method === 'GET' && pathname === '/api/projects') {
      const q = String(query.q || '').trim().toLowerCase();
      const list = projects
        .filter(p => (query.archived === '1' ? p.archived_at : !p.archived_at))
        .filter(p => canSee(p, user))
        .filter(p => !query.department || p.department === query.department)
        .filter(p => !query.status || p.status === query.status)
        .filter(p => !query.lead || (p.lead && p.lead.id === query.lead))
        .filter(p => !q || [p.name, p.description, p.lead && p.lead.name, ...(p.tools || [])].some(v => String(v || '').toLowerCase().includes(q)))
        .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
        .map(summary);
      sendJson(res, 200, { ok: true, projects: list, can_create: isAdmin(user) });
      return true;
    }

    // --- Create ---
    if (req.method === 'POST' && pathname === '/api/projects') {
      if (!isAdmin(user)) {
        sendJson(res, 403, { ok: false, error: 'Only admins can create projects.' });
        return true;
      }
      const body = await readBody(req);
      if (!body) {
        sendJson(res, 400, { ok: false, error: 'The request could not be read. Please try again.' });
        return true;
      }
      const { errors, value } = clean(body, null);
      if (Object.keys(errors).length) {
        sendJson(res, 400, { ok: false, error: Object.values(errors)[0], errors });
        return true;
      }
      const now = new Date().toISOString();
      const project = {
        id: `prj_${crypto.randomUUID().slice(0, 12)}`,
        ...value,
        created_by: { id: user.id, name: user.full_name || user.username || 'Admin' },
        created_at: now,
        updated_at: now,
        archived_at: null,
        history: [{ at: now, by: user.full_name || user.username || 'Admin', status: value.status, note: 'Project created' }]
      };
      projects.unshift(project);
      if (!await save()) return true;
      sendJson(res, 201, { ok: true, project: summary(project) });
      return true;
    }

    // --- One project ---
    const id = decodeURIComponent(pathname.replace('/api/projects/', '').split('/')[0] || '');
    const project = projects.find(p => p.id === id);
    if (!project || !canSee(project, user)) {
      sendJson(res, 404, { ok: false, error: 'This project was not found, or you do not have access to it.' });
      return true;
    }

    if (req.method === 'GET') {
      sendJson(res, 200, { ok: true, project: summary(project), can_edit: canEdit(project, user), can_archive: isAdmin(user) });
      return true;
    }

    if (req.method === 'PATCH') {
      if (!canEdit(project, user)) {
        sendJson(res, 403, { ok: false, error: 'Only admins and the project lead can change this project.' });
        return true;
      }
      const body = await readBody(req);
      if (!body) {
        sendJson(res, 400, { ok: false, error: 'The request could not be read. Please try again.' });
        return true;
      }
      // The lead cannot hand the project to someone else; admins can
      if (!isAdmin(user) && body.lead && body.lead.id !== project.lead.id) {
        sendJson(res, 403, { ok: false, error: 'Only admins can change the project lead.' });
        return true;
      }
      const { errors, value, statusNote } = clean(body, project);
      if (Object.keys(errors).length) {
        sendJson(res, 400, { ok: false, error: Object.values(errors)[0], errors });
        return true;
      }
      const now = new Date().toISOString();
      if (value.status !== project.status) {
        project.history = [...(project.history || []), {
          at: now, by: user.full_name || user.username || 'Admin', from: project.status, status: value.status, note: statusNote || ''
        }].slice(-50);
      }
      Object.assign(project, value, { updated_at: now });
      if (!await save()) return true;
      sendJson(res, 200, { ok: true, project: summary(project), can_edit: true, can_archive: isAdmin(user) });
      return true;
    }

    if (req.method === 'DELETE') {
      if (!isAdmin(user)) {
        sendJson(res, 403, { ok: false, error: 'Only admins can archive projects.' });
        return true;
      }
      project.archived_at = new Date().toISOString();
      project.updated_at = project.archived_at;
      if (!await save()) return true;
      sendJson(res, 200, { ok: true, archived: true });
      return true;
    }

    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return true;
  }

  return { handle };
}

module.exports = { createProjectsRoutes, STATUSES, toolsFor, fieldsFor };
