import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { getCurrentUser, logout } from '../lib/authService.js';
import { getToken } from '../lib/session.js';
import { institutionPortfolioPath, portfolioPath } from '../lib/portfolio.js';
import { formatPhoneDisplay } from '../lib/phone.js';
import CollaborationLetter from '../components/partner/CollaborationLetter.jsx';
import OrgActivitiesTab from '../components/partner/OrgActivitiesTab.jsx';
import OrgRequestsTab from '../components/partner/OrgRequestsTab.jsx';
import SupportInquiryBox from '../components/SupportInquiryBox.jsx';
import Spinner from '../components/Spinner.jsx';

const STATUS = {
  pending: { label: 'Under review', cls: 'border-amber-200 bg-amber-50 text-amber-800', text: 'Our team is reviewing your application and will be in touch shortly.' },
  approved: { label: 'Approved Partner', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800', text: 'Your organisation is an approved TNV partner.' },
  rejected: { label: 'Not approved', cls: 'border-rose-200 bg-rose-50 text-rose-800', text: 'This application was not approved.' }
};

function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function KpiCard({ label, value, note, accent = 'text-brand-green-dark' }) {
  return (
    <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-5 shadow-sm">
      <div className="text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-500">{label}</div>
      <div className={`mt-1.5 font-display text-2xl font-black tabular-nums ${accent}`}>{value}</div>
      {note && <div className="mt-1 text-xs text-neutral-muted">{note}</div>}
    </div>
  );
}

function InfoItem({ label, value, mono = false }) {
  if (!value) return null;
  return (
    <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3 min-w-0">
      <dt className="text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-500">{label}</dt>
      <dd className={`mt-1 break-words text-sm font-semibold text-neutral-ink ${mono ? 'font-mono text-brand-green-dark' : ''}`}>{value}</dd>
    </div>
  );
}

export default function NgoPortal() {
  const navigate = useNavigate();
  const location = useLocation();
  const [state, setState] = useState({
    loading: true,
    error: '',
    organisation: null,
    members: [],
    letter: null,
    referral: null,
    summary: null,
    contactAccessGranted: false
  });
  const [activeTab, setActiveTab] = useState('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [welcomeDismissed, setWelcomeDismissed] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [activitiesSummary, setActivitiesSummary] = useState(null);
  const [requestsSummary, setRequestsSummary] = useState(null);

  // Roster filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [wingFilter, setWingFilter] = useState('all');
  const [sortBy, setSortBy] = useState('newest');

  useEffect(() => {
    const token = getToken();
    const user = getCurrentUser();
    if (!token || user?.role !== 'ngo') {
      navigate('/login', { replace: true });
      return;
    }
    let live = true;
    (async () => {
      const res = await api('/api/ngo/me', { token });
      if (!live) return;
      if (res.status === 401) {
        logout();
        navigate('/login', { replace: true });
        return;
      }
      if (!res.ok) {
        setState(s => ({ ...s, loading: false, error: res.data?.error || 'Could not load your organisation details.' }));
        return;
      }
      const organisation = res.data.organisation;
      const dismissedKey = organisation?.id ? `tnv_ngo_welcome_dismissed_${organisation.id}` : '';
      const savedDismissed = dismissedKey ? localStorage.getItem(dismissedKey) === '1' : false;
      setWelcomeDismissed(savedDismissed);
      setState({
        loading: false,
        error: '',
        organisation,
        members: res.data.members || [],
        letter: res.data.collaboration_letter || null,
        referral: res.data.referral || null,
        summary: res.data.summary || null,
        contactAccessGranted: Boolean(res.data.contact_access_granted)
      });
    })();
    return () => { live = false; };
  }, [navigate]);

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const switchTab = tab => {
    setActiveTab(tab);
    setSidebarOpen(false);
  };

  const org = state.organisation;
  const members = state.members;
  const orgCode = org?.org_code || state.referral?.org_code || '';
  const joinUrl = typeof window !== 'undefined' && orgCode
    ? `${window.location.origin}/register?type=individual&org=${encodeURIComponent(orgCode)}`
    : '';

  const copyValue = async (key, value) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 2000);
    } catch (_e) {}
  };

  const dismissWelcome = () => {
    setWelcomeDismissed(true);
    if (org?.id) {
      try { localStorage.setItem(`tnv_ngo_welcome_dismissed_${org.id}`, '1'); } catch (_e) {}
    }
  };

  const showWelcomeBanner = Boolean(location.state?.ngoRegistered && !welcomeDismissed);

  const stats = useMemo(() => {
    const active = members.filter(m => m.status === 'approved').length;
    const pending = members.filter(m => m.status !== 'approved').length;
    const totalPoints = members.reduce((sum, m) => sum + (Number(m.points) || 0), 0);
    const upcomingEvents = activitiesSummary
      ? activitiesSummary.filter(a => !['Completed', 'Cancelled'].includes(a.status)).length
      : (state.summary?.upcoming_activities?.length || 0);
    const pendingRequests = requestsSummary
      ? requestsSummary.filter(r => r.status === 'Pending' || r.status === 'Needs Info').length
      : (state.summary?.pending_requests_count || 0);
    return { total: members.length, active, pending, totalPoints, upcomingEvents, pendingRequests };
  }, [members, activitiesSummary, requestsSummary, state.summary]);

  const wings = useMemo(() => {
    const set = new Set(members.map(m => m.wing_name).filter(Boolean));
    return Array.from(set).sort();
  }, [members]);

  const filtersActive = Boolean(search.trim() || statusFilter !== 'all' || wingFilter !== 'all');

  const clearRosterFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setWingFilter('all');
    setSortBy('newest');
  };

  const filteredMembers = useMemo(() => {
    const q = search.trim().slice(0, 100).toLowerCase();
    const list = members.filter(m => {
      if (statusFilter === 'active' && m.status !== 'approved') return false;
      if (statusFilter === 'pending' && m.status === 'approved') return false;
      if (wingFilter !== 'all' && m.wing_name !== wingFilter) return false;
      if (!q) return true;
      return [m.full_name, m.tnv_id, m.district_name, m.wing_name, m.department]
        .some(v => v && String(v).toLowerCase().includes(q));
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'points') return (Number(b.points) || 0) - (Number(a.points) || 0);
      if (sortBy === 'name') return String(a.full_name || '').localeCompare(String(b.full_name || ''));
      return new Date(b.created_at || 0) - new Date(a.created_at || 0);
    });
  }, [members, search, statusFilter, wingFilter, sortBy]);

  if (state.loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-neutral-bg">
        <Spinner className="h-8 w-8 text-brand-green" />
      </div>
    );
  }

  const status = STATUS[org?.status] || STATUS.pending;
  const logoSrc = org?.logo || org?.logo_path || '';
  const feePaid = Boolean(org?.membership_paid || org?.payment_status === 'paid');
  const feePendingVerify = !feePaid && org?.payment_status === 'pending_verification';
  const showMembership = org && org.participation_type !== 'volunteer';
  const portfolioUrl = org?.status === 'approved' ? institutionPortfolioPath(org.organisation_name, org.id) : null;

  // Modular WORKSPACE navigation leaving a clean slot before Sign Out for Phase 4
  const navItems = [
    { id: 'overview', label: 'Overview', icon: 'M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z' },
    { id: 'volunteers', label: `Our Volunteers (${stats.total})`, badgeCount: stats.total, icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z' },
    { id: 'activities', label: 'Tasks & Events', badgeCount: stats.upcomingEvents || null, icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' },
    { id: 'requests', label: 'Requests to TNV', badgeCount: stats.pendingRequests || null, icon: 'M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z' },
    { id: 'support', label: 'Queries & Support', icon: 'M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z' },
    { id: 'profile', label: 'Organisation Profile', icon: 'M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4' }
  ];

  const renderMemberRow = m => (
    <li key={m.id} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-green-tint text-sm font-bold text-brand-green-dark">
          {m.photo_path ? <img src={m.photo_path} alt="" className="h-full w-full object-cover" /> : (m.full_name || 'V').charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          {m.status === 'approved' && m.tnv_id ? (
            <Link to={portfolioPath(m.full_name, m.tnv_id)} className="block truncate text-sm font-bold text-brand-green-dark hover:underline">
              {m.full_name}
            </Link>
          ) : (
            <p className="truncate text-sm font-bold text-neutral-ink">{m.full_name}</p>
          )}
          <p className="truncate text-xs text-neutral-muted">
            {[m.tnv_id, m.district_name, m.wing_name, m.created_at ? `Joined ${formatDate(m.created_at)}` : ''].filter(Boolean).join(' · ')}
          </p>
          {state.contactAccessGranted && (m.phone || m.email) && (
            <p className="truncate text-xs font-medium text-brand-green-dark">
              {[m.phone ? formatPhoneDisplay(m.phone) : '', m.email].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0 pl-14 sm:pl-0">
        {m.is_supporting_member && (
          <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[0.6875rem] font-bold text-amber-900">
            Supporting Member
          </span>
        )}
        <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-bold text-amber-900">
          {m.points || 0} pts
        </span>
        {(() => {
          const vs = m.verification_status || (m.status === 'approved' ? 'verified' : (m.status === 'rejected' ? 'rejected' : 'unverified'));
          const badge = m.verification_badge || (vs === 'verified' ? 'Verified' : vs === 'needs_info' ? 'Needs Info' : vs === 'rejected' ? 'Rejected' : 'Pending Verification');
          const cls = vs === 'verified'
            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
            : vs === 'needs_info'
              ? 'border-orange-200 bg-orange-50 text-orange-800'
              : vs === 'rejected'
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-amber-200 bg-amber-50 text-amber-700';
          return (
            <span className={`rounded-full border px-2.5 py-0.5 text-[0.6875rem] font-bold ${cls}`}>
              {badge}
            </span>
          );
        })()}
      </div>
    </li>
  );

  return (
    <div className="flex h-screen bg-neutral-bg font-sans antialiased text-neutral-ink overflow-hidden">
      {/* Sidebar Drawer (<1024px) & Fixed Sidebar (>=1024px) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-72 h-full flex-col justify-between bg-brand-green-dark text-slate-200 transition-transform duration-300 lg:relative lg:translate-x-0 shrink-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col flex-1 min-h-0">
          <div className="flex items-center gap-3.5 border-b border-emerald-950/60 px-6 py-5 shrink-0">
            <Link to="/" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white p-1 shadow-sm">
              <img src="/tnv-logo.png" alt="TNV" className="h-full w-full object-contain" />
            </Link>
            <div className="min-w-0">
              <h2 className="truncate font-display text-sm font-extrabold tracking-wide text-white">
                Tamil Nadu Volunteers
              </h2>
              <p className="truncate text-xs font-semibold text-brand-yellow font-display">Institution &amp; NGO Hub</p>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-1">
            <div className="px-3 pb-1 text-[0.6875rem] font-bold uppercase tracking-wider text-emerald-300/60 font-display">
              WORKSPACE
            </div>
            <nav className="space-y-1" aria-label="Partner workspace navigation">
              {navItems.map(item => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => switchTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex w-full min-h-tap items-center justify-between gap-2 rounded-xl px-3.5 py-3 text-sm font-semibold transition-all ${
                      isActive
                        ? 'bg-brand-green text-white shadow-sm font-bold ring-1 ring-white/15'
                        : 'text-emerald-100/80 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
                      </svg>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[0.6875rem] font-bold tabular-nums ${isActive ? 'bg-white/20 text-white' : 'bg-white/10 text-emerald-100'}`}>
                        {item.badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}

              {portfolioUrl && (
                <Link
                  to={portfolioUrl}
                  className="flex w-full min-h-tap items-center justify-between rounded-xl px-3.5 py-3 text-sm font-semibold text-emerald-100/80 hover:bg-white/10 hover:text-white transition-all"
                >
                  <span className="flex items-center gap-3">
                    <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
                    </svg>
                    <span>Public Portfolio</span>
                  </span>
                  <span className="text-xs font-bold text-brand-yellow">↗</span>
                </Link>
              )}
            </nav>
          </div>
        </div>

        {/* Reserved clean slot for future Phase 4 partner help & sign out */}
        <div className="border-t border-emerald-950/60 p-4 space-y-2">
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full min-h-tap items-center justify-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-600/80 transition-colors"
          >
            Sign Out
          </button>
        </div>
      </aside>

      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Main Workspace */}
      <div className="flex flex-1 flex-col h-full overflow-hidden min-w-0">
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-brand-green-tint/80 bg-white px-4 sm:px-8">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="min-h-tap min-w-[44px] grid place-items-center rounded-lg p-2 text-neutral-700 hover:bg-neutral-bg lg:hidden shrink-0"
              aria-label="Toggle sidebar"
            >
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-base sm:text-lg font-bold text-brand-green-dark">
                {activeTab === 'volunteers'
                  ? 'Linked Volunteers Roster'
                  : activeTab === 'activities'
                  ? 'Tasks & Events'
                  : activeTab === 'requests'
                  ? 'Requests to TNV'
                  : activeTab === 'support'
                  ? 'Queries & Support'
                  : activeTab === 'profile'
                  ? 'Organisation Profile'
                  : 'Institution Dashboard'}
              </h1>
              <div className="truncate text-[0.6875rem] text-neutral-muted">Tamil Nadu Volunteers / Partner Portal</div>
            </div>
          </div>

          {org && (
            <button
              type="button"
              onClick={() => switchTab('profile')}
              title={`${org.organisation_name}${orgCode ? ` (${orgCode})` : ''}`}
              className="flex min-h-tap min-w-0 max-w-[190px] sm:max-w-[230px] lg:max-w-[260px] shrink-0 items-center gap-2 rounded-xl border border-brand-green-tint/80 bg-neutral-bg/60 px-2.5 py-1 text-left hover:bg-brand-green-tint/40 transition-colors"
            >
              <div className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-white ring-1 ring-brand-green/20">
                {logoSrc ? (
                  <img src={logoSrc} alt="" className="h-full w-full object-contain" />
                ) : (
                  <span className="text-xs font-bold text-brand-green-dark">{(org.organisation_name || 'O').charAt(0).toUpperCase()}</span>
                )}
              </div>
              <span className="hidden sm:block min-w-0 flex-1">
                <span className="block truncate text-xs font-bold text-neutral-ink">{org.organisation_name}</span>
                <span className="block truncate font-mono text-[0.625rem] text-brand-green-dark">
                  {orgCode || org.district_name || 'Partner'}
                </span>
              </span>
            </button>
          )}
        </header>

        <main className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-8 space-y-6">
          {state.error && (
            <p role="alert" className="rounded-xl border border-rose-200 bg-white p-4 text-sm font-medium text-rose-700">
              {state.error}
            </p>
          )}

          {org && (
            <>
              {showWelcomeBanner && (
                <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50/90 p-4 text-sm font-semibold text-emerald-950">
                  <span>
                    Registered successfully! Welcome to Tamil Nadu Volunteers. Your Organisation ID is{' '}
                    <span className="font-mono font-bold">{orgCode}</span>.
                  </span>
                  <button
                    type="button"
                    onClick={dismissWelcome}
                    aria-label="Dismiss welcome banner"
                    className="rounded-lg px-2 py-0.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
                  >
                    ✕
                  </button>
                </div>
              )}

              {location.state?.justRegistered && !location.state?.ngoRegistered && (
                <div className="rounded-xl border border-brand-green/30 bg-brand-green-tint p-4 text-sm font-semibold text-brand-green-dark">
                  Thank you. Your application has been received.
                  {location.state?.paymentSubmitted && ' Your payment proof is being verified.'}
                </div>
              )}

              {showMembership && !location.state?.paymentSubmitted && !feePaid && !feePendingVerify && (
                <div role="status" className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-display font-bold text-amber-900">Membership fee pending</p>
                    <p className="mt-0.5 text-sm text-amber-900/80">
                      Complete the ₹365 Annual Supporting Membership Contribution to activate organisation member benefits.
                    </p>
                  </div>
                  <Link
                    to="/register/payment"
                    state={{ account: 'organisation', profile: getCurrentUser()?.profile }}
                    className="btn-register min-h-tap shrink-0 px-5 text-sm font-bold"
                  >
                    Pay ₹365 now
                  </Link>
                </div>
              )}

              {/* OVERVIEW TAB */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  <section className="rounded-2xl border border-brand-green-tint bg-gradient-to-r from-brand-green-tint/80 via-white to-brand-yellow-tint/40 p-6 sm:p-8 shadow-sm">
                    <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-5 min-w-0">
                        <div className="grid h-16 w-16 sm:h-20 sm:w-20 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white p-1.5 shadow-md ring-2 ring-brand-green/20">
                          {logoSrc ? (
                            <img src={logoSrc} alt={org.organisation_name} className="h-full w-full object-contain rounded-xl" />
                          ) : (
                            <span className="font-display text-2xl font-black text-brand-green-dark">
                              {(org.organisation_name || 'O').charAt(0).toUpperCase()}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 space-y-1.5">
                          <h2 className="truncate font-display text-xl sm:text-2xl font-black text-brand-green-dark">
                            {org.organisation_name}
                          </h2>
                          <p className="text-xs text-neutral-600">
                            {[org.category, org.district_name, org.city].filter(Boolean).join(' · ')}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {orgCode && (
                              <span className="inline-flex items-center rounded-full border border-brand-green/30 bg-white px-3 py-0.5 font-mono text-xs font-bold text-brand-green-dark">
                                ID: {orgCode}
                              </span>
                            )}
                            <span className={`inline-block rounded-full border px-3 py-0.5 text-xs font-bold ${status.cls}`}>
                              {status.label}
                            </span>
                            {org.zone_name && (
                              <span className="rounded-full border border-neutral-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-neutral-700">
                                {org.zone_name}{org.ward ? ` · Ward ${org.ward}` : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap sm:flex-col gap-2 shrink-0">
                        {portfolioUrl && (
                          <Link
                            to={portfolioUrl}
                            className="btn-register min-h-tap px-4 text-xs font-bold flex items-center justify-center gap-1.5"
                          >
                            View Public Portfolio ↗
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => switchTab('volunteers')}
                          className="btn-outline min-h-tap px-4 text-xs font-bold"
                        >
                          Manage Volunteers ({stats.total})
                        </button>
                      </div>
                    </div>
                  </section>

                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <KpiCard label="Total Volunteers" value={stats.total} note="Linked to your organisation" />
                    <KpiCard label="Active Members" value={stats.active} note="Approved by TNV" accent="text-emerald-700" />
                    <KpiCard label="Upcoming Events" value={stats.upcomingEvents} note="Tasks & Events pipeline" />
                    <KpiCard label="Pending Requests" value={stats.pendingRequests} note="Awaiting TNV response" accent="text-amber-700" />
                  </div>

                  {/* Collaboration Letter Summary Card */}
                  <CollaborationLetter
                    org={org}
                    letter={state.letter}
                    compact
                    onOpenFull={() => switchTab('profile')}
                  />

                  <div className="grid gap-6 lg:grid-cols-2">
                    <section className="rounded-2xl bg-white p-5 sm:p-6 shadow-sm ring-1 ring-brand-green-tint/80">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <h3 className="font-display text-base font-bold text-brand-green-dark">Upcoming Org Tasks &amp; Events</h3>
                          <p className="text-xs text-neutral-muted">Activities scoped to your organisation</p>
                        </div>
                        <button type="button" onClick={() => switchTab('activities')} className="text-xs font-bold text-brand-green hover:underline">
                          Manage →
                        </button>
                      </div>
                      {(state.summary?.upcoming_activities || []).length === 0 ? (
                        <p className="py-8 text-center text-sm text-neutral-500">
                          No upcoming tasks or events yet. Create one under Tasks &amp; Events.
                        </p>
                      ) : (
                        <ul className="mt-3 divide-y divide-neutral-100">
                          {(state.summary?.upcoming_activities || []).map(a => (
                            <li key={a.id} className="py-3 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-bold text-neutral-ink">{a.title}</p>
                                <p className="text-xs text-neutral-muted">{a.activity_type} · {a.mode} · {formatDate(a.start_at)}</p>
                              </div>
                              <span className="shrink-0 rounded-full border border-neutral-200 bg-neutral-50 px-2.5 py-0.5 text-[0.6875rem] font-bold text-neutral-700">
                                {a.status}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    <section className="rounded-2xl bg-white p-5 sm:p-6 shadow-sm ring-1 ring-brand-green-tint/80">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <h3 className="font-display text-base font-bold text-brand-green-dark">Recent Volunteers</h3>
                          <p className="text-xs text-neutral-muted">
                            {state.contactAccessGranted
                              ? 'Contact details shown per TNV approval.'
                              : 'Contact details remain private by default.'}
                          </p>
                        </div>
                        {members.length > 5 && (
                          <button type="button" onClick={() => switchTab('volunteers')} className="text-xs font-bold text-brand-green hover:underline">
                            View all →
                          </button>
                        )}
                      </div>
                      {members.length === 0 ? (
                        <p className="py-8 text-center text-sm text-neutral-500">No volunteers linked to your organisation yet.</p>
                      ) : (
                        <ul className="mt-3 divide-y divide-neutral-100">
                          {members.slice(0, 5).map(renderMemberRow)}
                        </ul>
                      )}
                    </section>
                  </div>

                  <SupportInquiryBox
                    variant="inline"
                    idPrefix="ngo-overview-sup"
                    user={{ id: org.id, org_code: orgCode, email: org.org_email || org.email, phone: org.org_phone }}
                    referenceOptions={[
                      ...(orgCode ? [{ value: orgCode, label: `Organisation (${orgCode})` }] : []),
                      ...(activitiesSummary || state.summary?.upcoming_activities || []).map(a => ({ value: a.id, label: `${a.activity_type}: ${a.title}` }))
                    ]}
                  />
                </div>
              )}

              {/* VOLUNTEERS ROSTER TAB */}
              {activeTab === 'volunteers' && (
                <section className="rounded-2xl bg-white p-5 sm:p-6 shadow-sm ring-1 ring-brand-green-tint/80 space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h2 className="font-display text-lg font-bold text-brand-green-dark">Our Volunteers ({filteredMembers.length})</h2>
                      <p className="text-xs text-neutral-muted">
                        Volunteers registered under {org.organisation_name}.{' '}
                        {state.contactAccessGranted
                          ? 'Contact access approved by TNV.'
                          : 'Phone and email are kept private.'}
                      </p>
                    </div>
                  </div>

                  {members.length > 0 && (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <input
                        type="search"
                        maxLength={100}
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="Search name, TNV ID, district…"
                        aria-label="Search volunteers"
                        className="min-h-tap rounded-xl border border-neutral-300 px-3.5 text-sm focus:border-brand-green focus:outline-none"
                      />
                      <select
                        value={statusFilter}
                        onChange={e => setStatusFilter(e.target.value)}
                        aria-label="Filter by status"
                        className="min-h-tap rounded-xl border border-neutral-300 px-3 text-sm focus:border-brand-green focus:outline-none"
                      >
                        <option value="all">All Statuses</option>
                        <option value="active">Active Only</option>
                        <option value="pending">Pending Only</option>
                      </select>
                      <select
                        value={wingFilter}
                        onChange={e => setWingFilter(e.target.value)}
                        aria-label="Filter by wing"
                        className="min-h-tap rounded-xl border border-neutral-300 px-3 text-sm focus:border-brand-green focus:outline-none"
                      >
                        <option value="all">All Wings</option>
                        {wings.map(w => <option key={w} value={w}>{w}</option>)}
                      </select>
                      <select
                        value={sortBy}
                        onChange={e => setSortBy(e.target.value)}
                        aria-label="Sort volunteers"
                        className="min-h-tap rounded-xl border border-neutral-300 px-3 text-sm focus:border-brand-green focus:outline-none"
                      >
                        <option value="newest">Newest First</option>
                        <option value="points">Highest Points</option>
                        <option value="name">Name (A–Z)</option>
                      </select>
                    </div>
                  )}

                  {members.length === 0 && !filtersActive ? (
                    <div className="rounded-2xl border border-dashed border-brand-green/35 bg-brand-green-tint/20 p-6 text-center space-y-4">
                      <p className="text-sm font-bold text-neutral-ink">No volunteers linked to your organisation yet.</p>
                      <p className="mx-auto max-w-md text-xs text-neutral-600">
                        Share your Organisation ID or referral registration link with your students, employees, or members so they auto-link on signup.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {orgCode && (
                          <button
                            type="button"
                            onClick={() => copyValue('code', orgCode)}
                            className="btn-outline min-h-tap rounded-xl px-4 py-2 text-xs font-bold font-mono"
                          >
                            {copiedKey === 'code' ? 'Copied Org ID!' : `Copy Org ID: ${orgCode}`}
                          </button>
                        )}
                        {joinUrl && (
                          <button
                            type="button"
                            onClick={() => copyValue('link', joinUrl)}
                            className="btn-primary min-h-tap rounded-xl px-4 py-2 text-xs font-bold"
                          >
                            {copiedKey === 'link' ? 'Copied Join Link!' : 'Copy Volunteer Join Link'}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : filteredMembers.length === 0 ? (
                    <div className="py-12 text-center space-y-3">
                      <p className="text-sm text-neutral-500">No volunteers match your current filters.</p>
                      <button
                        type="button"
                        onClick={clearRosterFilters}
                        className="btn-outline min-h-tap rounded-xl px-4 py-2 text-xs font-bold"
                      >
                        Clear all filters
                      </button>
                    </div>
                  ) : (
                    <ul className="divide-y divide-neutral-100">
                      {filteredMembers.map(renderMemberRow)}
                    </ul>
                  )}
                </section>
              )}

              {/* TASKS & EVENTS TAB */}
              {activeTab === 'activities' && (
                <OrgActivitiesTab members={members} onSummaryChange={setActivitiesSummary} />
              )}

              {/* REQUESTS TO TNV TAB */}
              {activeTab === 'requests' && (
                <OrgRequestsTab
                  org={org}
                  members={members}
                  activities={activitiesSummary || state.summary?.upcoming_activities || []}
                  onSummaryChange={setRequestsSummary}
                />
              )}

              {/* QUERIES & SUPPORT TAB */}
              {activeTab === 'support' && (
                <SupportInquiryBox
                  variant="inline"
                  idPrefix="ngo-tab-sup"
                  user={{ id: org.id, org_code: orgCode, email: org.org_email || org.email, phone: org.org_phone }}
                  referenceOptions={[
                    ...(orgCode ? [{ value: orgCode, label: `Organisation (${orgCode})` }] : []),
                    ...(activitiesSummary || state.summary?.upcoming_activities || []).map(a => ({ value: a.id, label: `${a.activity_type}: ${a.title}` }))
                  ]}
                />
              )}

              {activeTab !== 'overview' && activeTab !== 'support' && (
                <SupportInquiryBox
                  variant="launcher"
                  idPrefix="ngo-sub-sup"
                  user={{ id: org.id, org_code: orgCode, email: org.org_email || org.email, phone: org.org_phone }}
                  referenceOptions={[
                    ...(orgCode ? [{ value: orgCode, label: `Organisation (${orgCode})` }] : []),
                    ...(activitiesSummary || state.summary?.upcoming_activities || []).map(a => ({ value: a.id, label: `${a.activity_type}: ${a.title}` }))
                  ]}
                />
              )}

              {/* ORGANISATION PROFILE TAB */}
              {activeTab === 'profile' && (
                <div className="space-y-6">
                  <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-brand-green-tint/80 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="font-display text-lg font-bold text-brand-green-dark">Application &amp; Status</h2>
                        <p className="text-sm text-neutral-700 mt-0.5">{status.text}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {orgCode && (
                          <button
                            type="button"
                            onClick={() => copyValue('profile_code', orgCode)}
                            className="btn-outline min-h-tap rounded-xl px-3.5 text-xs font-bold font-mono"
                          >
                            {copiedKey === 'profile_code' ? 'Copied!' : orgCode}
                          </button>
                        )}
                        {portfolioUrl && (
                          <Link to={portfolioUrl} className="btn-outline min-h-tap px-4 text-xs font-bold">
                            Open Public Portfolio ↗
                          </Link>
                        )}
                      </div>
                    </div>
                    {org.remarks && (
                      <p className="rounded-xl bg-neutral-bg p-3 text-sm text-neutral-700">
                        <strong>Note from TNV:</strong> {org.remarks}
                      </p>
                    )}
                  </section>

                  <CollaborationLetter org={org} letter={state.letter} />

                  <div className="grid gap-6 md:grid-cols-3">
                    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-neutral-200 space-y-3">
                      <h3 className="font-display text-base font-bold text-brand-green-dark">Organisation Details</h3>
                      <dl className="grid gap-2.5">
                        <InfoItem label="Organisation ID (Read-Only)" value={orgCode} mono />
                        <InfoItem label="Category" value={org.category} />
                        <InfoItem label="Registration No." value={org.reg_number} />
                        <InfoItem label="Year Established" value={org.starting_year} />
                        <InfoItem label="Volunteer Strength" value={org.volunteer_strength ? (Number.isFinite(Number(org.volunteer_strength)) ? Number(org.volunteer_strength).toLocaleString('en-IN') : org.volunteer_strength) : null} />
                        <InfoItem label="Website" value={org.website} />
                        <InfoItem label="Applied On" value={formatDate(org.created_at)} />
                      </dl>
                    </section>

                    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-neutral-200 space-y-3">
                      <h3 className="font-display text-base font-bold text-brand-green-dark">Location &amp; Address</h3>
                      <dl className="grid gap-2.5">
                        <InfoItem label="Address" value={org.address} />
                        <InfoItem label="City & PIN" value={[org.city, org.pincode].filter(Boolean).join(' - ')} />
                        <InfoItem label="District" value={org.district_name} />
                        <InfoItem label="Chennai Zone / Ward" value={org.zone_name ? `${org.zone_name}${org.ward ? ` · Ward ${org.ward}` : ''}` : null} />
                        <InfoItem label="Constituency / Area / Locality" value={[org.assembly_constituency, org.panchayat].filter(Boolean).join(' · ')} />
                      </dl>
                    </section>

                    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-neutral-200 space-y-3">
                      <h3 className="font-display text-base font-bold text-brand-green-dark">Contacts &amp; Leadership</h3>
                      <dl className="grid gap-2.5">
                        <InfoItem label="Organisation Email" value={org.org_email} />
                        <InfoItem label="Organisation Phone" value={formatPhoneDisplay(org.org_phone)} />
                        {Array.isArray(org.authority_persons) && org.authority_persons.length > 0 ? (
                          org.authority_persons.map((a, idx) => (
                            <InfoItem
                              key={`auth-${idx}`}
                              label={idx === 0 ? 'Authority Person' : `Authority Person #${idx + 1}`}
                              value={[a.name, a.designation, formatPhoneDisplay(a.phone), a.email].filter(Boolean).join(' · ')}
                            />
                          ))
                        ) : (
                          <InfoItem label="Authority Person" value={[org.chairperson_name, org.chairperson_designation, formatPhoneDisplay(org.chairperson_phone)].filter(Boolean).join(' · ')} />
                        )}
                        <InfoItem label="Point of Contact" value={[org.poc_name, org.poc_designation, formatPhoneDisplay(org.poc_phone)].filter(Boolean).join(' · ')} />
                        <InfoItem label="Secondary / Nodal Contact" value={[org.nodal_name, org.nodal_designation, formatPhoneDisplay(org.nodal_phone)].filter(Boolean).join(' · ')} />
                      </dl>
                    </section>
                  </div>

                  {(org.interests?.length > 0 || org.proposal) && (
                    <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-neutral-200 space-y-4">
                      {Array.isArray(org.interests) && org.interests.length > 0 && (
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500">Areas of Collaboration</h3>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {org.interests.map(tag => (
                              <span key={tag} className="rounded-full bg-brand-green-tint px-3 py-1 text-xs font-semibold text-brand-green-dark">
                                {tag}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      {org.proposal && (
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500">Proposed Initiative</h3>
                          <p className="mt-1.5 whitespace-pre-line text-sm text-neutral-ink">{org.proposal}</p>
                        </div>
                      )}
                    </section>
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
