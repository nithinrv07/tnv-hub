// Shared preset templates and merge-tag interpolation for Operations > Email Management.

export const TEMPLATE_PRESETS = {
  announcement: {
    key: 'announcement',
    label: 'Official Announcement',
    badge: 'Official Announcement',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    defaultSubject: 'Important Update from {{ngo_name}}',
    defaultBody:
      'Dear {{name}},\n\nWe are pleased to share an important announcement regarding our upcoming initiatives and community welfare programs.\n\nThank you for your continuous support and dedication to our shared mission.',
    defaultCtaText: 'Visit TNV Portal',
    defaultCtaUrl: 'https://tnv-hub-official.vercel.app'
  },
  urgent_notice: {
    key: 'urgent_notice',
    label: 'Urgent Notice',
    badge: 'Urgent Notice',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    defaultSubject: 'URGENT: Important Notice for All Members - {{ngo_name}}',
    defaultBody:
      'Dear {{name}},\n\nPlease be advised of an urgent matter requiring immediate attention across our organization.\n\nAll members in {{district}} are requested to review these details carefully and follow the instructions provided.',
    defaultCtaText: 'Open Dashboard',
    defaultCtaUrl: 'https://tnv-hub-official.vercel.app/login'
  },
  event_invitation: {
    key: 'event_invitation',
    label: 'Event Invitation',
    badge: 'Event Invitation',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    defaultSubject: 'You are Invited: Upcoming Drive & Meet - {{ngo_name}}',
    defaultBody:
      'Dear {{name}},\n\nYou are cordially invited to participate in our upcoming community drive and volunteer gathering.\n\nDate: Coming Sunday\nVenue: Regional Office / Ground\nFocus: Community action planning for {{district}}.\n\nWe look forward to seeing you there!',
    defaultCtaText: 'View Events',
    defaultCtaUrl: 'https://tnv-hub-official.vercel.app/events'
  },
  member_update: {
    key: 'member_update',
    label: 'Member Update',
    badge: 'Member Notice',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    defaultSubject: 'Membership Information & Portal Access - {{ngo_name}}',
    defaultBody:
      'Dear {{name}},\n\nWe would like to remind you to sign in to your Volunteer Dashboard to view your verified membership status, official ID card, and upcoming tasks.\n\nKeep your profile updated so you receive all regional alerts for {{district}}.',
    defaultCtaText: 'Open Member Dashboard',
    defaultCtaUrl: 'https://tnv-hub-official.vercel.app/login'
  },
  general: {
    key: 'general',
    label: 'General Message',
    badge: 'Community Message',
    badgeClass: 'bg-neutral-100 text-neutral-700 border-neutral-200',
    defaultSubject: 'Message from {{ngo_name}} Leadership',
    defaultBody:
      'Dear {{name}},\n\nWe are writing to express our sincere appreciation for your valuable participation and contribution toward {{ngo_name}}.\n\nTogether, we are making a meaningful impact.',
    defaultCtaText: '',
    defaultCtaUrl: ''
  }
};

export const MERGE_TAGS = [
  { tag: '{{name}}', label: 'Name' },
  { tag: '{{email}}', label: 'Email' },
  { tag: '{{district}}', label: 'District' },
  { tag: '{{constituency}}', label: 'Constituency' },
  { tag: '{{ngo_name}}', label: 'Org Name' },
  { tag: '{{date}}', label: 'Today' }
];

export function interpolateMergeTags(text, recipient = {}) {
  if (!text) return '';
  const formattedDate = new Date().toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata'
  });
  return String(text)
    .replace(/\{\{\s*name\s*\}\}/gi, recipient.name || 'Valued Member')
    .replace(/\{\{\s*email\s*\}\}/gi, recipient.email || '')
    .replace(/\{\{\s*district\s*\}\}/gi, recipient.district || 'your district')
    .replace(/\{\{\s*constituency\s*\}\}/gi, recipient.constituency || 'your constituency')
    .replace(/\{\{\s*(?:ngo_name|trust_name|organization_name)\s*\}\}/gi, 'Tamil Nadu Volunteers')
    .replace(/\{\{\s*date\s*\}\}/gi, formattedDate);
}
