// Unified Support & Helpdesk Ticketing Routes
// Supports:
// - Phase 4 SupportInquiryBox unified endpoints (/api/support/tickets, :id, :id/attachment, admin/tickets/:id/reply)
//   generating sequential TNV-SUP-YYYY-XXXX IDs across all roles (Volunteer, Supporting Member, NGO, Coordinator, Admin)
// - Legacy Feedback visitor queries (TNV-QRY-YYYY-XXXX) & lookup
// - Legacy Member complaints (TNV-TKT-YYYY-XXXX)
// - Strict owner-or-admin RBAC, IDOR reference ownership checks, sanitized replies, private attachment vault, and rate limiting.

const crypto = require('crypto');
const mailTemplates = require('../mail/templates');
const {
  INQUIRY_TYPES,
  TICKET_STATUSES,
  normalizeTicketStatus,
  validateSupportTicketInput,
  validateAdminReplyInput
} = require('../lib/supportValidation');
const { sanitizeSingleLine, sanitizeMultiLine } = require('../lib/collabValidation');

const SNAPSHOT_KEY = 'sync_support_tickets';
const ATTACHMENTS_KEY = 'sync_support_attachments';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[6-9]\d{9}$/;

function createSupportRoutes({
  supabaseBridge,
  getAuthUser,
  sendJson,
  mailer,
  isHosted = false,
  getOwnedRefsExtra = null,
  rateLimitMax = 5,
  rateLimitWindowMs = 60 * 1000
}) {
  let inMemoryTickets = [];
  let inMemoryAttachments = {};
  let loaded = false;
  let qryCounter = 1;
  let tktCounter = 1;
  let supCounter = 1;
  const rateBuckets = new Map();

  async function ensureLoaded() {
    try {
      const [snap, attSnap] = await Promise.all([
        supabaseBridge.getSupabaseSnapshot(SNAPSHOT_KEY),
        supabaseBridge.getSupabaseSnapshot(ATTACHMENTS_KEY)
      ]);
      if (Array.isArray(snap)) {
        inMemoryTickets = snap;
      } else if (snap && Array.isArray(snap.items)) {
        inMemoryTickets = snap.items;
      }
      if (attSnap && typeof attSnap === 'object' && !Array.isArray(attSnap) && attSnap.records) {
        inMemoryAttachments = attSnap.records;
      }
    } catch (_e) {
      if (!loaded) {
        inMemoryTickets = [];
        inMemoryAttachments = {};
      }
    }
    loaded = true;

    const currentYear = new Date().getFullYear();
    inMemoryTickets.forEach(t => {
      if (typeof t.ticket_number === 'string') {
        const parts = t.ticket_number.split('-');
        if (parts.length === 4 && parts[2] === String(currentYear)) {
          const num = parseInt(parts[3], 10);
          if (!isNaN(num)) {
            if (parts[1] === 'QRY' && num >= qryCounter) qryCounter = num + 1;
            if (parts[1] === 'TKT' && num >= tktCounter) tktCounter = num + 1;
            if (parts[1] === 'SUP' && num >= supCounter) supCounter = num + 1;
          }
        }
      }
    });
  }

  async function persistTickets() {
    try {
      await supabaseBridge.saveSupabaseSnapshot(SNAPSHOT_KEY, { items: inMemoryTickets });
    } catch (err) {
      console.error('[SUPPORT] Failed to save snapshot:', err);
    }
  }

  async function persistAttachments() {
    try {
      await supabaseBridge.saveSupabaseSnapshot(ATTACHMENTS_KEY, { records: inMemoryAttachments });
    } catch (err) {
      console.error('[SUPPORT] Failed to save attachment vault:', err);
    }
  }

  function generateTicketNumber(type) {
    const year = new Date().getFullYear();
    if (type === 'visitor_query') {
      return `TNV-QRY-${year}-${String(qryCounter++).padStart(4, '0')}`;
    }
    if (type === 'support_inquiry') {
      return `TNV-SUP-${year}-${String(supCounter++).padStart(4, '0')}`;
    }
    return `TNV-TKT-${year}-${String(tktCounter++).padStart(4, '0')}`;
  }

  function readBody(req, limitBytes = 8 * 1024 * 1024) {
    if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
    return new Promise((resolve, reject) => {
      let size = 0;
      let data = '';
      req.on('data', chunk => {
        size += chunk.length;
        if (size > limitBytes) {
          reject(Object.assign(new Error('Request payload exceeds maximum allowed size.'), { status: 413 }));
          req.destroy();
          return;
        }
        data += chunk;
      });
      req.on('end', () => {
        try {
          resolve(JSON.parse(data || '{}'));
        } catch (_e) {
          resolve({});
        }
      });
      req.on('error', reject);
    });
  }

  function respond(res, statusCode, payload) {
    if (sendJson) {
      return sendJson(res, statusCode, payload);
    }
    res.writeHead(statusCode, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  }

  const isAdmin = user => Boolean(user && (user.role === 'master_admin' || user.role === 'dept_admin' || user.is_admin));

  function roleLabelOf(user) {
    if (!user) return 'visitor';
    if (user.role === 'ngo') return 'ngo';
    if (user.role === 'master_admin' || user.role === 'dept_admin' || user.is_admin) return 'admin';
    if (user.role === 'district_coordinator') return 'coordinator';
    if (user.membership_paid || user.payment_status === 'paid' || user.is_supporting_member) return 'supporting_member';
    return 'volunteer';
  }

  function clientIp(req) {
    const fwd = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
    return fwd || req.socket?.remoteAddress || 'local';
  }

  function isRateLimited(userId, ip) {
    const now = Date.now();
    const userTimestamps = (rateBuckets.get(`u:${userId}`) || []).filter(ts => now - ts < rateLimitWindowMs);
    rateBuckets.set(`u:${userId}`, userTimestamps);
    if (userTimestamps.length >= rateLimitMax) return true;

    const ipTimestamps = (rateBuckets.get(`ip:${ip}`) || []).filter(ts => now - ts < rateLimitWindowMs);
    rateBuckets.set(`ip:${ip}`, ipTimestamps);
    return ipTimestamps.length >= rateLimitMax * 4;
  }

  function recordRateHit(userId, ip) {
    const now = Date.now();
    for (const k of [`u:${userId}`, `ip:${ip}`]) {
      const timestamps = (rateBuckets.get(k) || []).filter(ts => now - ts < rateLimitWindowMs);
      timestamps.push(now);
      rateBuckets.set(k, timestamps);
    }
  }

  async function buildOwnedReferences(user) {
    const refs = new Set();
    const add = v => {
      if (v !== undefined && v !== null && String(v).trim()) {
        refs.add(String(v).trim().toUpperCase());
      }
    };
    add(user.id);
    add(user.tnv_id);
    add(user.org_code);
    add(user.membership_receipt_no);
    inMemoryTickets.filter(t => t.owner_id === user.id || t.member_id === user.id).forEach(t => {
      add(t.id);
      add(t.ticket_number);
    });

    try {
      if (user.role === 'ngo') {
        const [actsSnap, reqsSnap, extrasSnap] = await Promise.all([
          supabaseBridge.getSupabaseSnapshot('sync_org_activities'),
          supabaseBridge.getSupabaseSnapshot('sync_org_requests'),
          supabaseBridge.getSupabaseSnapshot('sync_member_extras')
        ]);
        const acts = Array.isArray(actsSnap) ? actsSnap : (actsSnap?.items || []);
        const reqs = Array.isArray(reqsSnap) ? reqsSnap : (reqsSnap?.items || []);
        const extras = (extrasSnap && extrasSnap.records) || {};
        acts.filter(a => a && a.org_id === user.id).forEach(a => add(a.id));
        reqs.filter(r => r && r.org_id === user.id).forEach(r => add(r.id));
        Object.entries(extras).forEach(([pid, ex]) => {
          if (ex && ex.ngo_id === user.id) add(pid);
        });
      }
    } catch (_e) {}

    if (getOwnedRefsExtra) {
      try {
        const extra = await getOwnedRefsExtra(user);
        if (extra) extra.forEach(add);
      } catch (_e) {}
    }
    return refs;
  }

  function displayStatusOf(t) {
    return normalizeTicketStatus(t.status) || 'Open';
  }

  function serializeTicket(t) {
    const disp = displayStatusOf(t);
    const { attachment_id: _attId, ...rest } = t;
    return {
      ...rest,
      inquiry_type: t.inquiry_type || (t.type === 'visitor_query' ? 'Enquiry' : 'Complaint'),
      display_status: disp,
      owner_role: t.owner_role || (t.type === 'visitor_query' ? 'visitor' : 'volunteer')
    };
  }

  function computeMetrics(list) {
    const counts = { total: list.length, open: 0, in_progress: 0, resolved: 0, closed: 0, new: 0 };
    list.forEach(t => {
      const disp = displayStatusOf(t);
      if (disp === 'Open') {
        counts.open += 1;
        counts.new += 1;
      } else if (disp === 'In Progress') {
        counts.in_progress += 1;
      } else if (disp === 'Resolved') {
        counts.resolved += 1;
      } else if (disp === 'Closed') {
        counts.closed += 1;
      }
    });
    return counts;
  }

  async function applyReplyUpdate({ ticket, rawStatus, rawReply, sendEmail, adminUser }) {
    const isPhase4 = ticket.type === 'support_inquiry' || TICKET_STATUSES.includes(String(rawStatus || '').trim());
    let nextStatus = ticket.status;
    let replyText = rawReply !== undefined && rawReply !== null ? sanitizeMultiLine(String(rawReply)) : (ticket.admin_reply || '');

    if (isPhase4) {
      const check = validateAdminReplyInput({ status: rawStatus || displayStatusOf(ticket), admin_reply: replyText });
      if (!check.ok) return check;
      nextStatus = check.status;
      replyText = check.admin_reply;
    } else {
      nextStatus = ['new', 'in_progress', 'resolved'].includes(rawStatus) ? rawStatus : ticket.status;
      replyText = rawReply != null ? sanitizeMultiLine(String(rawReply)) : ticket.admin_reply;
    }

    const now = new Date().toISOString();
    ticket.status = nextStatus;
    if (replyText) {
      ticket.admin_reply = replyText;
      ticket.replied_at = now;
      ticket.replied_by = adminUser.full_name || adminUser.username || 'Admin';
      ticket.reply_history = Array.isArray(ticket.reply_history) ? ticket.reply_history : [];
      ticket.reply_history.unshift({
        status: nextStatus,
        reply: replyText,
        by: ticket.replied_by,
        at: now
      });
    }
    ticket.updated_at = now;

    await persistTickets();

    if (ticket.type === 'visitor_query' && sendEmail && replyText && mailer && mailer.send) {
      try {
        const tpl = mailTemplates.visitorQueryReply({
          name: ticket.name,
          ticketNumber: ticket.ticket_number,
          subject: ticket.subject,
          originalMessage: ticket.message,
          replyMessage: replyText
        });
        await mailer.send({
          to: ticket.email,
          toName: ticket.name,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
          kind: 'visitor_query_reply',
          meta: { ticket_number: ticket.ticket_number }
        });
      } catch (mailErr) {
        console.error('[SUPPORT] Failed to dispatch visitor reply email:', mailErr.message);
      }
    }

    return { ok: true, item: serializeTicket(ticket) };
  }

  async function handle(req, res, pathname, query = {}) {
    if (!pathname.startsWith('/api/support/')) return false;
    await ensureLoaded();

    // =========================================================================
    // PHASE 4 UNIFIED TICKETS API (All authenticated roles + Admin Queue)
    // =========================================================================

    // A. Attachment download (Owner or Admin only; stored outside public web root)
    const attMatch = pathname.match(/^\/api\/support\/tickets\/([^/]+)\/attachment$/);
    if (req.method === 'GET' && attMatch) {
      const user = await getAuthUser(req);
      if (!user) return (respond(res, 401, { ok: false, error: 'Please sign in to access this attachment.' }), true);

      const key = decodeURIComponent(attMatch[1]);
      const ticket = inMemoryTickets.find(t => t.id === key || t.ticket_number === key);
      if (!ticket || !ticket.attachment_id) return (respond(res, 404, { ok: false, error: 'Attachment not found.' }), true);

      const isOwner = (ticket.owner_id && ticket.owner_id === user.id) || (ticket.member_id && ticket.member_id === user.id);
      if (!isAdmin(user) && !isOwner) {
        return (respond(res, 403, { ok: false, error: 'You do not have permission to access this ticket attachment.' }), true);
      }

      const attRecord = inMemoryAttachments[ticket.attachment_id];
      if (!attRecord || !attRecord.data_base64) {
        return (respond(res, 404, { ok: false, error: 'Attachment data not found.' }), true);
      }
      const buf = Buffer.from(attRecord.data_base64, 'base64');
      res.writeHead(200, {
        'Content-Type': attRecord.mime || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${String(attRecord.name || 'attachment').replace(/[^A-Za-z0-9._-]/g, '_')}"`,
        'Content-Length': buf.length,
        'X-Content-Type-Options': 'nosniff'
      });
      res.end(buf);
      return true;
    }

    // B. GET /api/support/tickets/:id (Single ticket with strict cross-user/cross-org 403 isolation)
    const singleMatch = pathname.match(/^\/api\/support\/tickets\/([^/]+)$/);
    if (req.method === 'GET' && singleMatch) {
      const user = await getAuthUser(req);
      if (!user) return (respond(res, 401, { ok: false, error: 'Please sign in.' }), true);
      const key = decodeURIComponent(singleMatch[1]);
      const ticket = inMemoryTickets.find(t => t.id === key || t.ticket_number === key);
      if (!ticket) return (respond(res, 404, { ok: false, error: 'Ticket not found.' }), true);

      const isOwner = (ticket.owner_id && ticket.owner_id === user.id) || (ticket.member_id && ticket.member_id === user.id);
      if (!isAdmin(user) && !isOwner) {
        return (respond(res, 403, { ok: false, error: 'You do not have permission to view this ticket.' }), true);
      }
      return (respond(res, 200, { ok: true, ticket: serializeTicket(ticket) }), true);
    }

    // C. GET /api/support/tickets (Own tickets for users/NGOs, full filtered list for admins)
    if (req.method === 'GET' && pathname === '/api/support/tickets') {
      const user = await getAuthUser(req);
      if (!user) return (respond(res, 401, { ok: false, error: 'Please sign in.' }), true);

      const admin = isAdmin(user);
      let list = admin
        ? [...inMemoryTickets]
        : inMemoryTickets.filter(t => (t.owner_id && t.owner_id === user.id) || (t.member_id && t.member_id === user.id));

      const qType = sanitizeSingleLine(query.type || '');
      if (qType && qType !== 'all') {
        list = list.filter(t => (t.inquiry_type || '') === qType || t.type === qType);
      }
      const qStatus = normalizeTicketStatus(query.status || '');
      if (query.status && query.status !== 'all') {
        list = list.filter(t => displayStatusOf(t) === qStatus);
      }
      const qRole = sanitizeSingleLine(query.role || '');
      if (admin && qRole && qRole !== 'all') {
        list = list.filter(t => roleLabelOfFromTicket(t) === qRole);
      }
      const qSearch = sanitizeSingleLine(query.search || '').slice(0, 100).toLowerCase();
      if (qSearch) {
        list = list.filter(t =>
          [t.ticket_number, t.subject, t.name, t.reference_id, t.org_code, t.member_reg_id]
            .some(v => v && String(v).toLowerCase().includes(qSearch))
        );
      }

      const serialized = list.map(serializeTicket);
      return (respond(res, 200, { ok: true, items: serialized, metrics: computeMetrics(serialized) }), true);
    }

    // D. POST /api/support/tickets (Unified Phase 4 submission across every role)
    if (req.method === 'POST' && pathname === '/api/support/tickets') {
      const user = await getAuthUser(req);
      if (!user) return (respond(res, 401, { ok: false, error: 'Please sign in to submit a query, complaint, or enquiry.' }), true);

      const reqIp = clientIp(req);
      if (isRateLimited(user.id, reqIp)) {
        return (respond(res, 429, {
          ok: false,
          error: 'Too many support submissions in a short time. Please wait a minute before submitting again.'
        }), true);
      }

      let body;
      try {
        body = await readBody(req);
      } catch (err) {
        return (respond(res, err.status || 413, { ok: false, error: err.message }), true);
      }

      const ownedReferences = await buildOwnedReferences(user);
      const check = validateSupportTicketInput(body, { ownedReferences });
      if (!check.ok) {
        return (respond(res, check.status || 400, { ok: false, field: check.field, error: check.error }), true);
      }
      recordRateHit(user.id, reqIp);

      const clean = check.ticket;
      const ticketNumber = generateTicketNumber('support_inquiry');
      const now = new Date().toISOString();
      const ticketId = crypto.randomUUID ? crypto.randomUUID() : `sup-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      let attachmentMeta = null;
      let attachmentId = null;
      if (clean.attachment) {
        attachmentId = `att_${crypto.randomUUID ? crypto.randomUUID().slice(0, 12) : Date.now()}`;
        inMemoryAttachments[attachmentId] = {
          id: attachmentId,
          ticket_id: ticketId,
          ticket_number: ticketNumber,
          owner_id: user.id,
          name: clean.attachment.name,
          mime: clean.attachment.mime,
          size: clean.attachment.size,
          data_base64: clean.attachment.buffer.toString('base64'),
          created_at: now
        };
        await persistAttachments();
        attachmentMeta = {
          name: clean.attachment.name,
          mime: clean.attachment.mime,
          size: clean.attachment.size,
          download_path: `/api/support/tickets/${encodeURIComponent(ticketNumber)}/attachment`
        };
      }

      const ownerRole = roleLabelOf(user);
      const newTicket = {
        id: ticketId,
        ticket_number: ticketNumber,
        type: 'support_inquiry',
        inquiry_type: clean.inquiry_type,
        category: clean.inquiry_type.toLowerCase(),
        status: 'Open',
        owner_id: user.id,
        owner_role: ownerRole,
        member_id: user.id,
        member_reg_id: user.tnv_id || null,
        org_code: user.org_code || null,
        member_district: user.district || user.district_name || null,
        member_wing: user.wing || null,
        name: user.organisation_name || user.full_name || 'TNV User',
        email: clean.callback_email || user.email || '',
        mobile: clean.callback_phone || user.phone || '',
        callback_email: clean.callback_email || user.email || null,
        callback_phone: clean.callback_phone || null,
        callback_phone_country_code: clean.callback_phone_country_code || null,
        callback_phone_national: clean.callback_phone_national || null,
        reference_id: clean.reference_id,
        subject: clean.subject,
        message: clean.message,
        attachment: attachmentMeta,
        attachment_id: attachmentId,
        admin_reply: null,
        reply_history: [],
        replied_at: null,
        replied_by: null,
        created_at: now,
        updated_at: now
      };

      inMemoryTickets.unshift(newTicket);
      await persistTickets();

      return (respond(res, 201, {
        ok: true,
        ticket_number: ticketNumber,
        message: `Your ${clean.inquiry_type.toLowerCase()} has been submitted (${ticketNumber}).`,
        ticket: serializeTicket(newTicket)
      }), true);
    }

    // E. POST /api/support/admin/tickets/:id/reply (Phase 4 Admin status transition + mandatory resolution reply)
    const adminReplyMatch = pathname.match(/^\/api\/support\/admin\/tickets\/([^/]+)\/reply$/);
    if (req.method === 'POST' && adminReplyMatch) {
      const user = await getAuthUser(req);
      if (!isAdmin(user)) return (respond(res, 403, { ok: false, error: 'Admin access required.' }), true);

      const key = decodeURIComponent(adminReplyMatch[1]);
      const ticket = inMemoryTickets.find(t => t.id === key || t.ticket_number === key);
      if (!ticket) return (respond(res, 404, { ok: false, error: 'Ticket not found.' }), true);

      const body = await readBody(req);
      const outcome = await applyReplyUpdate({
        ticket,
        rawStatus: body.status,
        rawReply: body.admin_reply,
        sendEmail: Boolean(body.send_email),
        adminUser: user
      });
      if (!outcome.ok) return (respond(res, 400, outcome), true);
      return (respond(res, 200, { ok: true, item: outcome.item, ticket: outcome.item, message: 'Ticket updated successfully.' }), true);
    }

    // =========================================================================
    // LEGACY ENDPOINTS (kept backwards-compatible for existing tests/routes)
    // =========================================================================

    // 1. POST /api/support/visitor-query
    if (req.method === 'POST' && pathname === '/api/support/visitor-query') {
      const body = await readBody(req);
      const name = sanitizeSingleLine(String(body.name || ''));
      const mobile = String(body.mobile || '').replace(/\D/g, '').slice(-10);
      const email = String(body.email || '').trim().toLowerCase();
      const subject = sanitizeSingleLine(String(body.subject || ''));
      const message = sanitizeMultiLine(String(body.message || ''));

      if (!name || name.length < 2) {
        respond(res, 400, { ok: false, error: 'Please enter your name.' });
        return true;
      }
      if (!PHONE_RE.test(mobile)) {
        respond(res, 400, { ok: false, error: 'Please enter a valid 10-digit mobile number.' });
        return true;
      }
      if (!EMAIL_RE.test(email)) {
        respond(res, 400, { ok: false, error: 'Please enter a valid email address.' });
        return true;
      }
      if (!message || message.length < 5) {
        respond(res, 400, { ok: false, error: 'Please provide query details (at least 5 characters).' });
        return true;
      }

      const ticketNumber = generateTicketNumber('visitor_query');
      const now = new Date().toISOString();
      const newTicket = {
        id: crypto.randomUUID ? crypto.randomUUID() : 'qry-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
        ticket_number: ticketNumber,
        type: 'visitor_query',
        inquiry_type: 'Enquiry',
        owner_role: 'visitor',
        category: 'general',
        status: 'new',
        name,
        mobile,
        email,
        member_id: null,
        member_reg_id: null,
        member_district: null,
        member_wing: null,
        is_approved: false,
        subject: subject || 'General Visitor Enquiry',
        message,
        admin_reply: null,
        replied_at: null,
        replied_by: null,
        created_at: now,
        updated_at: now
      };

      inMemoryTickets.unshift(newTicket);
      await persistTickets();

      if (mailer && mailer.send) {
        try {
          const tpl = mailTemplates.visitorQueryConfirmation({
            name,
            ticketNumber,
            subject: newTicket.subject,
            message
          });
          await mailer.send({
            to: email,
            toName: name,
            subject: tpl.subject,
            html: tpl.html,
            text: tpl.text,
            kind: 'visitor_query_confirmation',
            meta: { ticket_number: ticketNumber }
          });
        } catch (mailErr) {
          console.error('[SUPPORT] Failed to dispatch visitor confirmation email:', mailErr.message);
        }
      }

      respond(res, 201, {
        ok: true,
        ticket_number: ticketNumber,
        message: 'Your query has been submitted successfully.',
        item: serializeTicket(newTicket)
      });
      return true;
    }

    // 2. GET /api/support/visitor-lookup
    if (req.method === 'GET' && pathname === '/api/support/visitor-lookup') {
      const qMobile = String(query.mobile || '').replace(/\D/g, '').slice(-10);
      const qName = String(query.name || '').trim().toLowerCase();
      const qTicket = String(query.ticket || '').trim().toUpperCase();

      let matched = [];
      if (qTicket) {
        matched = inMemoryTickets.filter(t => t.type === 'visitor_query' && t.ticket_number.toUpperCase() === qTicket);
      } else if (qMobile && qName) {
        matched = inMemoryTickets.filter(t => {
          if (t.type !== 'visitor_query') return false;
          const matchPhone = t.mobile === qMobile;
          const matchName = t.name.toLowerCase().includes(qName) || qName.includes(t.name.toLowerCase());
          return matchPhone && matchName;
        });
      }

      respond(res, 200, { ok: true, items: matched.map(serializeTicket) });
      return true;
    }

    // 3. POST /api/support/member-complaint
    if (req.method === 'POST' && pathname === '/api/support/member-complaint') {
      const user = await getAuthUser(req);
      if (!user) {
        respond(res, 401, { ok: false, error: 'Please sign in to submit a complaint.' });
        return true;
      }

      const body = await readBody(req);
      const category = ['technical', 'work_related'].includes(body.category) ? body.category : 'technical';
      const subject = sanitizeSingleLine(String(body.subject || ''));
      const message = sanitizeMultiLine(String(body.message || ''));

      if (!subject || subject.length < 3) {
        respond(res, 400, { ok: false, error: 'Please enter a subject.' });
        return true;
      }
      if (!message || message.length < 5) {
        respond(res, 400, { ok: false, error: 'Please provide full issue details.' });
        return true;
      }

      const ticketNumber = generateTicketNumber('member_complaint');
      const now = new Date().toISOString();
      const newTicket = {
        id: crypto.randomUUID ? crypto.randomUUID() : 'tkt-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
        ticket_number: ticketNumber,
        type: 'member_complaint',
        inquiry_type: 'Complaint',
        owner_id: user.id || null,
        owner_role: roleLabelOf(user),
        category,
        status: 'new',
        name: user.full_name || 'Member',
        mobile: user.phone || '',
        email: user.email || '',
        member_id: user.id || null,
        member_reg_id: user.tnv_id || null,
        member_district: user.district || user.district_name || null,
        member_wing: user.wing || null,
        is_approved: Boolean(user.is_approved),
        subject,
        message,
        admin_reply: null,
        replied_at: null,
        replied_by: null,
        created_at: now,
        updated_at: now
      };

      inMemoryTickets.unshift(newTicket);
      await persistTickets();

      respond(res, 201, {
        ok: true,
        ticket_number: ticketNumber,
        message: 'Your complaint has been submitted. You can track status right here.',
        item: serializeTicket(newTicket)
      });
      return true;
    }

    // 4. GET /api/support/my-tickets
    if (req.method === 'GET' && pathname === '/api/support/my-tickets') {
      const user = await getAuthUser(req);
      if (!user) {
        respond(res, 401, { ok: false, error: 'Unauthorized.' });
        return true;
      }

      const myTickets = inMemoryTickets
        .filter(t => (t.owner_id && t.owner_id === user.id) || (t.member_id && t.member_id === user.id))
        .map(serializeTicket);
      respond(res, 200, { ok: true, items: myTickets });
      return true;
    }

    // 5. GET /api/support/admin/tickets
    if (req.method === 'GET' && pathname === '/api/support/admin/tickets') {
      const user = await getAuthUser(req);
      if (!isAdmin(user)) {
        respond(res, 403, { ok: false, error: 'Admin access required.' });
        return true;
      }

      const serialized = inMemoryTickets.map(serializeTicket);
      respond(res, 200, {
        ok: true,
        metrics: computeMetrics(inMemoryTickets),
        items: serialized
      });
      return true;
    }

    // 6. POST /api/support/admin/reply
    if (req.method === 'POST' && pathname === '/api/support/admin/reply') {
      const user = await getAuthUser(req);
      if (!isAdmin(user)) {
        respond(res, 403, { ok: false, error: 'Admin access required.' });
        return true;
      }

      const body = await readBody(req);
      const targetId = body.id;
      const targetTicketNumber = body.ticket_number;

      const ticket = inMemoryTickets.find(t => (targetId && t.id === targetId) || (targetTicketNumber && t.ticket_number === targetTicketNumber));
      if (!ticket) {
        respond(res, 404, { ok: false, error: 'Ticket not found.' });
        return true;
      }

      const outcome = await applyReplyUpdate({
        ticket,
        rawStatus: body.status,
        rawReply: body.admin_reply,
        sendEmail: Boolean(body.send_email),
        adminUser: user
      });
      if (!outcome.ok) {
        respond(res, 400, outcome);
        return true;
      }

      respond(res, 200, { ok: true, item: outcome.item, message: 'Ticket updated successfully.' });
      return true;
    }

    return false;
  }

  return { handle };
}

function roleLabelOfFromTicket(t) {
  return t.owner_role || (t.type === 'visitor_query' ? 'visitor' : 'volunteer');
}

module.exports = { createSupportRoutes };
