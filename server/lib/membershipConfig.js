// Shared server configuration and validation for TNV 365 Supporting Membership,
// Tree Plantation Dedication, and the 80G compliance gate.

const { sanitizeSingleLine, sanitizeMultiLine, validatePersonName } = require('./collabValidation');

const ENABLE_80G_TAX_BENEFIT =
  String(process.env.ENABLE_80G_TAX_BENEFIT || '').toLowerCase() === 'true';

const SUPPORTING_MEMBERSHIP_PLAN = Object.freeze({
  id: 'tnv_365',
  title: 'Annual Supporting Membership',
  campaign: 'TNV 365',
  amount_inr: 365,
  currency: 'INR',
  label: 'Annual Supporting Membership Contribution'
});

const TREE_DEDICATION_OCCASIONS = Object.freeze([
  'General Tribute',
  'Birthday',
  'Anniversary',
  'In Memory',
  'Wishes / Congratulations',
  'Appreciation',
  'Other'
]);

const TREE_PLANTATION_COPY = Object.freeze({
  en: 'A tree will be planted in their name.',
  ta: 'அவர்கள் பெயரில் ஒரு மரம் நடப்படும்.',
  subtext: "Dedicate a tree for yourself or in anyone's name—for any occasion, wish, or tribute."
});

/**
 * Validates and normalizes tree plantation dedication input.
 * Validates honoree/occasion fields ONLY when `dedicate_for === 'other'`.
 */
function validateTreeDedication(raw = {}, fallbackHonoreeName = '') {
  const mode = raw.dedicate_for === 'other' ? 'other' : 'self';
  if (mode === 'self') {
    return {
      ok: true,
      dedication: {
        dedicate_for: 'self',
        honoree_name: sanitizeSingleLine(fallbackHonoreeName || ''),
        occasion: '',
        custom_occasion: '',
        note: ''
      }
    };
  }

  const honoreeName = sanitizeSingleLine(raw.honoree_name || '');
  const honoreeErr = validatePersonName(honoreeName, 'Honoree / Dedicatee full name');
  if (honoreeErr) return { ok: false, field: 'honoree_name', error: honoreeErr };

  const occasion = sanitizeSingleLine(raw.occasion || '');
  if (occasion && !TREE_DEDICATION_OCCASIONS.includes(occasion)) {
    return { ok: false, field: 'occasion', error: 'Select a valid dedication occasion.' };
  }

  let customOccasion = '';
  if (occasion === 'Other') {
    customOccasion = sanitizeSingleLine(raw.custom_occasion || '');
    if (customOccasion.length < 2 || customOccasion.length > 50) {
      return { ok: false, field: 'custom_occasion', error: 'Specify the occasion (2–50 characters).' };
    }
  }

  const note = sanitizeMultiLine(raw.note || '');
  if (note.length > 300) {
    return { ok: false, field: 'dedication_note', error: 'Dedication note must be 300 characters or fewer.' };
  }

  return {
    ok: true,
    dedication: {
      dedicate_for: 'other',
      honoree_name: honoreeName,
      occasion: occasion || 'General Tribute',
      custom_occasion: customOccasion,
      note
    }
  };
}

module.exports = {
  ENABLE_80G_TAX_BENEFIT,
  SUPPORTING_MEMBERSHIP_PLAN,
  TREE_DEDICATION_OCCASIONS,
  TREE_PLANTATION_COPY,
  validateTreeDedication
};
