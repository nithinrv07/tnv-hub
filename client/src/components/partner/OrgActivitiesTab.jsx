import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { getToken } from '../../lib/session.js';
import { CHENNAI_ZONES, isChennai, wardsForZone, zoneLabel } from '../../data/chennaiZones.js';
import { sanitizeMultiLine, sanitizeSingleLine } from '../../lib/collabValidation.js';
import {
  PARTNER_ACTIVITY_MODES,
  PARTNER_ACTIVITY_TYPES,
  validateActivityField
} from '../../lib/partnerValidation.js';
import DistrictSelect from '../form/DistrictSelect.jsx';
import { inputClass } from '../form/FormField.jsx';
import Spinner from '../Spinner.jsx';

const STATUS_BADGE = {
  Draft: 'border-neutral-200 bg-neutral-100 text-neutral-700',
  'Pending Review': 'border-amber-200 bg-amber-50 text-amber-800',
  Published: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  Completed: 'border-blue-200 bg-blue-50 text-blue-800',
  Cancelled: 'border-rose-200 bg-rose-50 text-rose-800'
};

const EMPTY_FORM = () => ({
  title: '',
  activity_type: 'Event',
  description: '',
  mode: 'In-person',
  start_at: '',
  end_at: '',
  venue: '',
  district_id: '',
  zone: '',
  ward: '',
  pincode: '',
  meeting_url: '',
  target_count: '',
  assignment_mode: 'all',
  assigned_member_ids: [],
  status: 'Pending Review'
});

function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export default function OrgActivitiesTab({ members = [], onSummaryChange }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const loadActivities = async () => {
    setLoading(true);
    const res = await api('/api/ngo/activities', { token: getToken() });
    setLoading(false);
    if (!res.ok) {
      setError(res.data?.error || 'Could not load organisation tasks and events.');
      return;
    }
    const list = res.data?.activities || [];
    setItems(list);
    setError('');
    onSummaryChange?.(list);
  };

  useEffect(() => {
    loadActivities();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const needsPhysical = form.mode === 'In-person' || form.mode === 'Hybrid';
  const needsOnline = form.mode === 'Online' || form.mode === 'Hybrid';
  const inChennai = needsPhysical && isChennai(form.district_id);
  const wards = useMemo(() => wardsForZone(form.zone), [form.zone]);

  const set = (key, val) => {
    setForm(prev => {
      const next = { ...prev, [key]: val };
      if (key === 'mode') {
        if (val === 'Online') {
          next.venue = '';
          next.district_id = '';
          next.zone = '';
          next.ward = '';
          next.pincode = '';
        } else if (val === 'In-person') {
          next.meeting_url = '';
        }
      }
      if (key === 'district_id') {
        next.zone = '';
        next.ward = '';
      }
      if (key === 'zone') {
        next.ward = '';
      }
      if (key === 'assignment_mode' && val === 'all') {
        next.assigned_member_ids = [];
      }
      return next;
    });
    setErrors(prev => {
      const next = { ...prev };
      delete next[key];
      if (key === 'district_id') { delete next.zone; delete next.ward; }
      if (key === 'zone') delete next.ward;
      if (key === 'mode') {
        delete next.venue; delete next.district_id; delete next.zone; delete next.ward; delete next.pincode; delete next.meeting_url;
      }
      return next;
    });
  };

  const toggleVolunteer = id => {
    setForm(prev => {
      const current = new Set(prev.assigned_member_ids || []);
      if (current.has(id)) current.delete(id);
      else current.add(id);
      return { ...prev, assigned_member_ids: Array.from(current) };
    });
    setErrors(prev => ({ ...prev, assigned_member_ids: undefined }));
  };

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM());
    setErrors({});
    setFormError('');
    setShowForm(true);
  };

  const openEdit = item => {
    setEditingId(item.id);
    setForm({
      title: item.title || '',
      activity_type: item.activity_type || 'Event',
      description: item.description || '',
      mode: item.mode || 'In-person',
      start_at: toLocalInput(item.start_at),
      end_at: toLocalInput(item.end_at),
      venue: item.venue || '',
      district_id: item.district_id ? String(item.district_id) : '',
      zone: item.zone ? String(item.zone) : '',
      ward: item.ward ? String(item.ward) : '',
      pincode: item.pincode || '',
      meeting_url: item.meeting_url || '',
      target_count: item.target_count ? String(item.target_count) : '',
      assignment_mode: item.assignment_mode === 'selected' ? 'selected' : 'all',
      assigned_member_ids: Array.isArray(item.assigned_member_ids) ? item.assigned_member_ids : [],
      status: item.status === 'Draft' ? 'Draft' : 'Pending Review'
    });
    setErrors({});
    setFormError('');
    setShowForm(true);
  };

  const fieldOrder = () => [
    'title', 'activity_type', 'mode', 'start_at', 'end_at', 'description',
    ...(needsPhysical ? ['venue', 'district_id', ...(inChennai ? ['zone', 'ward'] : []), 'pincode'] : []),
    ...(needsOnline ? ['meeting_url'] : []),
    'target_count', 'assigned_member_ids'
  ];

  const handleBlur = key => {
    const msg = validateActivityField(key, form, { isChennai: inChennai, isNew: !editingId });
    setErrors(prev => ({ ...prev, [key]: msg || undefined }));
  };

  const focusField = name => {
    const el = document.getElementById(`oa-${name}`);
    el?.focus();
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const handleSubmit = async e => {
    e.preventDefault();
    if (saving) return;
    setFormError('');
    const order = fieldOrder();
    const nextErrs = {};
    order.forEach(k => {
      const msg = validateActivityField(k, form, { isChennai: inChennai, isNew: !editingId });
      if (msg) nextErrs[k] = msg;
    });
    setErrors(nextErrs);
    const firstBad = order.find(k => nextErrs[k]);
    if (firstBad) {
      focusField(firstBad);
      return;
    }

    setSaving(true);
    const payload = {
      title: sanitizeSingleLine(form.title),
      activity_type: form.activity_type,
      description: sanitizeMultiLine(form.description),
      mode: form.mode,
      start_at: new Date(form.start_at).toISOString(),
      end_at: new Date(form.end_at).toISOString(),
      venue: needsPhysical ? sanitizeMultiLine(form.venue) : '',
      district_id: needsPhysical ? Number(form.district_id) : null,
      zone: inChennai && form.zone ? Number(form.zone) : null,
      ward: inChennai && form.ward ? Number(form.ward) : null,
      pincode: needsPhysical ? sanitizeSingleLine(form.pincode) : '',
      meeting_url: needsOnline ? sanitizeSingleLine(form.meeting_url) : '',
      target_count: form.target_count ? Number(form.target_count) : null,
      assignment_mode: form.assignment_mode,
      assigned_member_ids: form.assignment_mode === 'selected' ? form.assigned_member_ids : [],
      status: form.status
    };

    const res = await api(editingId ? `/api/ngo/activities/${editingId}` : '/api/ngo/activities', {
      method: editingId ? 'PATCH' : 'POST',
      token: getToken(),
      body: payload
    });
    setSaving(false);

    if (res.ok && res.data?.activity) {
      const saved = res.data.activity;
      const nextList = editingId
        ? items.map(x => (x.id === saved.id ? saved : x))
        : [saved, ...items];
      setItems(nextList);
      onSummaryChange?.(nextList);
      setShowForm(false);
      setEditingId(null);
      return;
    }

    if (res.data?.field && res.data?.error) {
      setErrors({ [res.data.field]: res.data.error });
      focusField(res.data.field);
      return;
    }
    setFormError(res.data?.error || 'Could not save activity. Please check your entries.');
  };

  const handleStatusChange = async (item, status) => {
    setBusyId(item.id);
    const res = await api(`/api/ngo/activities/${item.id}`, {
      method: 'PATCH',
      token: getToken(),
      body: { status }
    });
    setBusyId(null);
    if (res.ok && res.data?.activity) {
      const nextList = items.map(x => (x.id === item.id ? res.data.activity : x));
      setItems(nextList);
      onSummaryChange?.(nextList);
    }
  };

  const handleDelete = async item => {
    setBusyId(item.id);
    const res = await api(`/api/ngo/activities/${item.id}`, {
      method: 'DELETE',
      token: getToken()
    });
    setBusyId(null);
    if (res.ok) {
      const nextList = items.filter(x => x.id !== item.id);
      setItems(nextList);
      onSummaryChange?.(nextList);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-white p-5 sm:p-6 shadow-sm ring-1 ring-brand-green-tint/80 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-brand-green-dark">Organisation Tasks &amp; Events</h2>
          <p className="text-xs text-neutral-muted">
            Create and manage tasks, events, campaigns, or workshops scoped strictly to your linked volunteers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => (showForm ? setShowForm(false) : openCreate())}
          className="btn-primary min-h-tap rounded-xl px-4 py-2 text-xs font-bold"
        >
          {showForm ? 'Close Form' : '+ Create Task / Event'}
        </button>
      </section>

      {showForm && (
        <form onSubmit={handleSubmit} noValidate className="rounded-2xl bg-white p-5 sm:p-6 shadow-sm ring-1 ring-brand-green/30 space-y-5">
          <div className="flex items-center justify-between gap-2 border-b border-neutral-100 pb-3">
            <h3 className="font-display text-base font-bold text-brand-green-dark">
              {editingId ? 'Edit Task / Event' : 'New Organisation Task / Event'}
            </h3>
            <span className="text-xs text-neutral-500">* Required fields</span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            <div className="sm:col-span-2 min-w-0">
              <label htmlFor="oa-title" className="mb-1 block text-sm font-semibold text-neutral-ink">
                Title <span className="text-status-no-answer">*</span>
              </label>
              <input
                id="oa-title"
                type="text"
                maxLength={120}
                value={form.title}
                onChange={e => set('title', e.target.value)}
                onBlur={() => handleBlur('title')}
                aria-invalid={Boolean(errors.title)}
                placeholder="e.g. Campus Tree Plantation & Sapling Care Drive"
                className={inputClass(errors.title)}
              />
              {errors.title && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.title}</p>}
            </div>

            <div className="min-w-0">
              <label htmlFor="oa-activity_type" className="mb-1 block text-sm font-semibold text-neutral-ink">
                Type <span className="text-status-no-answer">*</span>
              </label>
              <select
                id="oa-activity_type"
                value={form.activity_type}
                onChange={e => set('activity_type', e.target.value)}
                className={inputClass(errors.activity_type)}
              >
                {PARTNER_ACTIVITY_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
              {errors.activity_type && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.activity_type}</p>}
            </div>

            <div className="min-w-0">
              <label htmlFor="oa-mode" className="mb-1 block text-sm font-semibold text-neutral-ink">
                Mode <span className="text-status-no-answer">*</span>
              </label>
              <select
                id="oa-mode"
                value={form.mode}
                onChange={e => set('mode', e.target.value)}
                className={inputClass(errors.mode)}
              >
                {PARTNER_ACTIVITY_MODES.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
              {errors.mode && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.mode}</p>}
            </div>

            <div className="min-w-0">
              <label htmlFor="oa-start_at" className="mb-1 block text-sm font-semibold text-neutral-ink">
                Start Date &amp; Time <span className="text-status-no-answer">*</span>
              </label>
              <input
                id="oa-start_at"
                type="datetime-local"
                value={form.start_at}
                onChange={e => set('start_at', e.target.value)}
                onBlur={() => handleBlur('start_at')}
                aria-invalid={Boolean(errors.start_at)}
                className={inputClass(errors.start_at)}
              />
              {errors.start_at && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.start_at}</p>}
            </div>

            <div className="min-w-0">
              <label htmlFor="oa-end_at" className="mb-1 block text-sm font-semibold text-neutral-ink">
                End Date &amp; Time <span className="text-status-no-answer">*</span>
              </label>
              <input
                id="oa-end_at"
                type="datetime-local"
                value={form.end_at}
                onChange={e => set('end_at', e.target.value)}
                onBlur={() => handleBlur('end_at')}
                aria-invalid={Boolean(errors.end_at)}
                className={inputClass(errors.end_at)}
              />
              {errors.end_at && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.end_at}</p>}
            </div>

            <div className="sm:col-span-2 min-w-0">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label htmlFor="oa-description" className="block text-sm font-semibold text-neutral-ink">
                  Description <span className="text-status-no-answer">*</span>
                </label>
                <span className="text-xs text-neutral-500 tabular-nums">{form.description.length} / 2000</span>
              </div>
              <textarea
                id="oa-description"
                rows={3}
                maxLength={2000}
                value={form.description}
                onChange={e => set('description', e.target.value)}
                onBlur={() => handleBlur('description')}
                aria-invalid={Boolean(errors.description)}
                placeholder="Outline the objective, volunteer duties, and safety or reporting notes…"
                className={inputClass(errors.description)}
              />
              {errors.description && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.description}</p>}
            </div>

            {needsPhysical && (
              <>
                <div className="sm:col-span-2 min-w-0">
                  <label htmlFor="oa-venue" className="mb-1 block text-sm font-semibold text-neutral-ink">
                    Venue / Street Address <span className="text-status-no-answer">*</span>
                  </label>
                  <input
                    id="oa-venue"
                    type="text"
                    maxLength={300}
                    value={form.venue}
                    onChange={e => set('venue', e.target.value)}
                    onBlur={() => handleBlur('venue')}
                    aria-invalid={Boolean(errors.venue)}
                    placeholder="Building, street, locality, landmark"
                    className={inputClass(errors.venue)}
                  />
                  {errors.venue && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.venue}</p>}
                </div>

                <div className="min-w-0">
                  <label htmlFor="oa-district_id" className="mb-1 block text-sm font-semibold text-neutral-ink">
                    District <span className="text-status-no-answer">*</span>
                  </label>
                  <DistrictSelect
                    id="oa-district_id"
                    value={form.district_id}
                    onChange={e => set('district_id', e.target.value)}
                    onBlur={() => handleBlur('district_id')}
                    invalid={Boolean(errors.district_id)}
                  />
                  {errors.district_id && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.district_id}</p>}
                </div>

                {inChennai && (
                  <>
                    <div className="min-w-0">
                      <label htmlFor="oa-zone" className="mb-1 block text-sm font-semibold text-neutral-ink">
                        Chennai Corporation Zone <span className="text-status-no-answer">*</span>
                      </label>
                      <select
                        id="oa-zone"
                        value={form.zone}
                        onChange={e => set('zone', e.target.value)}
                        onBlur={() => handleBlur('zone')}
                        aria-invalid={Boolean(errors.zone)}
                        className={inputClass(errors.zone)}
                      >
                        <option value="">Choose zone…</option>
                        {CHENNAI_ZONES.map(z => <option key={z.no} value={String(z.no)}>{zoneLabel(z)}</option>)}
                      </select>
                      {errors.zone && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.zone}</p>}
                    </div>

                    <div className="min-w-0">
                      <label htmlFor="oa-ward" className="mb-1 block text-sm font-semibold text-neutral-ink">
                        Ward <span className="text-status-no-answer">*</span>
                      </label>
                      <select
                        id="oa-ward"
                        disabled={!form.zone}
                        value={form.ward}
                        onChange={e => set('ward', e.target.value)}
                        onBlur={() => handleBlur('ward')}
                        aria-invalid={Boolean(errors.ward)}
                        className={inputClass(errors.ward)}
                      >
                        <option value="">{form.zone ? 'Choose ward…' : 'Choose zone first'}</option>
                        {wards.map(w => <option key={w} value={String(w)}>Ward {w}</option>)}
                      </select>
                      {errors.ward && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.ward}</p>}
                    </div>
                  </>
                )}

                <div className="min-w-0">
                  <label htmlFor="oa-pincode" className="mb-1 block text-sm font-semibold text-neutral-ink">
                    PIN Code <span className="text-xs font-normal text-neutral-500">(Optional)</span>
                  </label>
                  <input
                    id="oa-pincode"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={form.pincode}
                    onChange={e => set('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))}
                    onBlur={() => handleBlur('pincode')}
                    aria-invalid={Boolean(errors.pincode)}
                    placeholder="600001"
                    className={inputClass(errors.pincode)}
                  />
                  {errors.pincode && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.pincode}</p>}
                </div>
              </>
            )}

            {needsOnline && (
              <div className="sm:col-span-2 min-w-0">
                <label htmlFor="oa-meeting_url" className="mb-1 block text-sm font-semibold text-neutral-ink">
                  Meeting URL <span className="text-status-no-answer">*</span>
                </label>
                <input
                  id="oa-meeting_url"
                  type="url"
                  value={form.meeting_url}
                  onChange={e => set('meeting_url', e.target.value)}
                  onBlur={() => handleBlur('meeting_url')}
                  aria-invalid={Boolean(errors.meeting_url)}
                  placeholder="https://meet.google.com/..."
                  className={inputClass(errors.meeting_url)}
                />
                {errors.meeting_url && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.meeting_url}</p>}
              </div>
            )}

            <div className="min-w-0">
              <label htmlFor="oa-target_count" className="mb-1 block text-sm font-semibold text-neutral-ink">
                Volunteer Target Count <span className="text-xs font-normal text-neutral-500">(Optional)</span>
              </label>
              <input
                id="oa-target_count"
                type="text"
                inputMode="numeric"
                value={form.target_count}
                onChange={e => set('target_count', e.target.value.replace(/\D/g, '').slice(0, 6))}
                onBlur={() => handleBlur('target_count')}
                aria-invalid={Boolean(errors.target_count)}
                placeholder="e.g. 25"
                className={inputClass(errors.target_count)}
              />
              {errors.target_count && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.target_count}</p>}
            </div>

            <div className="min-w-0">
              <label htmlFor="oa-status" className="mb-1 block text-sm font-semibold text-neutral-ink">
                Submission Status
              </label>
              <select
                id="oa-status"
                value={form.status}
                onChange={e => set('status', e.target.value)}
                className={inputClass(false)}
              >
                <option value="Pending Review">Submit for Review (Pending Review)</option>
                <option value="Draft">Save as Draft</option>
              </select>
            </div>

            <div className="sm:col-span-2 rounded-xl border border-neutral-200 bg-neutral-50/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-neutral-ink">Team Assignment</span>
                <div className="flex flex-wrap gap-3 text-xs font-semibold">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="oa-assign-mode"
                      checked={form.assignment_mode === 'all'}
                      onChange={() => set('assignment_mode', 'all')}
                      className="accent-brand-green"
                    />
                    <span>Entire linked roster ({members.length})</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="oa-assign-mode"
                      checked={form.assignment_mode === 'selected'}
                      onChange={() => set('assignment_mode', 'selected')}
                      className="accent-brand-green"
                    />
                    <span>Select specific volunteers</span>
                  </label>
                </div>
              </div>

              {form.assignment_mode === 'selected' && (
                <div id="oa-assigned_member_ids" tabIndex={-1} className="space-y-2">
                  {members.length === 0 ? (
                    <p className="text-xs text-amber-800">
                      No volunteers are linked to your organisation yet. Switch to &ldquo;Entire linked roster&rdquo; or share your join link first.
                    </p>
                  ) : (
                    <div className="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2">
                      {members.map(m => {
                        const checked = (form.assigned_member_ids || []).includes(m.id);
                        return (
                          <label
                            key={m.id}
                            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs ${checked ? 'border-brand-green bg-brand-green-tint/40 font-semibold text-brand-green-dark' : 'border-neutral-200 bg-white'}`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleVolunteer(m.id)}
                              className="h-4 w-4 accent-brand-green"
                            />
                            <span className="truncate">{m.full_name} {m.tnv_id ? `(${m.tnv_id})` : ''}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                  {errors.assigned_member_ids && (
                    <p role="alert" className="text-xs font-medium text-status-no-answer">{errors.assigned_member_ids}</p>
                  )}
                </div>
              )}
            </div>
          </div>

          {formError && (
            <p role="alert" className="rounded-xl border border-status-no-answer/40 bg-rose-50/50 p-3 text-xs font-semibold text-status-no-answer">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => { setShowForm(false); setEditingId(null); }}
              className="btn-outline min-h-tap rounded-xl px-4 py-2 text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-primary min-h-tap rounded-xl px-5 py-2 text-xs font-bold inline-flex items-center gap-1.5"
            >
              {saving && <Spinner className="h-3.5 w-3.5" />}
              {saving ? 'Saving…' : editingId ? 'Save Changes' : 'Save Activity'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-white p-4 text-sm text-rose-700">{error}</p>
      )}

      <section className="rounded-2xl bg-white p-5 sm:p-6 shadow-sm ring-1 ring-brand-green-tint/80">
        {loading ? (
          <div className="grid place-items-center py-10"><Spinner className="h-6 w-6 text-brand-green" /></div>
        ) : items.length === 0 ? (
          <div className="py-10 text-center space-y-3">
            <p className="text-sm font-semibold text-neutral-700">No organisation tasks or events created yet.</p>
            <p className="text-xs text-neutral-500">Plan campus drives, orientation workshops, or field tasks for your linked team.</p>
            <button type="button" onClick={openCreate} className="btn-primary min-h-tap rounded-xl px-4 py-2 text-xs font-bold">
              + Create First Activity
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {items.map(item => (
              <li key={item.id} className="py-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-brand-green-tint px-2.5 py-0.5 text-[0.6875rem] font-bold text-brand-green-dark">
                        {item.activity_type}
                      </span>
                      <span className="rounded-full border border-neutral-200 bg-neutral-50 px-2.5 py-0.5 text-[0.6875rem] font-semibold text-neutral-700">
                        {item.mode}
                      </span>
                      <span className={`rounded-full border px-2.5 py-0.5 text-[0.6875rem] font-bold ${STATUS_BADGE[item.status] || STATUS_BADGE.Draft}`}>
                        {item.status}
                      </span>
                    </div>
                    <h3 className="font-display text-base font-bold text-neutral-ink">{item.title}</h3>
                    <p className="text-xs text-neutral-600">
                      {formatDateTime(item.start_at)} &rarr; {formatDateTime(item.end_at)}
                      {item.district_name ? ` · ${item.district_name}` : ''}
                      {item.zone_name ? ` (${item.zone_name}${item.ward ? `, Ward ${item.ward}` : ''})` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {['Draft', 'Pending Review'].includes(item.status) && (
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        disabled={busyId === item.id}
                        className="btn-outline min-h-tap rounded-xl px-3 py-1.5 text-xs font-bold"
                      >
                        Edit
                      </button>
                    )}
                    {item.status === 'Draft' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(item, 'Pending Review')}
                        disabled={busyId === item.id}
                        className="btn-primary min-h-tap rounded-xl px-3 py-1.5 text-xs font-bold"
                      >
                        Submit for Review
                      </button>
                    )}
                    {item.status === 'Published' && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(item, 'Completed')}
                        disabled={busyId === item.id}
                        className="btn-outline min-h-tap rounded-xl px-3 py-1.5 text-xs font-bold"
                      >
                        Mark Completed
                      </button>
                    )}
                    {!['Cancelled', 'Completed'].includes(item.status) && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(item, 'Cancelled')}
                        disabled={busyId === item.id}
                        className="rounded-xl border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50 min-h-tap"
                      >
                        Cancel
                      </button>
                    )}
                    {['Draft', 'Cancelled'].includes(item.status) && (
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        disabled={busyId === item.id}
                        className="rounded-xl border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 min-h-tap"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-sm text-neutral-700 whitespace-pre-line">{item.description}</p>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-600">
                  {item.venue && <span><strong>Venue:</strong> {item.venue}{item.pincode ? ` (${item.pincode})` : ''}</span>}
                  {item.meeting_url && (
                    <span>
                      <strong>Meeting:</strong>{' '}
                      <a href={item.meeting_url} target="_blank" rel="noopener noreferrer" className="text-brand-green underline break-all">
                        {item.meeting_url}
                      </a>
                    </span>
                  )}
                  {item.target_count && <span><strong>Target Volunteers:</strong> {item.target_count}</span>}
                  <span>
                    <strong>Team:</strong>{' '}
                    {item.assignment_mode === 'selected'
                      ? `${item.assigned_member_ids?.length || 0} selected volunteer(s)`
                      : 'Entire linked roster'}
                  </span>
                </div>
                {item.moderation_notes && (
                  <p className="rounded-lg bg-neutral-50 px-3 py-2 text-xs text-neutral-700">
                    <strong>TNV Review Note:</strong> {item.moderation_notes}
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
