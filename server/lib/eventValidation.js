const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const INDIAN_MOBILE_RE = /^[6-9]\d{9}$/;
const HAS_LETTER_RE = /[A-Za-z]/;

const PARTICIPANT_CATEGORIES = [
  'Student',
  'Working',
  'Self-Employed / Business',
  'Homemaker',
  'Retired',
  'Job Seeker / Unemployed',
  'Other'
];

function normalizeParticipantCategory(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const low = raw.toLowerCase();
  const exact = PARTICIPANT_CATEGORIES.find(c => c.toLowerCase() === low);
  if (exact) return exact;
  if (low.includes('student') || low.includes('college') || low.includes('school')) return 'Student';
  if (low === 'employed' || low.includes('working')) return 'Working';
  if (low.includes('self') || low.includes('business') || low.includes('freelance') || low.includes('entrepreneur')) return 'Self-Employed / Business';
  if (low.includes('home') || low.includes('housewife')) return 'Homemaker';
  if (low.includes('retire')) return 'Retired';
  if (low.includes('unemploy') || low.includes('job seek') || low.includes('fresher')) return 'Job Seeker / Unemployed';
  if (low === 'other' || low === 'others') return 'Other';
  return null;
}

function todayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function normalizeIndianMobile(value) {
  const raw = String(value ?? '').trim();
  if (!raw) {
    return { ok: false, normalized: '', error: 'Mobile phone number is required.' };
  }
  const digits = raw.replace(/\D/g, '');
  let tenDigits = digits;
  if (digits.length === 12 && digits.startsWith('91')) {
    tenDigits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    tenDigits = digits.slice(1);
  }
  if (!INDIAN_MOBILE_RE.test(tenDigits)) {
    return {
      ok: false,
      normalized: '',
      error: 'Enter a valid 10-digit Indian mobile number (starting with 6-9).'
    };
  }
  return { ok: true, normalized: tenDigits, error: '' };
}

function isValidEmail(value) {
  return EMAIL_RE.test(String(value ?? '').trim());
}

function isValidHttpUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidImageInput(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return true;
  if (raw.startsWith('data:')) {
    return raw.startsWith('data:image/') && raw.length <= 750000;
  }
  // The event's own stored banner, as the API now sends it (/api/events/:id/banner?v=...)
  if (/^\/api\/events\/[^/?#]+\/banner(\?|$)/.test(raw)) return true;
  return isValidHttpUrl(raw);
}

function isValidDateStr(value) {
  const raw = String(value ?? '').trim();
  if (!DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isValidTimeStr(value) {
  return TIME_RE.test(String(value ?? '').trim());
}

function parseNonNegInt(value) {
  if (value === '' || value === null || value === undefined) return { ok: true, value: null };
  const s = String(value).trim();
  if (!/^\d+$/.test(s)) return { ok: false, value: null };
  return { ok: true, value: Number(s) };
}

/**
 * Validates event creation and update payloads cleanly against agreed rules.
 * Accepts partial updates cleanly on PUT while enforcing format and boundary constraints.
 */
function validateEventCreateOrUpdate(payload = {}, { isEdit = false, existingEvent = null, currentRegisteredCount = 0 } = {}) {
  const fieldErrors = {};
  const today = todayIST();

  const merged = isEdit && existingEvent
    ? { ...existingEvent, ...payload }
    : { ...payload };

  const title = String(merged.title ?? '').trim();
  if (!title) {
    fieldErrors.title = 'Event title is required.';
  } else if (title.length < 3 || title.length > 160) {
    fieldErrors.title = 'Event title must be between 3 and 160 characters.';
  }

  const district = String(merged.district ?? '').trim();
  if (!district) {
    fieldErrors.district = 'District is required.';
  }

  // Require venue & description on create and whenever updated in edit
  if (!isEdit || payload.venue !== undefined) {
    const venue = String(merged.venue ?? '').trim();
    if (!venue) {
      fieldErrors.venue = 'Venue / location address is required.';
    } else if (venue.length < 3 || venue.length > 300) {
      fieldErrors.venue = 'Venue address must be between 3 and 300 characters.';
    }
  }

  if (!isEdit || payload.description !== undefined) {
    const description = String(merged.description ?? '').trim();
    if (!description) {
      fieldErrors.description = 'Description & volunteer agenda is required.';
    } else if (description.length < 10 || description.length > 5000) {
      fieldErrors.description = 'Description must be between 10 and 5000 characters.';
    }
  }

  if (merged.location_url && String(merged.location_url).trim()) {
    if (!isValidHttpUrl(String(merged.location_url).trim())) {
      fieldErrors.location_url = 'Please enter a valid http:// or https:// location URL.';
    }
  }

  const rawImageUrl = String(merged.image_url || merged.banner_url || '').trim();
  if (rawImageUrl) {
    if (rawImageUrl.startsWith('data:') && rawImageUrl.length > 750000) {
      fieldErrors.image_url = 'Uploaded banner image is too large. Please choose a smaller image.';
    } else if (!isValidImageInput(rawImageUrl)) {
      fieldErrors.image_url = 'Banner URL must be a valid http:// or https:// link or image upload.';
    }
  }

  const startDate = String(merged.start_date ?? '').trim();
  const effectiveStatus = String(merged.status ?? '').trim();
  if (startDate) {
    if (!isValidDateStr(startDate)) {
      fieldErrors.start_date = 'Start date must be a valid YYYY-MM-DD date.';
    } else if (!isEdit && effectiveStatus !== 'Completed' && startDate < today) {
      fieldErrors.start_date = `Start date cannot be in the past (must be ${today} or later unless creating a Completed record).`;
    }
  }

  const endDate = String(merged.end_date ?? '').trim();
  if (endDate) {
    if (!isValidDateStr(endDate)) {
      fieldErrors.end_date = 'End date must be a valid YYYY-MM-DD date.';
    } else if (startDate && isValidDateStr(startDate) && endDate < startDate) {
      fieldErrors.end_date = 'End date cannot be earlier than start date.';
    }
  }

  const startTime = String(merged.start_time ?? '').trim();
  const endTime = String(merged.end_time ?? '').trim();
  if (startTime && !isValidTimeStr(startTime)) {
    fieldErrors.start_time = 'Start time must use HH:MM 24-hour format.';
  }
  if (endTime && !isValidTimeStr(endTime)) {
    fieldErrors.end_time = 'End time must use HH:MM 24-hour format.';
  }
  const effectiveEnd = endDate || startDate;
  if (
    startTime &&
    endTime &&
    isValidTimeStr(startTime) &&
    isValidTimeStr(endTime) &&
    effectiveEnd === startDate &&
    endTime <= startTime
  ) {
    fieldErrors.end_time = 'End time must be later than start time on same-day events.';
  }

  if (payload.capacity !== undefined) {
    const capParsed = parseNonNegInt(payload.capacity);
    if (!capParsed.ok) {
      fieldErrors.capacity = 'Capacity must be a non-negative integer (0 for unlimited).';
    } else if (
      isEdit &&
      capParsed.value !== null &&
      capParsed.value > 0 &&
      currentRegisteredCount > 0 &&
      capParsed.value < currentRegisteredCount
    ) {
      fieldErrors.capacity = `Capacity cannot be less than current registered count (${currentRegisteredCount}).`;
    }
  }

  if (payload.points !== undefined) {
    const ptsParsed = parseNonNegInt(payload.points);
    if (!ptsParsed.ok || (ptsParsed.value !== null && ptsParsed.value > 10000)) {
      fieldErrors.points = 'Completion points must be a whole number between 0 and 10,000.';
    }
  }

  if (Array.isArray(payload.organisers)) {
    const seenPhones = new Set();
    let validOrgs = 0;

    payload.organisers.forEach((o, i) => {
      if (!o || !String(o.name || '').trim()) return;
      const oName = String(o.name).trim();
      if (oName.length < 2 || !HAS_LETTER_RE.test(oName)) {
        fieldErrors[`organisers.${i}.name`] = `Organiser #${i + 1} name must be at least 2 characters.`;
      }
      const pRes = normalizeIndianMobile(o.phone);
      if (!pRes.ok) {
        fieldErrors[`organisers.${i}.phone`] = `Organiser #${i + 1}: ${pRes.error}`;
      } else if (seenPhones.has(pRes.normalized)) {
        fieldErrors[`organisers.${i}.phone`] = `Organiser #${i + 1}: duplicate mobile number across coordinators.`;
      } else {
        seenPhones.add(pRes.normalized);
      }
      const oEmail = String(o.email || '').trim();
      if (oEmail && !isValidEmail(oEmail)) {
        fieldErrors[`organisers.${i}.email`] = `Organiser #${i + 1}: enter a valid email address.`;
      }
      validOrgs += 1;
    });

    if (validOrgs < 2) {
      fieldErrors.organisers = 'Rule 4 requires at least 2 organisers with valid names and 10-digit Indian mobile numbers.';
    }
  }

  if (Array.isArray(payload.guests)) {
    payload.guests.forEach((g, i) => {
      if (!g) return;
      const gName = String(g.name || '').trim();
      const gDesig = String(g.designation || '').trim();
      const gOrg = String(g.organization || '').trim();
      if ((gDesig || gOrg) && (!gName || gName.length < 2)) {
        fieldErrors[`guests.${i}.name`] = `Guest #${i + 1} name (min 2 characters) is required.`;
      }
    });
  }

  const keys = Object.keys(fieldErrors);
  if (keys.length > 0) {
    return {
      ok: false,
      field: keys[0],
      error: fieldErrors[keys[0]],
      fieldErrors
    };
  }
  return { ok: true, fieldErrors: {} };
}

/**
 * Validates primary registrant and extra accompanying members.
 */
function validateRegistrationInput(input = {}) {
  const fieldErrors = {};

  const name = String(input.name ?? '').trim();
  if (!name) {
    fieldErrors.name = 'Registrant full name is required.';
  } else if (name.length < 2 || name.length > 120 || !HAS_LETTER_RE.test(name)) {
    fieldErrors.name = 'Registrant name must be at least 2 letters.';
  }

  const email = String(input.email ?? '').trim();
  if (!email) {
    fieldErrors.email = 'A valid email address is required to receive check-in tickets.';
  } else if (!isValidEmail(email)) {
    fieldErrors.email = 'Enter a valid email address.';
  }

  const primaryPhoneRes = normalizeIndianMobile(input.phone);
  if (!primaryPhoneRes.ok) {
    fieldErrors.phone = primaryPhoneRes.error;
  }

  const district = String(input.district ?? '').trim();
  if (!district) {
    fieldErrors.district = 'District is required.';
  }

  const emergencyRaw = String(input.emergency_phone ?? '').trim();
  if (emergencyRaw) {
    const emergencyRes = normalizeIndianMobile(emergencyRaw);
    if (!emergencyRes.ok) {
      fieldErrors.emergency_phone = `Emergency contact: ${emergencyRes.error}`;
    } else if (primaryPhoneRes.ok && emergencyRes.normalized === primaryPhoneRes.normalized) {
      fieldErrors.emergency_phone = 'Emergency phone number cannot be the same as your primary mobile phone number.';
    }
  }

  const address = String(input.address ?? '').trim();
  if (address && (address.length < 5 || address.length > 500)) {
    fieldErrors.address = 'Address must be between 5 and 500 characters if provided.';
  }

  const rawCategory = String(input.participant_category ?? input.category ?? '').trim();
  if (rawCategory && normalizeParticipantCategory(rawCategory) === null) {
    fieldErrors.category = `Select a valid category (${PARTICIPANT_CATEGORIES.join(', ')}).`;
  }

  const rawExtra = Array.isArray(input.extra_members) ? input.extra_members : [];
  rawExtra.forEach((m, idx) => {
    if (!m) return;
    const mName = String(m.name ?? '').trim();
    const mPhone = String(m.phone ?? '').trim();
    const mEmail = String(m.email ?? '').trim();
    const mCat = String(m.category ?? m.participant_category ?? '').trim();
    if (!mName && !mPhone && !mEmail && !mCat) return;

    if (!mName || mName.length < 2 || !HAS_LETTER_RE.test(mName)) {
      fieldErrors[`extra_members.${idx}.name`] = `Accompanying member #${idx + 1} full name (min 2 letters) is required.`;
    }
    const mPhoneRes = normalizeIndianMobile(mPhone);
    if (!mPhoneRes.ok) {
      fieldErrors[`extra_members.${idx}.phone`] = `Accompanying member #${idx + 1}: ${mPhoneRes.error}`;
    }
    if (mEmail && !isValidEmail(mEmail)) {
      fieldErrors[`extra_members.${idx}.email`] = `Accompanying member #${idx + 1} has an invalid email address.`;
    }
    if (mCat && normalizeParticipantCategory(mCat) === null) {
      fieldErrors[`extra_members.${idx}.category`] = `Accompanying member #${idx + 1} has an invalid category.`;
    }
  });

  const keys = Object.keys(fieldErrors);
  if (keys.length > 0) {
    return {
      ok: false,
      field: keys[0],
      error: fieldErrors[keys[0]],
      fieldErrors
    };
  }
  return { ok: true, fieldErrors: {} };
}

module.exports = {
  todayIST,
  normalizeIndianMobile,
  isValidEmail,
  isValidHttpUrl,
  isValidImageInput,
  isValidDateStr,
  isValidTimeStr,
  validateEventCreateOrUpdate,
  validateRegistrationInput,
  PARTICIPANT_CATEGORIES,
  normalizeParticipantCategory
};
