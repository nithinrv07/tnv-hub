import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { getToken } from '../../lib/session.js';
import { sanitizeMultiLine, sanitizeSingleLine } from '../../lib/collabValidation.js';
import {
  PARTNER_REQUEST_TYPES,
  validateAttachmentFile,
  validateRequestField
} from '../../lib/partnerValidation.js';
import { inputClass } from '../form/FormField.jsx';
import Spinner from '../Spinner.jsx';

const REQ_STATUS_BADGE = {
  Pending: 'border-amber-200 bg-amber-50 text-amber-800',
  Approved: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  Rejected: 'border-rose-200 bg-rose-50 text-rose-800',
  'Needs Info': 'border-blue-200 bg-blue-50 text-blue-800'
};

const EMPTY_REQUEST = () => ({
  request_type: 'Event Support / Approval',
  subject: '',
  details: '',
  reference_id: '',
  attachment: null
});

export default function OrgRequestsTab({ org, members = [], activities = [], onSummaryChange }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState(EMPTY_REQUEST);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const refOptions = useMemo(() => {
    const opts = [];
    if (org?.org_code) opts.push({ value: org.org_code, label: `Organisation (${org.org_code})` });
    activities.forEach(a => opts.push({ value: a.id, label: `${a.activity_type}: ${a.title}` }));
    members.forEach(m => opts.push({ value: m.id, label: `Volunteer: ${m.full_name}${m.tnv_id ? ` (${m.tnv_id})` : ''}` }));
    return opts;
  }, [org?.org_code, activities, members]);

  const ownedRefIds = useMemo(() => new Set(refOptions.map(o => o.value)), [refOptions]);

  const loadRequests = async () => {
    setLoading(true);
    const res = await api('/api/ngo/requests', { token: getToken() });
    setLoading(false);
    if (!res.ok) {
      setError(res.data?.error || 'Could not load requests.');
      return;
    }
    const list = res.data?.requests || [];
    setRequests(list);
    setError('');
    onSummaryChange?.(list);
  };

  useEffect(() => {
    loadRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (key, val) => {
    setForm(prev => ({ ...prev, [key]: val }));
    setErrors(prev => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleFile = e => {
    const file = e.target.files?.[0];
    if (!file) {
      set('attachment', null);
      return;
    }
    const err = validateAttachmentFile(file);
    if (err) {
      setErrors(prev => ({ ...prev, attachment: err }));
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      set('attachment', { name: file.name, type: file.type, size: file.size, data: String(reader.result || '') });
    };
    reader.readAsDataURL(file);
  };

  const focusField = name => {
    const el = document.getElementById(`or-${name}`);
    el?.focus();
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const handleBlur = key => {
    const msg = validateRequestField(key, form, { ownedRefIds });
    setErrors(prev => ({ ...prev, [key]: msg || undefined }));
  };

  const handleSubmit = async e => {
    e.preventDefault();
    if (submitting) return;
    setFormError('');
    setSuccessMsg('');
    const order = ['request_type', 'subject', 'details', 'reference_id'];
    const nextErrs = {};
    order.forEach(k => {
      const msg = validateRequestField(k, form, { ownedRefIds });
      if (msg) nextErrs[k] = msg;
    });
    setErrors(nextErrs);
    const firstBad = order.find(k => nextErrs[k]);
    if (firstBad) {
      focusField(firstBad);
      return;
    }

    setSubmitting(true);
    const res = await api('/api/ngo/requests', {
      method: 'POST',
      token: getToken(),
      body: {
        request_type: form.request_type,
        subject: sanitizeSingleLine(form.subject),
        details: sanitizeMultiLine(form.details),
        reference_id: form.reference_id || '',
        attachment: form.attachment
      }
    });
    setSubmitting(false);

    if (res.ok && res.data?.request) {
      const nextList = [res.data.request, ...requests];
      setRequests(nextList);
      onSummaryChange?.(nextList);
      setForm(EMPTY_REQUEST());
      setSuccessMsg('Request submitted to Tamil Nadu Volunteers. You can track status updates below.');
      return;
    }
    if (res.data?.field && res.data?.error) {
      setErrors({ [res.data.field]: res.data.error });
      focusField(res.data.field);
      return;
    }
    setFormError(res.data?.error || 'Could not submit request. Please review your details.');
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-white p-5 sm:p-6 shadow-sm ring-1 ring-brand-green-tint/80 space-y-5">
        <div>
          <h2 className="font-display text-lg font-bold text-brand-green-dark">Requests to TNV</h2>
          <p className="text-xs text-neutral-muted">
            Coordinate elevated partner access, approved volunteer contact access, event support, or organisation updates with the central TNV team.
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
          <div className="min-w-0">
            <label htmlFor="or-request_type" className="mb-1 block text-sm font-semibold text-neutral-ink">
              Request Type <span className="text-status-no-answer">*</span>
            </label>
            <select
              id="or-request_type"
              value={form.request_type}
              onChange={e => set('request_type', e.target.value)}
              className={inputClass(errors.request_type)}
            >
              {PARTNER_REQUEST_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            {errors.request_type && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.request_type}</p>}
          </div>

          <div className="min-w-0">
            <label htmlFor="or-reference_id" className="mb-1 block text-sm font-semibold text-neutral-ink">
              Related Item <span className="text-xs font-normal text-neutral-500">(Optional)</span>
            </label>
            <select
              id="or-reference_id"
              value={form.reference_id}
              onChange={e => set('reference_id', e.target.value)}
              className={inputClass(errors.reference_id)}
            >
              <option value="">None / General Organisation Request</option>
              {refOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            {errors.reference_id && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.reference_id}</p>}
          </div>

          <div className="sm:col-span-2 min-w-0">
            <label htmlFor="or-subject" className="mb-1 block text-sm font-semibold text-neutral-ink">
              Subject <span className="text-status-no-answer">*</span>
            </label>
            <input
              id="or-subject"
              type="text"
              maxLength={120}
              value={form.subject}
              onChange={e => set('subject', e.target.value)}
              onBlur={() => handleBlur('subject')}
              aria-invalid={Boolean(errors.subject)}
              placeholder="Concise summary of what your organisation needs"
              className={inputClass(errors.subject)}
            />
            {errors.subject && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.subject}</p>}
          </div>

          <div className="sm:col-span-2 min-w-0">
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor="or-details" className="block text-sm font-semibold text-neutral-ink">
                Details <span className="text-status-no-answer">*</span>
              </label>
              <span className="text-xs text-neutral-500 tabular-nums">{form.details.length} / 1500</span>
            </div>
            <textarea
              id="or-details"
              rows={4}
              maxLength={1500}
              value={form.details}
              onChange={e => set('details', e.target.value)}
              onBlur={() => handleBlur('details')}
              aria-invalid={Boolean(errors.details)}
              placeholder="Provide context, timelines, and any justification (e.g. why contact access or event support is required)…"
              className={inputClass(errors.details)}
            />
            {errors.details && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.details}</p>}
          </div>

          <div className="sm:col-span-2 min-w-0">
            <label htmlFor="or-attachment" className="mb-1 block text-sm font-semibold text-neutral-ink">
              Supporting Document <span className="text-xs font-normal text-neutral-500">(Optional · PNG, JPG, or PDF · max 5 MB)</span>
            </label>
            <input
              id="or-attachment"
              type="file"
              accept="image/png,image/jpeg,application/pdf"
              onChange={handleFile}
              className="block w-full text-xs text-neutral-700 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-green-tint file:px-3 file:py-2 file:text-xs file:font-bold file:text-brand-green-dark"
            />
            {form.attachment && (
              <p className="mt-1 text-xs text-emerald-700 font-semibold">
                Attached: {form.attachment.name} ({Math.max(1, Math.round(form.attachment.size / 1024))} KB)
              </p>
            )}
            {errors.attachment && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.attachment}</p>}
          </div>

          {formError && (
            <p role="alert" className="sm:col-span-2 rounded-xl border border-status-no-answer/40 bg-rose-50/60 p-3 text-xs font-semibold text-status-no-answer">
              {formError}
            </p>
          )}
          {successMsg && (
            <p role="status" className="sm:col-span-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
              {successMsg}
            </p>
          )}

          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="btn-primary min-h-tap rounded-xl px-5 py-2.5 text-xs font-bold inline-flex items-center gap-1.5"
            >
              {submitting && <Spinner className="h-3.5 w-3.5" />}
              {submitting ? 'Submitting…' : 'Submit Request to TNV'}
            </button>
          </div>
        </form>
      </section>

      <section className="rounded-2xl bg-white p-5 sm:p-6 shadow-sm ring-1 ring-brand-green-tint/80 space-y-4">
        <h3 className="font-display text-base font-bold text-brand-green-dark">Request History ({requests.length})</h3>
        {error && <p role="alert" className="text-xs font-medium text-rose-700">{error}</p>}
        {loading ? (
          <div className="grid place-items-center py-8"><Spinner className="h-6 w-6 text-brand-green" /></div>
        ) : requests.length === 0 ? (
          <p className="py-8 text-center text-sm text-neutral-500">No requests submitted to TNV yet.</p>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {requests.map(r => (
              <li key={r.id} className="py-4 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[0.6875rem] font-bold text-neutral-700">
                        {r.request_type}
                      </span>
                      <span className={`rounded-full border px-2.5 py-0.5 text-[0.6875rem] font-bold ${REQ_STATUS_BADGE[r.status] || REQ_STATUS_BADGE.Pending}`}>
                        {r.status}
                      </span>
                      {r.reference_id && (
                        <span className="font-mono text-[0.6875rem] text-neutral-500">Ref: {r.reference_id}</span>
                      )}
                    </div>
                    <h4 className="mt-1 font-display text-sm font-bold text-neutral-ink">{r.subject}</h4>
                  </div>
                  <span className="text-xs text-neutral-500">
                    {new Date(r.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                </div>
                <p className="text-sm text-neutral-700 whitespace-pre-line">{r.details}</p>
                {r.attachment?.name && (
                  <p className="text-xs text-neutral-500">Attachment: {r.attachment.name}</p>
                )}
                {r.admin_notes && (
                  <p className="rounded-xl bg-brand-green-tint/30 border border-brand-green/20 px-3 py-2 text-xs text-brand-green-dark">
                    <strong>TNV Response:</strong> {r.admin_notes}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
