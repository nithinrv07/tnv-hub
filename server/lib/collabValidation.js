// Shared server-side validation, sanitization, and phone normalization for
// Organisation & Institution Registration (/api/collab/register).
// Zero external dependencies so Vercel serverless (which only runs npm ci --prefix client) works out of the box.

const { CHENNAI_ZONES, validateZoneWard } = require('../data/chennaiZones');

// Built-in international E.164 phone validator & parser (zero dependencies).
// Intentionally avoids requiring `libphonenumber-js` on the server because `vercel.json`
// executes `npm ci --prefix client` only and deploys `server/` without `server/node_modules`.
// Validates +91 Indian numbers strictly (10 digits starting with 6-9) and international E.164 (7-15 digits total).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NAME_OR_DESIGNATION_RE = /^[\p{L}.\-' ]{2,100}$/u;
const HAS_LETTER_RE = /\p{L}/u;
const REG_NUMBER_RE = /^[A-Za-z0-9/.\-]{2,50}$/;
const INDIA_PIN_RE = /^\d{6}$/;
const ABROAD_POSTAL_RE = /^[A-Za-z0-9 -]{3,10}$/;
const STREET_ADDRESS_RE = /^[\p{L}\p{N}\s,./\-\r\n]+$/u;
const INDIA_MOBILE_RE = /^[6-9]\d{9}$/;

const ORG_TYPES = [
  'NGO / Trust', 'College', 'University', 'School', 'Company / CSR',
  'Government body', 'Community group', 'Association / Club', 'Other'
];

const MAX_AUTHORITY_PERSONS = 2;
const MAX_POC_CONTACTS = 2;

const DIAL_DIGITS_DESC = [
  '1876', '1869', '1868', '1809', '1787', '1784', '1767', '1758', '1473', '1246', '1242',
  '998', '996', '995', '994', '993', '992', '977', '976', '975', '974', '973', '972',
  '971', '970', '968', '967', '966', '965', '964', '963', '962', '961', '960', '886',
  '880', '856', '855', '853', '852', '850', '692', '691', '688', '686', '685', '680',
  '679', '678', '677', '676', '675', '674', '673', '670', '598', '597', '595', '593',
  '591', '509', '507', '506', '505', '504', '503', '502', '501', '423', '421', '420',
  '389', '387', '386', '385', '382', '381', '380', '379', '378', '377', '376', '375',
  '374', '373', '372', '371', '370', '359', '358', '357', '356', '354', '353', '352',
  '351', '291', '269', '268', '267', '266', '265', '264', '263', '262', '261', '260',
  '258', '257', '256', '255', '254', '253', '252', '251', '250', '249', '248', '245',
  '244', '243', '242', '241', '240', '239', '238', '237', '236', '235', '234', '233',
  '232', '231', '230', '229', '228', '227', '226', '225', '224', '223', '222', '221',
  '220', '218', '216', '213', '212', '211',
  '98', '95', '94', '93', '92', '91', '90', '86', '84', '82', '81', '66', '65', '64',
  '63', '62', '61', '60', '58', '57', '56', '55', '54', '53', '52', '51', '49', '48',
  '47', '46', '45', '44', '43', '41', '40', '39', '36', '34', '33', '32', '31', '30',
  '27', '20', '7', '1'
];

function stripUnsafe(val) {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '');
}

function sanitizeSingleLine(val) {
  return stripUnsafe(val).trim().replace(/\s+/g, ' ');
}

function sanitizeMultiLine(val) {
  return stripUnsafe(val)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.trim().replace(/[ \t]+/g, ' '))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizePhone(input, fallbackCountryCode = '+91') {
  if (input && typeof input === 'object') {
    const rawCc = String(input.country_code || input.countryCode || fallbackCountryCode || '+91').replace(/\D/g, '') || '91';
    const rawNat = String(input.national_number || input.nationalNumber || '').replace(/\D/g, '');
    if (rawNat) {
      const country_code = `+${rawCc}`;
      return { country_code, national_number: rawNat, e164: `${country_code}${rawNat}` };
    }
    if (input.e164 || input.phone) {
      return normalizePhone(input.e164 || input.phone, `+${rawCc}`);
    }
  }
  const raw = typeof input === 'string' ? input.trim() : '';
  const fallbackDigits = String(fallbackCountryCode || '+91').replace(/\D/g, '') || '91';
  if (!raw) return { country_code: `+${fallbackDigits}`, national_number: '', e164: '' };

  let digits = raw.replace(/\D/g, '');
  let dialDigits = fallbackDigits;
  let national = digits;

  if (raw.startsWith('+') || raw.startsWith('00')) {
    const intl = raw.startsWith('00') ? digits.slice(2) : digits;
    const matched = DIAL_DIGITS_DESC.find(d => intl.startsWith(d));
    if (matched) {
      dialDigits = matched;
      national = intl.slice(matched.length);
    } else {
      national = intl;
    }
  } else if (dialDigits === '91' && digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    national = digits.slice(2);
  } else if (dialDigits === '91' && digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) {
    national = digits.slice(1);
  }

  const country_code = `+${dialDigits}`;
  return {
    country_code,
    national_number: national,
    e164: national ? `${country_code}${national}` : ''
  };
}

function validatePhoneNorm(norm, label = 'phone number') {
  if (!norm || !norm.national_number) return `Enter a valid ${label}.`;
  if (norm.country_code === '+91') {
    if (!INDIA_MOBILE_RE.test(norm.national_number)) {
      return `Enter a valid 10-digit Indian ${label} starting with 6–9.`;
    }
    return '';
  }
  const totalDigits = norm.country_code.replace(/\D/g, '').length + norm.national_number.length;
  if (norm.national_number.length < 4 || totalDigits < 7 || totalDigits > 15) {
    return `Enter a valid international ${label} (7–15 digits including country code).`;
  }
  return '';
}

function validatePersonName(val, label = 'Full name') {
  if (!val) return `Enter ${label.toLowerCase()}.`;
  if (val.length < 2 || val.length > 100) return `${label} must be 2–100 characters.`;
  if (!NAME_OR_DESIGNATION_RE.test(val) || !HAS_LETTER_RE.test(val)) {
    return `${label} may only contain letters, spaces, dots, hyphens, and apostrophes.`;
  }
  return '';
}

function normalizeWebsite(raw) {
  const cleaned = sanitizeSingleLine(raw);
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

function normalizeContact(raw = {}) {
  const phoneNorm = normalizePhone(
    raw.phone && typeof raw.phone === 'object'
      ? raw.phone
      : {
          country_code: raw.country_code || raw.countryCode || raw.phone_country_code,
          national_number: raw.national_number || raw.nationalNumber || raw.phone_national,
          e164: raw.phone
        }
  );
  return {
    name: sanitizeSingleLine(raw.name || ''),
    designation: sanitizeSingleLine(raw.designation || ''),
    phone: phoneNorm.e164,
    country_code: phoneNorm.country_code,
    national_number: phoneNorm.national_number,
    email: sanitizeSingleLine(raw.email || '').toLowerCase(),
    _phoneNorm: phoneNorm
  };
}

function serializeContact({ _phoneNorm, ...rest }) {
  return rest;
}

function validateCollabRegistration(body = {}, districts = []) {
  const logo = typeof body.logo === 'string' ? body.logo.trim() : '';
  const logoMatch = logo.match(/^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!logoMatch) {
    return { field: 'logo', error: 'Upload a PNG, JPG or WEBP organisation logo.' };
  }
  const logoBytes = Buffer.from(logoMatch[2], 'base64').length;
  if (logoBytes > 5 * 1024 * 1024) {
    return { field: 'logo', error: 'Organisation logo must be under 5 MB.' };
  }

  const organisation_name = sanitizeSingleLine(body.organisation_name || '');
  if (organisation_name.length < 2 || organisation_name.length > 150) {
    return { field: 'organisation_name', error: 'Organisation name must be 2–150 characters.' };
  }

  const category = sanitizeSingleLine(body.category || '');
  if (!category || !ORG_TYPES.includes(category)) {
    return { field: 'category', error: 'Select a valid type of organisation.' };
  }

  const currentYear = new Date().getFullYear();
  const rawYear = String(body.starting_year ?? '').trim();
  const startYearNum = /^\d{4}$/.test(rawYear) ? parseInt(rawYear, 10) : NaN;
  if (!Number.isInteger(startYearNum) || startYearNum < 1800 || startYearNum > currentYear) {
    return { field: 'starting_year', error: `Starting year must be a 4-digit year between 1800 and ${currentYear}.` };
  }
  const years_running = Math.max(0, currentYear - startYearNum);

  const is_registered = String(body.is_registered || '').trim().toLowerCase();
  if (!['yes', 'no'].includes(is_registered)) {
    return { field: 'is_registered', error: 'Select whether your organisation is registered.' };
  }

  const reg_number = is_registered === 'yes' ? sanitizeSingleLine(body.reg_number || '') : '';
  if (is_registered === 'yes' && !REG_NUMBER_RE.test(reg_number)) {
    return { field: 'reg_number', error: 'Registration number must be 2–50 characters (letters, numbers, /, -, . only).' };
  }

  const org_email = sanitizeSingleLine(body.org_email || '').toLowerCase();
  if (!EMAIL_RE.test(org_email)) {
    return { field: 'org_email', error: 'Enter a valid organisation email address.' };
  }

  const orgPhoneNorm = normalizePhone(
    body.org_phone_country_code || body.org_phone_national
      ? { country_code: body.org_phone_country_code, national_number: body.org_phone_national, e164: body.org_phone }
      : body.org_phone
  );
  const orgPhoneErr = validatePhoneNorm(orgPhoneNorm, 'organisation phone number');
  if (orgPhoneErr) return { field: 'org_phone', error: orgPhoneErr };

  const websiteRes = normalizeWebsite(body.website || '');
  if (!websiteRes.ok) return { field: 'website', error: websiteRes.error };

  let volunteer_strength = null;
  if (body.volunteer_strength !== undefined && body.volunteer_strength !== null && String(body.volunteer_strength).trim() !== '') {
    const rawCount = String(body.volunteer_strength).replace(/,/g, '').trim();
    if (!/^\d+$/.test(rawCount)) {
      return { field: 'volunteer_strength', error: 'People count must be a whole number.' };
    }
    const countNum = Number(rawCount);
    if (!Number.isSafeInteger(countNum) || countNum < 1 || countNum > 10000000) {
      return { field: 'volunteer_strength', error: 'People count must be between 1 and 10,000,000.' };
    }
    volunteer_strength = countNum;
  }

  // Authority Persons (1..MAX_AUTHORITY_PERSONS)
  const rawAuthorities = Array.isArray(body.authority_persons) && body.authority_persons.length
    ? body.authority_persons
    : [{
        name: body.chairperson_name,
        designation: body.chairperson_designation,
        phone: body.chairperson_phone,
        country_code: body.chairperson_phone_country_code,
        national_number: body.chairperson_phone_national,
        email: body.chairperson_email
      }];

  if (rawAuthorities.length > MAX_AUTHORITY_PERSONS) {
    return { field: 'authority_0_name', error: `At most ${MAX_AUTHORITY_PERSONS} authority persons are allowed.` };
  }
  const authority_persons = rawAuthorities.map(normalizeContact);
  for (let i = 0; i < authority_persons.length; i++) {
    const a = authority_persons[i];
    const nameErr = validatePersonName(a.name, 'Full name');
    if (nameErr) return { field: `authority_${i}_name`, error: nameErr };
    const desErr = validatePersonName(a.designation, 'Position / Designation');
    if (desErr) return { field: `authority_${i}_designation`, error: desErr };
    const phErr = validatePhoneNorm(a._phoneNorm, 'phone number');
    if (phErr) return { field: `authority_${i}_phone`, error: phErr };
    if (!EMAIL_RE.test(a.email)) {
      return { field: `authority_${i}_email`, error: 'Enter a valid email address.' };
    }
  }

  // Point of Contact & Optional Secondary / Nodal Contact (1..MAX_POC_CONTACTS)
  const same_as_authority = Boolean(body.same_as_authority);
  const hasArrayPocs = Array.isArray(body.pocs) && body.pocs.length > 0;
  let rawPocs;
  if (hasArrayPocs) {
    rawPocs = body.pocs;
  } else {
    rawPocs = [{
      name: body.poc_name,
      designation: body.poc_designation,
      phone: body.poc_phone,
      country_code: body.poc_phone_country_code,
      national_number: body.poc_phone_national,
      email: body.poc_email
    }];
    if (Array.isArray(body.additional_pocs) && body.additional_pocs.length) {
      rawPocs.push(...body.additional_pocs);
    } else if (body.nodal_person && typeof body.nodal_person === 'object') {
      const n = normalizeContact(body.nodal_person);
      if (n.name || n.designation || n.phone || n.email) rawPocs.push(body.nodal_person);
    }
  }
  if (rawPocs.length > MAX_POC_CONTACTS) {
    return { field: 'poc_0_name', error: `At most ${MAX_POC_CONTACTS} points of contact are allowed.` };
  }
  const pocs = rawPocs.map(normalizeContact);
  for (let i = 0; i < pocs.length; i++) {
    const p = pocs[i];
    const pocKey = (suffix) => (!hasArrayPocs && i === 0 ? `poc_${suffix}` : `poc_${i}_${suffix}`);
    const nameErr = validatePersonName(p.name, 'Full name');
    if (nameErr) return { field: pocKey('name'), error: nameErr };
    const desErr = validatePersonName(p.designation, 'Designation');
    if (desErr) return { field: pocKey('designation'), error: desErr };
    const phErr = validatePhoneNorm(p._phoneNorm, 'mobile number');
    if (phErr) return { field: pocKey('phone'), error: phErr };
    if (!EMAIL_RE.test(p.email)) {
      return { field: pocKey('email'), error: 'Enter a valid email address.' };
    }
  }

  // Location
  const country = sanitizeSingleLine(body.country || '') || 'India';
  const residency = ['tamil_nadu', 'india', 'abroad'].includes(body.residency)
    ? body.residency
    : (country !== 'India' ? 'abroad' : (sanitizeSingleLine(body.state || '') === 'Tamil Nadu' ? 'tamil_nadu' : 'india'));
  const abroad = residency === 'abroad';
  const inTN = residency === 'tamil_nadu';

  const nationality = abroad ? sanitizeSingleLine(body.nationality || '') : '';
  if (abroad && !nationality) {
    return { field: 'nationality', error: 'Select nationality.' };
  }

  const state = sanitizeSingleLine(body.state || '');
  if (country === 'India' && !state) {
    return { field: 'state', error: 'Select your state.' };
  }

  const home_district = sanitizeSingleLine(body.home_district || '');
  if (residency === 'india' && !home_district) {
    return { field: 'home_district', error: 'Enter your district.' };
  }

  const districtIdNum = body.district_id ? parseInt(body.district_id, 10) : null;
  const matchedDistrict = districtIdNum ? districts.find(d => d.id === districtIdNum) : null;
  const district_name = sanitizeSingleLine(body.district_name || '') || (matchedDistrict ? matchedDistrict.name : '');
  if (!district_name) {
    return { field: 'district_id', error: 'Choose a district.' };
  }

  let zone = null;
  let zone_name = '';
  let ward = null;
  if (district_name.toLowerCase() === 'chennai' && (!body.residency || residency === 'tamil_nadu')) {
    const problem = validateZoneWard(body.zone, body.ward);
    if (problem) return problem;
    const z = CHENNAI_ZONES.find(item => item.no === Number(body.zone));
    zone = z.no;
    zone_name = z.name;
    ward = Number(body.ward);
  }

  const assembly_constituency = inTN ? sanitizeSingleLine(body.assembly_constituency || '') : '';
  const panchayat = inTN ? sanitizeSingleLine(body.panchayat || '') : '';
  if (panchayat && (panchayat.length > 120 || !/[A-Za-z0-9\u0B80-\u0BFF]/.test(panchayat))) {
    return { field: 'panchayat', error: 'Area / Village / Locality must contain letters or numbers (max 120 characters).' };
  }

  const city = sanitizeSingleLine(body.city || '');
  if (city.length < 2 || city.length > 80 || !/[A-Za-z0-9\u0B80-\u0BFF]/.test(city)) {
    return { field: 'city', error: 'Town / City must be 2–80 characters.' };
  }

  const pincode = sanitizeSingleLine(body.pincode || '');
  if (abroad) {
    if (!ABROAD_POSTAL_RE.test(pincode)) {
      return { field: 'pincode', error: 'Enter a valid postal code (3–10 characters).' };
    }
  } else if (!INDIA_PIN_RE.test(pincode)) {
    return { field: 'pincode', error: 'PIN code must contain exactly 6 digits.' };
  }

  const address = sanitizeMultiLine(body.address || '');
  if (address.length < 10 || address.length > 300 || !STREET_ADDRESS_RE.test(address)) {
    return {
      field: 'address',
      error: 'Street address must be 10–300 characters using letters, numbers, commas, periods, slashes, hyphens, and line breaks.'
    };
  }

  const interests = Array.isArray(body.interests)
    ? body.interests.map(sanitizeSingleLine).filter(Boolean).slice(0, 30)
    : [];
  if (interests.length === 0) {
    return { field: 'interests', error: 'Choose at least one area of collaboration.' };
  }

  const proposal = sanitizeMultiLine(body.proposal || '');
  if (proposal.length < 20 || proposal.length > 2000) {
    return { field: 'proposal', error: 'Proposed initiative must be between 20 and 2000 characters.' };
  }

  if (!['volunteer', 'membership'].includes(body.participation_type)) {
    return { field: 'participation_type', error: 'Choose Volunteer or Membership.' };
  }

  if (typeof body.password !== 'string' || body.password.length < 6) {
    return { field: 'password', error: 'Password must be at least 6 characters.' };
  }

  const cleanAuthorities = authority_persons.map(serializeContact);
  const cleanPocs = pocs.map(serializeContact);
  const primaryAuthority = cleanAuthorities[0];
  const primaryPoc = cleanPocs[0];
  const secondaryPoc = cleanPocs[1] || null;

  return {
    ok: true,
    org: {
      organisation_name,
      category,
      is_registered,
      reg_number,
      starting_year: startYearNum,
      years_running,
      website: websiteRes.value,
      org_email,
      org_phone: orgPhoneNorm.e164,
      org_phone_country_code: orgPhoneNorm.country_code,
      org_phone_national: orgPhoneNorm.national_number,
      authority_persons: cleanAuthorities,
      chairperson_name: primaryAuthority.name,
      chairperson_designation: primaryAuthority.designation,
      chairperson_phone: primaryAuthority.phone,
      chairperson_phone_country_code: primaryAuthority.country_code,
      chairperson_phone_national: primaryAuthority.national_number,
      chairperson_email: primaryAuthority.email,
      same_as_authority,
      pocs: cleanPocs,
      poc_name: primaryPoc.name,
      poc_designation: primaryPoc.designation,
      poc_phone: primaryPoc.phone,
      poc_phone_country_code: primaryPoc.country_code,
      poc_phone_national: primaryPoc.national_number,
      poc_email: primaryPoc.email,
      additional_pocs: cleanPocs.slice(1),
      nodal_person: secondaryPoc,
      nodal_name: secondaryPoc ? secondaryPoc.name : '',
      nodal_designation: secondaryPoc ? secondaryPoc.designation : '',
      nodal_phone: secondaryPoc ? secondaryPoc.phone : '',
      nodal_email: secondaryPoc ? secondaryPoc.email : '',
      additional_nodal_persons: cleanPocs.slice(2),
      residency,
      country,
      nationality,
      state,
      home_district,
      district_id: districtIdNum,
      district_name,
      zone,
      zone_name,
      ward,
      assembly_constituency,
      panchayat,
      city,
      pincode,
      address,
      volunteer_strength,
      participation_type: body.participation_type,
      interests,
      proposal,
      email: org_email
    },
    logo
  };
}

module.exports = {
  EMAIL_RE,
  ORG_TYPES,
  MAX_AUTHORITY_PERSONS,
  MAX_POC_CONTACTS,
  sanitizeSingleLine,
  sanitizeMultiLine,
  normalizePhone,
  validatePhoneNorm,
  validatePersonName,
  normalizeWebsite,
  validateCollabRegistration
};
