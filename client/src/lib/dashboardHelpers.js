export function canonicalMemberId(profile) {
  if (!profile) return '';
  return String(profile.tnv_id || profile.id || '').trim();
}

export function formatDisplayMemberId(profile) {
  if (!profile) return '—';
  if (profile.tnv_id) return String(profile.tnv_id).trim();
  const raw = String(profile.id || '')
    .replace(/^usr_/i, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(-6)
    .toUpperCase();
  return raw ? `TNV-${raw}` : 'Pending ID';
}

export function getMembershipCtaLabels({ isPaid, paymentHistory = [] }) {
  const hasPriorPaid = Boolean(isPaid) || (Array.isArray(paymentHistory) && paymentHistory.length > 0);
  if (hasPriorPaid) {
    return {
      hasPriorPaid: true,
      actionLabel: 'Renew Membership',
      actionLabelWithAmount: 'Renew Membership (₹365)',
      validityText: (paymentHistory[0] && paymentHistory[0].valid_until) || 'one year from payment',
      validityBadgeText: `Valid until ${(paymentHistory[0] && paymentHistory[0].valid_until) || 'one year from payment'}`
    };
  }
  return {
    hasPriorPaid: false,
    actionLabel: 'Pay Membership Fee (₹365)',
    actionLabelWithAmount: 'Pay Membership Fee (₹365)',
    validityText: 'Membership fee unpaid',
    validityBadgeText: 'Membership fee unpaid'
  };
}

export function hasFresherExperienceMismatch(record) {
  const raw = record?.past_field_work;
  const items = Array.isArray(raw)
    ? raw.filter(Boolean)
    : (typeof raw === 'string' && raw.trim() ? raw.split(',').map(s => s.trim()).filter(Boolean) : []);
  const isFresher = items.some(item => /^fresher$/i.test(String(item).trim()));
  const notes = String(record?.previous_works || record?.previous_experience || '').trim();
  return Boolean(
    isFresher &&
    notes &&
    !/^(fresher|nil|none|na|n\/a)$/i.test(notes) &&
    notes !== items.join(', ')
  );
}
