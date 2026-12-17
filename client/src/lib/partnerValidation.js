// Client-side validation & constants for Phase 3 Partner Portal:
// Tasks & Events, Requests to TNV, and Attachment checks (mirrored 1:1 in server/lib/partnerValidation.js).

import { sanitizeSingleLine, sanitizeMultiLine } from './collabValidation.js';

export const PARTNER_ACTIVITY_TYPES = ['Task', 'Event', 'Campaign', 'Workshop'];
export const PARTNER_ACTIVITY_MODES = ['In-person', 'Online', 'Hybrid'];
export const PARTNER_ACTIVITY_STATUSES = ['Draft', 'Pending Review', 'Published', 'Completed', 'Cancelled'];
export const DEFAULT_PARTNER_ACTIVITY_STATUS = 'Pending Review';
export const PARTNER_SELF_PUBLISH_ALLOWED = false;

export const PARTNER_REQUEST_TYPES = [
  'Elevated Access',
  'Volunteer Contact Access',
  'Event Support / Approval',
  'Organisation Detail Update',
  'Other'
];

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const ALLOWED_ATTACHMENT_TYPES = ['image/png', 'image/jpeg', 'application/pdf'];

export function validateHttpsUrl(raw) {
  const cleaned = sanitizeSingleLine(raw || '');
  if (!cleaned) return false;
  try {
    const parsed = new URL(cleaned);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname) && /\.[A-Za-z]{2,}$/.test(parsed.hostname);
  } catch (_e) {
    return false;
  }
}

export function validateActivityField(name, form, { isChennai = false, isNew = true } = {}) {
  if (name === 'title') {
    const v = sanitizeSingleLine(form.title || '');
    return v.length >= 3 && v.length <= 120 ? '' : 'Title must be 3–120 characters.';
  }
  if (name === 'activity_type') {
    return PARTNER_ACTIVITY_TYPES.includes(form.activity_type) ? '' : 'Select a valid type.';
  }
  if (name === 'description') {
    const v = sanitizeMultiLine(form.description || '');
    return v.length >= 10 && v.length <= 2000 ? '' : 'Description must be 10–2,000 characters.';
  }
  if (name === 'mode') {
    return PARTNER_ACTIVITY_MODES.includes(form.mode) ? '' : 'Select an activity mode.';
  }
  if (name === 'start_at') {
    const d = form.start_at ? new Date(form.start_at) : null;
    if (!d || Number.isNaN(d.getTime())) return 'Enter a valid start date & time.';
    if (isNew && d.getTime() < Date.now() - 60 * 1000) return 'Start date & time cannot be in the past for a new upcoming activity.';
    return '';
  }
  if (name === 'end_at') {
    const s = form.start_at ? new Date(form.start_at) : null;
    const e = form.end_at ? new Date(form.end_at) : null;
    if (!e || Number.isNaN(e.getTime())) return 'Enter a valid end date & time.';
    if (s && !Number.isNaN(s.getTime()) && e.getTime() <= s.getTime()) {
      return 'End date & time must be strictly after Start date & time.';
    }
    return '';
  }
  const needsPhysical = form.mode === 'In-person' || form.mode === 'Hybrid';
  const needsOnline = form.mode === 'Online' || form.mode === 'Hybrid';
  if (name === 'venue' && needsPhysical) {
    const v = sanitizeMultiLine(form.venue || '');
    return v.length >= 5 && v.length <= 300 ? '' : 'Venue / Address must be 5–300 characters.';
  }
  if (name === 'district_id' && needsPhysical) {
    return form.district_id ? '' : 'Choose a district.';
  }
  if (name === 'zone' && needsPhysical && isChennai) {
    return form.zone ? '' : 'Choose the Chennai Corporation zone.';
  }
  if (name === 'ward' && needsPhysical && isChennai) {
    return form.ward ? '' : 'Choose the ward.';
  }
  if (name === 'pincode' && needsPhysical) {
    const p = sanitizeSingleLine(form.pincode || '');
    if (!p) return '';
    return /^\d{6}$/.test(p) ? '' : 'PIN code must be exactly 6 digits.';
  }
  if (name === 'meeting_url' && needsOnline) {
    return validateHttpsUrl(form.meeting_url) ? '' : 'Enter a valid https:// meeting URL.';
  }
  if (name === 'target_count') {
    const raw = String(form.target_count ?? '').trim();
    if (!raw) return '';
    return /^\d+$/.test(raw) && Number(raw) >= 1 && Number(raw) <= 100000
      ? ''
      : 'Target count must be a positive whole integer (1 or more).';
  }
  if (name === 'assigned_member_ids' && form.assignment_mode === 'selected') {
    return Array.isArray(form.assigned_member_ids) && form.assigned_member_ids.length > 0
      ? ''
      : 'Select at least one linked volunteer or choose "Entire linked roster".';
  }
  return '';
}

export function validateRequestField(name, form, { ownedRefIds = null } = {}) {
  if (name === 'request_type') {
    return PARTNER_REQUEST_TYPES.includes(form.request_type) ? '' : 'Select a request type.';
  }
  if (name === 'subject') {
    const v = sanitizeSingleLine(form.subject || '');
    return v.length >= 5 && v.length <= 120 ? '' : 'Subject must be 5–120 characters.';
  }
  if (name === 'details') {
    const v = sanitizeMultiLine(form.details || '');
    return v.length >= 15 && v.length <= 1500 ? '' : 'Details must be 15–1,500 characters.';
  }
  if (name === 'reference_id') {
    const ref = sanitizeSingleLine(form.reference_id || '');
    if (ref && ownedRefIds && !ownedRefIds.has(ref)) {
      return 'Selected reference must belong to your organisation.';
    }
    return '';
  }
  return '';
}

export function validateAttachmentFile(file) {
  if (!file) return '';
  if (!ALLOWED_ATTACHMENT_TYPES.includes(file.type)) {
    return 'Attachment must be a PNG, JPG, or PDF file.';
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return 'Attachment must be 5 MB or smaller.';
  }
  return '';
}
