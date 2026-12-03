import { useState, useEffect, useRef } from 'react';
import { useLocation, Link } from 'react-router-dom';
import jsQR from 'jsqr';
import {
  scannerLogin,
  scannerCheckin,
  toggleCheckout,
  getEventParticipants
} from '../lib/eventService.js';
import Spinner from '../components/Spinner.jsx';
import LiveQrScanner from '../components/LiveQrScanner.jsx';

// Instant audio confirmation chime using Web Audio API
function playChime(success = true) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    if (success) {
      osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.08); // A5
    } else {
      osc.frequency.setValueAtTime(300, ctx.currentTime);
      osc.frequency.setValueAtTime(200, ctx.currentTime + 0.1);
    }
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch (_e) {}
  if (navigator.vibrate) {
    try { navigator.vibrate(success ? [80, 40, 80] : [200]); } catch (_e) {}
  }
}

// Big card shown after each scan: volunteer ID first, then who it is
function ScanResultCard({ result, onShowCompanions }) {
  const att = result.attendee;
  const tone =
    result.type === 'success'
      ? { box: 'bg-emerald-50 border-emerald-400', head: 'text-emerald-800', icon: '✅', label: 'Checked in' }
      : result.type === 'warning'
        ? { box: 'bg-amber-50 border-amber-400', head: 'text-amber-800', icon: '⚠️', label: 'Already checked in' }
        : { box: 'bg-red-50 border-red-400', head: 'text-red-800', icon: '❌', label: 'Not valid' };

  if (!att) {
    return (
      <div className={`rounded-2xl border-2 p-4 ${tone.box}`}>
        <p className={`flex items-center gap-2 font-display text-lg font-extrabold ${tone.head}`}>
          <span>{tone.icon}</span> {tone.label}
        </p>
        <p className="mt-1 text-sm font-semibold text-red-900">{result.message}</p>
        <p className="mt-1 text-[0.6875rem] font-mono text-neutral-500">{result.timestamp}</p>
      </div>
    );
  }

  const volunteerId = att.volunteer_tnv_id;
  const isMember = Boolean(volunteerId || att.user_id);

  return (
    <div className={`rounded-2xl border-2 p-4 sm:p-5 ${tone.box}`}>
      <div className="flex items-start justify-between gap-3">
        <p className={`flex items-center gap-2 font-display text-lg font-extrabold ${tone.head}`}>
          <span>{tone.icon}</span> {tone.label}
        </p>
        <span className="text-[0.6875rem] font-mono text-neutral-500">{result.timestamp}</span>
      </div>
      {result.type === 'warning' && att.checked_in_at && (
        <p className="mt-0.5 text-xs font-semibold text-amber-900">
          First checked in at {new Date(att.checked_in_at).toLocaleTimeString('en-IN')}
        </p>
      )}

      {/* Events are open to anyone, so every participant is identified by the
          ID printed on their pass; TNV membership is shown as a badge */}
      <div className="mt-3 rounded-xl bg-white px-4 py-3 shadow-xs ring-1 ring-black/5">
        <p className="text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-500">Participant ID</p>
        <p className="mt-0.5 break-all font-mono text-xl font-extrabold text-neutral-900 sm:text-2xl">
          {att.ticket_id}
        </p>
        <p className="mt-0.5 text-xs text-neutral-500">Matches the "Ticket" code on their pass.</p>
      </div>

      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <dt className="sr-only">Name</dt>
          <dd className="font-display text-xl font-bold text-neutral-900">{att.name}</dd>
          {isMember && (
            <dd className="rounded-full bg-brand-green px-2.5 py-0.5 text-[0.6875rem] font-bold text-white">
              TNV member{volunteerId ? ` · ${volunteerId}` : ''}
            </dd>
          )}
        </div>
        {att.phone && (
          <div>
            <dt className="inline text-neutral-500">Phone Number: </dt>
            <dd className="inline font-semibold text-neutral-800">{att.phone}</dd>
          </div>
        )}
        <div>
          <dt className="inline text-neutral-500">Email ID: </dt>
          <dd className="inline font-semibold text-neutral-800">{att.email || '—'}</dd>
        </div>
        <div>
          <dt className="inline text-neutral-500">Emergency Contact: </dt>
          <dd className="inline font-semibold text-amber-900">{att.emergency_phone || '—'}</dd>
        </div>
        {att.district && (
          <div>
            <dt className="inline text-neutral-500">District: </dt>
            <dd className="inline text-neutral-800">{att.district}</dd>
          </div>
        )}
        {!att.is_primary && att.primary_name && (
          <div>
            <dt className="inline text-neutral-500">Registered by: </dt>
            <dd className="inline text-neutral-800">{att.primary_name}</dd>
          </div>
        )}
      </dl>
      {Array.isArray(att.group_attendees) && att.group_attendees.length > 1 && onShowCompanions && (
        <div className="mt-3 pt-2.5 border-t border-black/10">
          <button
            type="button"
            onClick={() => onShowCompanions({
              primaryName: att.primary_name || att.name,
              attendees: att.group_attendees.filter(a => a.ticket_id !== att.ticket_id)
            })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-indigo-200 text-indigo-800 font-bold text-xs hover:bg-indigo-50 transition-colors shadow-2xs"
          >
            <span>👥</span>
            <span>Accompanying Persons ({att.group_attendees.length - 1})</span>
          </button>
        </div>
      )}
    </div>
  );
}

export default function ScannerDesk() {
  const location = useLocation();

  // Login form state
  const [username, setUsername] = useState(location.state?.username || '');
  const [password, setPassword] = useState(location.state?.password || '');
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Active session
  const [scannerSession, setScannerSession] = useState(() => {
    try {
      const saved = sessionStorage.getItem('tnv_scanner_session');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  // Native Camera App QR Scanner State (Option 1: 100% Crash-Proof)
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [photoScanError, setPhotoScanError] = useState('');
  const photoInputRef = useRef(null);
  const lastScannedTimeRef = useRef(0);
  const lastScannedCodeRef = useRef('');

  // Manual ticket code state
  const [ticketInput, setTicketInput] = useState('');
  const [checkingIn, setCheckingIn] = useState(false);
  const [scanResult, setScanResult] = useState(null); // { type: 'success' | 'warning' | 'error', message, attendee, timestamp }
  const [recentScans, setRecentScans] = useState([]);

  // Roster & Live Counts
  const [roster, setRoster] = useState([]);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterFilter, setRosterFilter] = useState('all'); // all | checked_in | pending

  // Checkout desk state
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [togglingCheckout, setTogglingCheckout] = useState(false);
  const [displayCount, setDisplayCount] = useState(30);
  // Accompanying persons modal
  const [companionModal, setCompanionModal] = useState(null);

  const inputRef = useRef(null);
  // Scan result card, and how many people this device checked in this session
  const resultRef = useRef(null);
  const [sessionCount, setSessionCount] = useState(0);
  const showResult = () =>
    requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  // Phone camera app (photo) fallback
  const openCamera = () => {
    setPhotoScanError('');
    setLiveOn(false);
    photoInputRef.current?.click();
  };

  // Live scanner inside the page: one code at a time, then "Scan next person"
  const [liveOn, setLiveOn] = useState(false);
  const startLive = () => {
    setPhotoScanError('');
    setLiveOn(true);
  };
  const handleLiveResult = code => {
    setLiveOn(false);
    handleCheckin(code);
  };
  const handleLiveClose = reason => {
    setLiveOn(false);
    if (reason === 'idle') setPhotoScanError('Camera turned off after a minute without a QR code. Tap Scan pass to start again.');
  };

  // Sync session
  const saveSession = (sess) => {
    setScannerSession(sess);
    if (sess) {
      sessionStorage.setItem('tnv_scanner_session', JSON.stringify(sess));
      setIsCheckoutOpen(Boolean(sess.event?.checkout_open));
    } else {
      sessionStorage.removeItem('tnv_scanner_session');
    }
  };

  const handleLogout = () => {
    saveSession(null);
    setScanResult(null);
    setRecentScans([]);
    setRoster([]);
  };

  // Login
  const handleLogin = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      setLoginError('Please enter both scanner username and password.');
      return;
    }

    setLoggingIn(true);
    setLoginError('');

    const res = await scannerLogin(username.trim(), password.trim());
    setLoggingIn(false);

    if (res.ok && res.data?.scanner_token && res.data?.event) {
      saveSession({
        token: res.data.scanner_token,
        event: res.data.event,
        username: username.trim()
      });
      setLoginError('');
    } else {
      setLoginError(res.data?.error || 'Invalid scanner username or password. Please verify credentials.');
    }
  };

  // Fetch Live Attendee Roster
  const fetchRoster = async () => {
    if (!scannerSession?.event?.id || !scannerSession?.token) return;
    setLoadingRoster(true);
    const res = await getEventParticipants(scannerSession.event.id, scannerSession.token, { fresh: true });
    setLoadingRoster(false);

    if (res.ok && Array.isArray(res.data?.participants)) {
      const allAttendees = [];
      res.data.participants.forEach(reg => {
        if (Array.isArray(reg.attendees) && reg.attendees.length > 0) {
          reg.attendees.forEach(att => {
            allAttendees.push({
              ...att,
              registration_id: reg.id,
              // Only the person who registered is the TNV member; companions are guests
              user_id: att.is_primary ? reg.user_id : null,
              volunteer_tnv_id: att.tnv_id || (att.is_primary ? (reg.volunteer_tnv_id || reg.tnv_id) : null) || null,
              district: reg.district,
              primary_name: reg.volunteer_name,
              primary_email: reg.volunteer_email,
              email: att.email || reg.volunteer_email,
              emergency_phone: att.emergency_phone || reg.emergency_phone || '',
              registered_phone: att.phone || reg.volunteer_phone,
              group_attendees: reg.attendees
            });
          });
        } else {
          allAttendees.push({
            ticket_id: `tkt-${reg.id}`,
            name: reg.volunteer_name,
            phone: reg.volunteer_phone,
            email: reg.volunteer_email,
            emergency_phone: reg.emergency_phone || '',
            is_primary: true,
            registration_id: reg.id,
            user_id: reg.user_id,
            volunteer_tnv_id: reg.volunteer_tnv_id || reg.tnv_id || null,
            district: reg.district,
            checked_in: Boolean(reg.status === 'ATTENDED' || reg.checked_in),
            group_attendees: []
          });
        }
      });
      setRoster(allAttendees);
    }
  };

  useEffect(() => {
    if (scannerSession?.event?.id) {
      fetchRoster();
    }
  }, [scannerSession?.event?.id]);

  // Execute Ticket Check-in
  const handleCheckin = async (codeToVerify = null, { focusInput = false } = {}) => {
    const code = (codeToVerify || ticketInput).trim();
    if (!code) return;

    setCheckingIn(true);
    setScanResult(null);
    setPhotoScanError('');

    const res = await scannerCheckin(scannerSession.event.id, code, scannerSession.token);
    setCheckingIn(false);
    setTicketInput('');

    if (res.ok && res.data?.attendee) {
      // Merge what the roster knows (volunteer ID, district, who registered)
      const fromRoster = roster.find(a => a.ticket_id === res.data.attendee.ticket_id) || {};
      const att = { ...fromRoster, ...res.data.attendee };
      att.volunteer_tnv_id = res.data.attendee.tnv_id || res.data.attendee.volunteer_tnv_id || fromRoster.volunteer_tnv_id || null;
      const isAlready = res.data.already_checked_in;
      playChime(!isAlready);

      const resultObj = {
        type: isAlready ? 'warning' : 'success',
        message: isAlready
          ? `Attendee "${att.name}" was ALREADY checked in earlier at ${att.checked_in_at ? new Date(att.checked_in_at).toLocaleTimeString('en-IN') : 'gate'}.`
          : `✓ Check-in Verified! Welcome ${att.name}!`,
        attendee: att,
        timestamp: new Date().toLocaleTimeString('en-IN')
      };
      setScanResult(resultObj);
      setRecentScans(prev => [resultObj, ...prev.slice(0, 9)]);
      if (!isAlready) setSessionCount(n => n + 1);
      showResult();

      // Update local roster
      setRoster(prev => prev.map(a => a.ticket_id === att.ticket_id ? { ...a, checked_in: true, checked_in_at: att.checked_in_at } : a));
    } else {
      playChime(false);
      const errorObj = {
        type: 'error',
        message: res.data?.error || `Ticket "${code}" not found for this event. Please verify with attendee.`,
        timestamp: new Date().toLocaleTimeString('en-IN')
      };
      setScanResult(errorObj);
      setRecentScans(prev => [errorObj, ...prev.slice(0, 9)]);
      showResult();
    }

    if (focusInput && inputRef.current) {
      inputRef.current.focus();
    }
  };

  // ==============================================================
  // OPTION 1: 100% CRASH-PROOF NATIVE CAMERA QR SCANNER
  // Invokes the device's official camera application via <input capture="environment">
  // Bypasses WebRTC, MediaServer, and GPU buffer pipelines completely.
  // Static image decoded via jsQR in 50ms with zero risk of OS/kernel panic.
  // ==============================================================
  const handlePhotoCapture = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsProcessingPhoto(true);
    setPhotoScanError('');

    try {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);

      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('Failed to load captured photo.'));
        img.src = objectUrl;
      });

      // Limit canvas dimension to max 1200px for instant decoding without memory bloat
      const maxDim = 1200;
      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;

      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, width, height);

      URL.revokeObjectURL(objectUrl);

      const imageData = ctx.getImageData(0, 0, width, height);
      const qr = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth'
      });

      if (qr && qr.data) {
        setPhotoScanError('');
        handleCheckin(qr.data);
      } else {
        playChime(false);
        showResult();
        setPhotoScanError('No QR code detected in the photo. Please ensure the QR code is clearly focused and well-lit, or use manual entry below.');
      }
    } catch (err) {
      playChime(false);
      setPhotoScanError(err.message || 'Error processing photo. Please try again or use manual entry.');
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  // Toggle Checkout Desk (Rule 12)
  const handleToggleCheckoutDesk = async () => {
    if (!scannerSession?.event?.id) return;
    setTogglingCheckout(true);
    const nextVal = !isCheckoutOpen;
    const res = await toggleCheckout(scannerSession.event.id, nextVal, scannerSession.token);
    setTogglingCheckout(false);

    if (res.ok) {
      setIsCheckoutOpen(nextVal);
      setScanResult({
        type: 'success',
        message: nextVal ? '🔓 Checkout Desk Opened! Participants can now submit ratings and download certificates.' : '🔒 Checkout Desk Closed.',
        timestamp: new Date().toLocaleTimeString('en-IN')
      });
    } else {
      setScanResult({
        type: 'error',
        message: res.data?.error || 'Failed to toggle checkout desk status.',
        timestamp: new Date().toLocaleTimeString('en-IN')
      });
    }
  };

  // Counts
  const totalAttendees = roster.length;
  const checkedInCount = roster.filter(a => a.checked_in).length;
  const pendingCount = Math.max(0, totalAttendees - checkedInCount);

  // Reset pagination when search or filter changes
  useEffect(() => {
    setDisplayCount(30);
  }, [rosterSearch, rosterFilter]);

  // Filtered Roster
  const filteredRoster = roster.filter(a => {
    if (rosterFilter === 'checked_in' && !a.checked_in) return false;
    if (rosterFilter === 'pending' && a.checked_in) return false;
    if (rosterSearch.trim()) {
      const q = rosterSearch.toLowerCase();
      const inName = (a.name || '').toLowerCase().includes(q);
      const inTicket = (a.ticket_id || '').toLowerCase().includes(q);
      const inPhone = (a.phone || a.registered_phone || '').includes(q);
      return inName || inTicket || inPhone;
    }
    return true;
  });

  const visibleRoster = filteredRoster.slice(0, displayCount);

  // ==========================================
  // VIEW 1: LOGIN (TNV Green & White Signature Theme)
  // ==========================================
  if (!scannerSession) {
    return (
      <div className="min-h-screen bg-neutral-bg flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-3xl border border-brand-green-tint p-5 sm:p-8 shadow-xl space-y-6">
          <div className="text-center space-y-2">
            <div className="w-16 h-16 rounded-2xl bg-brand-green-tint text-brand-green-dark mx-auto flex items-center justify-center text-3xl shadow-xs">
              📱
            </div>
            <span className="inline-block rounded-full bg-brand-green-tint px-3 py-0.5 text-xs font-bold uppercase tracking-wider text-brand-green-dark">
              Tamil Nadu Volunteers · Gate Desk
            </span>
            <h1 className="text-2xl font-black font-display text-neutral-ink">
              Event QR Scanner Desk
            </h1>
            <p className="text-xs text-neutral-muted">
              Enter the temporary scanner username & password generated upon event approval.
            </p>
          </div>

          {loginError && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs font-semibold">
              {loginError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-neutral-ink mb-1.5">
                Scanner Username
              </label>
              <input
                type="text"
                required
                placeholder="e.g. scan_366x252"
                value={username}
                onChange={e => setUsername(e.target.value)}
                className="w-full rounded-xl bg-white border border-neutral-300 px-3.5 py-2.5 text-sm text-neutral-ink placeholder-neutral-400 focus:border-brand-green focus:outline-none focus:ring-1 focus:ring-brand-green font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-neutral-ink mb-1.5">
                Scanner Password
              </label>
              <input
                type="password"
                required
                placeholder="e.g. TNV654321"
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="w-full rounded-xl bg-white border border-neutral-300 px-3.5 py-2.5 text-sm text-neutral-ink placeholder-neutral-400 focus:border-brand-green focus:outline-none focus:ring-1 focus:ring-brand-green font-mono"
              />
            </div>

            <button
              type="submit"
              disabled={loggingIn}
              className="btn-primary w-full py-3 text-sm font-bold shadow-md inline-flex items-center justify-center gap-2"
            >
              {loggingIn ? <Spinner className="w-4 h-4" /> : 'Sign In to Gate Scanner Desk →'}
            </button>
          </form>

          <div className="pt-4 border-t border-neutral-100 flex items-center justify-between text-xs text-neutral-500">
            <Link to="/events" className="hover:text-brand-green-dark hover:underline font-medium">
              &larr; Events Calendar
            </Link>
            <Link to="/dashboard" className="hover:text-brand-green-dark hover:underline font-medium">
              Member Dashboard &rarr;
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // VIEW 2: ACTIVE SCANNER DESK (TNV Green & White Signature Theme)
  // ==========================================
  return (
    <div className="min-h-screen bg-neutral-bg text-neutral-ink flex flex-col">
      {/* Top Header */}
      <header className="bg-white border-b border-brand-green-tint px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-brand-green text-white flex items-center justify-center text-xl shrink-0 shadow-xs">
            📱
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-[0.6875rem] font-bold uppercase tracking-wider text-brand-green-dark">
                Gate Check-In Active
              </span>
              <span className="text-[0.6875rem] text-neutral-muted">
                • Operator: <strong className="text-neutral-700 font-mono">{scannerSession.username}</strong>
              </span>
            </div>
            <h1 className="text-base sm:text-lg font-bold font-display text-neutral-ink leading-tight truncate">
              {scannerSession.event?.title}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Checkout Desk Toggle Button (Rule 12) */}
          {scannerSession?.event?.status === 'Completed' ? (
            <span className="inline-flex min-h-tap items-center px-3 py-1.5 rounded-xl text-xs font-semibold bg-neutral-100 text-neutral-500 border border-neutral-200">
              🔒 Event Concluded · Checkout Closed
            </span>
          ) : (
            <button
              type="button"
              disabled={togglingCheckout}
              onClick={handleToggleCheckoutDesk}
              className={`min-h-tap px-3 py-1.5 rounded-xl text-xs font-bold border transition-all inline-flex items-center gap-1.5 ${
                isCheckoutOpen
                  ? 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200'
                  : 'bg-neutral-100 text-neutral-800 border-neutral-300 hover:bg-neutral-200'
              }`}
              title="When checkout is open, participants can provide ratings and download their certificates"
            >
              {togglingCheckout ? <Spinner className="w-3.5 h-3.5" /> : isCheckoutOpen ? '🔓 Checkout Open' : '🔒 Open Checkout'}
            </button>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className="min-h-tap px-3 py-1.5 rounded-xl text-xs font-semibold bg-neutral-100 text-neutral-700 hover:bg-neutral-200 transition-colors"
          >
            Sign Out
          </button>
        </div>
      </header>

      {/* Main Scanner Workspace */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Live Camera Scanner & Code Input */}
        <div className="lg:col-span-2 space-y-6">
          {/* Checkout Desk Window Info */}
          <div className={`p-3 rounded-2xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
            isCheckoutOpen
              ? 'bg-amber-50 border-amber-300 text-amber-900'
              : 'bg-neutral-50 border-neutral-200 text-neutral-600'
          }`}>
            <div className="flex items-center gap-2">
              <span className={`h-2.5 w-2.5 rounded-full ${isCheckoutOpen ? 'bg-amber-500 animate-ping' : 'bg-neutral-400'}`} />
              <span>
                <strong>Checkout Desk:</strong>{' '}
                {isCheckoutOpen
                  ? 'OPEN · Attendees can now submit feedback and unlock their certificates.'
                  : `CLOSED · Opens automatically 1 hr before end (${scannerSession.event?.end_time || '17:00'}) until event end, or via toggle above.`}
              </span>
            </div>
            <span className="text-[0.6875rem] font-mono text-neutral-500 shrink-0">
              Schedule: {scannerSession.event?.start_time || '09:00'} - {scannerSession.event?.end_time || '17:00'}
            </span>
          </div>

          {/* Live Metric Ribbon */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white p-4 rounded-2xl border border-brand-green-tint shadow-xs">
              <span className="text-[0.6875rem] text-neutral-muted font-bold uppercase tracking-wider">Total Registered</span>
              <p className="text-2xl font-bold font-display text-neutral-ink mt-1">{totalAttendees}</p>
            </div>
            <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-200 shadow-xs">
              <span className="text-[0.6875rem] text-emerald-800 font-bold uppercase tracking-wider">Checked In</span>
              <p className="text-2xl font-bold font-display text-emerald-900 mt-1">{checkedInCount}</p>
            </div>
            <div className="bg-amber-50 p-4 rounded-2xl border border-amber-200 shadow-xs">
              <span className="text-[0.6875rem] text-amber-800 font-bold uppercase tracking-wider">Pending Gate</span>
              <p className="text-2xl font-bold font-display text-amber-900 mt-1">{pendingCount}</p>
            </div>
          </div>

          {/* Camera QR Scanner Card: live scanner in the page, camera app as fallback */}
          <div className="bg-white rounded-3xl border border-brand-green-tint p-6 space-y-5 shadow-sm">
            <div>
              <h2 className="text-base font-bold font-display text-neutral-ink">📷 Scan QR passes</h2>
              <p className="text-xs text-neutral-muted mt-0.5">
                The camera opens here on the page. Hold the attendee's QR pass inside the frame; it reads on its own.
              </p>
            </div>

            {/* Hidden file input with capture="environment" for OS Camera App */}
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={handlePhotoCapture}
            />

            {/* Result of the last scan: volunteer ID first, then who it is */}
            <div ref={resultRef} className="scroll-mt-24 space-y-3" aria-live="polite">
              {photoScanError && (
                <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950">
                  <p className="flex items-start gap-2 text-sm font-bold">
                    <span className="text-lg leading-none">⚠️</span>
                    <span>{photoScanError}</span>
                  </p>
                </div>
              )}
              {scanResult && !photoScanError && <ScanResultCard result={scanResult} onShowCompanions={setCompanionModal} />}
            </div>

            {/* Live scanner, or enlarged surrounding green box to start it */}
            {liveOn ? (
              <LiveQrScanner onResult={handleLiveResult} onClose={handleLiveClose} />
            ) : (
              <button
                type="button"
                disabled={isProcessingPhoto || checkingIn}
                onClick={startLive}
                className="relative mx-auto flex flex-col items-center justify-center w-full max-w-2xl min-h-[280px] sm:min-h-[340px] rounded-3xl border-2 border-dashed border-brand-green/50 bg-emerald-50/40 p-8 sm:p-14 text-center cursor-pointer hover:bg-emerald-50/70 hover:border-brand-green transition-all shadow-inner group disabled:opacity-70"
              >
                <div className="w-24 h-24 mx-auto rounded-3xl bg-white border border-brand-green/20 text-brand-green-dark flex items-center justify-center text-5xl shadow-md group-hover:scale-105 transition-transform">
                  {isProcessingPhoto || checkingIn ? <Spinner className="w-9 h-9 text-brand-green" /> : '📷'}
                </div>
                <p className="mt-5 text-base sm:text-lg font-bold text-neutral-800">
                  {isProcessingPhoto
                    ? 'Reading QR code…'
                    : checkingIn
                      ? 'Checking ticket…'
                      : scanResult || photoScanError
                        ? 'Scan next person'
                        : 'Tap to start scanning'}
                </p>
                <div className="mt-5 inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-green text-white text-sm font-bold shadow-sm group-hover:bg-brand-green-dark transition-colors">
                  {scanResult || photoScanError ? '📷 Scan next person' : '📷 Scan pass'}
                </div>
              </button>
            )}

            <p className="text-center text-xs text-neutral-500">
              Camera not working?{' '}
              <button
                type="button"
                onClick={openCamera}
                disabled={isProcessingPhoto || checkingIn}
                className="font-semibold text-brand-green underline hover:text-brand-green-dark"
              >
                Take a photo with the camera app instead
              </button>
            </p>

            {sessionCount > 0 && (
              <p className="text-center text-xs font-semibold text-brand-green-dark">
                {sessionCount} {sessionCount === 1 ? 'person' : 'people'} checked in from this device
              </p>
            )}

            {/* Manual Ticket Input / USB Scanner Fallback */}
            <div className="pt-3 border-t border-neutral-100">
              <label className="block text-xs font-bold text-neutral-ink mb-1.5">
                Manual Barcode / Ticket Code Entry:
              </label>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleCheckin(null, { focusInput: true });
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <input
                  ref={inputRef}
                  type="text"
                  placeholder="Paste or type ticket code (e.g. tkt-1234-...)"
                  value={ticketInput}
                  onChange={e => setTicketInput(e.target.value)}
                  className="min-h-tap min-w-0 flex-1 rounded-xl bg-neutral-50 border border-neutral-300 px-3.5 py-2.5 text-sm text-neutral-ink placeholder-neutral-400 font-mono focus:border-brand-green focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={checkingIn || !ticketInput.trim()}
                  className="btn-primary min-h-tap px-5 py-2.5 text-xs font-bold shadow-xs shrink-0 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {checkingIn && <Spinner className="w-3.5 h-3.5" />}
                  Verify Ticket
                </button>
              </form>
            </div>
          </div>

          {/* Recent Scans Strip */}
          {recentScans.length > 0 && (
            <div className="bg-white rounded-2xl border border-brand-green-tint p-4 space-y-3 shadow-xs">
              <span className="text-xs font-bold uppercase tracking-wider text-neutral-muted block">
                Recent Scans Log ({recentScans.length})
              </span>
              <div className="space-y-2">
                {recentScans.slice(0, 5).map((scan, idx) => (
                  <div key={idx} className="flex items-center justify-between p-2.5 rounded-xl bg-neutral-50 border border-neutral-200 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span>{scan.type === 'success' ? '✓' : scan.type === 'warning' ? '⚠️' : '✗'}</span>
                      <span className="font-semibold text-neutral-ink truncate">
                        {scan.attendee?.name || scan.message}
                      </span>
                      {scan.attendee?.ticket_id && (
                        <span className="font-mono text-neutral-500 text-[0.6875rem] truncate">({scan.attendee.ticket_id})</span>
                      )}
                    </div>
                    <span className="text-[0.6875rem] text-neutral-400 font-mono shrink-0">{scan.timestamp}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Col: Live Attendee Roster & Manual Verification */}
        <div className="bg-white rounded-3xl border border-brand-green-tint p-4 sm:p-5 flex flex-col h-[460px] lg:h-[650px] shadow-sm">
          <div className="space-y-3 pb-3 border-b border-neutral-100">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold font-display text-neutral-ink">
                Live Attendee Roster
              </h3>
              <button
                type="button"
                onClick={fetchRoster}
                className="min-h-tap px-2 text-xs text-brand-green hover:underline font-semibold"
              >
                {loadingRoster ? 'Refreshing...' : '↻ Refresh'}
              </button>
            </div>

            {/* Filter buttons */}
            <div className="flex gap-1.5 p-1 bg-neutral-100 rounded-xl">
              {[
                { key: 'all', label: `All (${totalAttendees})` },
                { key: 'checked_in', label: `In (${checkedInCount})` },
                { key: 'pending', label: `Pending (${pendingCount})` }
              ].map(f => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setRosterFilter(f.key)}
                  className={`min-h-tap flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    rosterFilter === f.key ? 'bg-white text-neutral-ink shadow-xs' : 'text-neutral-500 hover:text-neutral-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Search */}
            <input
              type="text"
              placeholder="Search by name, phone or ticket..."
              value={rosterSearch}
              onChange={e => setRosterSearch(e.target.value)}
              className="w-full text-xs rounded-xl bg-neutral-50 border border-neutral-300 px-3 py-2 text-neutral-ink placeholder-neutral-400 focus:outline-none focus:border-brand-green focus:bg-white"
            />
          </div>

          {/* Scrollable list of attendees */}
          <div className="flex-1 overflow-y-auto space-y-2 pt-3 pr-1">
            {filteredRoster.length === 0 ? (
              <div className="py-12 text-center text-xs text-neutral-400">
                No attendees match current filter.
              </div>
            ) : (
              <>
                {visibleRoster.map((att, idx) => (
                  <div
                    key={att.ticket_id || idx}
                    className={`p-3 rounded-xl border transition-all flex items-center justify-between gap-3 text-xs ${
                      att.checked_in
                        ? 'bg-emerald-50/80 border-emerald-200'
                        : 'bg-white border-neutral-200 hover:border-neutral-300'
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-neutral-ink truncate">{att.name}</span>
                        {att.is_primary && (
                          <span className="text-[0.5625rem] font-bold px-1 rounded bg-brand-green-tint text-brand-green-dark">
                            Primary
                          </span>
                        )}
                        {Array.isArray(att.group_attendees) && att.group_attendees.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setCompanionModal({
                              primaryName: att.primary_name || att.name,
                              attendees: att.group_attendees.filter(g => g.ticket_id !== att.ticket_id)
                            })}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[0.625rem] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100"
                            title="View accompanying persons"
                          >
                            👥 +{att.group_attendees.length - 1}
                          </button>
                        )}
                      </div>
                      <div className="text-[0.6875rem] text-neutral-500 font-mono truncate">
                        {att.ticket_id}
                      </div>
                      <div className="text-[0.625rem] text-neutral-400">
                        📱 {att.phone || att.registered_phone || '—'}
                        {att.email ? ` • ✉️ ${att.email}` : ''}
                      </div>
                      {att.emergency_phone && (
                        <div className="text-[0.625rem] text-amber-800">
                          SOS: {att.emergency_phone}
                        </div>
                      )}
                    </div>

                    <div>
                      {att.checked_in ? (
                        <span className="px-2 py-0.5 rounded-full text-[0.625rem] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                          ✓ Inside
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleCheckin(att.ticket_id)}
                          className="btn-primary px-3 py-1 text-[0.6875rem] font-bold shadow-xs"
                        >
                          Check In
                        </button>
                      )}
                    </div>
                  </div>
                ))}

                {filteredRoster.length > displayCount && (
                  <div className="pt-2 text-center">
                    <button
                      type="button"
                      onClick={() => setDisplayCount(prev => prev + 30)}
                      className="px-4 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-xs font-bold text-neutral-700 transition-colors w-full"
                    >
                      Load More ({filteredRoster.length - displayCount} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </main>

      {/* Accompanying Persons Modal */}
      {companionModal && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs p-3 sm:p-4 flex items-center justify-center"
          onClick={() => setCompanionModal(null)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-brand-green-tint space-y-4"
          >
            <div className="flex items-start justify-between border-b border-neutral-100 pb-3">
              <div>
                <span className="text-[0.6875rem] font-bold uppercase tracking-wider text-brand-green-dark">
                  Group / Accompanying Persons
                </span>
                <h4 className="font-bold text-neutral-ink text-base font-display mt-0.5">
                  With {companionModal.primaryName}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setCompanionModal(null)}
                className="text-neutral-400 hover:text-neutral-700 text-xl font-bold leading-none p-1"
              >
                &times;
              </button>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {(companionModal.attendees || []).map((c, idx) => (
                <div key={c.ticket_id || idx} className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 flex items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-bold text-neutral-ink truncate">
                      {c.name} {c.is_primary ? '(Primary)' : ''}
                    </div>
                    <div className="text-neutral-600">📱 {c.phone || '—'}</div>
                    <div className="text-neutral-500 truncate">✉️ {c.email || '—'}</div>
                    <div className="text-[0.625rem] font-mono text-neutral-400">{c.ticket_id}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[0.625rem] font-bold shrink-0 ${
                    c.checked_in
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}>
                    {c.checked_in ? '✓ Inside' : 'Pending'}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2 border-t border-neutral-100">
              <button
                type="button"
                onClick={() => setCompanionModal(null)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-800"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
