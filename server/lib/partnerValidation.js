// Shared server-side validation and helpers for Phase 3:
// Institution & NGO Hub / Partner Portal (Org IDs, Collaboration Letter gating,
// Roster query filters, Partner Tasks & Events, and Requests to TNV).

const { CHENNAI_DISTRICT_ID, CHENNAI_ZONES, validateZoneWard } = require('../data/chennaiZones');
const { sanitizeSingleLine, sanitizeMultiLine } = require('./collabValidation');

const INDIA_PIN_RE = /^\d{6}$/;

const ROSTER_STATUS_FILTERS = ['all', 'active', 'pending'];
const ROSTER_SORT_OPTIONS = ['newest', 'points', 'name'];

const PARTNER_ACTIVITY_TYPES = ['Task', 'Event', 'Campaign', 'Workshop'];
const PARTNER_ACTIVITY_MODES = ['In-person', 'Online', 'Hybrid'];
const PARTNER_ACTIVITY_STATUSES = ['Draft', 'Pending Review', 'Published', 'Completed', 'Cancelled'];
const DEFAULT_PARTNER_ACTIVITY_STATUS = 'Pending Review';
const PARTNER_SELF_PUBLISH_ALLOWED = false;

const PARTNER_REQUEST_TYPES = [
  'Elevated Access',
  'Volunteer Contact Access',
  'Event Support / Approval',
  'Organisation Detail Update',
  'Other'
];
const PARTNER_REQUEST_STATUSES = ['Pending', 'Approved', 'Rejected', 'Needs Info'];

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_ATTACHMENT_MIME_RE = /^data:(image\/(?:png|jpeg)|application\/pdf);base64,([A-Za-z0-9+/=\r\n]+)$/;

function yearOfIso(iso) {
  const d = iso ? new Date(iso) : new Date();
  const y = Number.isNaN(d.getTime()) ? new Date().getFullYear() : d.getFullYear();
  return Math.max(2020, Math.min(2099, y));
}

function nextOrgCode(existingList = [], createdAt = null) {
  const year = yearOfIso(createdAt);
  const used = new Set(
    (Array.isArray(existingList) ? existingList : [])
      .map(x => String(x?.org_code || '').toUpperCase())
      .filter(Boolean)
  );
  const prefix = `TNV-ORG-${year}-`;
  let maxSeq = 0;
  for (const code of used) {
    if (code.startsWith(prefix)) {
      const n = Number(code.slice(prefix.length));
      if (Number.isInteger(n) && n > maxSeq) maxSeq = n;
    }
  }
  let seq = maxSeq + 1;
  while (used.has(`${prefix}${String(seq).padStart(4, '0')}`)) seq += 1;
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

// Ensures every existing organisation has an immutable TNV-ORG-YYYY-XXXX code.
// Returns true if any item was mutated (so caller can persist).
function ensureOrgCodes(list = []) {
  if (!Array.isArray(list) || !list.length) return false;
  let changed = false;
  // Backfill oldest-first so lower numbers go to earlier registrations
  const byAge = [...list].sort((a, b) => new Date(a?.created_at || 0) - new Date(b?.created_at || 0));
  for (const item of byAge) {
    if (!item || typeof item !== 'object') continue;
    if (!item.org_code || !/^TNV-ORG-\d{4}-\d{4,}$/.test(String(item.org_code))) {
      item.org_code = nextOrgCode(list, item.created_at);
      changed = true;
    }
    if (!item.referral_code) {
      item.referral_code = item.org_code;
      changed = true;
    }
    if (item.status === 'approved' && item.is_verified === undefined) {
      item.is_verified = true;
      item.collaboration_letter_status = 'verified';
      item.collaboration_letter_issued_at = item.collaboration_letter_issued_at || item.decided_at || item.updated_at || item.created_at || new Date().toISOString();
      changed = true;
    }
    if (item.status !== 'approved' && !item.collaboration_letter_status) {
      item.is_verified = false;
      item.collaboration_letter_status = 'pending_verification';
      changed = true;
    }
  }
  return changed;
}

function collaborationLetterMeta(org, { enable80g = false } = {}) {
  const isVerified = Boolean(org && org.status === 'approved' && org.is_verified !== false);
  const letterStatus = isVerified ? 'verified' : 'pending_verification';
  const orgCode = org?.org_code || '';
  const suffix = orgCode.replace(/^TNV-ORG-/, '') || String(org?.id || '0000').slice(-6).toUpperCase();
  const refId = `TNV-CL-${suffix}`;
  const seenLoc = new Set();
  const locationParts = [org?.city, org?.district_name, org?.state]
    .map(v => String(v || '').trim())
    .filter(v => {
      if (!v) return false;
      const k = v.toLowerCase();
      if (seenLoc.has(k)) return false;
      seenLoc.add(k);
      return true;
    });
  return {
    title: 'Partner of Tamil Nadu Volunteers',
    org_id: org?.id || '',
    org_code: orgCode,
    organisation_name: org?.organisation_name || '',
    category: org?.category || org?.org_type || 'Institution / NGO',
    location: locationParts.join(', '),
    district_name: org?.district_name || '',
    is_verified: isVerified,
    collaboration_letter_status: letterStatus,
    status_label: isVerified ? 'Verified Partner' : 'Pending Verification',
    reference_id: refId,
    issued_at: isVerified ? (org?.collaboration_letter_issued_at || org?.decided_at || org?.created_at || new Date().toISOString()) : null,
    authorized_signatory: 'Authorised Signatory, Tamil Nadu Volunteers Trust',
    tax_benefit_included: Boolean(enable80g)
  };
}

function validateRosterQuery(query = {}) {
  const search = sanitizeSingleLine(String(query.search || '')).slice(0, 100);
  const status = query.status === undefined || query.status === '' ? 'all' : String(query.status);
  const sort = query.sort === undefined || query.sort === '' ? 'newest' : String(query.sort);
  const wing = query.wing === undefined || query.wing === '' ? 'all' : sanitizeSingleLine(String(query.wing)).slice(0, 100);

  if (!ROSTER_STATUS_FILTERS.includes(status)) {
    return { ok: false, field: 'status', error: 'Invalid status filter.' };
  }
  if (!ROSTER_SORT_OPTIONS.includes(sort)) {
    return { ok: false, field: 'sort', error: 'Invalid sort option.' };
  }
  return { ok: true, search, status, wing, sort };
}

function isStrictHttpsUrl(raw) {
  const cleaned = sanitizeSingleLine(raw);
  if (!cleaned) return { ok: false, value: '' };
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:') return { ok: false, value: cleaned };
    if (!parsed.hostname || !/\.[A-Za-z]{2,}$/.test(parsed.hostname)) return { ok: false, value: cleaned };
    return { ok: true, value: parsed.toString() };
  } catch (_e) {
    return { ok: false, value: cleaned };
  }
}

function validatePartnerActivity(body = {}, { isNew = true, linkedMemberIds = new Set(), districts = [], existingStatus = null } = {}) {
  const title = sanitizeSingleLine(body.title);
  if (title.length < 3 || title.length > 120) {
    return { ok: false, field: 'title', error: 'Title must be 3–120 characters.' };
  }

  const activityType = sanitizeSingleLine(body.activity_type);
  if (!PARTNER_ACTIVITY_TYPES.includes(activityType)) {
    return { ok: false, field: 'activity_type', error: 'Select a valid activity type (Task, Event, Campaign, or Workshop).' };
  }

  const description = sanitizeMultiLine(body.description);
  if (description.length < 10 || description.length > 2000) {
    return { ok: false, field: 'description', error: 'Description must be 10–2,000 characters.' };
  }

  const mode = sanitizeSingleLine(body.mode);
  if (!PARTNER_ACTIVITY_MODES.includes(mode)) {
    return { ok: false, field: 'mode', error: 'Select a valid mode (In-person, Online, or Hybrid).' };
  }

  const startRaw = sanitizeSingleLine(body.start_at);
  const endRaw = sanitizeSingleLine(body.end_at);
  const startDate = startRaw ? new Date(startRaw) : null;
  const endDate = endRaw ? new Date(endRaw) : null;
  if (!startDate || Number.isNaN(startDate.getTime())) {
    return { ok: false, field: 'start_at', error: 'Enter a valid start date & time.' };
  }
  if (!endDate || Number.isNaN(endDate.getTime())) {
    return { ok: false, field: 'end_at', error: 'Enter a valid end date & time.' };
  }
  if (endDate.getTime() <= startDate.getTime()) {
    return { ok: false, field: 'end_at', error: 'End date & time must be strictly after Start date & time.' };
  }
  if (isNew && startDate.getTime() < Date.now() - 60 * 1000) {
    return { ok: false, field: 'start_at', error: 'Start date & time cannot be in the past for a new upcoming activity.' };
  }

  const needsPhysical = mode === 'In-person' || mode === 'Hybrid';
  const needsOnline = mode === 'Online' || mode === 'Hybrid';

  let venue = '';
  let districtId = null;
  let districtName = '';
  let zone = null;
  let zoneName = '';
  let ward = null;
  let pincode = '';

  if (needsPhysical) {
    venue = sanitizeMultiLine(body.venue);
    if (venue.length < 5 || venue.length > 300) {
      return { ok: false, field: 'venue', error: 'Venue / Address must be 5–300 characters.' };
    }
    districtId = Number(body.district_id);
    const matchedDistrict = districts.find(d => Number(d.id) === districtId);
    if (!matchedDistrict) {
      return { ok: false, field: 'district_id', error: 'Choose a valid district.' };
    }
    districtName = matchedDistrict.name;

    if (districtId === CHENNAI_DISTRICT_ID) {
      const zwErr = validateZoneWard(body.zone, body.ward);
      if (zwErr) return { ok: false, field: zwErr.field, error: zwErr.error };
      zone = Number(body.zone);
      const zObj = CHENNAI_ZONES.find(z => z.no === zone);
      zoneName = zObj ? zObj.name : '';
      ward = Number(body.ward);
    }

    const pinRaw = sanitizeSingleLine(body.pincode || '');
    if (pinRaw) {
      if (!INDIA_PIN_RE.test(pinRaw)) {
        return { ok: false, field: 'pincode', error: 'PIN code must be exactly 6 digits.' };
      }
      pincode = pinRaw;
    }
  }

  let meetingUrl = '';
  if (needsOnline) {
    const urlCheck = isStrictHttpsUrl(body.meeting_url);
    if (!urlCheck.ok) {
      return { ok: false, field: 'meeting_url', error: 'Enter a valid https:// meeting URL.' };
    }
    meetingUrl = urlCheck.value;
  }

  let targetCount = null;
  if (body.target_count !== undefined && body.target_count !== null && String(body.target_count).trim() !== '') {
    const rawCount = String(body.target_count).trim();
    if (!/^\d+$/.test(rawCount) || Number(rawCount) < 1 || Number(rawCount) > 100000) {
      return { ok: false, field: 'target_count', error: 'Volunteer target count must be a whole number of at least 1.' };
    }
    targetCount = Number(rawCount);
  }

  const assignmentMode = body.assignment_mode === 'selected' ? 'selected' : 'all';
  let assignedMemberIds = [];
  if (assignmentMode === 'selected') {
    if (!Array.isArray(body.assigned_member_ids) || body.assigned_member_ids.length === 0) {
      return { ok: false, field: 'assigned_member_ids', error: 'Select at least one linked volunteer or choose "Entire linked roster".' };
    }
    assignedMemberIds = Array.from(new Set(body.assigned_member_ids.map(x => String(x || '').trim()).filter(Boolean)));
    const unauthorized = assignedMemberIds.find(id => !linkedMemberIds.has(id));
    if (unauthorized) {
      return { ok: false, field: 'assigned_member_ids', error: 'Selected volunteers must belong to your organisation.' };
    }
  }

  // Determine moderation status safely (partner cannot self-publish unless config allows)
  let status = existingStatus || DEFAULT_PARTNER_ACTIVITY_STATUS;
  if (body.status !== undefined && body.status !== '') {
    const requested = sanitizeSingleLine(body.status);
    if (!PARTNER_ACTIVITY_STATUSES.includes(requested)) {
      return { ok: false, field: 'status', error: 'Invalid status.' };
    }
    if (requested === 'Published' && !PARTNER_SELF_PUBLISH_ALLOWED && existingStatus !== 'Published') {
      return { ok: false, field: 'status', error: 'Partner activities require TNV review before publishing.' };
    }
    if (isNew && !['Draft', 'Pending Review'].includes(requested) && !(PARTNER_SELF_PUBLISH_ALLOWED && requested === 'Published')) {
      return { ok: false, field: 'status', error: 'New activities must start as Draft or Pending Review.' };
    }
    status = requested;
  }

  return {
    ok: true,
    activity: {
      title,
      activity_type: activityType,
      description,
      mode,
      start_at: startDate.toISOString(),
      end_at: endDate.toISOString(),
      venue,
      district_id: districtId,
      district_name: districtName,
      zone,
      zone_name: zoneName,
      ward,
      pincode,
      meeting_url: meetingUrl,
      target_count: targetCount,
      assignment_mode: assignmentMode,
      assigned_member_ids: assignedMemberIds,
      status
    }
  };
}

function validateAttachmentPayload(attachment) {
  if (!attachment) return { ok: true, attachment: null };
  if (typeof attachment !== 'object' || typeof attachment.data !== 'string') {
    return { ok: false, field: 'attachment', error: 'Invalid attachment payload.' };
  }
  const match = attachment.data.match(ALLOWED_ATTACHMENT_MIME_RE);
  if (!match) {
    return { ok: false, field: 'attachment', error: 'Attachment must be a PNG, JPG, or PDF file.' };
  }
  const mime = match[1];
  const base64Clean = match[2].replace(/\s+/g, '');
  const buf = Buffer.from(base64Clean, 'base64');
  if (!buf.length || buf.length > MAX_ATTACHMENT_BYTES) {
    return { ok: false, field: 'attachment', error: 'Attachment must be 5 MB or smaller.' };
  }
  const name = sanitizeSingleLine(attachment.name || 'attachment').slice(0, 120) || 'attachment';
  return {
    ok: true,
    attachment: {
      name,
      mime,
      size: buf.length,
      data: `data:${mime};base64,${base64Clean}`
    }
  };
}

function validatePartnerRequest(body = {}, { ownedRefIds = new Set() } = {}) {
  const requestType = sanitizeSingleLine(body.request_type);
  if (!PARTNER_REQUEST_TYPES.includes(requestType)) {
    return { ok: false, field: 'request_type', error: 'Select a valid request type.' };
  }

  const subject = sanitizeSingleLine(body.subject);
  if (subject.length < 5 || subject.length > 120) {
    return { ok: false, field: 'subject', error: 'Subject must be 5–120 characters.' };
  }

  const details = sanitizeMultiLine(body.details);
  if (details.length < 15 || details.length > 1500) {
    return { ok: false, field: 'details', error: 'Details must be 15–1,500 characters.' };
  }

  const referenceId = sanitizeSingleLine(body.reference_id || '');
  if (referenceId && !ownedRefIds.has(referenceId)) {
    return { ok: false, field: 'reference_id', error: 'Referenced item does not belong to your organisation.', status: 403 };
  }

  const attCheck = validateAttachmentPayload(body.attachment);
  if (!attCheck.ok) return attCheck;

  return {
    ok: true,
    request: {
      request_type: requestType,
      subject,
      details,
      reference_id: referenceId || null,
      attachment: attCheck.attachment
    }
  };
}

module.exports = {
  ROSTER_STATUS_FILTERS,
  ROSTER_SORT_OPTIONS,
  PARTNER_ACTIVITY_TYPES,
  PARTNER_ACTIVITY_MODES,
  PARTNER_ACTIVITY_STATUSES,
  DEFAULT_PARTNER_ACTIVITY_STATUS,
  PARTNER_SELF_PUBLISH_ALLOWED,
  PARTNER_REQUEST_TYPES,
  PARTNER_REQUEST_STATUSES,
  MAX_ATTACHMENT_BYTES,
  nextOrgCode,
  ensureOrgCodes,
  collaborationLetterMeta,
  validateRosterQuery,
  validatePartnerActivity,
  validatePartnerRequest,
  validateAttachmentPayload
};
