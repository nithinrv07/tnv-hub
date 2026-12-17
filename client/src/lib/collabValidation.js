import { validatePhoneValue } from './phone.js';

export const ORG_TYPES = [
  'NGO / Trust', 'College', 'University', 'School', 'Company / CSR',
  'Government body', 'Community group', 'Association / Club', 'Other'
];

export const MAX_AUTHORITY_PERSONS = 2;
export const MAX_POC_CONTACTS = 2;

export const STRICT_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NAME_OR_DESIGNATION_RE = /^[\p{L}.\-' ]{2,100}$/u;
const HAS_LETTER_RE = /\p{L}/u;
const REG_NUMBER_RE = /^[A-Za-z0-9/.\-]{2,50}$/;
const STREET_ADDRESS_RE = /^[\p{L}\p{N}\s,./\-\r\n]+$/u;
const HAS_ALNUM_OR_TAMIL_RE = /[A-Za-z0-9\u0B80-\u0BFF]/;

export const AREA_LOCALITY_HELPER = 'Village, panchayat, or neighbourhood name (optional)';

export function validateLocalityName(raw) {
  const v = sanitizeSingleLine(raw || '');
  if (!v) return '';
  if (v.length > 120) return 'Area / Village / Locality can be at most 120 characters.';
  if (!HAS_ALNUM_OR_TAMIL_RE.test(v)) return 'Area / Village / Locality must contain letters or numbers.';
  return '';
}

export function stripUnsafe(val) {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '');
}

export function sanitizeSingleLine(val) {
  return stripUnsafe(val).trim().replace(/\s+/g, ' ');
}

export function sanitizeMultiLine(val) {
  return stripUnsafe(val)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.trim().replace(/[ \t]+/g, ' '))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function validatePersonName(raw, label = 'Full name') {
  const val = sanitizeSingleLine(raw || '');
  if (!val) return `Enter ${label.toLowerCase()}.`;
  if (val.length < 2 || val.length > 100) return `${label} must be 2–100 characters.`;
  if (!NAME_OR_DESIGNATION_RE.test(val) || !HAS_LETTER_RE.test(val)) {
    return `${label} may only contain letters, spaces, dots, hyphens, and apostrophes.`;
  }
  return '';
}

export function normalizeWebsite(raw) {
  const cleaned = sanitizeSingleLine(raw || '');
  if (!cleaned) return { ok: true, value: '' };
  const candidate = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  try {
    const parsed = new URL(candidate);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return { ok: false, value: cleaned, error: 'Website must use http:// or https://.' };
    }
    if (!parsed.hostname || !/\.[A-Za-z]{2,}$/.test(parsed.hostname)) {
      return { ok: false, value: cleaned, error: 'Enter a valid website URL (e.g. https://example.org).' };
    }
    return { ok: true, value: parsed.toString() };
  } catch (_e) {
    return { ok: false, value: cleaned, error: 'Enter a valid website URL (e.g. https://example.org).' };
  }
}

export function getPincodeMismatchWarning({ country, state, districtName, pincode }) {
  if (country !== 'India' || state !== 'Tamil Nadu') return '';
  const pin = String(pincode || '').trim();
  if (!/^\d{6}$/.test(pin)) return '';
  if (!/^6[0-4]\d{4}$/.test(pin)) {
    return 'Note: Tamil Nadu PIN codes typically start with 60–64. Please verify your PIN code.';
  }
  const dist = String(districtName || '').trim().toLowerCase();
  if (dist === 'chennai' && !/^600\d{3}$/.test(pin)) {
    return 'Note: Chennai PIN codes usually start with 600. Please verify this matches your district.';
  }
  const metroAdjacent = ['chennai', 'chengalpattu', 'kanchipuram', 'thiruvallur'];
  if (dist && !metroAdjacent.includes(dist) && /^600\d{3}$/.test(pin)) {
    return `Note: PIN codes starting with 600 usually belong to Chennai metro. Please confirm for ${districtName}.`;
  }
  return '';
}

export function findDuplicateContactWarnings(authorityPersons, pocs, sameAsAuthority) {
  const entries = [];
  authorityPersons.forEach((a, i) => {
    entries.push({ key: `authority_${i}`, label: `Authority Person #${i + 1}`, phone: a.phone?.e164 || '', email: sanitizeSingleLine(a.email || '').toLowerCase() });
  });
  pocs.forEach((p, i) => {
    entries.push({ key: `poc_${i}`, label: i === 0 ? 'Point of Contact' : `Secondary Contact #${i + 1}`, phone: p.phone?.e164 || '', email: sanitizeSingleLine(p.email || '').toLowerCase() });
  });

  const warnings = [];
  const seenPairs = new Set();
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i];
      const b = entries[j];
      if (sameAsAuthority && a.key === 'authority_0' && b.key === 'poc_0') continue;
      if (a.phone && b.phone && a.phone === b.phone) {
        const id = `p:${a.key}:${b.key}`;
        if (!seenPairs.has(id)) {
          seenPairs.add(id);
          warnings.push(`${a.label} and ${b.label} share the same phone number (${a.phone}).`);
        }
      }
      if (a.email && b.email && a.email === b.email) {
        const id = `e:${a.key}:${b.key}`;
        if (!seenPairs.has(id)) {
          seenPairs.add(id);
          warnings.push(`${a.label} and ${b.label} share the same email address (${a.email}).`);
        }
      }
    }
  }
  return warnings;
}

export function validateCollabField(name, { form, logo, authorityPersons, pocs, inTN, abroad, inChennai, residency, currentYear }) {
  if (name === 'logo') return logo ? '' : 'Upload your organisation logo.';
  if (name === 'organisation_name') {
    const v = sanitizeSingleLine(form.organisation_name);
    if (!v) return 'Enter the organisation name.';
    if (v.length < 2 || v.length > 150) return 'Organisation name must be 2–150 characters.';
    return '';
  }
  if (name === 'category') return form.category && ORG_TYPES.includes(form.category) ? '' : 'Select the type of organisation.';
  if (name === 'starting_year') {
    const raw = String(form.starting_year || '').trim();
    const yr = /^\d{4}$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isInteger(yr) || yr < 1800 || yr > currentYear) {
      return `Select a 4-digit starting year between 1800 and ${currentYear}.`;
    }
    return '';
  }
  if (name === 'is_registered') return ['yes', 'no'].includes(form.is_registered) ? '' : 'Select whether your organisation is registered.';
  if (name === 'reg_number') {
    if (form.is_registered !== 'yes') return '';
    const v = sanitizeSingleLine(form.reg_number);
    if (!v) return 'Enter the registration number.';
    if (!REG_NUMBER_RE.test(v)) return 'Registration number must be 2–50 characters (letters, numbers, /, -, . only).';
    return '';
  }
  if (name === 'org_email') {
    const v = sanitizeSingleLine(form.org_email).toLowerCase();
    return STRICT_EMAIL_RE.test(v) ? '' : 'Enter a valid organisation email address (e.g. office@organisation.org).';
  }
  if (name === 'org_phone') return validatePhoneValue(form.org_phone);
  if (name === 'website') {
    const res = normalizeWebsite(form.website);
    return res.ok ? '' : res.error;
  }
  if (name === 'volunteer_strength') {
    const raw = String(form.volunteer_strength || '').replace(/,/g, '').trim();
    if (!raw) return '';
    if (!/^\d+$/.test(raw)) return 'Enter a whole number (digits only).';
    const n = Number(raw);
    if (!Number.isSafeInteger(n) || n < 1 || n > 10000000) return 'Enter a whole number between 1 and 10,000,000.';
    return '';
  }

  // Dynamic Authority Persons & POCs
  const authMatch = name.match(/^authority_(\d+)_(name|designation|phone|email)$/);
  if (authMatch) {
    const entry = authorityPersons[Number(authMatch[1])];
    if (!entry) return '';
    const part = authMatch[2];
    if (part === 'name') return validatePersonName(entry.name, 'Full name');
    if (part === 'designation') return validatePersonName(entry.designation, 'Position / Designation');
    if (part === 'phone') return validatePhoneValue(entry.phone);
    if (part === 'email') return STRICT_EMAIL_RE.test(sanitizeSingleLine(entry.email).toLowerCase()) ? '' : 'Enter a valid email address.';
  }

  const pocMatch = name.match(/^poc_(\d+)_(name|designation|phone|email)$/);
  if (pocMatch) {
    const entry = pocs[Number(pocMatch[1])];
    if (!entry) return '';
    const part = pocMatch[2];
    if (part === 'name') return validatePersonName(entry.name, 'Full name');
    if (part === 'designation') return validatePersonName(entry.designation, 'Designation');
    if (part === 'phone') return validatePhoneValue(entry.phone);
    if (part === 'email') return STRICT_EMAIL_RE.test(sanitizeSingleLine(entry.email).toLowerCase()) ? '' : 'Enter a valid email address.';
  }

  if (name === 'country') return form.country ? '' : 'Select your country.';
  if (name === 'custom_country') return form.country === 'Other' && !sanitizeSingleLine(form.custom_country) ? 'Enter the country.' : '';
  if (name === 'nationality') return abroad && !form.nationality ? 'Select nationality.' : '';
  if (name === 'state') return form.country === 'India' && !form.state ? 'Select your state.' : '';
  if (name === 'home_district') return residency === 'india' && !sanitizeSingleLine(form.home_district) ? 'Enter your district.' : '';
  if (name === 'district_id') return form.district_id ? '' : 'Choose a district.';
  if (name === 'zone') return inChennai && !form.zone ? 'Choose the Chennai Corporation zone.' : '';
  if (name === 'ward') return inChennai && !form.ward ? 'Choose the ward.' : '';
  if (name === 'panchayat') return validateLocalityName(form.panchayat);
  if (name === 'city') {
    const v = sanitizeSingleLine(form.city);
    if (v.length < 2 || v.length > 80 || !HAS_ALNUM_OR_TAMIL_RE.test(v)) {
      return 'Town / City must be 2–80 characters.';
    }
    return '';
  }
  if (name === 'pincode') {
    const v = String(form.pincode || '').trim();
    if (abroad) return /^[A-Za-z0-9 -]{3,10}$/.test(v) ? '' : 'Enter your postal code (3–10 characters).';
    return /^\d{6}$/.test(v) ? '' : 'PIN code must contain exactly 6 digits.';
  }
  if (name === 'address') {
    const v = sanitizeMultiLine(form.address);
    if (v.length < 10 || v.length > 300 || !STREET_ADDRESS_RE.test(v)) {
      return 'Street address must be 10–300 characters (letters, numbers, commas, periods, slashes, hyphens, line breaks).';
    }
    return '';
  }
  if (name === 'interests') return form.interests.length > 0 ? '' : 'Choose at least one area of collaboration.';
  if (name === 'proposal') {
    const v = sanitizeMultiLine(form.proposal);
    return v.length >= 20 && v.length <= 2000 ? '' : 'Describe your proposed initiative (20–2000 characters).';
  }
  if (name === 'participation_type') return ['volunteer', 'membership'].includes(form.participation_type) ? '' : 'Choose Volunteer or Membership.';
  if (name === 'password') return (form.password || '').length >= 6 ? '' : 'Password must be at least 6 characters.';
  if (name === 'confirm_password') return form.confirm_password === form.password ? '' : 'Passwords do not match.';

  return '';
}
