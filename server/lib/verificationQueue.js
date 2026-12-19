'use strict';

const { sanitizeMultiLine } = require('./collabValidation');

const PAID_VERIFICATION_SLA_HOURS = Math.max(1, Number(process.env.PAID_VERIFICATION_SLA_HOURS || 8) || 8);
const FREE_VERIFICATION_SLA_HOURS = Math.max(1, Number(process.env.FREE_VERIFICATION_SLA_HOURS || 48) || 48);
const VERIFICATION_BULK_LIMIT = 25;

const REGISTRATION_TIERS = ['volunteer_free', 'supporting_member'];
const PAYMENT_STATUSES = ['not_applicable', 'pending', 'paid', 'failed', 'refunded'];
const VERIFICATION_STATUSES = ['unverified', 'verified', 'needs_info', 'rejected'];
const QUEUE_TABS = ['paid_supporting', 'free_volunteer', 'payment_incomplete'];
const SLA_STATES = ['on_track', 'near_cutoff', 'overdue'];
const SORT_OPTIONS = ['fifo', 'newest', 'sla_due', 'name'];
const WINGS = [
  'Administration',
  'Education',
  'Environment',
  'Healthcare',
  'Rural Development',
  'Emergency & Disaster Relief',
  'Women & Child Welfare',
  'Youth & Sports',
  'Social Welfare',
  'IT & Media',
  'Legal Aid',
  'Culture & Heritage',
  'Community Outreach'
];

const PROTECTED_VERIFICATION_FIELDS = [
  'payment_status',
  'membership_tier',
  'membership_paid',
  'membership_paid_at',
  'amount_paid',
  'verified_by',
  'verified_by_name',
  'verified_at',
  'sla_due_at',
  'verification_status',
  'payment_confirmed_at',
  'version',
  'tnv_id',
  'receipt_no'
];

function stripHtmlAndControl(value) {
  return sanitizeMultiLine(value || '')
    .replace(/<[^>]*>/g, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/on\w+\s*=/gi, '')
    .trim();
}

function getIstDayKey(isoOrMs) {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs || '');
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + 330 * 60_000).toISOString().slice(0, 10);
}

function normalizePaymentStatus(profile, payments = []) {
  const related = (payments || []).filter(p => p && p.profile_id === profile.id);
  const paidRec = related.find(p => p.status === 'paid');
  if ((profile.payment_status === 'refunded' || profile.gateway_payment_status === 'refunded') && !profile.membership_paid) {
    return { payment_status: 'refunded', paymentRecord: null };
  }
  if (profile.membership_paid || profile.payment_status === 'paid' || paidRec) {
    return { payment_status: 'paid', paymentRecord: paidRec || null };
  }
  const latest = related[related.length - 1] || null;
  const raw = String((latest && latest.status) || profile.gateway_payment_status || profile.payment_status || '').trim().toLowerCase();
  if (raw === 'pending' || raw === 'pending_verification') {
    return { payment_status: 'pending', paymentRecord: latest };
  }
  if (raw === 'failed' || raw === 'rejected') {
    return { payment_status: 'failed', paymentRecord: latest };
  }
  if (raw === 'refunded') {
    return { payment_status: 'refunded', paymentRecord: latest };
  }
  return { payment_status: profile.participation_type === 'membership' ? 'pending' : 'not_applicable', paymentRecord: latest };
}

function normalizeVerificationStatus(profile) {
  const legacy = String(profile.status || '').trim().toLowerCase();
  if (legacy === 'approved') return 'verified';
  if (legacy === 'rejected') return 'rejected';
  const explicit = String(profile.verification_status || '').trim().toLowerCase();
  if (VERIFICATION_STATUSES.includes(explicit)) return explicit;
  if (legacy === 'needs_info') return 'needs_info';
  return 'unverified';
}

function computeSlaInfo({ payment_status, verification_status, registered_at, payment_confirmed_at, explicit_sla_due_at, nowMs = Date.now(), paidHours = PAID_VERIFICATION_SLA_HOURS, freeHours = FREE_VERIFICATION_SLA_HOURS }) {
  const isPaid = payment_status === 'paid';
  const slaHours = isPaid ? paidHours : freeHours;
  const anchorIso = (isPaid && payment_confirmed_at) ? payment_confirmed_at : registered_at;
  const anchorMs = Date.parse(anchorIso || '') || nowMs;
  const computedDueMs = anchorMs + slaHours * 3600_000;
  const dueMs = explicit_sla_due_at ? (Date.parse(explicit_sla_due_at) || computedDueMs) : computedDueMs;
  const sla_due_at = explicit_sla_due_at || new Date(dueMs).toISOString();

  const elapsedMs = Math.max(0, nowMs - anchorMs);
  const remainingMs = dueMs - nowMs;
  const isTerminal = verification_status === 'verified' || verification_status === 'rejected';

  let sla_state = 'on_track';
  if (!isTerminal) {
    if (remainingMs < 0) {
      sla_state = 'overdue';
    } else if (remainingMs <= Math.min(2 * 3600_000, slaHours * 3600_000 * 0.25)) {
      sla_state = 'near_cutoff';
    }
  }

  return {
    sla_hours: slaHours,
    sla_due_at,
    sla_state,
    is_overdue: !isTerminal && remainingMs < 0,
    elapsed_ms: elapsedMs,
    remaining_ms: remainingMs,
    priority_tier: isPaid ? 'same_day' : 'standard_48h'
  };
}

function deriveMemberVerificationRecord(profile, payments = [], nowMs = Date.now()) {
  const { payment_status, paymentRecord } = normalizePaymentStatus(profile, payments);
  const membership_tier = payment_status === 'paid' ? 'supporting_member' : 'volunteer_free';
  const queue_bucket = payment_status === 'paid'
    ? 'paid_supporting'
    : (['pending', 'failed', 'refunded'].includes(payment_status) ? 'payment_incomplete' : 'free_volunteer');

  const verification_status = normalizeVerificationStatus(profile);
  const registered_at = profile.registered_at || profile.created_at || new Date(nowMs).toISOString();
  const payment_confirmed_at = payment_status === 'paid'
    ? (profile.payment_confirmed_at || profile.membership_paid_at || (paymentRecord && paymentRecord.paid_at) || registered_at)
    : null;

  const sla = computeSlaInfo({
    payment_status,
    verification_status,
    registered_at,
    payment_confirmed_at,
    explicit_sla_due_at: profile.sla_due_at || null,
    nowMs
  });

  const version = Number.isInteger(Number(profile.version)) && Number(profile.version) >= 1
    ? Number(profile.version)
    : 1;

  return {
    user_id: profile.id,
    tnv_id: profile.tnv_id || null,
    membership_tier,
    registration_type: profile.registration_type || (membership_tier === 'supporting_member' ? 'supporting_member' : (profile.participation_type === 'ngo' ? 'institution' : 'volunteer')),
    payment_status,
    queue_bucket,
    verification_status,
    registered_at,
    payment_confirmed_at,
    gateway_ref: profile.gateway_ref || (paymentRecord && paymentRecord.gateway_ref) || null,
    receipt_no: profile.receipt_no || (paymentRecord && paymentRecord.receipt_no) || null,
    verified_at: profile.verified_at || profile.approved_at || null,
    verified_by: profile.verified_by || null,
    verified_by_name: profile.verified_by_name || null,
    verification_note: profile.verification_note || null,
    rejection_reason: profile.rejection_reason || null,
    version,
    updated_at: profile.updated_at || registered_at,
    ...sla
  };
}

function validateQueueFilters(query = {}) {
  const errors = [];
  const rawSearch = query.search !== undefined ? String(query.search).trim() : '';
  if (rawSearch.length > 100) {
    errors.push('search cannot exceed 100 characters');
  }

  const tab = query.tab ? String(query.tab).trim() : '';
  if (tab && !QUEUE_TABS.includes(tab)) {
    errors.push(`Invalid tab: ${tab}`);
  }

  const registration_type = query.registration_type ? String(query.registration_type).trim() : '';
  if (registration_type && !REGISTRATION_TIERS.includes(registration_type)) {
    errors.push(`Invalid registration_type: ${registration_type}`);
  }

  const verification_status = query.verification_status ? String(query.verification_status).trim() : '';
  if (verification_status && verification_status !== 'all' && !VERIFICATION_STATUSES.includes(verification_status)) {
    errors.push(`Invalid verification_status: ${verification_status}`);
  }

  const payment_status = query.payment_status ? String(query.payment_status).trim() : '';
  if (payment_status && !PAYMENT_STATUSES.includes(payment_status)) {
    errors.push(`Invalid payment_status: ${payment_status}`);
  }

  const sla_state = query.sla_state ? String(query.sla_state).trim() : '';
  if (sla_state && !SLA_STATES.includes(sla_state)) {
    errors.push(`Invalid sla_state: ${sla_state}`);
  }

  const district = query.district ? String(query.district).trim() : '';
  if (district.length > 80) errors.push('Invalid district filter');

  const wing = query.wing ? String(query.wing).trim() : '';
  if (wing && !WINGS.includes(wing)) {
    errors.push(`Invalid wing: ${wing}`);
  }

  const date_from = query.date_from ? String(query.date_from).trim() : '';
  const date_to = query.date_to ? String(query.date_to).trim() : '';
  const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
  if (date_from && !isoDateRe.test(date_from)) errors.push('date_from must be YYYY-MM-DD');
  if (date_to && !isoDateRe.test(date_to)) errors.push('date_to must be YYYY-MM-DD');
  if (date_from && date_to && date_from > date_to) {
    errors.push('date_from cannot be after date_to');
  }

  const sort = query.sort ? String(query.sort).trim() : '';
  if (sort && !SORT_OPTIONS.includes(sort)) {
    errors.push(`Invalid sort option: ${sort}`);
  }

  const limitRaw = query.limit !== undefined && query.limit !== '' ? Number(query.limit) : 50;
  const limit = Number.isInteger(limitRaw) && limitRaw >= 10 && limitRaw <= 100
    ? limitRaw
    : (query.limit === undefined || query.limit === '' ? 50 : null);
  if (limit === null) {
    errors.push('limit must be an integer between 10 and 100');
  }

  const offsetRaw = query.offset !== undefined && query.offset !== '' ? Number(query.offset) : 0;
  const offset = Number.isInteger(offsetRaw) && offsetRaw >= 0 ? offsetRaw : null;
  if (offset === null) {
    errors.push('offset must be a non-negative integer');
  }

  if (errors.length) {
    return { valid: false, error: errors[0], errors };
  }

  return {
    valid: true,
    filters: {
      search: rawSearch,
      tab: tab || '',
      registration_type,
      verification_status: verification_status || '',
      payment_status,
      sla_state,
      district,
      wing,
      date_from,
      date_to,
      sort,
      limit,
      offset
    }
  };
}

function validateReasonText(rawReason, required) {
  const cleaned = stripHtmlAndControl(rawReason);
  if (!cleaned) {
    if (required) return { valid: false, error: 'Reason / Note is required (10–500 characters).' };
    return { valid: true, value: '' };
  }
  if (cleaned.length < 10) {
    return { valid: false, error: 'Reason / Note must be at least 10 characters.' };
  }
  if (cleaned.length > 500) {
    return { valid: false, error: 'Reason / Note cannot exceed 500 characters.' };
  }
  return { valid: true, value: cleaned };
}

function validateTransition({ currentStatus, nextStatus, actorRole, reason }) {
  if (!VERIFICATION_STATUSES.includes(nextStatus)) {
    return { valid: false, status: 400, error: `Invalid verification status: ${nextStatus}` };
  }
  if (currentStatus === nextStatus) {
    return { valid: false, status: 400, error: `Member is already in "${nextStatus}" status.` };
  }

  const isRevertFromVerified = currentStatus === 'verified';
  if (isRevertFromVerified) {
    if (actorRole !== 'master_admin') {
      return { valid: false, status: 403, error: 'Reverting a verified member requires Master Admin privileges.' };
    }
    const reasonCheck = validateReasonText(reason, true);
    if (!reasonCheck.valid) {
      return { valid: false, status: 400, error: reasonCheck.error, field: 'reason' };
    }
    return { valid: true, reason: reasonCheck.value };
  }

  const allowedMap = {
    unverified: ['verified', 'needs_info', 'rejected'],
    needs_info: ['verified', 'rejected'],
    rejected: []
  };

  const allowed = allowedMap[currentStatus] || [];
  if (!allowed.includes(nextStatus)) {
    return {
      valid: false,
      status: 400,
      error: `Invalid transition from "${currentStatus}" to "${nextStatus}".`
    };
  }

  const reasonRequired = nextStatus === 'needs_info' || nextStatus === 'rejected';
  const reasonCheck = validateReasonText(reason, reasonRequired);
  if (!reasonCheck.valid) {
    return { valid: false, status: 400, error: reasonCheck.error, field: 'reason' };
  }

  return { valid: true, reason: reasonCheck.value };
}

function stripProtectedVerificationFields(payload) {
  if (!payload || typeof payload !== 'object') return {};
  const copy = { ...payload };
  for (const field of PROTECTED_VERIFICATION_FIELDS) {
    delete copy[field];
  }
  return copy;
}

function queryVerificationQueue(profiles = [], payments = [], rawQuery = {}, nowMs = Date.now()) {
  const parsed = validateQueueFilters(rawQuery);
  if (!parsed.valid) return parsed;
  const f = parsed.filters;

  const paymentsByMember = new Map();
  for (const payment of payments) {
    if (!payment?.profile_id) continue;
    if (!paymentsByMember.has(payment.profile_id)) paymentsByMember.set(payment.profile_id, []);
    paymentsByMember.get(payment.profile_id).push(payment);
  }
  const enriched = profiles.map(p => {
    const derived = deriveMemberVerificationRecord(p, paymentsByMember.get(p.id) || [], nowMs);
    return {
      id: p.id,
      full_name: p.full_name || p.username || 'Member',
      username: p.username || null,
      email: p.email || null,
      phone: p.phone || null,
      district_id: p.district_id || null,
      district_name: p.district_name || 'Tamil Nadu',
      zone: p.zone || null,
      ward: p.ward || null,
      assembly_constituency: p.assembly_constituency || null,
      wing_name: p.wing_to_join || p.wing_name || null,
      photo_path: p.photo_path || p.photo_url || null,
      blocked: Boolean(p.blocked),
      tree_dedication: p.tree_dedication || null,
      status: p.status || 'pending',
      ...derived
    };
  });

  // Compute global KPIs over active operational buckets
  const todayIst = getIstDayKey(nowMs);
  const paidItems = enriched.filter(x => x.queue_bucket === 'paid_supporting');
  const incompleteItems = enriched.filter(x => x.queue_bucket === 'payment_incomplete');
  const freeItems = enriched.filter(x => x.queue_bucket === 'free_volunteer');

  const paidUnverified = paidItems.filter(x => x.verification_status === 'unverified');
  const freeUnverified = freeItems.filter(x => x.verification_status === 'unverified');

  const kpis = {
    paid_unverified: paidUnverified.length,
    paid_overdue_or_near: paidUnverified.filter(x => x.sla_state === 'overdue' || x.sla_state === 'near_cutoff').length,
    free_unverified: freeUnverified.length,
    verified_today: enriched.filter(x => x.verification_status === 'verified' && x.verified_at && getIstDayKey(x.verified_at) === todayIst).length,
    overdue_past_sla: enriched.filter(x => x.is_overdue).length,
    payment_incomplete: incompleteItems.length
  };

  const tabCounts = {
    paid_supporting: paidUnverified.length,
    paid_supporting_total: paidItems.length,
    free_volunteer: freeUnverified.length,
    free_volunteer_total: freeItems.length,
    payment_incomplete: incompleteItems.length
  };

  const activeTab = f.tab || (f.registration_type === 'supporting_member'
    ? 'paid_supporting'
    : (f.registration_type === 'volunteer_free' ? 'free_volunteer' : (kpis.paid_unverified > 0 ? 'paid_supporting' : 'free_volunteer')));

  const inBucket = enriched.filter(x => x.queue_bucket === activeTab);

  const subCounts = {
    unverified: inBucket.filter(x => x.verification_status === 'unverified').length,
    verified: inBucket.filter(x => x.verification_status === 'verified').length,
    needs_info: inBucket.filter(x => x.verification_status === 'needs_info').length,
    rejected: inBucket.filter(x => x.verification_status === 'rejected').length,
    all: inBucket.length
  };

  let filtered = inBucket.filter(item => {
    if (f.verification_status && f.verification_status !== 'all' && item.verification_status !== f.verification_status) {
      return false;
    }
    if (f.payment_status && item.payment_status !== f.payment_status) {
      return false;
    }
    if (f.district && String(item.district_name || '').toLowerCase() !== f.district.toLowerCase()) {
      return false;
    }
    if (f.wing && item.wing_name !== f.wing) {
      return false;
    }
    if (f.sla_state && item.sla_state !== f.sla_state) {
      return false;
    }
    if (f.date_from) {
      const regDay = getIstDayKey(item.registered_at);
      if (regDay && regDay < f.date_from) return false;
    }
    if (f.date_to) {
      const regDay = getIstDayKey(item.registered_at);
      if (regDay && regDay > f.date_to) return false;
    }
    if (f.search) {
      const q = f.search.toLowerCase();
      const hay = [
        item.full_name,
        item.tnv_id,
        item.district_name,
        item.gateway_ref,
        item.receipt_no,
        item.username
      ].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const effectiveSort = f.sort || (
    (!f.verification_status || f.verification_status === 'unverified' || f.verification_status === 'needs_info')
      ? 'fifo'
      : 'newest'
  );

  const timeAnchor = (item) => Date.parse((item.queue_bucket === 'paid_supporting' && item.payment_confirmed_at)
    ? item.payment_confirmed_at
    : item.registered_at) || 0;

  filtered = [...filtered].sort((a, b) => {
    if (effectiveSort === 'fifo') return timeAnchor(a) - timeAnchor(b);
    if (effectiveSort === 'newest') return timeAnchor(b) - timeAnchor(a);
    if (effectiveSort === 'sla_due') return (Date.parse(a.sla_due_at) || 0) - (Date.parse(b.sla_due_at) || 0);
    if (effectiveSort === 'name') return String(a.full_name || '').localeCompare(String(b.full_name || ''));
    return 0;
  });

  const total = filtered.length;
  const items = filtered.slice(f.offset, f.offset + f.limit);

  return {
    valid: true,
    active_tab: activeTab,
    effective_sort: effectiveSort,
    kpis,
    tab_counts: tabCounts,
    sub_counts: subCounts,
    total,
    limit: f.limit,
    offset: f.offset,
    items
  };
}

module.exports = {
  PAID_VERIFICATION_SLA_HOURS,
  FREE_VERIFICATION_SLA_HOURS,
  VERIFICATION_BULK_LIMIT,
  REGISTRATION_TIERS,
  PAYMENT_STATUSES,
  VERIFICATION_STATUSES,
  QUEUE_TABS,
  SLA_STATES,
  SORT_OPTIONS,
  PROTECTED_VERIFICATION_FIELDS,
  stripHtmlAndControl,
  normalizePaymentStatus,
  normalizeVerificationStatus,
  computeSlaInfo,
  deriveMemberVerificationRecord,
  validateQueueFilters,
  validateReasonText,
  validateTransition,
  stripProtectedVerificationFields,
  queryVerificationQueue
};
