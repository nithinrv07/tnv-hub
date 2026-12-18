import { TN_DISTRICTS, PARTICIPANT_CATEGORIES } from './eventCategories.js';
import { normalizeIndianMobile, isValidEmail, normalizeParticipantCategory } from './eventValidation.js';

function normalizeHeader(h) {
  return String(h || '')
    .toLowerCase()
    .replace(/\*/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cleanPhoneDigits(p) {
  const res = normalizeIndianMobile(p);
  return res.ok ? res.normalized : String(p || '').replace(/\D/g, '').slice(-10);
}

/**
 * Generates and downloads a structured Excel (.xlsx) template for bulk event registration.
 * Uses a grouped-row layout: Primary registrant columns + Companion 1..3 columns on the same row.
 */
export async function downloadEventRegistrationTemplate(evt) {
  const XLSX = await import('xlsx');
  const headers = [
    'Full Name *',
    'Phone Number *',
    'Email ID *',
    'District *',
    'Category *',
    'Emergency Phone',
    'Address',
    'Companion 1 Name',
    'Companion 1 Phone',
    'Companion 1 Email',
    'Companion 1 Category',
    'Companion 2 Name',
    'Companion 2 Phone',
    'Companion 2 Email',
    'Companion 2 Category',
    'Companion 3 Name',
    'Companion 3 Phone',
    'Companion 3 Email',
    'Companion 3 Category'
  ];

  const wsData = [headers];
  const ws = XLSX.utils.aoa_to_sheet(wsData);

  // Set readable column widths
  ws['!cols'] = [
    { wch: 24 }, // Full Name *
    { wch: 16 }, // Phone Number *
    { wch: 28 }, // Email ID *
    { wch: 18 }, // District *
    { wch: 22 }, // Category *
    { wch: 16 }, // Emergency Phone
    { wch: 32 }, // Address
    { wch: 22 }, // Companion 1 Name
    { wch: 16 }, // Companion 1 Phone
    { wch: 26 }, // Companion 1 Email
    { wch: 20 }, // Companion 1 Category
    { wch: 22 }, // Companion 2 Name
    { wch: 16 }, // Companion 2 Phone
    { wch: 26 }, // Companion 2 Email
    { wch: 20 }, // Companion 2 Category
    { wch: 22 }, // Companion 3 Name
    { wch: 16 }, // Companion 3 Phone
    { wch: 26 }, // Companion 3 Email
    { wch: 20 }  // Companion 3 Category
  ];

  const validDistricts = (TN_DISTRICTS || []).filter(d => d !== 'All Districts');
  const instructionsData = [
    ['TNV Event Bulk Participant Upload — Instructions'],
    ['Event', evt?.title || 'TNV Event'],
    [''],
    ['Required Columns (*):', 'Full Name *, Phone Number *, Email ID *, District *, Category *'],
    ['Valid Category Values:', PARTICIPANT_CATEGORIES.join(', ')],
    ['Optional Columns:', 'Emergency Phone (must differ from primary Phone Number), Address, Companion Categories (defaults to primary category if omitted)'],
    ['Accompanying Persons:', 'Fill Companion 1/2/3 Name, Phone, Email, and Category on the same row as the primary person. You may also add Companion 4 Name/Phone/Email/Category etc. if needed.'],
    ['Email Dispatch:', 'On upload, individual QR check-in passes are automatically emailed to every valid Email ID (both Primary Registrants and Companions with distinct email IDs).'],
    ['Existing TNV Members:', 'Matching Email ID or 10-digit Phone Number automatically links the person to their existing TNV Member account (and awards volunteer points upon event completion).'],
    ['Duplicates:', 'Rows whose Email ID or Phone Number is already registered for this event will be skipped automatically during upload.'],
    [''],
    ['Sample Row (fill real rows in the "Registrants" tab starting from Row 2):'],
    headers,
    [
      'Karthik Subramanian',
      '9840112233',
      'karthik.s@example.com',
      validDistricts[0] || 'Chennai',
      'Working',
      '9840998877',
      '14 Anna Salai, Guindy, Chennai',
      'Meena Karthik',
      '9840556677',
      'meena.k@example.com',
      'Student',
      '', '', '', '', '', '', '', ''
    ],
    [''],
    ['Valid District Values:'],
    ...validDistricts.map(d => [d])
  ];

  const wsInstructions = XLSX.utils.aoa_to_sheet(instructionsData);
  wsInstructions['!cols'] = [{ wch: 26 }, { wch: 90 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Registrants');
  XLSX.utils.book_append_sheet(wb, wsInstructions, 'Instructions');

  const safeTitle = String(evt?.title || evt?.id || 'event')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .slice(0, 40);
  XLSX.writeFile(wb, `TNV_${safeTitle}_Registration_Template.xlsx`);
}

/**
 * Parses and validates a Master Admin Excel (.xlsx / .xls / .csv) participant upload file.
 * Supports grouped rows (Primary registrant + dynamic Companion N columns) and existing duplicates marking.
 */
export async function parseEventRegistrationSheet(file, existingParticipants = []) {
  const XLSX = await import('xlsx');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });

  // Prefer a sheet named "Registrants", else fall back to the first worksheet
  const targetSheetName =
    wb.SheetNames.find(n => normalizeHeader(n) === 'registrants') ||
    wb.SheetNames[0];

  if (!targetSheetName) {
    throw new Error('The uploaded workbook contains no sheets.');
  }

  const sheet = wb.Sheets[targetSheetName];
  // Use raw: false so Excel numbers/phones don't convert into scientific notation
  const rawRows = XLSX.utils.sheet_to_json(sheet, { raw: false, defval: '' });

  // Build existing event lookup sets for duplicate detection
  const existingEmails = new Set();
  const existingPhones = new Set();
  (existingParticipants || []).forEach(reg => {
    const e = String(reg.volunteer_email || '').trim().toLowerCase();
    const p = cleanPhoneDigits(reg.volunteer_phone);
    if (e) existingEmails.add(e);
    if (p.length >= 10) existingPhones.add(p);
  });

  const seenFileEmails = new Set();
  const seenFilePhones = new Set();

  const parsedRows = [];
  rawRows.forEach((rawRow, idx) => {
    // Check if row is completely blank
    const hasAnyValue = Object.values(rawRow).some(v => String(v || '').trim() !== '');
    if (!hasAnyValue) return;

    const rowNumber = idx + 2; // 1-based header = row 1, first data row = row 2
    const normMap = {};
    const companionsByIndex = new Map();

    Object.entries(rawRow).forEach(([origKey, origVal]) => {
      const val = String(origVal ?? '').trim();
      const nk = normalizeHeader(origKey);
      normMap[nk] = val;

      const compMatch = nk.match(/^companion\s*(\d+)\s*(name|full name|phone|phone number|mobile|email|email id|mail|mail id|category|participant category)$/);
      if (compMatch) {
        const compIdx = parseInt(compMatch[1], 10);
        const fieldKind = compMatch[2];
        if (!companionsByIndex.has(compIdx)) {
          companionsByIndex.set(compIdx, { name: '', phone: '', email: '', category: '' });
        }
        const entry = companionsByIndex.get(compIdx);
        if (fieldKind.includes('name')) entry.name = val;
        else if (fieldKind.includes('phone') || fieldKind.includes('mobile')) entry.phone = val;
        else if (fieldKind.includes('mail')) entry.email = val;
        else if (fieldKind.includes('category')) entry.category = val;
      }
    });

    const name = normMap['full name'] || normMap['name'] || normMap['registrant name'] || '';
    const phone = normMap['phone number'] || normMap['phone'] || normMap['mobile'] || normMap['mobile phone'] || normMap['mobile number'] || '';
    const email = normMap['email id'] || normMap['email'] || normMap['mail id'] || normMap['mail'] || '';
    const district = normMap['district'] || normMap['native district'] || '';
    const rawCategory = normMap['category'] || normMap['participant category'] || '';
    const emergency_phone = normMap['emergency phone'] || normMap['emergency phone number'] || normMap['emergency contact'] || normMap['sos'] || '';
    const address = normMap['address'] || '';

    const extra_members = [];
    Array.from(companionsByIndex.keys())
      .sort((a, b) => a - b)
      .forEach(cIdx => {
        const c = companionsByIndex.get(cIdx);
        if (c.name || c.phone || c.email || c.category) {
          extra_members.push({
            slot: cIdx,
            name: c.name,
            phone: c.phone,
            email: c.email,
            category: c.category
          });
        }
      });

    const errors = [];
    const primaryPhoneRes = normalizeIndianMobile(phone);
    const cleanPhone = primaryPhoneRes.ok ? primaryPhoneRes.normalized : cleanPhoneDigits(phone);
    const cleanEmail = email.toLowerCase();
    const emergencyRes = emergency_phone ? normalizeIndianMobile(emergency_phone) : null;
    const normalizedCategory = rawCategory ? normalizeParticipantCategory(rawCategory) : '';

    if (!name || name.length < 2) errors.push('Valid Full Name required');
    if (!primaryPhoneRes.ok) errors.push(primaryPhoneRes.error);
    if (!email || !isValidEmail(cleanEmail)) errors.push('Valid Email ID required');
    if (!district) errors.push('District required');
    if (rawCategory && normalizedCategory === null) {
      errors.push(`Invalid Category "${rawCategory}" (valid: ${PARTICIPANT_CATEGORIES.join(', ')})`);
    }
    if (emergencyRes && !emergencyRes.ok) {
      errors.push(`Emergency Phone: ${emergencyRes.error}`);
    } else if (emergencyRes && emergencyRes.ok && primaryPhoneRes.ok && emergencyRes.normalized === primaryPhoneRes.normalized) {
      errors.push('Emergency phone must differ from primary phone');
    }

    extra_members.forEach(m => {
      if (!m.name || m.name.length < 2) {
        errors.push(`Companion ${m.slot} requires a valid Name`);
      }
      if (m.phone) {
        const compPhoneRes = normalizeIndianMobile(m.phone);
        if (!compPhoneRes.ok) errors.push(`Companion ${m.slot}: ${compPhoneRes.error}`);
      } else {
        errors.push(`Companion ${m.slot} requires a 10-digit Indian mobile number`);
      }
      if (m.email && !isValidEmail(m.email)) {
        errors.push(`Companion ${m.slot} has invalid email (${m.email})`);
      }
      if (m.category && normalizeParticipantCategory(m.category) === null) {
        errors.push(`Companion ${m.slot} has invalid category (${m.category})`);
      }
    });

    const isExistingDuplicate =
      (cleanEmail && existingEmails.has(cleanEmail)) ||
      (cleanPhone.length >= 10 && existingPhones.has(cleanPhone));
    const isFileDuplicate =
      (cleanEmail && seenFileEmails.has(cleanEmail)) ||
      (cleanPhone.length >= 10 && seenFilePhones.has(cleanPhone));

    let rowStatus = 'ready';
    let skipReason = '';
    if (errors.length > 0) {
      rowStatus = 'invalid';
    } else if (isExistingDuplicate) {
      rowStatus = 'duplicate';
      skipReason = 'Already registered for this event';
    } else if (isFileDuplicate) {
      rowStatus = 'duplicate';
      skipReason = 'Duplicate row inside uploaded Excel file';
    }

    if (rowStatus === 'ready') {
      if (cleanEmail) seenFileEmails.add(cleanEmail);
      if (cleanPhone.length >= 10) seenFilePhones.add(cleanPhone);
    }

    parsedRows.push({
      rowNumber,
      name,
      phone,
      email,
      district,
      category: normalizedCategory || '',
      emergency_phone,
      address,
      extra_members: extra_members.filter(m => m.name).map(({ name: cn, phone: cp, email: ce, category: cc }) => ({
        name: cn,
        phone: cp || phone,
        email: ce || '',
        category: normalizeParticipantCategory(cc) || normalizedCategory || ''
      })),
      attendeeCount: 1 + extra_members.filter(m => m.name).length,
      errors,
      status: rowStatus, // 'ready' | 'duplicate' | 'invalid'
      skipReason
    });
  });

  return {
    sheetName: targetSheetName,
    rows: parsedRows
  };
}
