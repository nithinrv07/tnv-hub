import { PARTICIPANT_CATEGORIES } from './eventCategories.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const INDIAN_MOBILE_RE = /^[6-9]\d{9}$/;
const HAS_LETTER_RE = /[A-Za-z]/;

export function normalizeParticipantCategory(value) {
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

export function validateCheckoutFeedback(value) {
  const raw = String(value ?? '').trim();
  if (!raw) {
    return { ok: false, error: 'Feedback & experience overview is mandatory.' };
  }
  return { ok: true, error: '' };
}

export function todayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export function normalizeIndianMobile(value) {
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
      error: 'Enter a valid 10-digit Indian mobile number (starting with 6–9).'
    };
  }
  return { ok: true, normalized: tenDigits, error: '' };
}

export function isValidEmail(value) {
  return EMAIL_RE.test(String(value ?? '').trim());
}

export function isValidHttpUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValidImageInput(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return true;
  if (raw.startsWith('data:')) {
    return raw.startsWith('data:image/') && raw.length <= 750000;
  }
  // The event's own stored banner, as the API now sends it (/api/events/:id/banner?v=...)
  if (/^\/api\/events\/[^/?#]+\/banner(\?|$)/.test(raw)) return true;
  return isValidHttpUrl(raw);
}

export function isValidDateStr(value) {
  const raw = String(value ?? '').trim();
  if (!DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTimeStr(value) {
  return TIME_RE.test(String(value ?? '').trim());
}

function parseNonNegInt(value) {
  if (value === '' || value === null || value === undefined) return { ok: true, value: null };
  const s = String(value).trim();
  if (!/^\d+$/.test(s)) return { ok: false, value: null };
  return { ok: true, value: Number(s) };
}

export function validateEventForm(formData = {}, { isEdit = false, minRegisteredCount = 0 } = {}) {
  const errors = {};
  const today = todayIST();

  const title = String(formData.title ?? '').trim();
  if (!title) {
    errors.title = 'Event title is required.';
  } else if (title.length < 3 || title.length > 160) {
    errors.title = 'Event title must be between 3 and 160 characters.';
  }

  if (!String(formData.category ?? '').trim()) {
    errors.category = 'Event category is required.';
  }

  const department = String(formData.department || formData.wing || '').trim();
  if (!department) {
    errors.department = 'TNV department is required.';
  }

  const description = String(formData.description ?? '').trim();
  if (!description) {
    errors.description = 'Description & volunteer agenda is required.';
  } else if (description.length < 10) {
    errors.description = 'Please enter at least 10 characters describing the event agenda.';
  } else if (description.length > 5000) {
    errors.description = 'Description cannot exceed 5000 characters.';
  }

  const district = String(formData.district ?? '').trim();
  if (!district) {
    errors.district = 'District is required.';
  }

  const venue = String(formData.venue ?? '').trim();
  if (!venue) {
    errors.venue = 'Venue / location address is required.';
  } else if (venue.length < 3 || venue.length > 300) {
    errors.venue = 'Venue address must be between 3 and 300 characters.';
  }

  const locationUrl = String(formData.location_url ?? '').trim();
  if (locationUrl && !isValidHttpUrl(locationUrl)) {
    errors.location_url = 'Enter a valid http:// or https:// Google Maps link.';
  }

  const imageUrl = String(formData.image_url || formData.banner_url || '').trim();
  if (imageUrl) {
    if (imageUrl.startsWith('data:') && imageUrl.length > 750000) {
      errors.image_url = 'Uploaded banner image is too large (max ~750 KB). Please compress or choose another image.';
    } else if (!isValidImageInput(imageUrl)) {
      errors.image_url = 'Enter a valid http:// or https:// image URL or upload an image file.';
    }
  }

  const startDate = String(formData.start_date ?? '').trim();
  const statusVal = String(formData.status ?? '').trim();
  if (!startDate) {
    errors.start_date = 'Start date is required.';
  } else if (!isValidDateStr(startDate)) {
    errors.start_date = 'Enter a valid start date.';
  } else if (!isEdit && statusVal !== 'Completed' && startDate < today) {
    errors.start_date = `Start date cannot be in the past (must be ${today} or later).`;
  }

  const endDate = String(formData.end_date ?? '').trim();
  if (endDate) {
    if (!isValidDateStr(endDate)) {
      errors.end_date = 'Enter a valid end date.';
    } else if (isValidDateStr(startDate) && endDate < startDate) {
      errors.end_date = 'End date cannot be earlier than start date.';
    }
  }

  const startTime = String(formData.start_time ?? '').trim();
  const endTime = String(formData.end_time ?? '').trim();
  if (startTime && !isValidTimeStr(startTime)) {
    errors.start_time = 'Enter a valid start time (HH:MM).';
  }
  if (endTime && !isValidTimeStr(endTime)) {
    errors.end_time = 'Enter a valid end time (HH:MM).';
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
    errors.end_time = 'End time must be later than start time on same-day events.';
  }

  const capParsed = parseNonNegInt(formData.capacity);
  if (!capParsed.ok) {
    errors.capacity = 'Capacity must be a whole number (0 for unlimited).';
  } else if (
    isEdit &&
    capParsed.value !== null &&
    capParsed.value > 0 &&
    minRegisteredCount > 0 &&
    capParsed.value < minRegisteredCount
  ) {
    errors.capacity = `Capacity cannot be less than current registered count (${minRegisteredCount}).`;
  }

  if (formData.points !== undefined) {
    const ptsParsed = parseNonNegInt(formData.points);
    if (!ptsParsed.ok || (ptsParsed.value !== null && ptsParsed.value > 10000)) {
      errors.points = 'Completion points must be a whole number between 0 and 10,000.';
    }
  }

  // Organisers validation (min 2 coordinators, valid name + 10-digit Indian phone)
  const organisers = Array.isArray(formData.organisers) ? formData.organisers : [];
  const seenOrgPhones = new Map();
  let validOrganisersCount = 0;

  organisers.forEach((org, index) => {
    const oName = String(org?.name ?? '').trim();
    const oPhone = String(org?.phone ?? '').trim();
    const oEmail = String(org?.email ?? '').trim();
    const rowRequired = index < 2 || Boolean(oName || oPhone || oEmail);

    if (!rowRequired) return;

    let rowValid = true;
    if (!oName) {
      errors[`organisers.${index}.name`] = 'Organiser name is required.';
      rowValid = false;
    } else if (oName.length < 2 || !HAS_LETTER_RE.test(oName)) {
      errors[`organisers.${index}.name`] = 'Enter a valid organiser full name (min 2 characters).';
      rowValid = false;
    }

    const phoneRes = normalizeIndianMobile(oPhone);
    if (!phoneRes.ok) {
      errors[`organisers.${index}.phone`] = phoneRes.error;
      rowValid = false;
    } else if (seenOrgPhones.has(phoneRes.normalized)) {
      errors[`organisers.${index}.phone`] = 'Duplicate phone number — each organiser should have a distinct mobile number.';
      rowValid = false;
    } else {
      seenOrgPhones.set(phoneRes.normalized, index);
    }

    if (oEmail && !isValidEmail(oEmail)) {
      errors[`organisers.${index}.email`] = 'Enter a valid email address.';
      rowValid = false;
    }

    if (rowValid) validOrganisersCount += 1;
  });

  if (validOrganisersCount < 2) {
    errors.organisers = 'At least 2 organisers with valid names and 10-digit mobile numbers are required.';
  }

  // Guests validation (any partially filled row requires a valid guest name)
  const guests = Array.isArray(formData.guests) ? formData.guests : [];
  guests.forEach((guest, index) => {
    const gName = String(guest?.name ?? '').trim();
    const gDesig = String(guest?.designation ?? '').trim();
    const gOrg = String(guest?.organization ?? '').trim();
    if ((gName || gDesig || gOrg) && (!gName || gName.length < 2)) {
      errors[`guests.${index}.name`] = 'Guest name (min 2 characters) is required when adding a guest.';
    }
  });

  const keys = Object.keys(errors);
  return {
    valid: keys.length === 0,
    errors,
    firstError: keys.length > 0 ? errors[keys[0]] : ''
  };
}

export function validateOrganiserQuickEditForm(editForm = {}, minRegisteredCount = 0) {
  const errors = {};

  const title = String(editForm.title ?? '').trim();
  if (!title) {
    errors.title = 'Event title is required.';
  } else if (title.length < 3 || title.length > 160) {
    errors.title = 'Event title must be between 3 and 160 characters.';
  }

  const venue = String(editForm.venue ?? '').trim();
  if (!venue) {
    errors.venue = 'Venue / location address is required.';
  } else if (venue.length < 3 || venue.length > 300) {
    errors.venue = 'Venue must be between 3 and 300 characters.';
  }

  const description = String(editForm.description ?? '').trim();
  if (!description) {
    errors.description = 'Description is required.';
  } else if (description.length < 10 || description.length > 5000) {
    errors.description = 'Description must be between 10 and 5000 characters.';
  }

  const locationUrl = String(editForm.location_url ?? '').trim();
  if (locationUrl && !isValidHttpUrl(locationUrl)) {
    errors.location_url = 'Enter a valid http:// or https:// Google Maps link.';
  }

  const startDate = String(editForm.start_date ?? '').trim();
  const endDate = String(editForm.end_date ?? '').trim();
  if (!startDate || !isValidDateStr(startDate)) {
    errors.start_date = 'Valid start date is required.';
  }
  if (endDate) {
    if (!isValidDateStr(endDate)) {
      errors.end_date = 'Enter a valid end date.';
    } else if (isValidDateStr(startDate) && endDate < startDate) {
      errors.end_date = 'End date cannot be earlier than start date.';
    }
  }

  const startTime = String(editForm.start_time ?? '').trim();
  const endTime = String(editForm.end_time ?? '').trim();
  if (startTime && !isValidTimeStr(startTime)) errors.start_time = 'Invalid start time.';
  if (endTime && !isValidTimeStr(endTime)) errors.end_time = 'Invalid end time.';
  const effectiveEnd = endDate || startDate;
  if (
    startTime &&
    endTime &&
    isValidTimeStr(startTime) &&
    isValidTimeStr(endTime) &&
    effectiveEnd === startDate &&
    endTime <= startTime
  ) {
    errors.end_time = 'End time must be later than start time on same-day events.';
  }

  const capParsed = parseNonNegInt(editForm.capacity);
  if (!capParsed.ok) {
    errors.capacity = 'Capacity must be a whole number (0 for unlimited).';
  } else if (
    capParsed.value !== null &&
    capParsed.value > 0 &&
    minRegisteredCount > 0 &&
    capParsed.value < minRegisteredCount
  ) {
    errors.capacity = `Capacity cannot be less than current registered count (${minRegisteredCount}).`;
  }

  const keys = Object.keys(errors);
  return {
    valid: keys.length === 0,
    errors,
    firstError: keys.length > 0 ? errors[keys[0]] : ''
  };
}

export function validateRegistrationForm(regForm = {}) {
  const errors = {};

  const name = String(regForm.name ?? '').trim();
  if (!name) {
    errors.name = 'Full name is required.';
  } else if (name.length < 2 || name.length > 120 || !HAS_LETTER_RE.test(name)) {
    errors.name = 'Enter a valid full name (at least 2 letters).';
  }

  const primaryPhoneRes = normalizeIndianMobile(regForm.phone);
  if (!primaryPhoneRes.ok) {
    errors.phone = primaryPhoneRes.error;
  }

  const email = String(regForm.email ?? '').trim();
  if (!email) {
    errors.email = 'Email address is required to receive your QR pass.';
  } else if (!isValidEmail(email)) {
    errors.email = 'Enter a valid email address (e.g. name@example.com).';
  }

  const district = String(regForm.district ?? '').trim();
  if (!district) {
    errors.district = 'District is required.';
  }

  const emergencyRaw = String(regForm.emergency_phone ?? '').trim();
  if (emergencyRaw) {
    const emergencyRes = normalizeIndianMobile(emergencyRaw);
    if (!emergencyRes.ok) {
      errors.emergency_phone = emergencyRes.error;
    } else if (primaryPhoneRes.ok && emergencyRes.normalized === primaryPhoneRes.normalized) {
      errors.emergency_phone = 'Emergency phone number cannot be the same as your primary mobile number.';
    }
  }

  const address = String(regForm.address ?? '').trim();
  if (address && (address.length < 5 || address.length > 500)) {
    errors.address = 'If provided, address must be between 5 and 500 characters.';
  }

  const categoryRaw = String(regForm.category ?? regForm.participant_category ?? '').trim();
  if (!categoryRaw) {
    errors.category = 'Please select your category.';
  } else if (normalizeParticipantCategory(categoryRaw) === null) {
    errors.category = 'Select a valid category from the dropdown.';
  }

  const extras = Array.isArray(regForm.extra_members) ? regForm.extra_members : [];
  extras.forEach((m, idx) => {
    const mName = String(m?.name ?? '').trim();
    const mPhone = String(m?.phone ?? '').trim();
    const mEmail = String(m?.email ?? '').trim();
    const mCat = String(m?.category ?? m?.participant_category ?? '').trim();

    if (!mName) {
      errors[`extra_members.${idx}.name`] = 'Member full name is required (or remove empty slot).';
    } else if (mName.length < 2 || !HAS_LETTER_RE.test(mName)) {
      errors[`extra_members.${idx}.name`] = 'Enter a valid full name (at least 2 letters).';
    }

    const mPhoneRes = normalizeIndianMobile(mPhone);
    if (!mPhoneRes.ok) {
      errors[`extra_members.${idx}.phone`] = mPhoneRes.error;
    }

    if (mEmail && !isValidEmail(mEmail)) {
      errors[`extra_members.${idx}.email`] = 'Enter a valid email address.';
    }

    if (!mCat) {
      errors[`extra_members.${idx}.category`] = 'Select a category for this member.';
    } else if (normalizeParticipantCategory(mCat) === null) {
      errors[`extra_members.${idx}.category`] = 'Select a valid category from the dropdown.';
    }
  });

  const keys = Object.keys(errors);
  return {
    valid: keys.length === 0,
    errors,
    firstError: keys.length > 0 ? errors[keys[0]] : ''
  };
}

export function validateLookupPhoneOrTicket(value, { allowTicketId = false } = {}) {
  const raw = String(value ?? '').trim();
  if (!raw) {
    return {
      ok: false,
      error: allowTicketId
        ? 'Enter your 10-digit registered mobile number or Ticket ID (tkt-...).'
        : 'Enter your 10-digit registered mobile number.'
    };
  }
  if (allowTicketId && /^tkt-/i.test(raw)) {
    if (/\s/.test(raw) || raw.length < 8) {
      return { ok: false, error: 'Enter a valid Ticket ID (e.g. tkt-1234-...).' };
    }
    return { ok: true, error: '' };
  }
  const phoneRes = normalizeIndianMobile(raw);
  if (!phoneRes.ok) {
    return { ok: false, error: phoneRes.error };
  }
  return { ok: true, error: '' };
}
