import { useCallback, useEffect, useMemo, useState } from 'react';
import { EMPTY_PHONE, parsePhoneInput } from '../lib/phone.js';
import { sanitizeMultiLine, sanitizeSingleLine } from '../lib/collabValidation.js';
import {
  INQUIRY_TYPES,
  validateSupportAttachmentFile,
  validateSupportField
} from '../lib/supportValidation.js';
import {
  downloadSupportAttachment,
  getUnifiedSupportTickets,
  submitSupportTicket
} from '../lib/supportService.js';
import { inputClass } from './form/FormField.jsx';
import PhoneInput from './form/PhoneInput.jsx';
import Spinner from './Spinner.jsx';

const STATUS_BADGE = {
  Open: 'border-amber-200 bg-amber-50 text-amber-800',
  'In Progress': 'border-sky-200 bg-sky-50 text-sky-800',
  Resolved: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  Closed: 'border-neutral-300 bg-neutral-100 text-neutral-700'
};

function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function emptyForm(user) {
  return {
    inquiry_type: 'Query',
    subject: '',
    message: '',
    reference_id: '',
    callback_email: user?.email || '',
    callback_phone: user?.phone ? parsePhoneInput(String(user.phone)) : EMPTY_PHONE(),
    attachment: null
  };
}

function SupportInquiryPanel({
  user,
  referenceOptions = [],
  title = 'Queries, Complaints & Enquiries',
  subtitle = 'Submit a question, complaint, or enquiry to TNV and track live responses.',
  onTicketsLoaded,
  idPrefix = 'sup'
}) {
  const [view, setView] = useState('submit'); // 'submit' | 'history'
  const [tickets, setTickets] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState('');

  const [form, setForm] = useState(() => emptyForm(user));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [createdBanner, setCreatedBanner] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const ownedReferences = useMemo(() => {
    const s = new Set();
    referenceOptions.forEach(o => {
      if (o?.value) s.add(String(o.value).trim().toUpperCase());
    });
    if (user?.id) s.add(String(user.id).trim().toUpperCase());
    if (user?.tnv_id) s.add(String(user.tnv_id).trim().toUpperCase());
    if (user?.org_code) s.add(String(user.org_code).trim().toUpperCase());
    return s;
  }, [referenceOptions, user?.id, user?.tnv_id, user?.org_code]);

  const loadTickets = useCallback(async () => {
    setLoadingList(true);
    setListError('');
    const res = await getUnifiedSupportTickets();
    setLoadingList(false);
    if (!res.ok) {
      setListError(res.error || 'Could not load ticket history.');
      return;
    }
    const items = res.items || [];
    setTickets(items);
    onTicketsLoaded?.(items);
  }, [onTicketsLoaded]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const set = (key, val) => {
    setForm(prev => ({ ...prev, [key]: val }));
    setErrors(prev => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleBlur = key => {
    const msg = validateSupportField(key, form, { ownedReferences });
    setErrors(prev => ({ ...prev, [key]: msg || undefined }));
  };

  const handleFile = e => {
    const file = e.target.files?.[0];
    if (!file) {
      set('attachment', null);
      return;
    }
    const err = validateSupportAttachmentFile(file);
    if (err) {
      setErrors(prev => ({ ...prev, attachment: err }));
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      set('attachment', {
        name: file.name,
        type: file.type,
        size: file.size,
        data: String(reader.result || '')
      });
    };
    reader.readAsDataURL(file);
  };

  const focusField = key => {
    const el = document.getElementById(`${idPrefix}-${key}`);
    el?.focus();
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const handleSubmit = async e => {
    e.preventDefault();
    if (submitting) return;
    setFormError('');
    setCreatedBanner('');

    const order = ['inquiry_type', 'subject', 'message', 'reference_id', 'callback_email', 'callback_phone'];
    const nextErrs = {};
    order.forEach(k => {
      const msg = validateSupportField(k, form, { ownedReferences });
      if (msg) nextErrs[k] = msg;
    });
    setErrors(nextErrs);
    const firstBad = order.find(k => nextErrs[k]);
    if (firstBad) {
      focusField(firstBad);
      return;
    }

    setSubmitting(true);
    const res = await submitSupportTicket({
      inquiry_type: form.inquiry_type,
      subject: sanitizeSingleLine(form.subject),
      message: sanitizeMultiLine(form.message),
      reference_id: sanitizeSingleLine(form.reference_id || ''),
      callback_email: sanitizeSingleLine(form.callback_email || '').toLowerCase(),
      callback_phone: form.callback_phone?.e164 || '',
      callback_phone_country_code: form.callback_phone?.countryCode || '+91',
      attachment: form.attachment
    });
    setSubmitting(false);

    if (!res.ok) {
      if (res.field && res.error) {
        setErrors({ [res.field]: res.error });
        focusField(res.field);
      } else {
        setFormError(res.error || 'Could not submit your ticket. Please try again.');
      }
      return;
    }

    setCreatedBanner(`Ticket submitted successfully! Reference: ${res.ticket_number}`);
    setForm(prev => ({
      ...emptyForm(user),
      callback_email: prev.callback_email,
      callback_phone: prev.callback_phone
    }));
    setErrors({});
    await loadTickets();
  };

  return (
    <section
      aria-label="Queries, Complaints and Enquiries"
      className="rounded-2xl bg-white p-5 sm:p-6 shadow-sm ring-1 ring-brand-green-tint/80 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 pb-3.5">
        <div className="min-w-0">
          <h2 className="font-display text-base sm:text-lg font-bold text-brand-green-dark">{title}</h2>
          <p className="text-xs text-neutral-muted">{subtitle}</p>
        </div>

        <div className="flex items-center gap-1 rounded-xl bg-neutral-100 p-1">
          <button
            type="button"
            onClick={() => setView('submit')}
            className={`min-h-tap rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
              view === 'submit' ? 'bg-white text-brand-green-dark shadow-xs' : 'text-neutral-600 hover:text-neutral-900'
            }`}
          >
            New Ticket
          </button>
          <button
            type="button"
            onClick={() => setView('history')}
            className={`min-h-tap rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
              view === 'history' ? 'bg-white text-brand-green-dark shadow-xs' : 'text-neutral-600 hover:text-neutral-900'
            }`}
          >
            My Tickets ({tickets.length})
          </button>
        </div>
      </div>

      {createdBanner && (
        <div role="status" className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-900">
          <span>{createdBanner}</span>
          <button type="button" onClick={() => setCreatedBanner('')} className="text-emerald-800 hover:underline">
            Dismiss
          </button>
        </div>
      )}

      {view === 'submit' ? (
        <form onSubmit={handleSubmit} noValidate className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
          <div className="min-w-0">
            <label htmlFor={`${idPrefix}-inquiry_type`} className="mb-1 block text-sm font-semibold text-neutral-ink">
              Type <span className="text-status-no-answer">*</span>
            </label>
            <select
              id={`${idPrefix}-inquiry_type`}
              value={form.inquiry_type}
              onChange={e => set('inquiry_type', e.target.value)}
              onBlur={() => handleBlur('inquiry_type')}
              aria-invalid={Boolean(errors.inquiry_type)}
              className={inputClass(errors.inquiry_type)}
            >
              {INQUIRY_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            {errors.inquiry_type && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.inquiry_type}</p>}
          </div>

          <div className="min-w-0">
            <label htmlFor={`${idPrefix}-reference_id`} className="mb-1 block text-sm font-semibold text-neutral-ink">
              Reference ID <span className="text-xs font-normal text-neutral-500">(Optional)</span>
            </label>
            {referenceOptions.length > 0 ? (
              <select
                id={`${idPrefix}-reference_id`}
                value={form.reference_id}
                onChange={e => set('reference_id', e.target.value)}
                onBlur={() => handleBlur('reference_id')}
                aria-invalid={Boolean(errors.reference_id)}
                className={inputClass(errors.reference_id)}
              >
                <option value="">None / General Account</option>
                {referenceOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            ) : (
              <input
                id={`${idPrefix}-reference_id`}
                type="text"
                maxLength={64}
                value={form.reference_id}
                onChange={e => set('reference_id', e.target.value)}
                onBlur={() => handleBlur('reference_id')}
                aria-invalid={Boolean(errors.reference_id)}
                placeholder="e.g. TNV ID, Org ID, or Payment Ref"
                className={inputClass(errors.reference_id)}
              />
            )}
            {errors.reference_id && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.reference_id}</p>}
          </div>

          <div className="sm:col-span-2 min-w-0">
            <label htmlFor={`${idPrefix}-subject`} className="mb-1 block text-sm font-semibold text-neutral-ink">
              Subject <span className="text-status-no-answer">*</span>
            </label>
            <input
              id={`${idPrefix}-subject`}
              type="text"
              maxLength={120}
              value={form.subject}
              onChange={e => set('subject', e.target.value)}
              onBlur={() => handleBlur('subject')}
              aria-invalid={Boolean(errors.subject)}
              placeholder="Brief summary (5–120 characters)"
              className={inputClass(errors.subject)}
            />
            {errors.subject && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.subject}</p>}
          </div>

          <div className="sm:col-span-2 min-w-0">
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor={`${idPrefix}-message`} className="block text-sm font-semibold text-neutral-ink">
                Message <span className="text-status-no-answer">*</span>
              </label>
              <span className={`text-xs font-medium tabular-nums ${form.message.length > 2000 ? 'text-status-no-answer' : 'text-neutral-500'}`}>
                {form.message.length} / 2000
              </span>
            </div>
            <textarea
              id={`${idPrefix}-message`}
              rows={3}
              maxLength={2000}
              value={form.message}
              onChange={e => set('message', e.target.value)}
              onBlur={() => handleBlur('message')}
              aria-invalid={Boolean(errors.message)}
              placeholder="Describe your query, complaint, or enquiry in detail…"
              className={inputClass(errors.message)}
            />
            {errors.message && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.message}</p>}
          </div>

          <div className="min-w-0">
            <label htmlFor={`${idPrefix}-callback_email`} className="mb-1 block text-sm font-semibold text-neutral-ink">
              Callback Email <span className="text-xs font-normal text-neutral-500">(Optional)</span>
            </label>
            <input
              id={`${idPrefix}-callback_email`}
              type="email"
              value={form.callback_email}
              onChange={e => set('callback_email', e.target.value)}
              onBlur={() => handleBlur('callback_email')}
              aria-invalid={Boolean(errors.callback_email)}
              placeholder="you@example.org"
              className={inputClass(errors.callback_email)}
            />
            {errors.callback_email && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.callback_email}</p>}
          </div>

          <div className="min-w-0">
            <label htmlFor={`${idPrefix}-callback_phone`} className="mb-1 block text-sm font-semibold text-neutral-ink">
              Callback Phone <span className="text-xs font-normal text-neutral-500">(Optional)</span>
            </label>
            <PhoneInput
              id={`${idPrefix}-callback_phone`}
              value={form.callback_phone}
              onChange={nextPhone => set('callback_phone', nextPhone)}
              onBlur={() => handleBlur('callback_phone')}
              invalid={Boolean(errors.callback_phone)}
            />
            {errors.callback_phone && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.callback_phone}</p>}
          </div>

          <div className="sm:col-span-2 min-w-0">
            <label htmlFor={`${idPrefix}-attachment`} className="mb-1 block text-sm font-semibold text-neutral-ink">
              Attachment <span className="text-xs font-normal text-neutral-500">(Optional · PNG, JPG, WEBP, or PDF · max 5 MB)</span>
            </label>
            <input
              id={`${idPrefix}-attachment`}
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              onChange={handleFile}
              className="block w-full text-xs text-neutral-700 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-green-tint file:px-3 file:py-2 file:text-xs file:font-bold file:text-brand-green-dark"
            />
            {form.attachment && (
              <p className="mt-1 text-xs font-semibold text-emerald-700">
                Attached: {form.attachment.name} ({Math.max(1, Math.round(form.attachment.size / 1024))} KB)
              </p>
            )}
            {errors.attachment && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.attachment}</p>}
          </div>

          {formError && (
            <p role="alert" className="sm:col-span-2 rounded-xl border border-status-no-answer/40 bg-rose-50/50 p-3 text-xs font-semibold text-status-no-answer">
              {formError}
            </p>
          )}

          <div className="sm:col-span-2 flex flex-wrap items-center justify-end gap-2">
            <button
              type="submit"
              disabled={submitting}
              className="btn-primary min-h-tap rounded-xl px-5 py-2.5 text-xs font-bold inline-flex items-center gap-1.5"
            >
              {submitting && <Spinner className="h-3.5 w-3.5" />}
              {submitting ? 'Submitting…' : 'Submit Ticket'}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          {listError && <p role="alert" className="text-xs font-semibold text-rose-700">{listError}</p>}
          {loadingList ? (
            <div className="grid place-items-center py-8"><Spinner className="h-6 w-6 text-brand-green" /></div>
          ) : tickets.length === 0 ? (
            <p className="py-8 text-center text-sm text-neutral-500">You have not submitted any queries, complaints, or enquiries yet.</p>
          ) : (
            <ul className="divide-y divide-neutral-100">
              {tickets.map(t => (
                <li key={t.id || t.ticket_number} className="py-3.5 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[0.6875rem]">
                        <span className="font-mono font-bold text-brand-green-dark">{t.ticket_number}</span>
                        <span className="rounded-full bg-neutral-100 px-2 py-0.5 font-bold text-neutral-700">
                          {t.inquiry_type || 'Query'}
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 font-bold ${STATUS_BADGE[t.display_status] || STATUS_BADGE.Open}`}>
                          {t.display_status || 'Open'}
                        </span>
                        {t.reference_id && <span className="font-mono text-neutral-500">Ref: {t.reference_id}</span>}
                      </div>
                      <h3 className="mt-1 font-display text-sm font-bold text-neutral-ink">{t.subject}</h3>
                    </div>
                    <span className="text-xs text-neutral-500">{formatDate(t.created_at)}</span>
                  </div>
                  <p className="text-xs sm:text-sm text-neutral-700 whitespace-pre-line">{t.message}</p>
                  {t.attachment?.download_path && (
                    <button
                      type="button"
                      onClick={() => downloadSupportAttachment(t.attachment.download_path, t.attachment.name)}
                      className="text-xs font-bold text-brand-green-dark hover:underline"
                    >
                      Download Attachment ({t.attachment.name})
                    </button>
                  )}
                  {t.admin_reply && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950">
                      <strong>Latest Admin Reply:</strong> {t.admin_reply}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export default function SupportInquiryBox({
  variant = 'inline',
  user,
  referenceOptions = [],
  title,
  subtitle,
  onTicketsLoaded,
  idPrefix = 'sup'
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <>
      {(variant === 'inline' || variant === 'both') && (
        <SupportInquiryPanel
          user={user}
          referenceOptions={referenceOptions}
          title={title}
          subtitle={subtitle}
          onTicketsLoaded={onTicketsLoaded}
          idPrefix={idPrefix}
        />
      )}

      {(variant === 'launcher' || variant === 'both') && (
        <>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="fixed bottom-5 right-5 z-40 inline-flex min-h-tap items-center gap-2 rounded-full bg-brand-green-dark px-4 py-2.5 text-xs font-bold text-white shadow-lg ring-2 ring-white/80 hover:bg-brand-green transition-colors"
            aria-label="Open Queries and Support"
          >
            <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
            </svg>
            <span>Queries &amp; Support</span>
          </button>

          {drawerOpen && (
            <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
              <div className="relative h-full w-full max-w-xl overflow-y-auto bg-neutral-bg p-4 sm:p-6 shadow-2xl space-y-4">
                <div className="flex items-center justify-between">
                  <span className="font-display text-sm font-extrabold text-brand-green-dark">
                    TNV Helpdesk Drawer
                  </span>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="min-h-tap rounded-lg px-3 py-1 text-xs font-bold text-neutral-700 hover:bg-white"
                    aria-label="Close support drawer"
                  >
                    Close ✕
                  </button>
                </div>
                <SupportInquiryPanel
                  user={user}
                  referenceOptions={referenceOptions}
                  title={title}
                  subtitle={subtitle}
                  onTicketsLoaded={onTicketsLoaded}
                  idPrefix={`${idPrefix}-drawer`}
                />
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}
