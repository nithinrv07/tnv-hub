// Mail and birthday routes
//
//   GET  /api/my-birthday               Signed-in member: today's birthday card, if it's their birthday
//   GET  /api/admin/mail/status         Provider, daily limit, sent today, queued, failed
//   GET  /api/admin/mail/log            Email log (?status=&kind=)
//   POST /api/admin/mail/test           Send a test email { to }
//   POST /api/admin/mail/birthday       Send one member's birthday card now { profile_id }
//   POST /api/admin/mail/birthdays/run  Send today's birthday cards now
//   POST /api/admin/mail/flush          Send queued emails now
//   POST /api/admin/mail/broadcast      Email a message to members { subject, body, recipient_ids }
//   GET  /api/cron/daily                Daily job (Vercel Cron, 7:00 AM IST): birthday cards + queue

const crypto = require('crypto');
const templates = require('../mail/templates');
const { pickBirthdayCard, fillCard } = require('../mail/birthdayCards');

const TEMPLATES_KEY = 'sync_email_templates';
const HISTORY_KEY = 'sync_email_history';
const HISTORY_CAP = 500;
const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;
const ALLOWED_ATTACHMENT_MIME = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

// Date of birth is stored as YYYY-MM-DD (DD-MM-YYYY and DD/MM/YYYY accepted too)
function parseDob(dob) {
  if (!dob || typeof dob !== 'string') return null;
  let m = dob.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return { year: +m[1], month: +m[2], day: +m[3] };
  m = dob.trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (m) return { year: +m[3], month: +m[2], day: +m[1] };
  return null;
}

// Is today (in India) this date of birth's birthday? 29 Feb is celebrated on 28 Feb in other years.
function birthdayToday(dob, today = todayIST()) {
  const d = parseDob(dob);
  if (!d) return null;
  const [y, mo, da] = today.split('-').map(Number);
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const day = d.month === 2 && d.day === 29 && !leap ? 28 : d.day;
  return d.month === mo && day === da ? { year: y, turning: y - d.year } : null;
}

function createMailRoutes({ mailer, supabaseBridge, getAuthUser, sendJson, inMemoryProfiles, districts = [], isHosted }) {
  const districtName = p => p.district_name || (districts.find(d => d.id === Number(p.district_id)) || {}).name || 'Tamil Nadu';
  const isAdmin = u => Boolean(u) && (u.role === 'master_admin' || u.role === 'dept_admin');

  function readJson(req, maxBytes = 512 * 1024) {
    return new Promise((resolve, reject) => {
      let raw = '';
      let tooLarge = false;
      req.on('data', c => {
        if (tooLarge) return;
        raw += c;
        if (raw.length > maxBytes) {
          tooLarge = true;
          reject(Object.assign(new Error('Payload too large.'), { statusCode: 413 }));
          req.destroy();
        }
      });
      req.on('end', () => {
        if (tooLarge) return;
        try { resolve(raw ? JSON.parse(raw) : {}); } catch (_e) { resolve({}); }
      });
      req.on('error', err => {
        if (!tooLarge) resolve({});
      });
    });
  }

  async function loadSnapshotList(key) {
    try {
      const snap = await supabaseBridge.getSupabaseSnapshot(key);
      if (Array.isArray(snap)) return snap;
      if (snap && Array.isArray(snap.items)) return snap.items;
    } catch (_e) {}
    return [];
  }

  const saveSnapshotList = (key, list) => supabaseBridge.saveSupabaseSnapshot(key, list);

  function parseAttachments(rawList) {
    if (!Array.isArray(rawList) || rawList.length === 0) return { ok: true, attachments: [] };
    if (rawList.length > MAX_ATTACHMENTS) {
      return { ok: false, error: `You can attach at most ${MAX_ATTACHMENTS} files per email.` };
    }
    const attachments = [];
    let totalBytes = 0;
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const filename = String(item.filename || item.name || 'attachment').replace(/["\\\r\n/]/g, '_').trim();
      const contentType = String(item.contentType || item.mimeType || 'application/octet-stream').toLowerCase().trim();
      if (!filename) return { ok: false, error: 'Attachment filename is required.' };
      if (!ALLOWED_ATTACHMENT_MIME.has(contentType)) {
        return { ok: false, error: `File type "${contentType}" is not supported for "${filename}".` };
      }
      const rawContent = String(item.content || '').replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
      if (!rawContent) return { ok: false, error: `Attachment "${filename}" is empty.` };
      const byteLen = Buffer.byteLength(rawContent, 'base64');
      totalBytes += byteLen;
      if (totalBytes > MAX_ATTACHMENT_BYTES) {
        return { ok: false, error: 'Total attachment size must be 3 MB or less.' };
      }
      attachments.push({ filename, contentType, content: rawContent, size: byteLen });
    }
    return { ok: true, attachments };
  }

  // Everyone who can get email from TNV: members (not staff, not blocked) with an address
  async function listMembers() {
    let rows = [];
    if (supabaseBridge.isConfigured()) {
      try { rows = await supabaseBridge.getAdminQueue(null); } catch (_e) { rows = []; }
    }
    if (!Array.isArray(rows) || !rows.length) rows = inMemoryProfiles;
    return rows
      .filter(p => p && !p.blocked && p.role !== 'master_admin' && p.email)
      .map(p => ({ ...p, district_name: districtName(p) }));
  }

  async function fullProfile(user) {
    if (user.dob && user.district_name) return user;
    if (supabaseBridge.isConfigured()) {
      try {
        const p = await supabaseBridge.getProfileById(user.id);
        if (p) return { ...p, ...user, dob: user.dob || p.dob, district_name: districtName({ ...p, ...user }) };
      } catch (_e) {}
    }
    return { ...user, district_name: districtName(user) };
  }

  function birthdayMessage(member, year, turning) {
    const card = pickBirthdayCard(member.id, year);
    const t = templates.birthday({ member, card, turning });
    return {
      to: member.email,
      toName: member.full_name,
      ...t,
      kind: 'birthday',
      meta: { profile_id: member.id, card: card.id, year },
      // One birthday card per member per year, however often the job runs
      idempotencyKey: `birthday-${member.id}-${year}`
    };
  }

  async function runBirthdays() {
    const today = todayIST();
    const members = await listMembers();
    const due = members
      .map(m => ({ m, b: birthdayToday(m.dob, today) }))
      .filter(x => x.b);
    const records = await mailer.sendMany(due.map(({ m, b }) => birthdayMessage(m, b.year, b.turning)));
    return {
      date: today,
      birthdays: due.length,
      sent: records.filter(r => r.status === 'sent' || r.status === 'logged').length,
      queued: records.filter(r => r.status === 'queued').length,
      failed: records.filter(r => r.status === 'failed').length,
      already_sent: due.length - records.length
    };
  }

  async function runDaily() {
    const birthdays = await runBirthdays();
    const queue = await mailer.flushQueue();
    return { birthdays, queue };
  }

  function cronAllowed(req) {
    const secret = process.env.CRON_SECRET;
    const header = String(req.headers.authorization || '');
    if (secret) return header === `Bearer ${secret}`;
    // Without a secret the job can only be started locally
    return !isHosted;
  }

  async function handle(req, res, pathname, query) {
    const method = req.method;
    const fail = (status, error, extra = {}) => (sendJson(res, status, { ok: false, error, ...extra }), true);

    try {
      // ---- Daily job (Vercel Cron calls this with Authorization: Bearer CRON_SECRET) ----
      if (pathname === '/api/cron/daily' && (method === 'GET' || method === 'POST')) {
        if (!cronAllowed(req)) return fail(401, 'Not allowed.');
        return (sendJson(res, 200, { ok: true, ...(await runDaily()) }), true);
      }

      // ---- The signed-in member's birthday card ----
      if (method === 'GET' && pathname === '/api/my-birthday') {
        const user = await getAuthUser(req);
        if (!user || user.role === 'ngo') return fail(401, 'Please sign in.');
        const member = await fullProfile(user);
        const b = birthdayToday(member.dob);
        if (!b) return (sendJson(res, 200, { ok: true, is_birthday: false }), true);
        const card = fillCard(pickBirthdayCard(member.id, b.year), member);
        const log = await mailer.listLog({ kind: 'birthday', limit: 1500 });
        const mailed = log.find(e => e.idempotency_key === `birthday-${member.id}-${b.year}` && ['sent', 'logged', 'queued'].includes(e.status));
        return (sendJson(res, 200, {
          ok: true,
          is_birthday: true,
          year: b.year,
          turning: b.turning,
          card: { id: card.id, emoji: card.emoji, title: card.title, subtitle: card.subtitle, message: card.message },
          district_name: member.district_name,
          emailed: Boolean(mailed && mailed.status === 'sent')
        }), true);
      }

      if (!pathname.startsWith('/api/admin/mail/')) return false;

      const user = await getAuthUser(req);
      if (!isAdmin(user)) return fail(403, 'Admin sign-in required.');

      if (method === 'GET' && pathname === '/api/admin/mail/status') {
        return (sendJson(res, 200, { ok: true, ...(await mailer.status()) }), true);
      }

      if (method === 'GET' && pathname === '/api/admin/mail/log') {
        const entries = await mailer.listLog({ status: query.status || undefined, kind: query.kind || undefined, limit: 300 });
        return (sendJson(res, 200, { ok: true, entries }), true);
      }

      // ---- Operations > Email Management (Communications) ----
      if (pathname === '/api/admin/mail/communications/donors' && method === 'GET') {
        const rows = await loadSnapshotList('donations');
        const seen = new Set();
        const donors = [];
        for (const d of rows) {
          const email = String(d?.donor_email || d?.email || '').trim().toLowerCase();
          if (!EMAIL_RE.test(email) || seen.has(email)) continue;
          seen.add(email);
          donors.push({
            id: d.id || email,
            name: d.donor_name || d.name || 'Donor',
            email,
            phone: d.donor_phone || d.phone || '',
            district: d.district_name || d.district || ''
          });
        }
        return (sendJson(res, 200, { ok: true, donors }), true);
      }

      if (pathname === '/api/admin/mail/communications/templates') {
        if (method === 'GET') {
          const list = await loadSnapshotList(TEMPLATES_KEY);
          return (sendJson(res, 200, { ok: true, templates: list }), true);
        }
        if (method === 'POST') {
          const body = await readJson(req);
          const name = String(body.name || '').trim();
          const subject = String(body.subject || '').trim();
          const msgBody = String(body.body || '').trim();
          if (!name || !subject || !msgBody) return fail(400, 'Template name, subject, and body are required.');
          const now = new Date().toISOString();
          const item = {
            id: `tpl_${crypto.randomUUID().slice(0, 12)}`,
            name,
            template_type: String(body.template_type || 'announcement'),
            subject,
            body: msgBody,
            cta_text: body.cta_text ? String(body.cta_text).trim() : null,
            cta_url: body.cta_url ? String(body.cta_url).trim() : null,
            created_at: now,
            updated_at: now
          };
          const list = await loadSnapshotList(TEMPLATES_KEY);
          const updated = [item, ...list];
          await saveSnapshotList(TEMPLATES_KEY, updated);
          return (sendJson(res, 201, { ok: true, template: item }), true);
        }
      }

      if (pathname.startsWith('/api/admin/mail/communications/templates/')) {
        const tplId = decodeURIComponent(pathname.slice('/api/admin/mail/communications/templates/'.length));
        const list = await loadSnapshotList(TEMPLATES_KEY);
        const idx = list.findIndex(t => String(t.id) === tplId);
        if (idx === -1) return fail(404, 'Template not found.');
        if (method === 'PUT') {
          const body = await readJson(req);
          const name = String(body.name || '').trim();
          const subject = String(body.subject || '').trim();
          const msgBody = String(body.body || '').trim();
          if (!name || !subject || !msgBody) return fail(400, 'Template name, subject, and body are required.');
          const updatedItem = {
            ...list[idx],
            name,
            template_type: String(body.template_type || list[idx].template_type || 'announcement'),
            subject,
            body: msgBody,
            cta_text: body.cta_text ? String(body.cta_text).trim() : null,
            cta_url: body.cta_url ? String(body.cta_url).trim() : null,
            updated_at: new Date().toISOString()
          };
          const next = [...list];
          next[idx] = updatedItem;
          await saveSnapshotList(TEMPLATES_KEY, next);
          return (sendJson(res, 200, { ok: true, template: updatedItem }), true);
        }
        if (method === 'DELETE') {
          const next = list.filter(t => String(t.id) !== tplId);
          await saveSnapshotList(TEMPLATES_KEY, next);
          return (sendJson(res, 200, { ok: true }), true);
        }
      }

      if (pathname === '/api/admin/mail/communications/history' && method === 'GET') {
        const list = await loadSnapshotList(HISTORY_KEY);
        return (sendJson(res, 200, { ok: true, history: list }), true);
      }

      if (pathname.startsWith('/api/admin/mail/communications/history/') && method === 'DELETE') {
        const histId = decodeURIComponent(pathname.slice('/api/admin/mail/communications/history/'.length));
        const list = await loadSnapshotList(HISTORY_KEY);
        const next = list.filter(h => String(h.id) !== histId);
        if (next.length === list.length) return fail(404, 'History entry not found.');
        await saveSnapshotList(HISTORY_KEY, next);
        return (sendJson(res, 200, { ok: true }), true);
      }

      if (method !== 'POST') return false;
      const isCommsSend = pathname === '/api/admin/mail/communications/dispatch' || pathname === '/api/admin/mail/communications/test';
      const body = await readJson(req, isCommsSend ? 5 * 1024 * 1024 : 512 * 1024);

      if (pathname === '/api/admin/mail/communications/test') {
        const to = String(body.to || user.email || '').trim().toLowerCase();
        if (!EMAIL_RE.test(to)) return fail(400, 'Enter a valid email address for the test email.');
        const subject = String(body.subject || '').trim() || 'Test Email from Tamil Nadu Volunteers';
        const msgBody = String(body.message || body.body || '').trim() || 'Hello {{name}},\n\nThis is a test email from Tamil Nadu Volunteers Operations.';
        const parsedAtt = parseAttachments(body.attachments);
        if (!parsedAtt.ok) return fail(400, parsedAtt.error);
        const rendered = templates.communicationsEmail({
          recipient: { email: to, name: user.full_name || 'Admin', district: user.district_name || 'Chennai' },
          subject,
          body: msgBody,
          templatePreset: body.templatePreset || 'announcement',
          ctaText: body.ctaText,
          ctaUrl: body.ctaUrl
        });
        const rec = await mailer.send({
          to,
          toName: user.full_name,
          ...rendered,
          attachments: parsedAtt.attachments,
          kind: 'test'
        }, { queueOverLimit: false });
        return (sendJson(res, rec.status === 'failed' ? 502 : 200, {
          ok: rec.status !== 'failed',
          entry: rec,
          error: rec.error || undefined
        }), true);
      }

      if (pathname === '/api/admin/mail/communications/dispatch') {
        const rawRecipients = Array.isArray(body.recipients) ? body.recipients : [];
        const subject = String(body.subject || '').trim();
        const msgBody = String(body.message || body.body || '').trim();
        if (!rawRecipients.length) return fail(400, 'At least one recipient is required.');
        if (!subject) return fail(400, 'Email subject is required.');
        if (!msgBody) return fail(400, 'Email message body is required.');

        const parsedAtt = parseAttachments(body.attachments);
        if (!parsedAtt.ok) return fail(400, parsedAtt.error);

        const seen = new Set();
        const validRecipients = [];
        for (const r of rawRecipients) {
          const email = String(r?.email || '').trim().toLowerCase();
          if (EMAIL_RE.test(email) && !seen.has(email)) {
            seen.add(email);
            validRecipients.push({
              email,
              name: r.name ? String(r.name).trim() : undefined,
              district: r.district ? String(r.district).trim() : undefined,
              constituency: r.constituency ? String(r.constituency).trim() : undefined
            });
          }
        }
        if (!validRecipients.length) return fail(400, 'No valid recipient email addresses found.');

        const templatePreset = String(body.templatePreset || 'announcement');
        const ctaText = body.ctaText ? String(body.ctaText).trim() : undefined;
        const ctaUrl = body.ctaUrl ? String(body.ctaUrl).trim() : undefined;

        const messages = validRecipients.map(recipient => {
          const rendered = templates.communicationsEmail({
            recipient,
            subject,
            body: msgBody,
            templatePreset,
            ctaText,
            ctaUrl
          });
          return {
            to: recipient.email,
            toName: recipient.name,
            ...rendered,
            attachments: parsedAtt.attachments,
            kind: 'message',
            meta: { source: 'email_management' }
          };
        });

        const records = await mailer.sendMany(messages);
        const sentCount = records.filter(r => r.status === 'sent' || r.status === 'logged').length;
        const queuedCount = records.filter(r => r.status === 'queued').length;
        const failedCount = records.filter(r => r.status === 'failed').length;

        const historyEntry = {
          id: `hist_${crypto.randomUUID().slice(0, 12)}`,
          created_at: new Date().toISOString(),
          sender_name: user.full_name || 'Admin',
          sender_email: user.email || '',
          subject,
          message_body: msgBody,
          template_preset: templatePreset,
          cta_text: ctaText || null,
          cta_url: ctaUrl || null,
          total_recipients: validRecipients.length,
          sent_count: sentCount,
          queued_count: queuedCount,
          failed_count: failedCount,
          attachments: parsedAtt.attachments.map(a => ({ filename: a.filename, contentType: a.contentType, size: a.size })),
          recipient_sample: validRecipients.slice(0, 5).map(r => r.email)
        };
        const history = await loadSnapshotList(HISTORY_KEY);
        await saveSnapshotList(HISTORY_KEY, [historyEntry, ...history].slice(0, HISTORY_CAP));

        return (sendJson(res, 200, {
          ok: true,
          total: validRecipients.length,
          sent: sentCount,
          queued: queuedCount,
          failed: failedCount,
          history: historyEntry
        }), true);
      }

      if (pathname === '/api/admin/mail/test') {
        const to = String(body.to || user.email || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return fail(400, 'Enter an email address to send the test to.');
        const t = templates.broadcast({
          full_name: user.full_name,
          subject: 'Test email from the TNV portal',
          body: 'Hello {name},\n\nThis is a test email from the Tamil Nadu Volunteers portal. If you can read this, email is working.'
        });
        const rec = await mailer.send({ to, toName: user.full_name, ...t, kind: 'test' }, { queueOverLimit: false });
        return (sendJson(res, rec.status === 'failed' ? 502 : 200, { ok: rec.status !== 'failed', entry: rec, error: rec.error || undefined }), true);
      }

      if (pathname === '/api/admin/mail/birthday') {
        const members = await listMembers();
        const m = members.find(x => x.id === body.profile_id);
        if (!m) return fail(404, 'Member not found, or they have no email address.');
        const d = parseDob(m.dob);
        const year = Number(todayIST().slice(0, 4));
        const rec = await mailer.send(birthdayMessage(m, year, d ? year - d.year : null));
        if (rec.status === 'skipped' && rec.error === 'Already sent.') return fail(409, `${m.full_name}'s birthday card for ${year} was already sent.`);
        return (sendJson(res, 200, { ok: rec.status !== 'failed', entry: rec, error: rec.error || undefined }), true);
      }

      if (pathname === '/api/admin/mail/birthdays/run') {
        return (sendJson(res, 200, { ok: true, ...(await runBirthdays()) }), true);
      }

      if (pathname === '/api/admin/mail/flush') {
        return (sendJson(res, 200, { ok: true, ...(await mailer.flushQueue()) }), true);
      }

      if (pathname === '/api/admin/mail/broadcast') {
        const subject = String(body.subject || '').trim();
        const text = String(body.body || '').trim();
        const ids = Array.isArray(body.recipient_ids) ? body.recipient_ids : [];
        if (!subject) return fail(400, 'Add a subject.');
        if (!text) return fail(400, 'Write the message.');
        if (!ids.length) return fail(400, 'Choose who should receive it.');
        const members = (await listMembers()).filter(m => ids.includes(m.id));
        const records = await mailer.sendMany(members.map(m => ({
          to: m.email,
          toName: m.full_name,
          ...templates.broadcast({ full_name: m.full_name, subject, body: text }),
          kind: 'message',
          meta: { profile_id: m.id }
        })));
        const count = s => records.filter(r => r.status === s).length;
        return (sendJson(res, 200, {
          ok: true,
          sent: count('sent') + count('logged'),
          queued: count('queued'),
          failed: count('failed'),
          no_email: ids.length - members.length + count('skipped')
        }), true);
      }

      return false;
    } catch (err) {
      if (err && err.statusCode === 413) {
        if (!res.headersSent) sendJson(res, 413, { ok: false, error: 'Attachments are too large. Keep total size under 3 MB.' });
        return true;
      }
      console.error('[mail routes]', err);
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'Something went wrong. Please try again.' });
      return true;
    }
  }

  return { handle, runDaily, birthdayToday };
}

module.exports = { createMailRoutes, birthdayToday, parseDob };
