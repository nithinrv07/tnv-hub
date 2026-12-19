import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  getVerificationQueue,
  transitionVerification,
  bulkVerifyMembers,
  getVerificationAuditLogs,
  markVerificationNotificationsRead
} from '../../lib/adminService.js';
import {
  VERIFICATION_BULK_LIMIT,
  VERIFICATION_STATUS_META,
  validateTransitionReason,
  formatDurationShort
} from '../../lib/verificationValidation.js';
import { DISTRICTS } from '../../data/districts.js';

const WINGS = [
  'Administration',
  'Education',
  'Environment',
  'Healthcare',
  'Rural Development',
  'Emergency & Disaster Relief',
  'Women & Child Welfare',
  'Youth & Sports',
  'Social Welfare',
  'IT & Media',
  'Legal Aid',
  'Culture & Heritage',
  'Community Outreach'
];

function formatDateTimeIst(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata'
  });
}

function SlaPill({ row }) {
  if (row.verification_status === 'verified' || row.verification_status === 'rejected') {
    return (
      <span className="inline-flex items-center rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-[0.6875rem] font-medium text-neutral-600">
        {row.priority_tier === 'same_day' ? 'Same-Day SLA' : '48h SLA'} · Closed
      </span>
    );
  }
  const isPaid = row.priority_tier === 'same_day';
  if (row.sla_state === 'overdue') {
    return (
      <div className="space-y-0.5">
        <span className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2 py-0.5 text-[0.6875rem] font-bold text-rose-800">
          OVERDUE · {formatDurationShort(row.remaining_ms)} past
        </span>
        <div className="text-[0.625rem] text-neutral-500">
          {isPaid ? 'Priority · Same Day' : 'Standard · 48h'} ({formatDurationShort(row.elapsed_ms)} waiting)
        </div>
      </div>
    );
  }
  if (row.sla_state === 'near_cutoff') {
    return (
      <div className="space-y-0.5">
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[0.6875rem] font-bold text-amber-900">
          {isPaid ? 'Priority · Same Day' : 'Standard · 48h'} · {formatDurationShort(row.remaining_ms)} left
        </span>
        <div className="text-[0.625rem] text-amber-700 font-medium">Near cutoff ({formatDurationShort(row.elapsed_ms)} elapsed)</div>
      </div>
    );
  }
  return (
    <div className="space-y-0.5">
      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.6875rem] font-semibold ${isPaid ? 'border-amber-200 bg-amber-50/70 text-amber-900' : 'border-emerald-200 bg-emerald-50/70 text-emerald-800'}`}>
        {isPaid ? 'Priority · Same Day' : 'Standard · 48h'}
      </span>
      <div className="text-[0.625rem] text-neutral-500">
        {isPaid ? `${formatDurationShort(row.elapsed_ms)} wait` : `${formatDurationShort(row.remaining_ms)} left`}
      </div>
    </div>
  );
}

export default function AdminVerificationQueues({ currentUser, onOpenProfile, onAfterMutation }) {
  const isMasterAdmin = currentUser?.role === 'master_admin';

  const [primaryTab, setPrimaryTab] = useState(''); // empty lets server auto-pick paid_supporting when paid_unverified > 0
  const [subTab, setSubTab] = useState('unverified');
  const [search, setSearch] = useState('');
  const [district, setDistrict] = useState('');
  const [wing, setWing] = useState('');
  const [slaState, setSlaState] = useState('');
  const [paymentIssueFilter, setPaymentIssueFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = useState('');
  const [limit, setLimit] = useState(25);
  const [offset, setOffset] = useState(0);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [toast, setToast] = useState('');

  // Selection for bulk verify
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const bulkRequestKey = useRef('');

  // Single transition modal (Request Info, Reject, or Master Admin Revert)
  const [actionModal, setActionModal] = useState(null); // { row, nextStatus, title, requireReason, confirmLabel }
  const [reasonText, setReasonText] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const reasonRef = useRef(null);

  // Audit log drawer
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');
  const latestQueueRequest = useRef(0);

  const loadQueue = useCallback(async (overrideTab = primaryTab) => {
    const request = ++latestQueueRequest.current;
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setLoading(false);
      setErrorMsg('Start date cannot be after end date.');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await getVerificationQueue({
        ...(overrideTab ? { tab: overrideTab } : {}),
        verification_status: subTab,
        search: search.trim().slice(0, 100),
        district,
        wing,
        sla_state: slaState,
        payment_status: overrideTab === 'payment_incomplete' ? paymentIssueFilter : '',
        date_from: dateFrom,
        date_to: dateTo,
        sort,
        limit,
        offset
      });
      if (request !== latestQueueRequest.current) return;
      if (!res.ok) {
        setErrorMsg(res.data?.error || res.error || 'Could not load verification queue.');
      } else {
        const payload = res.data || {};
        if (offset > 0 && offset >= payload.total) {
          setOffset(Math.max(0, Math.floor((payload.total - 1) / limit) * limit));
          return;
        }
        setData(payload);
        setSelectedIds(ids => ids.filter(id => payload.items?.some(row => row.id === id &&
          ['unverified', 'needs_info'].includes(row.verification_status))));
        if (!overrideTab && payload.active_tab) {
          setPrimaryTab(payload.active_tab);
        }
      }
    } catch (_e) {
      if (request === latestQueueRequest.current) setErrorMsg('Network error loading verification queue.');
    } finally {
      if (request === latestQueueRequest.current) setLoading(false);
    }
  }, [primaryTab, subTab, search, district, wing, slaState, paymentIssueFilter, dateFrom, dateTo, sort, limit, offset]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const items = data?.items || [];
  const kpis = data?.kpis || {
    paid_unverified: 0,
    paid_overdue_or_near: 0,
    free_unverified: 0,
    verified_today: 0,
    overdue_past_sla: 0,
    payment_incomplete: 0
  };
  const tabCounts = data?.tab_counts || {};
  const subCounts = data?.sub_counts || {};
  const activeTab = data?.active_tab || primaryTab || 'paid_supporting';

  const switchPrimary = (nextTab) => {
    setPrimaryTab(nextTab);
    setSubTab('unverified');
    setPaymentIssueFilter('');
    setSort('');
    setOffset(0);
    setSelectedIds([]);
  };

  const switchSubTab = (nextSub) => {
    setSubTab(nextSub);
    setSort('');
    setOffset(0);
    setSelectedIds([]);
  };

  const handleQuickVerify = async (row) => {
    setErrorMsg('');
    try {
      const res = await transitionVerification({
        profile_id: row.id,
        next_status: 'verified',
        version: row.version
      });
      if (!res.ok) {
        setErrorMsg(res.data?.error || res.error || 'Verification failed.');
        if (res.status === 409) await loadQueue();
        return;
      }
      setToast(`${row.full_name} verified (${res.data?.member?.tnv_id || 'Approved'}).`);
      await loadQueue();
      if (onAfterMutation) onAfterMutation();
    } catch (_e) {
      setErrorMsg('Network error verifying member.');
    }
  };

  const openReasonModal = (row, nextStatus) => {
    const titles = {
      needs_info: `Request Info — ${row.full_name}`,
      rejected: `Reject Member — ${row.full_name}`,
      unverified: `Revert Verified Status — ${row.full_name}`
    };
    const labels = {
      needs_info: 'Send Request Info Note',
      rejected: 'Confirm Reject',
      unverified: 'Confirm Revert to Unverified'
    };
    setActionModal({
      row,
      nextStatus,
      title: titles[nextStatus] || 'Update Status',
      confirmLabel: labels[nextStatus] || 'Confirm'
    });
    setReasonText('');
    setReasonError('');
  };

  const submitReasonModal = async (e) => {
    e.preventDefault();
    if (!actionModal) return;
    const err = validateTransitionReason(reasonText, true);
    if (err) {
      setReasonError(err);
      reasonRef.current?.focus();
      return;
    }
    setActionSubmitting(true);
    setReasonError('');
    try {
      const res = await transitionVerification({
        profile_id: actionModal.row.id,
        next_status: actionModal.nextStatus,
        reason: reasonText.trim(),
        version: actionModal.row.version
      });
      if (!res.ok) {
        setReasonError(res.data?.error || res.error || 'Failed to update status.');
        if (res.status === 409) await loadQueue();
        return;
      }
      setToast(`${actionModal.row.full_name} updated to "${actionModal.nextStatus.replace('_', ' ')}".`);
      setActionModal(null);
      await loadQueue();
      if (onAfterMutation) onAfterMutation();
    } catch (_e) {
      setReasonError('Network error submitting update.');
    } finally {
      setActionSubmitting(false);
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds(prev => {
      if (prev.includes(id)) return prev.filter(x => x !== id);
      if (prev.length >= VERIFICATION_BULK_LIMIT) {
        setErrorMsg(`Maximum ${VERIFICATION_BULK_LIMIT} members can be selected per bulk batch.`);
        return prev;
      }
      return [...prev, id];
    });
  };

  const selectableItems = items.filter(x => x.verification_status === 'unverified' || x.verification_status === 'needs_info');
  const allVisibleSelected = selectableItems.length > 0 && selectableItems.every(x => selectedIds.includes(x.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
      return;
    }
    const ids = selectableItems.slice(0, VERIFICATION_BULK_LIMIT).map(x => x.id);
    if (selectableItems.length > VERIFICATION_BULK_LIMIT) {
      setErrorMsg(`Selected first ${VERIFICATION_BULK_LIMIT} eligible rows (batch cap).`);
    }
    setSelectedIds(ids);
  };

  const handleBulkVerifyConfirm = async () => {
    if (!selectedIds.length) return;
    setBulkSubmitting(true);
    setErrorMsg('');
    try {
      const versions = {};
      for (const id of selectedIds) {
        const match = items.find(r => r.id === id);
        if (match) versions[id] = match.version;
      }
      const res = await bulkVerifyMembers({
        profile_ids: selectedIds,
        next_status: 'verified',
        idempotency_key: bulkRequestKey.current,
        versions
      });
      if (!res.ok) {
        setErrorMsg(res.data?.error || res.error || 'Bulk verification failed.');
      } else {
        setToast(`Bulk verified ${res.data?.count || selectedIds.length} member(s).`);
        setSelectedIds([]);
        setBulkModalOpen(false);
        await loadQueue();
        if (onAfterMutation) onAfterMutation();
      }
    } catch (_e) {
      setErrorMsg('Network error during bulk verification.');
    } finally {
      setBulkSubmitting(false);
    }
  };

  const openAuditDrawer = async (targetUserId = '') => {
    setAuditOpen(true);
    setAuditLoading(true);
    setAuditLogs([]);
    setAuditError('');
    try {
      const res = await getVerificationAuditLogs({ target_user_id: targetUserId, limit: 60 });
      if (res.ok) setAuditLogs(res.data?.logs || []);
      else setAuditError(res.data?.error || 'Could not load verification audit history.');
    } catch {
      setAuditError('Could not load verification audit history.');
    } finally {
      setAuditLoading(false);
    }
  };

  const handleDismissNotifs = async () => {
    await markVerificationNotificationsRead();
    await loadQueue();
  };

  const total = data?.total || 0;
  const pageCount = Math.max(1, Math.ceil(total / limit));
  const currentPage = Math.floor(offset / limit) + 1;

  return (
    <div className="space-y-4">
      {/* Unread Paid Membership Alert */}
      {(data?.unread_paid_notifications || 0) > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-center gap-2 font-semibold">
            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-amber-600" aria-hidden="true" />
            <span>{data.unread_paid_notifications} new paid Supporting Membership confirmation(s) queued for Same-Day verification.</span>
          </div>
          <button
            type="button"
            onClick={handleDismissNotifs}
            className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-bold text-amber-900 hover:bg-amber-100"
          >
            Mark alerts read
          </button>
        </div>
      )}

      {/* Top KPI / SLA Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => { setPrimaryTab('paid_supporting'); setSubTab('unverified'); setSlaState(''); setOffset(0); }}
          className={`rounded-2xl border p-4 text-left transition-all ${kpis.paid_overdue_or_near > 0 ? 'border-amber-400 bg-amber-50/70' : 'border-neutral-200 bg-white hover:border-brand-green/50'}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[0.6875rem] font-bold uppercase tracking-wider text-amber-900">Paid Unverified (Same-Day)</span>
            {kpis.paid_overdue_or_near > 0 && (
              <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[0.625rem] font-extrabold text-white">
                {kpis.paid_overdue_or_near} urgent
              </span>
            )}
          </div>
          <div className="mt-1.5 font-display text-2xl font-extrabold text-neutral-900 tabular-nums">{kpis.paid_unverified}</div>
          <p className="mt-0.5 text-xs text-neutral-600">Confirmed ₹365 TNV 365 members awaiting review</p>
        </button>

        <button
          type="button"
          onClick={() => { setPrimaryTab('free_volunteer'); setSubTab('unverified'); setSlaState(''); setOffset(0); }}
          className="rounded-2xl border border-neutral-200 bg-white p-4 text-left transition-all hover:border-brand-green/50"
        >
          <span className="text-[0.6875rem] font-bold uppercase tracking-wider text-emerald-800">Free Volunteers Unverified (48h SLA)</span>
          <div className="mt-1.5 font-display text-2xl font-extrabold text-neutral-900 tabular-nums">{kpis.free_unverified}</div>
          <p className="mt-0.5 text-xs text-neutral-600">Standard 48-hour verification target</p>
        </button>

        <button
          type="button"
          onClick={() => { setSubTab('verified'); setSlaState(''); setOffset(0); }}
          className="rounded-2xl border border-neutral-200 bg-white p-4 text-left transition-all hover:border-brand-green/50"
        >
          <span className="text-[0.6875rem] font-bold uppercase tracking-wider text-brand-green-dark">Verified Today</span>
          <div className="mt-1.5 font-display text-2xl font-extrabold text-neutral-900 tabular-nums">{kpis.verified_today}</div>
          <p className="mt-0.5 text-xs text-neutral-600">Approved across both queues today (IST)</p>
        </button>

        <button
          type="button"
          onClick={() => { setSubTab('unverified'); setSlaState('overdue'); setOffset(0); }}
          className={`rounded-2xl border p-4 text-left transition-all ${kpis.overdue_past_sla > 0 ? 'border-rose-300 bg-rose-50/70' : 'border-neutral-200 bg-white hover:border-brand-green/50'}`}
        >
          <span className="text-[0.6875rem] font-bold uppercase tracking-wider text-rose-800">Overdue Past SLA</span>
          <div className="mt-1.5 font-display text-2xl font-extrabold text-rose-900 tabular-nums">{kpis.overdue_past_sla}</div>
          <p className="mt-0.5 text-xs text-neutral-600">Exceeded Same-Day or 48h verification window</p>
        </button>
      </div>

      {/* Primary Tabs + Audit Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-2">
        <div role="tablist" aria-label="Primary Verification Queues" className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'paid_supporting', label: 'Paid Supporting Members (TNV 365)', count: tabCounts.paid_supporting ?? kpis.paid_unverified ?? 0, tone: 'amber' },
            { id: 'free_volunteer', label: 'Free Volunteers', count: tabCounts.free_volunteer ?? kpis.free_unverified ?? 0, tone: 'green' },
            { id: 'payment_incomplete', label: 'Payment Issues / Incomplete', count: tabCounts.payment_incomplete ?? kpis.payment_incomplete ?? 0, tone: 'rose' }
          ].map(t => {
            const on = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => switchPrimary(t.id)}
                className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                  on
                    ? (t.tone === 'amber' ? 'bg-amber-900 text-white' : t.tone === 'rose' ? 'bg-rose-700 text-white' : 'bg-brand-green-dark text-white')
                    : 'text-neutral-700 hover:bg-neutral-100'
                }`}
              >
                <span>{t.label}</span>
                <span className={`rounded-full px-2 py-0.5 text-[0.6875rem] tabular-nums ${on ? 'bg-white/20 text-white' : 'bg-neutral-100 text-neutral-700'}`}>
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        {isMasterAdmin && <button
          type="button"
          onClick={() => openAuditDrawer()}
          className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-bold text-neutral-700 hover:bg-neutral-50"
        >
          Audit Log
        </button>}
      </div>

      {/* Secondary Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-white p-1.5">
        <div role="tablist" aria-label="Verification Status Sub-Tabs" className="flex flex-wrap items-center gap-1">
          {[
            { id: 'unverified', label: 'Unverified (Pending)', count: subCounts.unverified ?? 0 },
            { id: 'verified', label: 'Verified', count: subCounts.verified ?? 0 },
            { id: 'needs_info', label: 'Needs Info', count: subCounts.needs_info ?? 0 },
            { id: 'rejected', label: 'Rejected', count: subCounts.rejected ?? 0 },
            { id: 'all', label: 'All', count: subCounts.all ?? 0 }
          ].map(st => {
            const on = subTab === st.id;
            return (
              <button
                key={st.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => switchSubTab(st.id)}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                  on ? 'bg-brand-green text-white' : 'text-neutral-600 hover:bg-neutral-100'
                }`}
              >
                <span>{st.label}</span>
                <span className={`rounded-full px-1.5 text-[0.6875rem] font-bold tabular-nums ${on ? 'bg-white/25 text-white' : 'bg-neutral-100 text-neutral-600'}`}>
                  {st.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="px-2 text-[0.6875rem] font-medium text-neutral-500">
          Sort: <strong className="text-neutral-800">{data?.effective_sort === 'fifo' ? 'Oldest First (FIFO)' : data?.effective_sort === 'newest' ? 'Newest First' : (data?.effective_sort || 'FIFO')}</strong>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="rounded-2xl border border-neutral-200 bg-white p-4 space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label className="block text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500 mb-1">
              Search Name / TNV ID / District / Ref
            </label>
            <input
              type="search"
              value={search}
              maxLength={100}
              onChange={(e) => { setSearch(e.target.value); setOffset(0); }}
              placeholder="e.g., Priya, TNV-CH-0001, PAY_..."
              className="w-full rounded-lg border border-neutral-300 px-3 py-1.5 text-xs focus:border-brand-green focus:outline-none focus:ring-1 focus:ring-brand-green"
            />
          </div>

          <div>
            <label className="block text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500 mb-1">District</label>
            <select value={district} onChange={(e) => { setDistrict(e.target.value); setOffset(0); }} className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs">
              <option value="">All districts</option>
              {DISTRICTS.map(d => <option key={d.name} value={d.name}>{d.name}</option>)}
            </select>
          </div>

          {activeTab === 'payment_incomplete' ? (
            <div>
              <label className="block text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500 mb-1">Payment State</label>
              <select value={paymentIssueFilter} onChange={(e) => { setPaymentIssueFilter(e.target.value); setOffset(0); }} className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs">
                <option value="">All incomplete</option>
                <option value="pending">Pending Verification</option>
                <option value="failed">Failed / Rejected</option>
                <option value="refunded">Refunded</option>
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500 mb-1">Wing</label>
              <select value={wing} onChange={(e) => { setWing(e.target.value); setOffset(0); }} className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs">
                <option value="">All wings</option>
                {WINGS.map(w => <option key={w} value={w}>{w}</option>)}
              </select>
            </div>
          )}

          <div>
            <label className="block text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500 mb-1">SLA State</label>
            <select value={slaState} onChange={(e) => { setSlaState(e.target.value); setOffset(0); }} className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs">
              <option value="">All SLA states</option>
              <option value="on_track">On track</option>
              <option value="near_cutoff">Near cutoff</option>
              <option value="overdue">Overdue past SLA</option>
            </select>
          </div>

          <div>
            <label className="block text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500 mb-1">Sort Order</label>
            <select value={sort} onChange={(e) => { setSort(e.target.value); setOffset(0); }} className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs">
              <option value="">Default ({subTab === 'unverified' || subTab === 'needs_info' ? 'Oldest First FIFO' : 'Newest First'})</option>
              <option value="fifo">Oldest First (FIFO)</option>
              <option value="newest">Newest First</option>
              <option value="sla_due">SLA Due Earliest</option>
              <option value="name">Name (A–Z)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-2 border-t border-neutral-100 pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[0.6875rem] text-neutral-600">
              From{' '}
              <input type="date" aria-invalid={Boolean(dateFrom && dateTo && dateFrom > dateTo)} value={dateFrom} max={dateTo || undefined} onChange={(e) => { setDateFrom(e.target.value); setOffset(0); }} className="rounded-lg border border-neutral-300 px-2 py-1 text-xs" />
            </label>
            <label className="text-[0.6875rem] text-neutral-600">
              To{' '}
              <input type="date" aria-invalid={Boolean(dateFrom && dateTo && dateFrom > dateTo)} value={dateTo} min={dateFrom || undefined} onChange={(e) => { setDateTo(e.target.value); setOffset(0); }} className="rounded-lg border border-neutral-300 px-2 py-1 text-xs" />
            </label>
            {(search || district || wing || slaState || dateFrom || dateTo || paymentIssueFilter || sort) && (
              <button
                type="button"
                onClick={() => {
                  setSearch(''); setDistrict(''); setWing(''); setSlaState(''); setDateFrom(''); setDateTo(''); setPaymentIssueFilter(''); setSort(''); setOffset(0);
                }}
                className="text-xs font-bold text-brand-green-dark hover:underline"
              >
                Reset filters
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-neutral-600">
            <span>Rows:</span>
            <select value={limit} onChange={(e) => { setLimit(Number(e.target.value)); setOffset(0); }} className="rounded-lg border border-neutral-300 px-2 py-1 text-xs bg-white">
              {[10, 25, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        </div>
      </div>

      {toast && (
        <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900">
          {toast}
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-900">
          {errorMsg}
        </div>
      )}

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-green/40 bg-brand-green-tint/70 px-4 py-2.5">
          <span className="text-xs font-bold text-brand-green-dark">
            {selectedIds.length} member{selectedIds.length === 1 ? '' : 's'} selected (max {VERIFICATION_BULK_LIMIT})
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setSelectedIds([])} className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700">
              Clear
            </button>
            <button type="button" onClick={() => { bulkRequestKey.current = crypto.randomUUID(); setBulkModalOpen(true); }} className="rounded-lg bg-brand-green px-3.5 py-1.5 text-xs font-bold text-white hover:bg-brand-green-dark">
              Bulk Verify ({selectedIds.length})
            </button>
          </div>
        </div>
      )}

      {/* Queue Table */}
      <div className="overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-sm">
        {loading ? (
          <div className="py-12 text-center text-xs font-semibold text-neutral-500">Loading verification queue...</div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center px-4">
            <p className="text-sm font-bold text-neutral-800">No members in this queue</p>
            <p className="mt-1 text-xs text-neutral-500">Try another status sub-tab or reset active filters.</p>
          </div>
        ) : (
          <table className="w-full min-w-[880px] text-left text-xs">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-600">
              <tr>
                <th className="w-10 px-3 py-3">
                  {selectableItems.length > 0 && (
                    <input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAll} aria-label="Select all visible pending members" />
                  )}
                </th>
                <th className="px-3 py-3">TNV ID &amp; Member</th>
                <th className="px-3 py-3">District / Location</th>
                {activeTab === 'paid_supporting' ? (
                  <>
                    <th className="px-3 py-3">Payment Ref &amp; Date</th>
                    <th className="px-3 py-3">Tree Dedication</th>
                  </>
                ) : activeTab === 'payment_incomplete' ? (
                  <>
                    <th className="px-3 py-3">Payment Status &amp; Ref</th>
                    <th className="px-3 py-3">Submitted Date</th>
                  </>
                ) : (
                  <>
                    <th className="px-3 py-3">Wing / Interest</th>
                    <th className="px-3 py-3">Registered Date</th>
                  </>
                )}
                <th className="px-3 py-3">SLA Wait Time</th>
                <th className="px-3 py-3">Verification Status</th>
                <th className="px-3 py-3 text-right">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {items.map(row => {
                const stMeta = VERIFICATION_STATUS_META[row.verification_status] || VERIFICATION_STATUS_META.unverified;
                const canCheck = row.verification_status === 'unverified' || row.verification_status === 'needs_info';
                const td = row.tree_dedication;
                const treeLabel = td && td.dedicate_for === 'other'
                  ? `For: ${td.honoree_name || 'Dedicatee'}${td.occasion ? ` (${td.occasion})` : ''}`
                  : 'Self (Own Name)';

                return (
                  <tr key={row.id} className="hover:bg-neutral-50/70">
                    <td className="px-3 py-3">
                      {canCheck && (
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(row.id)}
                          onChange={() => toggleSelect(row.id)}
                          aria-label={`Select ${row.full_name}`}
                        />
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-bold text-neutral-900">{row.full_name}</div>
                      <div className="font-mono text-[0.6875rem] text-neutral-500">{row.tnv_id || 'Pending ID'}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-neutral-800">{row.district_name || 'Tamil Nadu'}</div>
                      <div className="text-[0.6875rem] text-neutral-500">
                        {row.zone ? `Zone ${row.zone}${row.ward ? ` · Ward ${row.ward}` : ''}` : (row.assembly_constituency || '—')}
                      </div>
                    </td>

                    {activeTab === 'paid_supporting' ? (
                      <>
                        <td className="px-3 py-3">
                          <div className="font-mono font-semibold text-neutral-800">{row.gateway_ref || row.receipt_no || 'PAID'}</div>
                          <div className="text-[0.6875rem] text-neutral-500">{formatDateTimeIst(row.payment_confirmed_at)}</div>
                        </td>
                        <td className="px-3 py-3 text-neutral-700">{treeLabel}</td>
                      </>
                    ) : activeTab === 'payment_incomplete' ? (
                      <>
                        <td className="px-3 py-3">
                          <span className="inline-flex rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[0.6875rem] font-bold uppercase text-rose-700">
                            {row.payment_status}
                          </span>
                          <div className="mt-0.5 font-mono text-[0.6875rem] text-neutral-500">{row.gateway_ref || 'No gateway ref'}</div>
                        </td>
                        <td className="px-3 py-3 text-neutral-600">{formatDateTimeIst(row.registered_at)}</td>
                      </>
                    ) : (
                      <>
                        <td className="px-3 py-3 text-neutral-800">{row.wing_name || 'General'}</td>
                        <td className="px-3 py-3 text-neutral-600">{formatDateTimeIst(row.registered_at)}</td>
                      </>
                    )}

                    <td className="px-3 py-3"><SlaPill row={row} /></td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-[0.6875rem] font-bold ${stMeta.cls}`}>
                        {stMeta.label}
                      </span>
                      {(row.verification_note || row.rejection_reason) && (
                        <div className="mt-1 max-w-[180px] truncate text-[0.625rem] text-neutral-500" title={row.rejection_reason || row.verification_note}>
                          {row.rejection_reason || row.verification_note}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {canCheck && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleQuickVerify(row)}
                              className="rounded-lg bg-brand-green px-2.5 py-1 text-[0.6875rem] font-bold text-white hover:bg-brand-green-dark"
                            >
                              Verify
                            </button>
                            {row.verification_status === 'unverified' && (
                              <button
                                type="button"
                                onClick={() => openReasonModal(row, 'needs_info')}
                                className="rounded-lg border border-orange-300 bg-orange-50 px-2 py-1 text-[0.6875rem] font-bold text-orange-800 hover:bg-orange-100"
                              >
                                Request Info
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openReasonModal(row, 'rejected')}
                              className="rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 text-[0.6875rem] font-bold text-rose-700 hover:bg-rose-100"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {row.verification_status === 'verified' && isMasterAdmin && (
                          <button
                            type="button"
                            onClick={() => openReasonModal(row, 'unverified')}
                            className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[0.6875rem] font-bold text-amber-900 hover:bg-amber-100"
                          >
                            Revert
                          </button>
                        )}
                        {onOpenProfile && (
                          <button
                            type="button"
                            onClick={() => onOpenProfile(row)}
                            className="rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-[0.6875rem] font-semibold text-neutral-700 hover:bg-neutral-100"
                          >
                            View Profile
                          </button>
                        )}
                        {!isMasterAdmin && (
                          <button type="button" onClick={() => openAuditDrawer(row.id)}
                            className="rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-[0.6875rem] font-semibold text-neutral-700">
                            Audit history
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      {total > limit && (
        <div className="flex items-center justify-between text-xs text-neutral-600">
          <span>
            Showing {offset + 1}–{Math.min(offset + limit, total)} of {total}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - limit))}
              className="rounded-lg border border-neutral-300 bg-white px-3 py-1 font-semibold disabled:opacity-40"
            >
              Previous
            </button>
            <span>Page {currentPage} / {pageCount}</span>
            <button
              type="button"
              disabled={offset + limit >= total}
              onClick={() => setOffset(offset + limit)}
              className="rounded-lg border border-neutral-300 bg-white px-3 py-1 font-semibold disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Single Action Reason Modal (Request Info / Reject / Revert) */}
      {actionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <form onSubmit={submitReasonModal} className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-4">
            <h3 className="font-display text-base font-bold text-neutral-900">{actionModal.title}</h3>
            {actionModal.nextStatus === 'rejected' && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
                Confirming rejection will move this member out of active verification and record a permanent audit entry.
              </p>
            )}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="ver-reason-input" className="text-xs font-bold text-neutral-700">
                  Reason / Note <span className="text-rose-600">*</span>
                </label>
                <span className="text-[0.6875rem] text-neutral-500">{reasonText.trim().length} / 500</span>
              </div>
              <textarea
                id="ver-reason-input"
                ref={reasonRef}
                rows={4}
                maxLength={500}
                value={reasonText}
                aria-invalid={reasonError ? 'true' : 'false'}
                onChange={(e) => { setReasonText(e.target.value); if (reasonError) setReasonError(''); }}
                onBlur={() => {
                  const err = validateTransitionReason(reasonText, true);
                  if (err) setReasonError(err);
                }}
                placeholder="Enter clear verification note or reason (10–500 characters)..."
                className={`w-full rounded-xl border px-3 py-2 text-xs focus:outline-none focus:ring-2 ${reasonError ? 'border-rose-500 focus:ring-rose-200' : 'border-neutral-300 focus:ring-brand-green/30'}`}
              />
              {reasonError && <p className="mt-1 text-xs font-semibold text-rose-600">{reasonError}</p>}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setActionModal(null)} className="rounded-xl border border-neutral-300 px-4 py-2 text-xs font-bold text-neutral-700">
                Cancel
              </button>
              <button
                type="submit"
                disabled={actionSubmitting}
                className={`rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50 ${actionModal.nextStatus === 'rejected' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-brand-green-dark hover:bg-brand-green'}`}
              >
                {actionSubmitting ? 'Saving...' : actionModal.confirmLabel}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Verify Confirmation Modal */}
      {bulkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-4">
            <h3 className="font-display text-base font-bold text-neutral-900">Confirm Bulk Verification</h3>
            <p className="text-xs text-neutral-700 leading-relaxed">
              You are about to verify <strong>{selectedIds.length}</strong> member(s). Each verified member will receive a TNV ID, approval email, and an immutable audit log entry.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setBulkModalOpen(false)} className="rounded-xl border border-neutral-300 px-4 py-2 text-xs font-bold text-neutral-700">
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkSubmitting}
                onClick={handleBulkVerifyConfirm}
                className="rounded-xl bg-brand-green px-4 py-2 text-xs font-bold text-white hover:bg-brand-green-dark disabled:opacity-50"
              >
                {bulkSubmitting ? 'Verifying...' : `Verify ${selectedIds.length} Member(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Immutable Audit Log Modal */}
      {auditOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-2xl max-h-[80vh] flex flex-col rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3">
              <h3 className="font-display text-base font-bold text-neutral-900">Immutable Verification Audit Log</h3>
              <button type="button" onClick={() => setAuditOpen(false)} className="rounded-lg border border-neutral-300 px-2.5 py-1 text-xs font-bold text-neutral-700">
                Close
              </button>
            </div>
            <div className="mt-3 overflow-y-auto space-y-2">
              {auditLoading ? (
                <p className="py-8 text-center text-xs text-neutral-500">Loading audit logs...</p>
              ) : auditError ? (
                <p role="alert" className="py-8 text-center text-xs text-rose-700">{auditError}</p>
              ) : auditLogs.length === 0 ? (
                <p className="py-8 text-center text-xs text-neutral-500">No verification transitions logged yet.</p>
              ) : (
                auditLogs.map(log => (
                  <div key={log.id} className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-neutral-900">
                        {log.target_name} ({log.target_tnv_id || log.target_user_id})
                      </span>
                      <span className="text-[0.6875rem] text-neutral-500">{formatDateTimeIst(log.timestamp)}</span>
                    </div>
                    <div className="mt-1 text-neutral-700">
                      <span className="font-semibold">{log.from_status}</span> &rarr; <span className="font-bold text-brand-green-dark">{log.to_status}</span>
                      {' · '}by {log.actor_name} ({log.actor_role})
                    </div>
                    {log.reason && <p className="mt-1 text-neutral-600">Reason: {log.reason}</p>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
