const { normalizePhone, sanitizeSingleLine } = require('./collabValidation');

const CERTIFICATE_EVENT_CATEGORIES = [
  'Medical Camp',
  'Award Function',
  'Workshop',
  'Relief Drive',
  'Campaign'
];

function normalizePhoneKey(raw) {
  if (!raw) return '';
  const norm = normalizePhone(String(raw));
  if (norm && norm.e164) return norm.e164;
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  return digits.length === 10 ? `+91${digits}` : `+${digits}`;
}

function phonesMatchNormalized(phoneA, phoneB) {
  const a = normalizePhoneKey(phoneA);
  const b = normalizePhoneKey(phoneB);
  if (!a || !b) return false;
  if (a === b) return true;
  // Handle legacy 10-digit Indian records saved without +91
  const da = a.replace(/\D/g, '');
  const db = b.replace(/\D/g, '');
  return da.length >= 10 && db.length >= 10 && da.slice(-10) === db.slice(-10);
}

function normalizeEventCategory(raw, titleHint = '') {
  const clean = sanitizeSingleLine(String(raw || ''));
  const exact = CERTIFICATE_EVENT_CATEGORIES.find(c => c.toLowerCase() === clean.toLowerCase());
  if (exact) return exact;
  const hint = `${clean} ${titleHint}`.toLowerCase();
  if (/award|chemmal|honour|honor|recognition|felicitation/.test(hint)) return 'Award Function';
  if (/medical|health|blood|camp|clinic/.test(hint)) return 'Medical Camp';
  if (/workshop|training|session|seminar/.test(hint)) return 'Workshop';
  if (/relief|cyclone|flood|rescue|disaster/.test(hint)) return 'Relief Drive';
  return 'Campaign';
}

function buildCertificateDedupKey({ normalizedPhone, eventId, certificateType = 'Participation' }) {
  const phonePart = normalizePhoneKey(normalizedPhone);
  const eventPart = String(eventId || '').trim().toLowerCase();
  const typePart = sanitizeSingleLine(String(certificateType || 'Participation')).toLowerCase();
  return `${phonePart}::${eventPart}::${typePart}`;
}

function importLinkedCertificates(existingList = [], incomingEntries = []) {
  const seenKeys = new Set(
    existingList
      .map(c => c && (c.dedup_key || buildCertificateDedupKey({
        normalizedPhone: c.normalized_phone || c.phone,
        eventId: c.event_id,
        certificateType: c.certificate_type
      })))
      .filter(Boolean)
  );

  const imported = [];
  let skippedDuplicates = 0;

  for (const item of incomingEntries) {
    if (!item || typeof item !== 'object') continue;
    const normalizedPhone = normalizePhoneKey(item.phone || item.volunteer_phone || '');
    const eventId = sanitizeSingleLine(String(item.event_id || item.eventId || ''));
    const eventTitle = sanitizeSingleLine(String(item.event_title || item.eventTitle || ''));
    if (!normalizedPhone || !eventId || !eventTitle) continue;

    if (item.event_category !== undefined && item.event_category !== null && String(item.event_category).trim()) {
      const catClean = sanitizeSingleLine(String(item.event_category));
      if (!CERTIFICATE_EVENT_CATEGORIES.some(c => c.toLowerCase() === catClean.toLowerCase())) {
        return { ok: false, error: `Invalid event_category "${catClean}". Allowed: ${CERTIFICATE_EVENT_CATEGORIES.join(', ')}` };
      }
    }

    const certificateType = sanitizeSingleLine(String(item.certificate_type || item.certificateType || 'Participation')) || 'Participation';
    const dedupKey = buildCertificateDedupKey({ normalizedPhone, eventId, certificateType });

    if (seenKeys.has(dedupKey)) {
      skippedDuplicates += 1;
      continue;
    }
    seenKeys.add(dedupKey);

    const record = {
      id: item.id || `cert_link_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      registration_id: item.registration_id || `reg_link_${eventId}_${normalizedPhone.slice(-6)}`,
      event_id: eventId,
      event_title: eventTitle,
      event_date: sanitizeSingleLine(String(item.event_date || '')),
      event_venue: sanitizeSingleLine(String(item.event_venue || 'Tamil Nadu')) || 'Tamil Nadu',
      event_district: sanitizeSingleLine(String(item.event_district || 'Tamil Nadu')) || 'Tamil Nadu',
      event_category: normalizeEventCategory(item.event_category, eventTitle),
      certificate_type: certificateType,
      volunteer_name: sanitizeSingleLine(String(item.volunteer_name || item.recipient_name || 'Volunteer')),
      volunteer_email: sanitizeSingleLine(String(item.volunteer_email || '')).toLowerCase() || null,
      normalized_phone: normalizedPhone,
      dedup_key: dedupKey,
      image_url: item.image_url ? String(item.image_url).trim() : null,
      name_position: item.name_position || null,
      qr_position: item.qr_position || null,
      published_at: item.published_at || new Date().toISOString()
    };

    existingList.push(record);
    imported.push(record);
  }

  return { ok: true, imported, skipped_duplicates: skippedDuplicates };
}

module.exports = {
  CERTIFICATE_EVENT_CATEGORIES,
  normalizePhoneKey,
  phonesMatchNormalized,
  normalizeEventCategory,
  buildCertificateDedupKey,
  importLinkedCertificates
};
