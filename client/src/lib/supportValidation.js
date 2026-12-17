// Client-side validation & constants for Phase 4: SupportInquiryBox & Ticket Queue.
// Mirrors server/lib/supportValidation.js 1:1.

import { STRICT_EMAIL_RE, sanitizeMultiLine, sanitizeSingleLine } from './collabValidation.js';
import { validatePhoneValue } from './phone.js';

export const INQUIRY_TYPES = ['Query', 'Complaint', 'Enquiry'];
export const TICKET_STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];
export const MAX_SUPPORT_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const ALLOWED_SUPPORT_ATTACHMENT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf'
];
const REFERENCE_ID_RE = /^[A-Za-z0-9._:/-]{3,64}$/;

export function normalizeTicketStatus(raw) {
  const s = String(raw || '').trim();
  if (TICKET_STATUSES.includes(s)) return s;
  const map = { new: 'Open', open: 'Open', in_progress: 'In Progress', 'in progress': 'In Progress', resolved: 'Resolved', closed: 'Closed' };
  return map[s.toLowerCase()] || 'Open';
}

export function validateSupportField(name, form, { ownedReferences = null } = {}) {
  if (name === 'inquiry_type') {
    return INQUIRY_TYPES.includes(form.inquiry_type) ? '' : 'Select a ticket type (Query, Complaint, or Enquiry).';
  }
  if (name === 'subject') {
    const v = sanitizeSingleLine(form.subject || '');
    return v.length >= 5 && v.length <= 120 ? '' : 'Subject must be 5–120 characters.';
  }
  if (name === 'message') {
    const v = sanitizeMultiLine(form.message || '');
    return v.length >= 10 && v.length <= 2000 ? '' : 'Message must be 10–2,000 characters.';
  }
  if (name === 'reference_id') {
    const ref = sanitizeSingleLine(form.reference_id || '');
    if (!ref) return '';
    if (!REFERENCE_ID_RE.test(ref)) return 'Reference ID must be 3–64 alphanumeric or dash characters.';
    if (ownedReferences && ownedReferences.size > 0 && !ownedReferences.has(ref.toUpperCase())) {
      return 'Reference must match one of your own records.';
    }
    return '';
  }
  if (name === 'callback_email') {
    const v = sanitizeSingleLine(form.callback_email || '').toLowerCase();
    if (!v) return '';
    return STRICT_EMAIL_RE.test(v) ? '' : 'Enter a valid callback email address.';
  }
  if (name === 'callback_phone') {
    const p = form.callback_phone;
    const hasInput = p && (
      (typeof p === 'string' && p.trim().length > 0) ||
      (typeof p === 'object' && (p.nationalNumber || p.e164))
    );
    if (!hasInput) return '';
    return validatePhoneValue(p, 'callback phone number');
  }
  return '';
}

export function validateSupportAttachmentFile(file) {
  if (!file) return '';
  if (!ALLOWED_SUPPORT_ATTACHMENT_TYPES.includes(file.type)) {
    return 'Attachment must be a PNG, JPG, WEBP, or PDF file.';
  }
  if (file.size > MAX_SUPPORT_ATTACHMENT_BYTES) {
    return 'Attachment must be 5 MB or smaller.';
  }
  return '';
}
