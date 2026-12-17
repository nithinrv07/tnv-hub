// Country dial codes and E.164 phone parsing/formatting utilities (zero-dependency).
// Uses built-in E.164 rules (7–15 digits total; +91 requires 10 digits starting with 6–9)
// instead of `libphonenumber-js` so client & server share identical validation with zero
// server-side npm dependencies (see vercel.json `installCommand: npm ci --prefix client`).

// [ISO2, dialDigits] — ordered India first, common diaspora/partner countries next, then A-Z.
const COUNTRY_DIAL_ENTRIES = [
  ['IN', '91'],
  ['AE', '971'], ['SG', '65'], ['MY', '60'], ['LK', '94'],
  ['US', '1'], ['GB', '44'], ['CA', '1'], ['AU', '61'],
  ['SA', '966'], ['QA', '974'], ['KW', '965'], ['OM', '968'], ['BH', '973'],
  ['AF', '93'], ['AL', '355'], ['DZ', '213'], ['AD', '376'], ['AO', '244'],
  ['AR', '54'], ['AM', '374'], ['AT', '43'], ['AZ', '994'], ['BS', '1242'],
  ['BD', '880'], ['BB', '1246'], ['BY', '375'], ['BE', '32'], ['BZ', '501'],
  ['BJ', '229'], ['BT', '975'], ['BO', '591'], ['BA', '387'], ['BW', '267'],
  ['BR', '55'], ['BN', '673'], ['BG', '359'], ['BF', '226'], ['BI', '257'],
  ['KH', '855'], ['CM', '237'], ['CV', '238'], ['CF', '236'], ['TD', '235'],
  ['CL', '56'], ['CN', '86'], ['CO', '57'], ['KM', '269'], ['CG', '242'],
  ['CD', '243'], ['CR', '506'], ['CI', '225'], ['HR', '385'], ['CU', '53'],
  ['CY', '357'], ['CZ', '420'], ['DK', '45'], ['DJ', '253'], ['DM', '1767'],
  ['DO', '1809'], ['EC', '593'], ['EG', '20'], ['SV', '503'], ['GQ', '240'],
  ['ER', '291'], ['EE', '372'], ['SZ', '268'], ['ET', '251'], ['FJ', '679'],
  ['FI', '358'], ['FR', '33'], ['GA', '241'], ['GM', '220'], ['GE', '995'],
  ['DE', '49'], ['GH', '233'], ['GR', '30'], ['GD', '1473'], ['GT', '502'],
  ['GN', '224'], ['GW', '245'], ['GY', '592'], ['HT', '509'], ['HN', '504'],
  ['HK', '852'], ['HU', '36'], ['IS', '354'], ['ID', '62'], ['IR', '98'],
  ['IQ', '964'], ['IE', '353'], ['IL', '972'], ['IT', '39'], ['JM', '1876'],
  ['JP', '81'], ['JO', '962'], ['KZ', '7'], ['KE', '254'], ['KI', '686'],
  ['KP', '850'], ['KR', '82'], ['KG', '996'], ['LA', '856'], ['LV', '371'],
  ['LB', '961'], ['LS', '266'], ['LR', '231'], ['LY', '218'], ['LI', '423'],
  ['LT', '370'], ['LU', '352'], ['MO', '853'], ['MG', '261'], ['MW', '265'],
  ['MV', '960'], ['ML', '223'], ['MT', '356'], ['MH', '692'], ['MR', '222'],
  ['MU', '230'], ['MX', '52'], ['FM', '691'], ['MD', '373'], ['MC', '377'],
  ['MN', '976'], ['ME', '382'], ['MA', '212'], ['MZ', '258'], ['MM', '95'],
  ['NA', '264'], ['NR', '674'], ['NP', '977'], ['NL', '31'], ['NZ', '64'],
  ['NI', '505'], ['NE', '227'], ['NG', '234'], ['MK', '389'], ['NO', '47'],
  ['PK', '92'], ['PW', '680'], ['PS', '970'], ['PA', '507'], ['PG', '675'],
  ['PY', '595'], ['PE', '51'], ['PH', '63'], ['PL', '48'], ['PT', '351'],
  ['PR', '1787'], ['RE', '262'], ['RO', '40'], ['RU', '7'], ['RW', '250'],
  ['KN', '1869'], ['LC', '1758'], ['VC', '1784'], ['WS', '685'], ['SM', '378'],
  ['ST', '239'], ['SN', '221'], ['RS', '381'], ['SC', '248'], ['SL', '232'],
  ['SK', '421'], ['SI', '386'], ['SB', '677'], ['SO', '252'], ['ZA', '27'],
  ['SS', '211'], ['ES', '34'], ['SD', '249'], ['SR', '597'], ['SE', '46'],
  ['CH', '41'], ['SY', '963'], ['TW', '886'], ['TJ', '992'], ['TZ', '255'],
  ['TH', '66'], ['TL', '670'], ['TG', '228'], ['TO', '676'], ['TT', '1868'],
  ['TN', '216'], ['TR', '90'], ['TM', '993'], ['TV', '688'], ['UG', '256'],
  ['UA', '380'], ['UY', '598'], ['UZ', '998'], ['VU', '678'], ['VA', '379'],
  ['VE', '58'], ['VN', '84'], ['YE', '967'], ['ZM', '260'], ['ZW', '263']
];

const regionNames = typeof Intl !== 'undefined' && Intl.DisplayNames
  ? new Intl.DisplayNames(['en'], { type: 'region' })
  : null;

export const PHONE_COUNTRIES = COUNTRY_DIAL_ENTRIES.map(([iso, dialDigits]) => ({
  iso,
  name: regionNames ? (regionNames.of(iso) || iso) : iso,
  dialDigits,
  dialCode: `+${dialDigits}`
}));

// Longest dial-digit prefixes first so +1242 matches before +1, +971 before +97x, etc.
const DIAL_DIGITS_DESC = [...new Set(COUNTRY_DIAL_ENTRIES.map(([, d]) => d))]
  .sort((a, b) => b.length - a.length);

export function countryForDialCode(dialCode, preferredIso) {
  const digits = String(dialCode || '').replace(/\D/g, '');
  if (!digits) return PHONE_COUNTRIES[0];
  if (preferredIso) {
    const exact = PHONE_COUNTRIES.find(c => c.iso === preferredIso && c.dialDigits === digits);
    if (exact) return exact;
  }
  return PHONE_COUNTRIES.find(c => c.dialDigits === digits) || PHONE_COUNTRIES[0];
}

// Group local digits every 5 digits: "9087293339" -> "90872 93339"
export function formatGrouped5(digits) {
  const clean = String(digits || '').replace(/\D/g, '');
  return clean.replace(/(\d{5})(?=\d)/g, '$1 ');
}

export const EMPTY_PHONE = () => ({
  countryCode: '+91',
  countryIso: 'IN',
  nationalNumber: '',
  e164: ''
});

/**
 * Extracts country dial code (if included) and digits-only national number from
 * typed or pasted input without duplicating '+91' or rejecting valid paste formats.
 */
export function parsePhoneInput(rawValue, currentCountryCode = '+91', currentCountryIso = 'IN') {
  const trimmed = String(rawValue || '').trim();
  const currentDialDigits = String(currentCountryCode || '+91').replace(/\D/g, '') || '91';
  let nextDialDigits = currentDialDigits;
  let nextIso = currentCountryIso || 'IN';
  let digits = trimmed.replace(/\D/g, '');

  const hasIntlPrefix = trimmed.startsWith('+') || trimmed.startsWith('00');
  if (hasIntlPrefix) {
    const intlDigits = trimmed.startsWith('00') ? digits.slice(2) : digits;
    const matchedDial = DIAL_DIGITS_DESC.find(d => intlDigits.startsWith(d));
    if (matchedDial) {
      nextDialDigits = matchedDial;
      const matchedCountry = countryForDialCode(`+${matchedDial}`, matchedDial === currentDialDigits ? currentCountryIso : undefined);
      nextIso = matchedCountry.iso;
      digits = intlDigits.slice(matchedDial.length);
    } else {
      digits = intlDigits;
    }
  } else if (
    currentDialDigits === '91' &&
    digits.length === 12 &&
    digits.startsWith('91') &&
    /^[6-9]/.test(digits.slice(2))
  ) {
    // Handle pasted "919087293339" while +91 is selected
    digits = digits.slice(2);
  } else if (
    currentDialDigits !== '91' &&
    digits.startsWith(currentDialDigits) &&
    digits.length > currentDialDigits.length + 6 &&
    digits.length <= 15
  ) {
    digits = digits.slice(currentDialDigits.length);
  } else if (currentDialDigits === '91' && digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) {
    digits = digits.slice(1);
  }

  const maxNational = Math.max(4, 15 - nextDialDigits.length);
  const nationalNumber = digits.slice(0, maxNational);
  const countryCode = `+${nextDialDigits}`;
  return {
    countryCode,
    countryIso: nextIso,
    nationalNumber,
    e164: nationalNumber ? `${countryCode}${nationalNumber}` : ''
  };
}

export function validatePhoneValue(phone) {
  const countryCode = typeof phone === 'object' && phone ? (phone.countryCode || '+91') : '+91';
  const national = typeof phone === 'object' && phone
    ? String(phone.nationalNumber || '').replace(/\D/g, '')
    : parsePhoneInput(phone).nationalNumber;

  if (!national) return 'Enter a phone number.';
  if (countryCode === '+91') {
    if (!/^[6-9]\d{9}$/.test(national)) {
      return 'Enter a valid 10-digit Indian mobile number starting with 6–9 (e.g. +91 90872 93339).';
    }
    return '';
  }
  const dialDigits = countryCode.replace(/\D/g, '');
  const totalLen = dialDigits.length + national.length;
  if (national.length < 4 || totalLen < 7 || totalLen > 15) {
    return 'Enter a valid international phone number (7–15 digits including country code).';
  }
  return '';
}

export function formatPhoneDisplay(value) {
  if (!value) return '';
  if (typeof value === 'object') {
    if (!value.nationalNumber) return '';
    return `${value.countryCode || '+91'} ${formatGrouped5(value.nationalNumber)}`;
  }
  const parsed = parsePhoneInput(String(value));
  if (!parsed.nationalNumber) return '';
  return `${parsed.countryCode} ${formatGrouped5(parsed.nationalNumber)}`;
}
