// Shared client configuration for TNV 365 Supporting Membership, Tree Dedication, and 80G Compliance Gate.
// Keep flag & enum values aligned with server/lib/membershipConfig.js.

export const ENABLE_80G_TAX_BENEFIT =
  String(import.meta.env?.VITE_ENABLE_80G_TAX_BENEFIT || '').toLowerCase() === 'true';

export const ENABLE_TNV_365_BANNER =
  String(import.meta.env?.VITE_ENABLE_TNV_365_BANNER || 'true').toLowerCase() !== 'false';

export const SUPPORTING_MEMBERSHIP_PLAN = {
  id: 'tnv_365',
  title: 'Annual Supporting Membership',
  campaign: 'TNV 365',
  amountInr: 365,
  currency: 'INR',
  label: 'Annual Supporting Membership Contribution'
};

export const TREE_PLANTATION_COPY = {
  en: 'A tree will be planted in their name.',
  ta: 'அவர்கள் பெயரில் ஒரு மரம் நடப்படும்.',
  subtext: "Dedicate a tree for yourself or in anyone's name—for any occasion, wish, or tribute."
};

export const TREE_DEDICATION_OCCASIONS = [
  'General Tribute',
  'Birthday',
  'Anniversary',
  'In Memory',
  'Wishes / Congratulations',
  'Appreciation',
  'Other'
];
