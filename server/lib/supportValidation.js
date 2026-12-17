// Shared server-side validation for Phase 4: SupportInquiryBox & Support Ticketing.
// Mirrors client/src/lib/supportValidation.js 1:1 with zero external dependencies.

const {
  EMAIL_RE,
  sanitizeSingleLine,
  sanitizeMultiLine,
  normalizePhone,
  validatePhoneNorm
} = require('./collabValidation');

const INQUIRY_TYPES = ['Query', 'Complaint', 'Enquiry'];
const TICKET_STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];
const MAX_SUPPORT_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_SUPPORT_ATTACHMENT_RE = /^data:(image\/(?:png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/=\r\n]+)$/;
const REFERENCE_ID_RE = /^[A-Za-z0-9._:/-]{3,64}$/;

const LEGACY_STATUS_MAP = {
  new: 'Open',
  open: 'Open',
  in_progress: 'In Progress',
  'in progress': 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed'
};

function normalizeTicketStatus(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (TICKET_STATUSES.includes(trimmed)) return trimmed;
  return LEGACY_STATUS_MAP[trimmed.toLowerCase()] || null;
}

function validateSupportAttachment(attachment) {
  if (!attachment) return { ok: true, attachment: null };
  if (typeof attachment !== 'object' || typeof attachment.data !== 'string') {
    return { ok: false, field: 'attachment', error: 'Invalid attachment payload.' };
  }
  const match = attachment.data.match(ALLOWED_SUPPORT_ATTACHMENT_RE);
  if (!match) {
    return { ok: false, field: 'attachment', error: 'Attachment must be a PNG, JPG, WEBP, or PDF file.' };
  }
  const mime = match[1];
  const base64Clean = match[2].replace(/\s+/g, '');
  const buf = Buffer.from(base64Clean, 'base64');
  if (!buf.length || buf.length > MAX_SUPPORT_ATTACHMENT_BYTES) {
    return { ok: false, field: 'attachment', error: 'Attachment must be 5 MB or smaller.' };
  }
  const name = sanitizeSingleLine(attachment.name || 'attachment').slice(0, 120) || 'attachment';
  return {
    ok: true,
    attachment: {
      name,
      mime,
      size: buf.length,
      buffer: buf
    }
  };
}

function validateSupportTicketInput(body = {}, { ownedReferences = null } = {}) {
  const inquiryType = sanitizeSingleLine(body.inquiry_type || body.type || '');
  if (!INQUIRY_TYPES.includes(inquiryType)) {
    return { ok: false, field: 'inquiry_type', error: 'Select a valid ticket type (Query, Complaint, or Enquiry).' };
  }

  const subject = sanitizeSingleLine(body.subject || '');
  if (subject.length < 5 || subject.length > 120) {
    return { ok: false, field: 'subject', error: 'Subject must be 5–120 characters.' };
  }

  const message = sanitizeMultiLine(body.message || '');
  if (message.length < 10 || message.length > 2000) {
    return { ok: false, field: 'message', error: 'Message must be 10–2,000 characters.' };
  }

  const referenceId = sanitizeSingleLine(body.reference_id || '');
  if (referenceId) {
    if (!REFERENCE_ID_RE.test(referenceId)) {
      return { ok: false, field: 'reference_id', error: 'Reference ID format is invalid (3–64 alphanumeric/dash characters).' };
    }
    if (ownedReferences && !ownedReferences.has(referenceId.toUpperCase())) {
      return {
        ok: false,
        status: 403,
        field: 'reference_id',
        error: 'Referenced record does not belong to your account or organisation.'
      };
    }
  }

  let callbackEmail = '';
  const rawEmail = sanitizeSingleLine(body.callback_email || '');
  if (rawEmail) {
    callbackEmail = rawEmail.toLowerCase();
    if (!EMAIL_RE.test(callbackEmail)) {
      return { ok: false, field: 'callback_email', error: 'Enter a valid callback email address.' };
    }
  }

  let callbackPhone = null;
  const rawPhoneInput = body.callback_phone;
  const hasPhoneInput = rawPhoneInput && (
    (typeof rawPhoneInput === 'string' && rawPhoneInput.trim().length > 0) ||
    (typeof rawPhoneInput === 'object' && (rawPhoneInput.nationalNumber || rawPhoneInput.national_number || rawPhoneInput.e164))
  );
  if (hasPhoneInput) {
    const norm = normalizePhone(rawPhoneInput, body.callback_phone_country_code || '+91');
    const phoneErr = validatePhoneNorm(norm, 'callback phone number');
    if (phoneErr) return { ok: false, field: 'callback_phone', error: phoneErr };
    callbackPhone = norm;
  }

  const attCheck = validateSupportAttachment(body.attachment);
  if (!attCheck.ok) return attCheck;

  return {
    ok: true,
    ticket: {
      inquiry_type: inquiryType,
      subject,
      message,
      reference_id: referenceId || null,
      callback_email: callbackEmail || null,
      callback_phone: callbackPhone ? callbackPhone.e164 : null,
      callback_phone_country_code: callbackPhone ? callbackPhone.country_code : null,
      callback_phone_national: callbackPhone ? callbackPhone.national_number : null,
      attachment: attCheck.attachment
    }
  };
}

function validateAdminReplyInput(body = {}) {
  const status = normalizeTicketStatus(body.status || '');
  if (!status) {
    return { ok: false, field: 'status', error: 'Select a valid status (Open, In Progress, Resolved, or Closed).' };
  }
  const reply = sanitizeMultiLine(body.admin_reply || '');
  if ((status === 'Resolved' || status === 'Closed') && (reply.length < 5 || reply.length > 1000)) {
    return { ok: false, field: 'admin_reply', error: 'A resolution note of 5–1,000 characters is required when marking a ticket Resolved or Closed.' };
  }
  if (reply.length > 1000) {
    return { ok: false, field: 'admin_reply', error: 'Reply note must be 1,000 characters or fewer.' };
  }
  return { ok: true, status, admin_reply: reply };
}

module.exports = {
  INQUIRY_TYPES,
  TICKET_STATUSES,
  MAX_SUPPORT_ATTACHMENT_BYTES,
  normalizeTicketStatus,
  validateSupportAttachment,
  validateSupportTicketInput,
  validateAdminReplyInput
};
