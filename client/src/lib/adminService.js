import { api } from './api.js';
import { getToken } from './session.js';

export async function getQueue(params = {}) {
  const token = getToken();
  const query = new URLSearchParams(params).toString();
  return await api(`/api/admin/queue${query ? '?' + query : ''}`, { token });
}

export async function getFollowups() {
  const token = getToken();
  return await api('/api/admin/followups', { token });
}

export async function revealAadhaar(profile_id, admin_password) {
  const token = getToken();
  return await api('/api/admin/reveal-aadhaar', {
    method: 'POST',
    token,
    body: { profile_id, admin_password, master_key: admin_password, require_password: true }
  });
}

export async function logCall({ profile_id, status, outcome, notes, note, callback_at }) {
  const token = getToken();
  return await api('/api/admin/log-call', {
    method: 'POST',
    token,
    body: {
      profile_id,
      status: status || outcome,
      notes: notes !== undefined ? notes : note,
      callback_at
    }
  });
}

export async function getCallLogs(profile_id) {
  const token = getToken();
  return await api(`/api/admin/call-logs?profile_id=${encodeURIComponent(profile_id)}`, { token });
}

export async function getQuestions(active_only = false) {
  const query = active_only ? '?active_only=true' : '';
  return await api(`/api/admin/questions${query}`);
}

export async function saveQuestion(question) {
  const token = getToken();
  const method = question.id ? 'PUT' : 'POST';
  return await api('/api/admin/questions', {
    method,
    token,
    body: question
  });
}

export async function setActiveQuestions(question_ids) {
  const token = getToken();
  return await api('/api/admin/questions/set-active', {
    method: 'POST',
    token,
    body: { active_ids: question_ids, question_ids }
  });
}

export async function toggleQuestionActive(id, active) {
  const token = getToken();
  return await api('/api/admin/questions/toggle-active', {
    method: 'PATCH',
    token,
    body: { id, active }
  });
}

export async function deleteQuestion(id) {
  const token = getToken();
  return await api(`/api/admin/questions?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    token
  });
}

export async function getScores(profile_id) {
  const token = getToken();
  return await api(`/api/admin/scores?profile_id=${encodeURIComponent(profile_id)}`, { token });
}

export async function saveScores({ profile_id, scores, notes = {}, total_score, suggested_role }) {
  const token = getToken();
  let formattedScores = scores;
  if (!Array.isArray(scores) && typeof scores === 'object' && scores !== null) {
    formattedScores = Object.entries(scores).map(([qId, val]) => ({
      question_id: Number(qId),
      score: Number(val),
      note: (notes[qId] || '').trim()
    }));
  }
  return await api('/api/admin/save-scores', {
    method: 'POST',
    token,
    body: { profile_id, scores: formattedScores, total_score, suggested_role }
  });
}

export async function approveApplicant({ profile_id, role, assigned_role, wing_id, assigned_wing, decision, notes }) {
  const token = getToken();
  return await api('/api/admin/approve', {
    method: 'POST',
    token,
    body: {
      profile_id,
      role: role || assigned_role || 'volunteer',
      wing_id: wing_id || null,
      decision,
      notes
    }
  });
}

export async function setMemberBlocked(profile_id, blocked, reason) {
  const token = getToken();
  return await api('/api/admin/members/block', {
    method: 'POST',
    token,
    body: { profile_id, blocked, reason }
  });
}

export async function deleteMember(profile_id) {
  const token = getToken();
  return await api(`/api/admin/members/${encodeURIComponent(profile_id)}`, {
    method: 'DELETE',
    token
  });
}

// Collaboration & partnership applications (separate workflow from volunteers)
export async function getCollabApplications() {
  const token = getToken();
  return await api('/api/admin/collab', { token });
}

// Event Management Functions
export {
  EVENT_STATUSES,
  STATUS_BADGES,
  getEvents,
  getEventById,
  createEvent,
  updateEvent,
  updateEventStatus,
  deleteEvent,
  registerForEvent
} from './eventService.js';

// Task Management Functions
export {
  TASK_STATUSES,
  TASK_PRIORITIES,
  STATUS_CONFIG as TASK_STATUS_CONFIG,
  PRIORITY_CONFIG as TASK_PRIORITY_CONFIG,
  getTasks,
  getVolunteers,
  createTask,
  updateTaskStatus,
  deleteTask
} from './taskService.js';

// Sections and districts the signed-in admin may use (the Master Admin gets everything)
export async function getMyAdminAccess() {
  return await api('/api/admin/my-access', { token: getToken() });
}

// Admin access managed by the Master Admin
export async function getAdminAccessList() {
  return await api('/api/admin/access', { token: getToken() });
}

export async function grantAdminAccess({ profile_id, districts, constituencies = [], modules }) {
  return await api('/api/admin/access', { method: 'POST', token: getToken(), body: { profile_id, districts, constituencies, modules } });
}

export async function revokeAdminAccess(profile_id) {
  return await api(`/api/admin/access?profile_id=${encodeURIComponent(profile_id)}`, { method: 'DELETE', token: getToken() });
}

// Send Message: record of messages sent to members
export async function getSentMessages() {
  return await api('/api/admin/messages', { token: getToken() });
}

export async function logSentMessage(message) {
  return await api('/api/admin/messages', { method: 'POST', token: getToken(), body: message });
}

// ₹365 members: 'food' (food distribution), 'tree' (tree planting) or '' (not assigned)
export async function setMemberProgramme(profile_id, programme) {
  return await api('/api/admin/member-programme', { method: 'POST', token: getToken(), body: { profile_id, programme } });
}

export async function decideCollabApplication({ id, decision, remarks }) {
  const token = getToken();
  return await api('/api/admin/collab/decision', {
    method: 'POST',
    token,
    body: { id, decision, remarks }
  });
}

export async function verifyCollabPartner({ id, is_verified }) {
  return await api('/api/admin/collab/verify', {
    method: 'POST',
    token: getToken(),
    body: { id, is_verified }
  });
}

export async function getCollabRequests() {
  return await api('/api/admin/collab-requests', { token: getToken() });
}

export async function decideCollabRequest({ id, status, admin_notes }) {
  return await api('/api/admin/collab-requests/decision', {
    method: 'POST',
    token: getToken(),
    body: { id, status, admin_notes }
  });
}

export async function getCollabActivities() {
  return await api('/api/admin/collab-activities', { token: getToken() });
}

export async function decideCollabActivity({ id, status, moderation_notes }) {
  return await api('/api/admin/collab-activities/decision', {
    method: 'POST',
    token: getToken(),
    body: { id, status, moderation_notes }
  });
}

// ---- Email (server/routes/mailRoutes.js) ----
export async function getMailStatus() {
  return await api('/api/admin/mail/status', { token: getToken() });
}

export async function getMailLog({ status = '', kind = '' } = {}) {
  const query = new URLSearchParams({ ...(status ? { status } : {}), ...(kind ? { kind } : {}) }).toString();
  return await api(`/api/admin/mail/log${query ? `?${query}` : ''}`, { token: getToken() });
}

export async function sendTestEmail(to) {
  return await api('/api/admin/mail/test', { method: 'POST', token: getToken(), body: { to } });
}

export async function sendBirthdayEmail(profile_id) {
  return await api('/api/admin/mail/birthday', { method: 'POST', token: getToken(), body: { profile_id } });
}

export async function runBirthdayEmails() {
  return await api('/api/admin/mail/birthdays/run', { method: 'POST', token: getToken(), body: {}, timeoutMs: 60000 });
}

export async function flushMailQueue() {
  return await api('/api/admin/mail/flush', { method: 'POST', token: getToken(), body: {}, timeoutMs: 60000 });
}

export async function broadcastEmail({ subject, body, recipient_ids }) {
  return await api('/api/admin/mail/broadcast', { method: 'POST', token: getToken(), body: { subject, body, recipient_ids }, timeoutMs: 60000 });
}

// ---- Operations > Email Management (Communications) ----
export async function getCommunicationDonors() {
  return await api('/api/admin/mail/communications/donors', { token: getToken() });
}

export async function dispatchCommunicationEmail(payload) {
  return await api('/api/admin/mail/communications/dispatch', { method: 'POST', token: getToken(), body: payload, timeoutMs: 120000 });
}

export async function sendCommunicationTestEmail(payload) {
  return await api('/api/admin/mail/communications/test', { method: 'POST', token: getToken(), body: payload, timeoutMs: 60000 });
}

export async function getEmailTemplates() {
  return await api('/api/admin/mail/communications/templates', { token: getToken() });
}

export async function createEmailTemplate(data) {
  return await api('/api/admin/mail/communications/templates', { method: 'POST', token: getToken(), body: data });
}

export async function updateEmailTemplate(id, data) {
  return await api(`/api/admin/mail/communications/templates/${encodeURIComponent(id)}`, { method: 'PUT', token: getToken(), body: data });
}

export async function deleteEmailTemplate(id) {
  return await api(`/api/admin/mail/communications/templates/${encodeURIComponent(id)}`, { method: 'DELETE', token: getToken() });
}

export async function getEmailHistory() {
  return await api('/api/admin/mail/communications/history', { token: getToken() });
}

export async function deleteEmailHistory(id) {
  return await api(`/api/admin/mail/communications/history/${encodeURIComponent(id)}`, { method: 'DELETE', token: getToken() });
}

// ---- Phase 5: Separated Verification Queues & Audit Logs ----
export async function getVerificationQueue(params = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
  const query = new URLSearchParams(clean).toString();
  return await api(`/api/admin/verification-queue${query ? `?${query}` : ''}`, { token: getToken() });
}

export async function transitionVerification({ profile_id, next_status, reason, version, role, wing_id }) {
  return await api('/api/admin/verification/transition', {
    method: 'POST',
    token: getToken(),
    body: { profile_id, next_status, reason, version, role, wing_id }
  });
}

export async function bulkVerifyMembers({ profile_ids, next_status = 'verified', reason, idempotency_key, versions }) {
  return await api('/api/admin/verification/bulk', {
    method: 'POST',
    token: getToken(),
    body: { profile_ids, next_status, reason, idempotency_key, versions }
  });
}

export async function getVerificationAuditLogs({ target_user_id = '', limit = 50 } = {}) {
  const params = new URLSearchParams({ ...(target_user_id ? { target_user_id } : {}), limit: String(limit) }).toString();
  return await api(`/api/admin/verification/audit-logs?${params}`, { token: getToken() });
}

export async function markVerificationNotificationsRead() {
  return await api('/api/admin/verification/notifications/read', { method: 'POST', token: getToken(), body: {} });
}
