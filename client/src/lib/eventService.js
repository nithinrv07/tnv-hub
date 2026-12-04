import { api } from './api.js';
import { getToken } from './session.js';

export const EVENT_STATUSES = ['Pending Approval', 'Draft', 'Published', 'Ongoing', 'Completed', 'Cancelled', 'Rejected'];

export const STATUS_BADGES = {
  'Pending Approval': {
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-200',
    dot: 'bg-amber-500 animate-pulse'
  },
  Draft: {
    bg: 'bg-neutral-muted/15',
    text: 'text-neutral-ink',
    border: 'border-neutral-muted/30',
    dot: 'bg-neutral-muted'
  },
  Published: {
    bg: 'bg-blue-50',
    text: 'text-blue-800',
    border: 'border-blue-200',
    dot: 'bg-blue-500'
  },
  Ongoing: {
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-300',
    dot: 'bg-emerald-500 animate-pulse'
  },
  Completed: {
    bg: 'bg-purple-50',
    text: 'text-purple-800',
    border: 'border-purple-200',
    dot: 'bg-purple-500'
  },
  Cancelled: {
    bg: 'bg-red-50',
    text: 'text-red-800',
    border: 'border-red-200',
    dot: 'bg-red-500'
  },
  Rejected: {
    bg: 'bg-red-50',
    text: 'text-red-800',
    border: 'border-red-200',
    dot: 'bg-red-500'
  }
};

/**
 * Fetch all events with optional filters: status, district, wing, search, public
 */
export async function getEvents(params = {}) {
  const token = getToken();
  const query = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') {
      query.set(k, v);
    }
  });
  const queryString = query.toString();
  return await api(`/api/events${queryString ? '?' + queryString : ''}`, { token });
}

/**
 * Fetch single event by ID
 */
export async function getEventById(id) {
  const token = getToken();
  return await api(`/api/events/${encodeURIComponent(id)}`, { token });
}

/**
 * Create a new event (Admin / Coordinator)
 */
export async function createEvent(eventData) {
  const token = getToken();
  return await api('/api/events', {
    method: 'POST',
    token,
    body: eventData
  });
}

/**
 * Update an existing event
 */
export async function updateEvent(id, eventData) {
  const token = getToken();
  return await api(`/api/events/${encodeURIComponent(id)}`, {
    method: 'PUT',
    token,
    body: eventData
  });
}

/**
 * Update the lifecycle status of an event
 * (Draft, Published, Ongoing, Completed, Cancelled)
 */
export async function updateEventStatus(id, status) {
  const token = getToken();
  return await api(`/api/events/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    token,
    body: { status }
  });
}

/**
 * Delete an event
 */
export async function deleteEvent(id) {
  const token = getToken();
  return await api(`/api/events/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    token
  });
}

/**
 * Volunteer registers for an event (Authenticated or Visitor with extra members)
 */
export async function registerForEvent(id, registrationData = {}) {
  const token = getToken();
  return await api(`/api/events/${encodeURIComponent(id)}/register`, {
    method: 'POST',
    token,
    body: registrationData
  });
}

/**
 * Review event proposal (Master Admin: approve or reject with reason)
 */
export async function reviewEventProposal(id, action, reason = '') {
  const token = getToken();
  return await api(`/api/events/${encodeURIComponent(id)}/review`, {
    method: 'PATCH',
    token,
    body: { action, reason }
  });
}

/**
 * Scanner Login using temporary credentials (supports universal /api/scanner-login or event-scoped)
 */
export async function scannerLogin(usernameOrId, passwordOrUsername, maybePassword) {
  if (maybePassword !== undefined) {
    const id = usernameOrId;
    const username = passwordOrUsername;
    const password = maybePassword;
    return await api(`/api/events/${encodeURIComponent(id)}/scanner-login`, {
      method: 'POST',
      body: { username, password }
    });
  }
  const username = usernameOrId;
  const password = passwordOrUsername;
  return await api('/api/scanner-login', {
    method: 'POST',
    body: { username, password }
  });
}

/**
 * Check in ticket ID
 */
export async function scannerCheckin(id, ticketId, scannerToken = null) {
  const token = scannerToken || getToken();
  return await api(`/api/events/${encodeURIComponent(id)}/checkin`, {
    method: 'POST',
    token,
    body: { ticket_id: ticketId }
  });
}

/**
 * Toggle checkout desk status
 */
export async function toggleCheckout(id, open, scannerToken = null) {
  const token = scannerToken || getToken();
  return await api(`/api/events/${encodeURIComponent(id)}/checkout-toggle`, {
    method: 'POST',
    token,
    body: { open }
  });
}

/**
 * Toggle whether average star rating is publicly visible on the Events page (Admin only)
 */
export async function toggleEventRatingVisibility(id, show) {
  return await api(`/api/events/${encodeURIComponent(id)}/rating-toggle`, {
    method: 'POST',
    token: getToken(),
    body: { show: Boolean(show) }
  });
}

/**
 * Participant checkout submission (phone, ticket_id, 1-5 rating, feedback)
 */
export async function submitCheckout(id, { phone, ticket_id, rating, feedback }) {
  return await api(`/api/events/${encodeURIComponent(id)}/checkout`, {
    method: 'POST',
    body: { phone, ticket_id, rating, feedback }
  });
}

/**
 * Certificate lookup by phone number or ticket ID
 */
export async function lookupCertificate(id, phoneOrParams) {
  const query = new URLSearchParams();
  if (typeof phoneOrParams === 'string') {
    query.set('phone', phoneOrParams);
  } else if (phoneOrParams && typeof phoneOrParams === 'object') {
    if (phoneOrParams.phone) query.set('phone', phoneOrParams.phone);
    if (phoneOrParams.ticket_id) query.set('ticket_id', phoneOrParams.ticket_id);
  }
  return await api(`/api/events/${encodeURIComponent(id)}/certificates/lookup?${query.toString()}`);
}

/**
 * Post-Event completion report
 */
export async function submitEventReport(id, reportData) {
  const token = getToken();
  return await api(`/api/events/${encodeURIComponent(id)}/report`, {
    method: 'POST',
    token,
    body: reportData
  });
}

export async function getEventReport(id) {
  return await api(`/api/events/${encodeURIComponent(id)}/report`);
}

// Today's date in India as YYYY-MM-DD
export function todayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/**
 * Where an event is in its life, from its status and dates. A published event stays
 * "upcoming" until its date arrives, then it is "live" until the day ends; after its
 * last day it counts as completed even if nobody changed the status.
 * Returns 'draft' | 'upcoming' | 'live' | 'completed' | 'cancelled'.
 */
export function eventPhase(evt) {
  if (!evt) return 'upcoming';
  if (evt.status === 'Draft') return 'draft';
  if (evt.status === 'Cancelled') return 'cancelled';
  if (evt.status === 'Completed') return 'completed';
  const start = String(evt.start_date || '').slice(0, 10);
  const end = String(evt.end_date || evt.start_date || '').slice(0, 10);
  const today = todayIST();
  if (!start) return evt.status === 'Ongoing' ? 'live' : 'upcoming';
  if (end && today > end) return 'completed';
  if (today >= start) return 'live';
  return 'upcoming';
}

export const PHASE_BADGES = {
  draft: { label: 'Draft', ...STATUS_BADGES.Draft },
  upcoming: { label: 'Upcoming', ...STATUS_BADGES.Published },
  live: { label: 'Live', ...STATUS_BADGES.Ongoing },
  completed: { label: 'Completed', ...STATUS_BADGES.Completed },
  cancelled: { label: 'Cancelled', ...STATUS_BADGES.Cancelled }
};

/**
 * Attendance: a registered volunteer marks themself present or absent on the event day
 */
export async function markAttendance(eventId, status) {
  return await api('/api/event-attendance', {
    method: 'POST',
    token: getToken(),
    body: { event_id: eventId, status }
  });
}

export async function getMyAttendance() {
  return await api('/api/event-attendance/mine', { token: getToken() });
}

export async function getEventAttendance(eventId) {
  return await api(`/api/event-attendance?event_id=${encodeURIComponent(eventId)}`, { token: getToken() });
}

/**
 * Fetch roster of registered volunteers for an event (Master Admin / Organiser / Scanner)
 */
export async function getEventParticipants(id, scannerToken = null, { fresh = true } = {}) {
  const token = scannerToken || getToken();
  const qs = fresh ? `?_t=${Date.now()}` : '';
  return await api(`/api/events/${encodeURIComponent(id)}/participants${qs}`, {
    token
  });
}

/**
 * Look up existing event registration QR passes by phone number or ticket_id
 */
export async function lookupEventPasses(id, phoneOrQuery) {
  const params = new URLSearchParams();
  if (phoneOrQuery && typeof phoneOrQuery === 'object') {
    if (phoneOrQuery.ticket_id) params.set('ticket_id', String(phoneOrQuery.ticket_id).trim());
    if (phoneOrQuery.phone) params.set('phone', String(phoneOrQuery.phone).trim());
  } else if (phoneOrQuery) {
    params.set('phone', String(phoneOrQuery).trim());
  }
  return await api(`/api/events/${encodeURIComponent(id)}/pass-lookup?${params.toString()}`);
}

/**
 * Autocomplete search for registered TNV members to assign as event organisers
 */
export async function searchEventOrganisers(query = '') {
  const token = getToken();
  return await api(`/api/events/organisers/search?search=${encodeURIComponent(query)}`, { token });
}

/**
 * Bulk import event registrations from Master Admin Excel upload (chunked batch)
 */
export async function bulkImportEventRegistrations(id, registrations = []) {
  const token = getToken();
  return await api(`/api/events/${encodeURIComponent(id)}/bulk-import`, {
    method: 'POST',
    token,
    body: { registrations }
  });
}
