export const VERIFICATION_BULK_LIMIT = 25;

export const VERIFICATION_STATUS_META = {
  unverified: { label: 'Pending Verification', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
  verified: { label: 'Verified', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  needs_info: { label: 'Needs Info', cls: 'border-orange-200 bg-orange-50 text-orange-800' },
  rejected: { label: 'Rejected', cls: 'border-rose-200 bg-rose-50 text-rose-700' }
};

export function validateTransitionReason(reason, required) {
  const cleaned = String(reason || '').replace(/<[^>]*>/g, '').trim();
  if (!cleaned) {
    return required ? 'Please provide a reason or note (10–500 characters).' : '';
  }
  if (cleaned.length < 10) return 'Reason / Note must be at least 10 characters.';
  if (cleaned.length > 500) return 'Reason / Note cannot exceed 500 characters.';
  return '';
}

export function formatDurationShort(ms) {
  const abs = Math.abs(Number(ms) || 0);
  const totalMins = Math.floor(abs / 60000);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs >= 48) {
    const days = Math.floor(hrs / 24);
    const remHrs = hrs % 24;
    return remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
  }
  if (hrs > 0) return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  return `${Math.max(1, mins)}m`;
}
