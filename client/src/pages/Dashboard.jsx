import ModeSwitch from '../components/ModeSwitch.jsx';
import { Fragment, useEffect, useState, useMemo, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { getMyProfile, getMyLinks, getMemberDocuments, recordPayment } from '../lib/volunteerService.js';
import { logout } from '../lib/authService.js';
import { getToken } from '../lib/session.js';
import Spinner from '../components/Spinner.jsx';
import FieldWorkList from '../components/FieldWorkList.jsx';
import PortfolioCard from '../components/PortfolioCard.jsx';
import { getPortfolio, portfolioPath } from '../lib/portfolio.js';
import BirthdayBanner from '../components/BirthdayBanner.jsx';
import SupportInquiryBox from '../components/SupportInquiryBox.jsx';
import { ENABLE_80G_TAX_BENEFIT } from '../lib/membershipConfig.js';
import {
  canonicalMemberId,
  formatDisplayMemberId,
  getMembershipCtaLabels,
  hasFresherExperienceMismatch
} from '../lib/dashboardHelpers.js';
import {
  getEvents,
  createEvent,
  updateEvent,
  registerForEvent,
  toggleCheckout,
  submitEventReport,
  getEventParticipants,
  STATUS_BADGES,
  eventPhase,
  PHASE_BADGES,
  markAttendance,
  getMyAttendance
} from '../lib/eventService.js';
import {
  TN_DISTRICTS as TN_DISTRICTS_LIST,
  EVENT_CATEGORIES,
  EVENT_DEPARTMENTS
} from '../lib/eventCategories.js';
import { generateEventReportPdf } from '../lib/eventReportPdf.js';
import {
  compressImage,
  normalizeEventImageUrl,
  handleEventImageError
} from '../lib/image.js';
import {
  validateEventForm,
  validateOrganiserQuickEditForm
} from '../lib/eventValidation.js';
import OrganiserSearchInput from '../components/OrganiserSearchInput.jsx';
import {
  getTasks,
  updateTaskStatus,
  getSubtasks,
  createSubtask,
  updateSubtaskMemberStatus,
  assignMembersToTask,
  getTaskWarningState,
  STATUS_CONFIG as TASK_STATUS_CONFIG,
  PRIORITY_CONFIG as TASK_PRIORITY_CONFIG
} from '../lib/taskService.js';
import MemberSearchPicker from '../components/MemberSearchPicker.jsx';
import SocialIcon from '../components/SocialIcon.jsx';
import SocialFeeds from '../components/SocialFeeds.jsx';
import QRCode from 'qrcode';
import { ORG, MANAGEMENT, IMPACT, PROGRAMS, CREDENTIALS, ACHIEVEMENTS, NEWS, SOCIAL_LINKS, CONTACT } from '../data/site.js';
import VolunteerDonationLedger from '../components/VolunteerDonationLedger.jsx';
import SignOutModal from '../components/SignOutModal.jsx';
import { getMySupportTickets, submitMemberComplaint } from '../lib/supportService.js';
import usePolling from '../lib/usePolling.js';

const MEMBERSHIP_FEE = 365;

const formatDate = (value) => {
  if (!value) return '';
  const d = new Date(value);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

// One year of membership from the payment date
const validUntil = (paidAt) => {
  const d = new Date(paidAt);
  if (!paidAt || isNaN(d.getTime())) return '';
  d.setFullYear(d.getFullYear() + 1);
  return formatDate(d);
};


async function renderVolunteerCertificateBlob(cert) {
  if (!cert || !cert.image_url) return null;
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = async () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 1200;
        canvas.height = img.naturalHeight || 850;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);

        // 1. Draw template image
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        // 2. Draw volunteer name
        const namePos = cert.name_position || { x: 50, y: 50, fontSize: 36, color: '#1E4620' };
        const pixelX = (namePos.x / 100) * canvas.width;
        const pixelY = (namePos.y / 100) * canvas.height;
        const scaledFontSize = Math.round((namePos.fontSize || 36) * (canvas.width / 1200));

        ctx.font = `bold ${scaledFontSize}px "Plus Jakarta Sans", Georgia, serif`;
        ctx.fillStyle = namePos.color || '#1E4620';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cert.volunteer_name || 'Volunteer', pixelX, pixelY);

        // 3. Draw QR code
        const qrPos = cert.qr_position || { x: 50, y: 80, size: 120 };
        const qrCanvas = document.createElement('canvas');
        const verifyUrl = `${window.location.origin}/verify/certificate/${encodeURIComponent(cert.registration_id || 'TNV')}`;
        await QRCode.toCanvas(qrCanvas, verifyUrl, {
          margin: 1,
          width: qrPos.size || 120,
          color: {
            dark: namePos.color || '#1E4620',
            light: '#FFFFFF'
          }
        });

        const pixelQrX = (qrPos.x / 100) * canvas.width;
        const pixelQrY = (qrPos.y / 100) * canvas.height;
        const scaledQrSize = Math.round((qrPos.size || 120) * (canvas.width / 1200));

        ctx.drawImage(
          qrCanvas,
          pixelQrX - scaledQrSize / 2,
          pixelQrY - scaledQrSize / 2,
          scaledQrSize,
          scaledQrSize
        );

        canvas.toBlob((blob) => resolve(blob), 'image/png');
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Failed to load certificate template background.'));
    img.src = cert.image_url;
  });
}

async function downloadVolunteerCertificate(cert) {
  const blob = await renderVolunteerCertificateBlob(cert);
  if (!blob) throw new Error('Failed to render certificate.');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Certificate-${(cert.volunteer_name || 'Volunteer').replace(/\s+/g, '_')}-${(cert.event_title || 'Event').replace(/\s+/g, '_')}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function downscaleImageFile(file, maxWidth = 1280, maxHeight = 1280, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > maxWidth || height > maxHeight) {
          if (width > height) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function VolunteerEventsFeed({ userDistrict, userProfile }) {
  const navigate = useNavigate();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [registeredIds, setRegisteredIds] = useState(new Set());
  const [registeringId, setRegisteringId] = useState(null);
  const [msg, setMsg] = useState('');
  const [myCertificates, setMyCertificates] = useState([]);
  const [downloadingCertId, setDownloadingCertId] = useState(null);
  const [previewCert, setPreviewCert] = useState(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState(null);
  // event id -> 'present' | 'absent', marked by the volunteer on the event day
  const [attendance, setAttendance] = useState({});
  const [markingId, setMarkingId] = useState(null);

  // Feed tabs: 'drives' | 'my_proposals' | 'organising'
  const [feedTab, setFeedTab] = useState('drives');

  // Proposal modal state
  const [showProposalModal, setShowProposalModal] = useState(false);
  const [submittingProposal, setSubmittingProposal] = useState(false);
  const [proposalError, setProposalError] = useState('');
  const [proposalFieldErrors, setProposalFieldErrors] = useState({});

  const clearPropErr = (key) => {
    setProposalFieldErrors(prev => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const validatePropField = (key, nextData = proposalForm) => {
    const res = validateEventForm(nextData, { isEdit: false });
    setProposalFieldErrors(prev => {
      const next = { ...prev };
      if (res.errors[key]) next[key] = res.errors[key];
      else delete next[key];
      return next;
    });
  };
  const [proposalForm, setProposalForm] = useState({
    title: '',
    category: 'Palm seed plantation',
    department: 'Field Operations Department',
    description: '',
    district: userDistrict || '',
    venue: '',
    location_url: '',
    start_date: '',
    end_date: '',
    start_time: '09:00',
    end_time: '17:00',
    capacity: 0,
    image_url: '',
    organisers: [
      { name: userProfile?.full_name || '', designation: 'Lead Coordinator', phone: userProfile?.phone || '', email: userProfile?.email || '', user_id: userProfile?.id || '' },
      { name: '', designation: 'Co-Organiser', phone: '', email: '', user_id: '' }
    ],
    guests: [
      { name: '', designation: '', organization: '' }
    ]
  });

  // Organiser Volunteers Roster Inline View state (Item 16 & 18)
  const [orgRosterEvt, setOrgRosterEvt] = useState(null);
  const [orgRosterList, setOrgRosterList] = useState([]);
  const [loadingOrgRoster, setLoadingOrgRoster] = useState(false);
  const [orgRosterSearch, setOrgRosterSearch] = useState('');
  const [expandedOrgCompanionIds, setExpandedOrgCompanionIds] = useState(() => new Set());

  const toggleOrgCompanionRow = (regId) => {
    setExpandedOrgCompanionIds(prev => {
      const next = new Set(prev);
      if (next.has(regId)) next.delete(regId);
      else next.add(regId);
      return next;
    });
  };

  const loadOrgRoster = async (evtId, showSpinner = false) => {
    if (!evtId) return;
    if (showSpinner) setLoadingOrgRoster(true);
    const res = await getEventParticipants(evtId, null, { fresh: true });
    if (showSpinner) setLoadingOrgRoster(false);
    if (res.ok && Array.isArray(res.data?.participants)) {
      setOrgRosterList(res.data.participants);
    }
  };

  const handleOpenOrgRoster = async (evt) => {
    setOrgRosterEvt(evt);
    setOrgRosterSearch('');
    setExpandedOrgCompanionIds(new Set());
    await loadOrgRoster(evt.id, true);
  };

  // Live roster while open: every 10 s, visible tab only
  usePolling(() => { if (orgRosterEvt?.id) return loadOrgRoster(orgRosterEvt.id, false); }, 10000, { enabled: Boolean(orgRosterEvt?.id) });

  // Report modal state
  const [reportEvt, setReportEvt] = useState(null);
  const [reportOverview, setReportOverview] = useState('');
  const [reportPhotos, setReportPhotos] = useState(['', '', '', '']);
  const [submittingReport, setSubmittingReport] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  // Organiser Edit Event Modal state
  const [editingOrganiserEvt, setEditingOrganiserEvt] = useState(null);
  const [editEventForm, setEditEventForm] = useState({
    title: '',
    description: '',
    venue: '',
    location_url: '',
    start_date: '',
    end_date: '',
    start_time: '09:00',
    end_time: '17:00',
    capacity: 100
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [editEventError, setEditEventError] = useState('');
  const [editEventFieldErrors, setEditEventFieldErrors] = useState({});

  const clearEditErr = (key) => {
    setEditEventFieldErrors(prev => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const validateEditField = (key, nextData = editEventForm) => {
    const res = validateOrganiserQuickEditForm(nextData, editingOrganiserEvt?.registered_count || 0);
    setEditEventFieldErrors(prev => {
      const next = { ...prev };
      if (res.errors[key]) next[key] = res.errors[key];
      else delete next[key];
      return next;
    });
  };

  const handleOpenEditModal = (evt) => {
    setEditingOrganiserEvt(evt);
    setEditEventForm({
      title: evt.title || '',
      description: evt.description || '',
      venue: evt.venue || '',
      location_url: evt.location_url || '',
      start_date: evt.start_date || '',
      end_date: evt.end_date || evt.start_date || '',
      start_time: evt.start_time || '09:00',
      end_time: evt.end_time || '17:00',
      capacity: evt.capacity || 100
    });
    setEditEventError('');
    setEditEventFieldErrors({});
  };

  const handleSaveEditEvent = async (e) => {
    e.preventDefault();
    if (!editingOrganiserEvt) return;
    const validation = validateOrganiserQuickEditForm(editEventForm, editingOrganiserEvt.registered_count || 0);
    if (!validation.valid) {
      setEditEventFieldErrors(validation.errors);
      setEditEventError(validation.firstError || 'Please fix the highlighted fields.');
      return;
    }
    setSavingEdit(true);
    setEditEventError('');
    setEditEventFieldErrors({});
    const res = await updateEvent(editingOrganiserEvt.id, {
      ...editEventForm,
      title: editEventForm.title.trim(),
      description: editEventForm.description.trim(),
      venue: editEventForm.venue.trim(),
      location_url: editEventForm.location_url.trim()
    });
    setSavingEdit(false);
    if (res.ok) {
      setMsg(`Drive "${editEventForm.title.trim()}" updated successfully!`);
      setEditingOrganiserEvt(null);
      fetchFeed(false);
      setTimeout(() => setMsg(''), 4000);
    } else {
      if (res.data?.fieldErrors) setEditEventFieldErrors(res.data.fieldErrors);
      setEditEventError(res.data?.error || 'Failed to update event details.');
    }
  };

  const fetchAttendance = async () => {
    if (!getToken()) return;
    const res = await getMyAttendance();
    if (res.ok && Array.isArray(res.data?.attendance)) {
      setAttendance(Object.fromEntries(res.data.attendance.map(a => [a.event_id, a.status])));
    }
  };

  const handleAttendance = async (evt, status) => {
    setMarkingId(evt.id);
    const res = await markAttendance(evt.id, status);
    setMarkingId(null);
    if (res.ok) {
      setAttendance(prev => ({ ...prev, [evt.id]: status }));
      setMsg(status === 'present' ? `Marked present for "${evt.title}". Thank you for volunteering!` : `Marked absent for "${evt.title}".`);
    } else {
      setMsg(res.data?.error || 'Attendance could not be saved. Please try again.');
    }
    setTimeout(() => setMsg(''), 4000);
  };

  const certByEventId = useMemo(() => {
    const map = new Map();
    myCertificates.forEach(c => map.set(c.event_id, c));
    return map;
  }, [myCertificates]);

  const fetchCertificates = async () => {
    try {
      const token = getToken();
      if (!token) return;
      const res = await fetch('/api/certificates/my-certificates', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.certificates)) {
        setMyCertificates(data.certificates);
      }
    } catch (_e) {}
  };

  const fetchFeed = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    const res = await getEvents({});
    if (showLoading) setLoading(false);
    if (res.ok && Array.isArray(res.data?.events)) {
      setEvents(res.data.events);
      const registered = new Set(res.data.events.filter(e => e.is_registered).map(e => e.id));
      setRegisteredIds(registered);
    }
  };

  const handlePreviewCertificate = async (cert) => {
    try {
      setPreviewCert(cert);
      setPreviewBlobUrl(null);
      const blob = await renderVolunteerCertificateBlob(cert);
      const url = URL.createObjectURL(blob);
      setPreviewBlobUrl(url);
    } catch (err) {
      alert('Error generating certificate preview: ' + err.message);
      setPreviewCert(null);
    }
  };

  const handleDownloadCertificate = async (cert) => {
    try {
      setDownloadingCertId(cert.event_id);
      await downloadVolunteerCertificate(cert);
    } catch (err) {
      alert('Error downloading certificate: ' + err.message);
    } finally {
      setDownloadingCertId(null);
    }
  };

  useEffect(() => {
    fetchFeed(true);
    fetchCertificates();
    fetchAttendance();
  }, []);
  usePolling(() => Promise.all([fetchFeed(false), fetchCertificates()]), 30000);

  const handleJoin = async (id, title) => {
    const token = getToken();
    if (!token) {
      navigate('/login');
      return;
    }
    setRegisteringId(id);
    const res = await registerForEvent(id);
    setRegisteringId(null);
    if (res.status === 401 || res.data?.require_login) {
      navigate('/login');
      return;
    }
    if (res.ok) {
      setRegisteredIds(prev => new Set([...prev, id]));
      setMsg(`You're confirmed as a volunteer for "${title}"!`);
      setEvents(prev => prev.map(e => e.id === id ? { ...e, is_registered: true, registered_count: res.data?.registered_count ?? ((e.registered_count || 0) + 1) } : e));
      setTimeout(() => setMsg(''), 4000);
    } else if (res.data?.is_registered) {
      setRegisteredIds(prev => new Set([...prev, id]));
      setEvents(prev => prev.map(e => e.id === id ? { ...e, is_registered: true } : e));
      setMsg(res.data?.error || 'You are already registered for this event.');
      setTimeout(() => setMsg(''), 4000);
    } else {
      setMsg(res.data?.error || 'Registration failed. Please try again.');
      setTimeout(() => setMsg(''), 4000);
    }
  };

  // Proposal Submission Handler
  const handleOpenProposalModal = () => {
    setProposalForm({
      title: '',
      category: 'Palm seed plantation',
      department: 'Field Operations Department',
      description: '',
      district: userDistrict || '',
      venue: '',
      location_url: '',
      start_date: '',
      end_date: '',
      start_time: '09:00',
      end_time: '17:00',
      capacity: 0,
      image_url: '',
      organisers: [
        { name: userProfile?.full_name || '', designation: 'Lead Coordinator', phone: userProfile?.phone || '', email: userProfile?.email || '', user_id: userProfile?.id || '' },
        { name: '', designation: 'Co-Organiser', phone: '', email: '', user_id: '' }
      ],
      guests: [
        { name: '', designation: '', organization: '' }
      ]
    });
    setProposalError('');
    setProposalFieldErrors({});
    setShowProposalModal(true);
  };

  const handleSubmitProposal = async (e) => {
    e.preventDefault();
    const validation = validateEventForm(proposalForm, { isEdit: false });
    if (!validation.valid) {
      setProposalFieldErrors(validation.errors);
      setProposalError(validation.firstError || 'Please fix the highlighted validation errors.');
      return;
    }

    const validOrganisers = proposalForm.organisers.filter(p => p.name && p.name.trim());
    setSubmittingProposal(true);
    setProposalError('');
    setProposalFieldErrors({});

    const parsedCap = proposalForm.capacity === '' || proposalForm.capacity == null
      ? 0
      : Math.max(0, parseInt(proposalForm.capacity, 10) || 0);
    const normalizedImg = normalizeEventImageUrl(proposalForm.image_url);

    const payload = {
      ...proposalForm,
      title: proposalForm.title.trim(),
      category: proposalForm.category.trim(),
      department: proposalForm.department.trim(),
      wing: proposalForm.department.trim(),
      description: proposalForm.description.trim(),
      district: proposalForm.district.trim(),
      venue: proposalForm.venue.trim(),
      capacity: parsedCap,
      image_url: normalizedImg,
      banner_url: normalizedImg,
      location_url: proposalForm.location_url.trim(),
      organisers: validOrganisers,
      guests: proposalForm.guests.filter(g => g.name && g.name.trim())
    };

    const res = await createEvent(payload);
    setSubmittingProposal(false);

    if (res.ok) {
      setShowProposalModal(false);
      setMsg('Your civic event proposal has been submitted to the Master Admin for review! You will receive an email upon approval or rejection.');
      setFeedTab('my_proposals');
      fetchFeed(false);
      setTimeout(() => setMsg(''), 6000);
    } else {
      if (res.data?.fieldErrors) setProposalFieldErrors(res.data.fieldErrors);
      setProposalError(res.data?.error || 'Failed to submit event proposal.');
    }
  };

  // Organizer Actions
  const handleToggleCheckout = async (evt) => {
    const nextVal = !evt.is_checkout_open;
    const res = await toggleCheckout(evt.id, nextVal);
    if (res.ok) {
      setMsg(nextVal ? 'Attendee checkout desk opened!' : 'Checkout desk closed.');
      fetchFeed(false);
    } else {
      setMsg(res.data?.error || 'Failed to toggle checkout.');
    }
    setTimeout(() => setMsg(''), 4000);
  };

  const handleOpenReport = (evt) => {
    setReportEvt(evt);
    setReportOverview(evt.completion_report?.overview || evt.description || '');
    const photos = evt.completion_report?.photos?.length === 4
      ? evt.completion_report.photos
      : (evt.completion_report?.photos || ['', '', '', '']);
    setReportPhotos(photos);
  };

  const handleSaveReport = async () => {
    if (!reportEvt) return;
    if (!reportOverview.trim()) {
      alert('Please enter a brief overview of the completed event.');
      return;
    }
    setSubmittingReport(true);
    const res = await submitEventReport(reportEvt.id, {
      overview: reportOverview.trim(),
      photos: reportPhotos
    });
    setSubmittingReport(false);
    if (res.ok) {
      setMsg('Event completion report saved successfully!');
      setReportEvt(null);
      fetchFeed(false);
    } else {
      alert(res.data?.error || 'Failed to save event report.');
    }
    setTimeout(() => setMsg(''), 4000);
  };

  const handleDownloadPdfReport = async () => {
    if (!reportEvt) return;
    setGeneratingPdf(true);
    try {
      const pRes = await getEventParticipants(reportEvt.id);
      if (!pRes.ok || !Array.isArray(pRes.data?.participants)) {
        throw new Error(pRes.data?.error || 'Could not load event participants.');
      }
      const doc = await generateEventReportPdf({
        event: reportEvt,
        report: {
          ...reportEvt.completion_report,
          overview: reportOverview || reportEvt.completion_report?.overview || reportEvt.description,
          photos: reportPhotos,
          attendees: pRes.data.participants
        }
      });
      doc.save('TNV_Report_' + reportEvt.id + '.pdf');
    } catch (err) {
      alert('Failed to generate PDF report: ' + err.message);
    } finally {
      setGeneratingPdf(false);
    }
  };

  // Split into categories
  const publicEvents = useMemo(() => {
    return events.filter(e => e.status === 'Published' || e.status === 'Ongoing' || e.status === 'Completed');
  }, [events]);

  const myProposals = useMemo(() => {
    return events.filter(e => e.created_by_user_id === userProfile?.id || e.status === 'Pending Approval' || e.status === 'Rejected');
  }, [events, userProfile]);

  const organisingEvents = useMemo(() => {
    return events.filter(e => e.is_organiser === true);
  }, [events]);

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        {[1, 2, 3].map(i => (
          <div key={i} className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="h-5 w-44 bg-neutral-200 rounded" />
              <div className="h-5 w-20 bg-neutral-200 rounded-full" />
            </div>
            <div className="h-4 w-3/4 bg-neutral-100 rounded" />
            <div className="flex gap-3">
              <div className="h-4 w-28 bg-neutral-100 rounded" />
              <div className="h-4 w-28 bg-neutral-100 rounded" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {msg && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900 flex items-center justify-between shadow-xs">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="text-xs text-emerald-700 hover:text-emerald-900 font-bold">Dismiss</button>
        </div>
      )}

      {/* Header with Navigation Tabs and Propose Event Action */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-2.5 rounded-2xl border border-brand-green-tint shadow-xs">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          <button
            type="button"
            onClick={() => setFeedTab('drives')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
              feedTab === 'drives'
                ? 'bg-brand-green text-white shadow-xs'
                : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            Public Drives ({publicEvents.length})
          </button>

          <button
            type="button"
            onClick={() => setFeedTab('my_proposals')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center gap-1.5 ${
              feedTab === 'my_proposals'
                ? 'bg-brand-green text-white shadow-xs'
                : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            <span>My Proposed Events</span>
            {myProposals.length > 0 && (
              <span className={`px-1.5 py-0.2 rounded-full text-[0.625rem] font-extrabold ${feedTab === 'my_proposals' ? 'bg-white text-brand-green-dark' : 'bg-neutral-200 text-neutral-800'}`}>
                {myProposals.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setFeedTab('organising')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center gap-1.5 ${
              feedTab === 'organising'
                ? 'bg-brand-green text-white shadow-xs'
                : 'text-neutral-600 hover:bg-neutral-100'
            }`}
          >
            <span>Events I'm Organising</span>
            {organisingEvents.length > 0 && (
              <span className={`px-1.5 py-0.2 rounded-full text-[0.625rem] font-extrabold ${feedTab === 'organising' ? 'bg-white text-brand-green-dark' : 'bg-brand-green-tint text-brand-green-dark'}`}>
                {organisingEvents.length}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={handleOpenProposalModal}
          className="btn-primary text-xs font-semibold px-4 py-2 shrink-0 self-start sm:self-auto inline-flex items-center gap-1.5 shadow-xs"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
          </svg>
          Propose Civic Event
        </button>
      </div>

      {/* Published Certificates Spotlight Banner */}
      {myCertificates.length > 0 && (
        <div className="rounded-2xl border-2 border-brand-yellow/60 bg-gradient-to-r from-amber-50/90 via-emerald-50/60 to-white p-5 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="text-xl">🎓</span>
              <div>
                <h3 className="font-black text-brand-green-dark text-sm sm:text-base font-display">
                  Official Certificates of Appreciation ({myCertificates.length})
                </h3>
                <p className="text-[0.6875rem] text-neutral-muted">
                  Official certificates issued by Tamil Nadu Volunteers State Core for your active drive participation.
                </p>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-brand-yellow text-neutral-900 text-[0.625rem] font-extrabold uppercase font-display shrink-0">
              Verified
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
            {myCertificates.map(cert => (
              <div key={cert.registration_id} className="p-3.5 bg-white rounded-xl border border-emerald-200/80 shadow-xs flex flex-col justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-neutral-900 text-xs font-display">{cert.event_title}</span>
                    {cert.event_category && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[0.625rem] font-bold text-amber-900">
                        {cert.event_category}
                      </span>
                    )}
                  </div>
                  <div className="text-[0.625rem] text-neutral-500 mt-0.5">
                    📍 {cert.event_district} &bull; {cert.event_date}
                  </div>
                  <div className="text-[0.6875rem] font-semibold text-brand-green-dark mt-1">
                    Awarded to: <span className="font-bold">{cert.volunteer_name}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-neutral-100">
                  <button
                    type="button"
                    onClick={() => handlePreviewCertificate(cert)}
                    className="w-full py-1.5 rounded-lg bg-brand-green hover:bg-brand-green-dark text-white text-xs font-bold transition-colors shadow-xs text-center flex items-center justify-center gap-1.5"
                  >
                    Preview &amp; Download Certificate
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 1: PUBLIC DRIVES */}
      {feedTab === 'drives' && (
        <>
          {publicEvents.length === 0 ? (
            <div className="py-12 text-center text-xs text-neutral-muted bg-white rounded-2xl border border-brand-green-tint">
              No active drives scheduled right now. Check back soon!
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {publicEvents.map(evt => {
                const phase = eventPhase(evt);
                const badge = PHASE_BADGES[phase] || STATUS_BADGES.Published;
                const isRegistered = registeredIds.has(evt.id);
                const isUserDist = userDistrict && evt.district && (evt.district.toLowerCase() === userDistrict.toLowerCase() || evt.district.toLowerCase() === 'all districts');

                return (
                  <div key={evt.id} className={`rounded-xl border p-4 transition-all flex flex-col justify-between ${
                    evt.status === 'Completed'
                      ? 'border-neutral-200 bg-neutral-50/60'
                      : isUserDist
                      ? 'border-brand-green bg-brand-green-tint/15'
                      : 'border-neutral-200 bg-white'
                  }`}>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.6875rem] font-bold border ${badge.bg} ${badge.text} ${badge.border}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
                          {phase === 'live' ? 'Live Now' : badge.label}
                        </span>
                        <span className="text-[0.6875rem] font-bold px-2 py-0.5 rounded bg-neutral-100 text-neutral-700">
                          📍 {evt.district}
                        </span>
                      </div>

                      <div className="flex items-start gap-3">
                        {(evt.image_url || evt.banner_url) && (
                          <div className="w-14 h-14 rounded-lg overflow-hidden shrink-0 border border-neutral-200">
                            <img
                              src={normalizeEventImageUrl(evt.image_url || evt.banner_url)}
                              alt={evt.title}
                              className="w-full h-full object-cover"
                              onError={e => handleEventImageError(e, evt.image_url || evt.banner_url)}
                            />
                          </div>
                        )}
                        <div>
                          <h4 className={`text-sm font-bold font-display leading-snug ${
                            evt.status === 'Completed' ? 'line-through text-neutral-500' : 'text-neutral-ink'
                          }`}>
                            {evt.title}
                          </h4>
                          <p className={`text-xs line-clamp-2 mt-0.5 ${evt.status === 'Completed' ? 'text-neutral-400' : 'text-neutral-muted'}`}>
                            {evt.description}
                          </p>
                        </div>
                      </div>

                      <div className="text-[0.6875rem] text-neutral-500 space-y-0.5 pt-1">
                        <div>📅 {evt.start_date} ({evt.start_time} - {evt.end_time})</div>
                        <div className="truncate">📍 {evt.venue}</div>
                        {evt.location_url && (
                          <a href={evt.location_url} target="_blank" rel="noopener noreferrer" className="text-brand-green hover:underline font-semibold block">
                            🗺️ Open Google Maps
                          </a>
                        )}
                        <div>
                          👥 {evt.registered_count || 0}{evt.capacity > 0 ? ` / ${evt.capacity}` : ''} Volunteers Signed Up
                        </div>
                      </div>

                      {/* Organisers Display */}
                      {Array.isArray(evt.organisers) && evt.organisers.length > 0 && (
                        <div className="text-[0.6875rem] text-neutral-600 pt-1">
                          <span className="font-bold text-neutral-700">Organisers: </span>
                          {evt.organisers.map((org, i) => (
                            <span key={i} className="inline-block mr-1.5">
                              {org.name}{org.designation ? `, ${org.designation}` : ''}{org.phone ? `, ${org.phone}` : ''}{org.email ? ` (${org.email})` : ''}{i < evt.organisers.length - 1 ? ' • ' : ''}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {certByEventId.has(evt.id) && (
                      <div className="mt-2.5 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                          <span>🎓</span>
                          <span>Certificate Issued!</span>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePreviewCertificate(certByEventId.get(evt.id))}
                            className="px-2.5 py-1 rounded-md bg-brand-green hover:bg-brand-green-dark text-white text-[0.6875rem] font-bold shadow-xs transition-colors"
                          >
                            Preview &amp; Download
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Gate Check-in Pass status */}
                    {isRegistered && (
                      <div className="mt-2.5 p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs flex items-center justify-between">
                        <div>
                          <p className="font-bold text-emerald-950">🎟️ Gate Check-in Pass Ready</p>
                          <p className="text-[0.6875rem] text-emerald-800">
                            Present your QR ticket at the gate scanner desk on event day to verify attendance.
                          </p>
                        </div>
                        <Link
                          to="/events"
                          className="px-2.5 py-1 rounded bg-brand-green text-white font-bold text-xs hover:bg-brand-green-dark shrink-0"
                        >
                          View Pass &rarr;
                        </Link>
                      </div>
                    )}

                    <div className="pt-3 mt-3 border-t border-neutral-100 flex items-center justify-between">
                      <span className="text-[0.6875rem] text-neutral-muted">Dept: {evt.department || evt.wing}</span>
                      <button
                        disabled={evt.status === 'Completed' || isRegistered || registeringId === evt.id || (evt.is_full && !isRegistered)}
                        onClick={() => handleJoin(evt.id, evt.title)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold shadow-xs transition-all ${
                          isRegistered
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 cursor-default'
                            : evt.status === 'Completed'
                            ? 'bg-neutral-100 text-neutral-500 border border-neutral-300 cursor-default'
                            : (evt.is_full ? 'bg-neutral-200 text-neutral-500 cursor-not-allowed' : 'btn-primary')
                        }`}
                      >
                        {registeringId === evt.id ? (
                          <Spinner className="w-3 h-3" />
                        ) : isRegistered ? (
                          evt.status === 'Completed' ? '✓ Attended & Completed' : '✓ Registered'
                        ) : evt.status === 'Completed' ? (
                          '✓ Drive Completed'
                        ) : evt.is_full ? (
                          'Capacity Full'
                        ) : (
                          'Volunteer Now'
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* TAB 2: MY PROPOSED EVENTS */}
      {feedTab === 'my_proposals' && (
        <div className="space-y-3">
          {myProposals.length === 0 ? (
            <div className="py-12 text-center bg-white rounded-2xl border border-brand-green-tint p-6">
              <span className="text-3xl">📝</span>
              <h4 className="font-bold text-neutral-800 text-sm mt-2 font-display">No Event Proposals Yet</h4>
              <p className="text-xs text-neutral-muted mt-1 max-w-sm mx-auto">
                As a registered TNV member, you can organize palm plantation drives, educational camps, and civic cleanups in your native district!
              </p>
              <button
                type="button"
                onClick={handleOpenProposalModal}
                className="btn-primary mt-4 px-4 py-2 text-xs font-bold"
              >
                + Propose Your First Event
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {myProposals.map(prop => (
                <div key={prop.id} className="p-4 rounded-xl border border-neutral-200 bg-white shadow-xs space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                      prop.status === 'Pending Approval'
                        ? 'bg-amber-50 text-amber-900 border-amber-300'
                        : prop.status === 'Rejected'
                        ? 'bg-red-50 text-red-900 border-red-300'
                        : 'bg-emerald-50 text-emerald-900 border-emerald-300'
                    }`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${
                        prop.status === 'Pending Approval' ? 'bg-amber-500 animate-pulse' : prop.status === 'Rejected' ? 'bg-red-500' : 'bg-emerald-500'
                      }`} />
                      {prop.status}
                    </span>
                    <span className="text-xs text-neutral-muted font-mono">{prop.district}</span>
                  </div>

                  <h4 className="text-sm font-bold font-display text-neutral-ink leading-snug">
                    {prop.title}
                  </h4>

                  <p className="text-xs text-neutral-muted line-clamp-2">
                    {prop.description || 'No description provided.'}
                  </p>

                  <div className="text-[0.6875rem] text-neutral-500 space-y-0.5">
                    <div>📅 {prop.start_date} ({prop.start_time} - {prop.end_time})</div>
                    <div>📍 {prop.venue}</div>
                  </div>

                  {prop.status === 'Pending Approval' && (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      ⏳ <strong>Under Review:</strong> Master Admin has been notified. Once approved, it will be published to the public events page!
                    </div>
                  )}

                  {prop.status === 'Rejected' && prop.rejection_reason && (
                    <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900">
                      ❌ <strong>Rejection Reason:</strong> {prop.rejection_reason}
                    </div>
                  )}

                  {prop.status === 'Published' && (
                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between">
                      <span>✓ <strong>Live & Published</strong> on the public calendar.</span>
                      <Link to="/events" className="text-brand-green hover:underline font-bold text-xs">
                        View Live &rarr;
                      </Link>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: EVENTS I'M ORGANISING */}
      {feedTab === 'organising' && (
        <div className="space-y-3">
          {orgRosterEvt ? (
            <div className="bg-white rounded-2xl border border-brand-green-tint shadow-sm overflow-hidden animate-fade-in">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 px-5 sm:px-6 py-4 bg-white">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setOrgRosterEvt(null);
                      setExpandedOrgCompanionIds(new Set());
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-neutral-100 hover:bg-neutral-200 text-neutral-800 border border-neutral-200 transition-colors shrink-0 mt-0.5"
                  >
                    &larr; Back
                  </button>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-brand-green">
                        Organiser Volunteers Roster
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.625rem] font-bold bg-emerald-100 text-emerald-800">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        Live Sync
                      </span>
                    </div>
                    <h3 className="text-base sm:text-lg font-bold font-display text-neutral-ink mt-0.5">
                      {orgRosterEvt.title}
                    </h3>
                    <div className="text-xs text-neutral-muted mt-0.5">
                      {orgRosterList.reduce((s, r) => s + (Array.isArray(r.attendees) && r.attendees.length > 0 ? r.attendees.length : 1), 0)} Registered •{' '}
                      {orgRosterList.reduce((s, r) => s + (Array.isArray(r.attendees) ? r.attendees.filter(a => a.checked_in).length : (r.checked_in ? 1 : 0)), 0)} Checked In
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-5 sm:p-6 space-y-4">
                {loadingOrgRoster ? (
                  <div className="py-12 text-center">
                    <Spinner className="mx-auto h-6 w-6 text-brand-green" />
                    <p className="mt-2 text-xs text-neutral-muted">Loading participants...</p>
                  </div>
                ) : orgRosterList.length === 0 ? (
                  <div className="py-10 text-center text-xs text-neutral-500 bg-neutral-50 rounded-xl border border-neutral-200">
                    No participants registered yet.
                  </div>
                ) : (
                  <>
                    <input
                      type="text"
                      placeholder="Search registrant or companion by name, phone, email..."
                      value={orgRosterSearch}
                      onChange={e => setOrgRosterSearch(e.target.value)}
                      className="w-full text-xs rounded-lg border border-neutral-200 px-3 py-2 focus:border-brand-green focus:outline-none"
                    />

                    <div className="overflow-x-auto border border-neutral-100 rounded-xl">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-neutral-50 text-neutral-600 font-semibold border-b border-neutral-200">
                          <tr>
                            <th className="py-2.5 px-3">Registrant</th>
                            <th className="py-2.5 px-3">Contact & Emergency</th>
                            <th className="py-2.5 px-3">District</th>
                            <th className="py-2.5 px-3">Gate Check-In</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {orgRosterList
                            .filter(p => {
                              if (!orgRosterSearch.trim()) return true;
                              const q = orgRosterSearch.toLowerCase();
                              return (
                                (p.volunteer_name && p.volunteer_name.toLowerCase().includes(q)) ||
                                (p.volunteer_email && p.volunteer_email.toLowerCase().includes(q)) ||
                                (p.volunteer_phone && p.volunteer_phone.includes(q)) ||
                                (Array.isArray(p.attendees) && p.attendees.some(a =>
                                  (a.name && a.name.toLowerCase().includes(q)) ||
                                  (a.phone && a.phone.includes(q)) ||
                                  (a.email && a.email.toLowerCase().includes(q))
                                ))
                              );
                            })
                            .map((p, idx) => {
                              const rowId = p.id || idx;
                              const isExpanded = expandedOrgCompanionIds.has(rowId);
                              const attendees = Array.isArray(p.attendees) ? p.attendees : [];
                              const accompanying = attendees.filter(a => !a.is_primary);
                              const checkedCount = attendees.length > 0
                                ? attendees.filter(a => a.checked_in).length
                                : (p.status === 'ATTENDED' || p.checked_in ? 1 : 0);
                              const totalCount = attendees.length > 0 ? attendees.length : 1;

                              return (
                                <Fragment key={rowId}>
                                  <tr className="hover:bg-neutral-50/50">
                                    <td className="py-2.5 px-3 font-semibold text-neutral-ink">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span>{p.volunteer_name}</span>
                                        {accompanying.length > 0 && (
                                          <button
                                            type="button"
                                            onClick={() => toggleOrgCompanionRow(rowId)}
                                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.625rem] font-bold border transition-colors ${
                                              isExpanded
                                                ? 'bg-indigo-600 text-white border-indigo-600'
                                                : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
                                            }`}
                                            title="Toggle accompanying persons details"
                                          >
                                            👥 +{accompanying.length} {isExpanded ? '▴' : '▾'}
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-3 text-neutral-600">
                                      <div>{p.volunteer_phone || '—'}</div>
                                      <div className="text-[0.6875rem] text-neutral-400">{p.volunteer_email || '—'}</div>
                                      {p.emergency_phone && (
                                        <div className="text-[0.625rem] text-amber-800">SOS: {p.emergency_phone}</div>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 text-neutral-600">{p.district || '—'}</td>
                                    <td className="py-2.5 px-3">
                                      {checkedCount > 0 ? (
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[0.625rem] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                          ✓ Checked In{totalCount > 1 ? ` (${checkedCount}/${totalCount})` : ''}
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[0.625rem] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                          Pending
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                  {isExpanded && accompanying.length > 0 && (
                                    <tr className="bg-indigo-50/40">
                                      <td colSpan={4} className="px-4 py-3 border-t border-indigo-100">
                                        <div className="text-[0.6875rem] font-bold uppercase tracking-wider text-indigo-900 mb-2">
                                          Accompanying Persons with {p.volunteer_name} ({accompanying.length})
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                          {accompanying.map((att, cIdx) => (
                                            <div key={att.ticket_id || cIdx} className="p-2.5 rounded-xl bg-white border border-indigo-100 flex items-start justify-between gap-2 text-xs shadow-2xs">
                                              <div className="space-y-0.5 min-w-0">
                                                <div className="font-bold text-neutral-ink truncate">{att.name}</div>
                                                <div className="text-neutral-600">📱 {att.phone || '—'}</div>
                                                <div className="text-neutral-500 truncate">✉️ {att.email || '—'}</div>
                                              </div>
                                              <span className={`px-2 py-0.5 rounded-full text-[0.625rem] font-bold shrink-0 ${
                                                att.checked_in
                                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                  : 'bg-amber-50 text-amber-800 border border-amber-200'
                                              }`}>
                                                {att.checked_in ? '✓ Checked In' : 'Pending'}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      </td>
                                    </tr>
                                  )}
                                </Fragment>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : organisingEvents.length === 0 ? (
            <div className="py-12 text-center bg-white rounded-2xl border border-brand-green-tint p-6">
              <span className="text-3xl">👥</span>
              <h4 className="font-bold text-neutral-800 text-sm mt-2 font-display">No Organised Events Assigned</h4>
              <p className="text-xs text-neutral-muted mt-1 max-w-sm mx-auto">
                When you propose an event that is approved or an organizer assigns you as a co-organizer, your QR scanner credentials and checkout controls will appear here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {organisingEvents.map(evt => (
                <div key={evt.id} className="p-4 rounded-xl border border-brand-green/30 bg-white shadow-xs space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-block px-2 py-0.5 rounded-full text-[0.6875rem] font-bold bg-brand-green-tint text-brand-green-dark border border-brand-green-tint">
                      Lead Organiser Desk
                    </span>
                    <span className="text-xs text-neutral-muted">📍 {evt.district}</span>
                  </div>

                  <div>
                    <h4 className="text-sm font-bold font-display text-neutral-ink">
                      {evt.title}
                    </h4>
                    <p className="text-xs text-neutral-muted mt-0.5">
                      📅 {evt.start_date} • {evt.venue}
                    </p>
                  </div>

                  {/* QR Scanner Credentials Box */}
                  {evt.scanner_username && (
                    <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-700">
                          📱 Ticket Scanner Account
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(`Event: ${evt.title}\nScanner User: ${evt.scanner_username}\nScanner Pass: ${evt.scanner_password}`);
                              setMsg('Scanner credentials copied!');
                              setTimeout(() => setMsg(''), 3000);
                            }}
                            className="text-xs font-bold text-brand-green hover:underline"
                          >
                            Copy
                          </button>
                          <Link
                            to="/scanner"
                            state={{ username: evt.scanner_username, password: evt.scanner_password }}
                            className="px-2 py-0.5 rounded-md bg-brand-green text-white text-[0.6875rem] font-bold hover:bg-brand-green-dark shadow-xs inline-flex items-center gap-1"
                          >
                            Launch Desk &rarr;
                          </Link>
                        </div>
                      </div>
                      <div className="text-xs font-mono space-y-1 bg-white p-2 rounded-lg border border-neutral-200">
                        <div>User: <strong>{evt.scanner_username}</strong></div>
                        <div>Pass: <strong>{evt.scanner_password}</strong></div>
                      </div>
                      <p className="text-[0.625rem] text-neutral-500">
                        Use these credentials at the check-in gate to scan participant QR codes.
                      </p>
                    </div>
                  )}

                  {/* Checkout, Volunteers Roster, Completion Report & Edit Controls */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100">
                    <button
                      type="button"
                      onClick={() => handleOpenOrgRoster(evt)}
                      className="py-1.5 px-3 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-all inline-flex items-center justify-center gap-1"
                    >
                      👥 Volunteers ({evt.registered_count || 0})
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(evt)}
                      className="py-1.5 px-3 rounded-lg text-xs font-bold bg-neutral-100 text-neutral-800 border border-neutral-200 hover:bg-neutral-200 transition-all inline-flex items-center justify-center gap-1"
                    >
                      ✏️ Edit
                    </button>

                    {evt.status === 'Completed' ? (
                      <span className="flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold text-center bg-neutral-100 text-neutral-400 border border-neutral-200">
                        🔒 Checkout Closed
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleCheckout(evt)}
                        className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold border transition-all ${
                          evt.is_checkout_open
                            ? 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200'
                            : 'bg-neutral-100 text-neutral-800 border-neutral-200 hover:bg-neutral-200'
                        }`}
                      >
                        {evt.is_checkout_open ? '🔓 Checkout Open' : '🔒 Open Checkout'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleOpenReport(evt)}
                      className="flex-1 py-1.5 px-3 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100 transition-all inline-flex items-center justify-center gap-1"
                    >
                      <span>📄 Report</span>
                      {evt.completion_report && <span className="text-emerald-600">✓</span>}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PROPOSAL MODAL */}
      {showProposalModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs p-3 sm:p-4 md:p-6 flex items-center justify-center animate-fade-in">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-brand-green-tint my-auto max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-neutral-100 px-6 py-4 shrink-0 bg-white">
              <div>
                <h3 className="text-lg font-bold font-display text-neutral-ink">
                  Propose New Civic Event
                </h3>
                <p className="text-xs text-neutral-muted mt-0.5">
                  Submit a drive proposal to the Master Admin for review and state scheduling.
                </p>
              </div>
              <button
                onClick={() => setShowProposalModal(false)}
                className="text-neutral-400 hover:text-neutral-700 text-2xl font-bold leading-none p-1.5 rounded-lg hover:bg-neutral-100"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSubmitProposal} noValidate className="flex flex-col flex-1 overflow-hidden">
              <div className="px-6 py-5 overflow-y-auto space-y-4 flex-1">
                {proposalError && (
                  <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-800">
                    {proposalError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Event Title <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Madurai Palm Seed Plantation Drive"
                    value={proposalForm.title}
                    onChange={e => {
                      clearPropErr('title');
                      setProposalForm({ ...proposalForm, title: e.target.value });
                    }}
                    onBlur={() => validatePropField('title')}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                      proposalFieldErrors.title ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                    }`}
                  />
                  {proposalFieldErrors.title && (
                    <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{proposalFieldErrors.title}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Event Category <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={proposalForm.category}
                      onChange={e => {
                        clearPropErr('category');
                        setProposalForm({ ...proposalForm, category: e.target.value });
                      }}
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                        proposalFieldErrors.category ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    >
                      {EVENT_CATEGORIES.map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    {proposalFieldErrors.category && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{proposalFieldErrors.category}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      TNV Department <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={proposalForm.department}
                      onChange={e => {
                        clearPropErr('department');
                        setProposalForm({ ...proposalForm, department: e.target.value });
                      }}
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                        proposalFieldErrors.department ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    >
                      {EVENT_DEPARTMENTS.map(d => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                    {proposalFieldErrors.department && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{proposalFieldErrors.department}</p>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Description &amp; Agenda <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    rows={3}
                    required
                    placeholder="Describe the initiative, volunteer tasks, gathering points, target impact (min 10 characters)..."
                    value={proposalForm.description}
                    onChange={e => {
                      clearPropErr('description');
                      setProposalForm({ ...proposalForm, description: e.target.value });
                    }}
                    onBlur={() => validatePropField('description')}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                      proposalFieldErrors.description ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                    }`}
                  />
                  {proposalFieldErrors.description && (
                    <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{proposalFieldErrors.description}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      District <span className="text-red-500">*</span>
                    </label>
                    <select
                      required
                      value={proposalForm.district}
                      onChange={e => {
                        clearPropErr('district');
                        setProposalForm({ ...proposalForm, district: e.target.value });
                      }}
                      onBlur={() => validatePropField('district')}
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                        proposalFieldErrors.district ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    >
                      <option value="">-- Select District --</option>
                      {TN_DISTRICTS_LIST.filter(d => d !== 'All Districts').map(d => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                    {proposalFieldErrors.district && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{proposalFieldErrors.district}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Venue Address <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Vaigai Riverbank, Madurai"
                      value={proposalForm.venue}
                      onChange={e => {
                        clearPropErr('venue');
                        setProposalForm({ ...proposalForm, venue: e.target.value });
                      }}
                      onBlur={() => validatePropField('venue')}
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                        proposalFieldErrors.venue ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    />
                    {proposalFieldErrors.venue && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{proposalFieldErrors.venue}</p>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Google Maps Location Link
                  </label>
                  <input
                    type="url"
                    placeholder="https://maps.google.com/?q=..."
                    value={proposalForm.location_url}
                    onChange={e => {
                      clearPropErr('location_url');
                      setProposalForm({ ...proposalForm, location_url: e.target.value });
                    }}
                    onBlur={() => validatePropField('location_url')}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                      proposalFieldErrors.location_url ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                    }`}
                  />
                  {proposalFieldErrors.location_url && (
                    <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{proposalFieldErrors.location_url}</p>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Start Date <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={proposalForm.start_date}
                      onChange={e => {
                        clearPropErr('start_date');
                        clearPropErr('end_date');
                        setProposalForm({ ...proposalForm, start_date: e.target.value });
                      }}
                      onBlur={() => validatePropField('start_date')}
                      className={`w-full rounded-lg border px-2 py-1.5 text-xs focus:outline-none ${
                        proposalFieldErrors.start_date ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    />
                    {proposalFieldErrors.start_date && (
                      <p className="mt-1 text-[0.625rem] font-medium text-red-600">{proposalFieldErrors.start_date}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      End Date
                    </label>
                    <input
                      type="date"
                      value={proposalForm.end_date}
                      onChange={e => {
                        clearPropErr('end_date');
                        clearPropErr('end_time');
                        setProposalForm({ ...proposalForm, end_date: e.target.value });
                      }}
                      onBlur={() => validatePropField('end_date')}
                      className={`w-full rounded-lg border px-2 py-1.5 text-xs focus:outline-none ${
                        proposalFieldErrors.end_date ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    />
                    {proposalFieldErrors.end_date && (
                      <p className="mt-1 text-[0.625rem] font-medium text-red-600">{proposalFieldErrors.end_date}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Start Time
                    </label>
                    <input
                      type="time"
                      value={proposalForm.start_time}
                      onChange={e => {
                        clearPropErr('start_time');
                        clearPropErr('end_time');
                        setProposalForm({ ...proposalForm, start_time: e.target.value });
                      }}
                      onBlur={() => validatePropField('start_time')}
                      className={`w-full rounded-lg border px-2 py-1.5 text-xs focus:outline-none ${
                        proposalFieldErrors.start_time ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    />
                    {proposalFieldErrors.start_time && (
                      <p className="mt-1 text-[0.625rem] font-medium text-red-600">{proposalFieldErrors.start_time}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      End Time
                    </label>
                    <input
                      type="time"
                      value={proposalForm.end_time}
                      onChange={e => {
                        clearPropErr('end_time');
                        setProposalForm({ ...proposalForm, end_time: e.target.value });
                      }}
                      onBlur={() => validatePropField('end_time')}
                      className={`w-full rounded-lg border px-2 py-1.5 text-xs focus:outline-none ${
                        proposalFieldErrors.end_time ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    />
                    {proposalFieldErrors.end_time && (
                      <p className="mt-1 text-[0.625rem] font-medium text-red-600">{proposalFieldErrors.end_time}</p>
                    )}
                  </div>
                </div>

                {/* Organisers Section (Min 2 required) */}
                <div className="space-y-3 pt-2 border-t border-neutral-200">
                  <div className="flex items-center justify-between">
                    <div>
                      <label className="block text-xs font-bold text-neutral-ink">
                        Event Organisers (Min. 2 required) <span className="text-red-500">*</span>
                      </label>
                      <p className="text-[0.6875rem] text-neutral-muted">
                        Type an organiser&apos;s name to auto-fill from TNV member directory.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setProposalForm({
                        ...proposalForm,
                        organisers: [...proposalForm.organisers, { name: '', designation: 'Co-Organiser', phone: '', email: '', user_id: '' }]
                      })}
                      className="text-xs font-bold text-brand-green hover:underline"
                    >
                      + Add Organiser
                    </button>
                  </div>

                  {proposalFieldErrors.organisers && (
                    <p className="text-[0.6875rem] font-medium text-red-600">{proposalFieldErrors.organisers}</p>
                  )}

                  <div className="space-y-2">
                    {proposalForm.organisers.map((person, index) => (
                      <div key={index} className="p-3 rounded-xl border border-neutral-200 bg-neutral-50/60 space-y-2">
                        <div className="flex items-center justify-between text-[0.6875rem] font-bold text-neutral-500">
                          <span>Organiser #{index + 1}</span>
                          {proposalForm.organisers.length > 2 && (
                            <button
                              type="button"
                              onClick={() => {
                                setProposalFieldErrors({});
                                setProposalForm({
                                  ...proposalForm,
                                  organisers: proposalForm.organisers.filter((_, i) => i !== index)
                                });
                              }}
                              className="text-red-600 hover:text-red-800"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <OrganiserSearchInput
                              required
                              value={person.name}
                              onChange={val => {
                                clearPropErr(`organisers.${index}.name`);
                                clearPropErr('organisers');
                                const updated = [...proposalForm.organisers];
                                updated[index] = { ...updated[index], name: val };
                                setProposalForm({ ...proposalForm, organisers: updated });
                              }}
                              onSelectMember={member => {
                                clearPropErr(`organisers.${index}.name`);
                                clearPropErr(`organisers.${index}.phone`);
                                clearPropErr(`organisers.${index}.email`);
                                clearPropErr('organisers');
                                const updated = [...proposalForm.organisers];
                                updated[index] = {
                                  ...updated[index],
                                  name: member.name || '',
                                  designation: member.designation || updated[index].designation || (index === 0 ? 'Lead Coordinator' : 'Co-Organiser'),
                                  phone: member.phone || updated[index].phone || '',
                                  email: member.email || updated[index].email || '',
                                  user_id: member.id || ''
                                };
                                setProposalForm({ ...proposalForm, organisers: updated });
                              }}
                            />
                            {proposalFieldErrors[`organisers.${index}.name`] && (
                              <p className="mt-1 text-[0.625rem] font-medium text-red-600">{proposalFieldErrors[`organisers.${index}.name`]}</p>
                            )}
                          </div>
                          <input
                            type="text"
                            placeholder="Role / Designation *"
                            value={person.designation}
                            onChange={e => {
                              const updated = [...proposalForm.organisers];
                              updated[index].designation = e.target.value;
                              setProposalForm({ ...proposalForm, organisers: updated });
                            }}
                            className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs bg-white"
                          />
                          <div>
                            <input
                              type="tel"
                              required
                              placeholder="Phone Number (10-digit) *"
                              value={person.phone || ''}
                              onChange={e => {
                                clearPropErr(`organisers.${index}.phone`);
                                clearPropErr('organisers');
                                const updated = [...proposalForm.organisers];
                                updated[index].phone = e.target.value;
                                setProposalForm({ ...proposalForm, organisers: updated });
                              }}
                              onBlur={() => validatePropField(`organisers.${index}.phone`)}
                              className={`w-full rounded-lg border px-2.5 py-1.5 text-xs bg-white focus:outline-none ${
                                proposalFieldErrors[`organisers.${index}.phone`] ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                              }`}
                            />
                            {proposalFieldErrors[`organisers.${index}.phone`] && (
                              <p className="mt-1 text-[0.625rem] font-medium text-red-600">{proposalFieldErrors[`organisers.${index}.phone`]}</p>
                            )}
                          </div>
                          <div>
                            <input
                              type="email"
                              placeholder="Email ID"
                              value={person.email || ''}
                              onChange={e => {
                                clearPropErr(`organisers.${index}.email`);
                                const updated = [...proposalForm.organisers];
                                updated[index].email = e.target.value;
                                setProposalForm({ ...proposalForm, organisers: updated });
                              }}
                              onBlur={() => validatePropField(`organisers.${index}.email`)}
                              className={`w-full rounded-lg border px-2.5 py-1.5 text-xs bg-white focus:outline-none ${
                                proposalFieldErrors[`organisers.${index}.email`] ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                              }`}
                            />
                            {proposalFieldErrors[`organisers.${index}.email`] && (
                              <p className="mt-1 text-[0.625rem] font-medium text-red-600">{proposalFieldErrors[`organisers.${index}.email`]}</p>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Special Guests Section */}
                <div className="space-y-3 pt-2 border-t border-neutral-200">
                  <div className="flex items-center justify-between">
                    <div>
                      <label className="block text-xs font-bold text-neutral-ink">
                        Special Guests &amp; Dignitaries
                      </label>
                      <p className="text-[0.6875rem] text-neutral-muted">
                        Highlighted with Name, Designation, and Organization.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setProposalForm({
                        ...proposalForm,
                        guests: [...proposalForm.guests, { name: '', designation: '', organization: '' }]
                      })}
                      className="text-xs font-bold text-brand-green hover:underline"
                    >
                      + Add Guest
                    </button>
                  </div>

                  <div className="space-y-2">
                    {proposalForm.guests.map((guest, index) => (
                      <div key={index} className="space-y-1">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center bg-neutral-50/60 p-2.5 rounded-xl border border-neutral-200">
                          <input
                            type="text"
                            placeholder="Guest Name"
                            value={guest.name}
                            onChange={e => {
                              clearPropErr(`guests.${index}.name`);
                              const updated = [...proposalForm.guests];
                              updated[index].name = e.target.value;
                              setProposalForm({ ...proposalForm, guests: updated });
                            }}
                            onBlur={() => validatePropField(`guests.${index}.name`)}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs bg-white focus:outline-none ${
                              proposalFieldErrors[`guests.${index}.name`] ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300'
                            }`}
                          />
                          <input
                            type="text"
                            placeholder="Designation (e.g. Chief Guest)"
                            value={guest.designation}
                            onChange={e => {
                              const updated = [...proposalForm.guests];
                              updated[index].designation = e.target.value;
                              setProposalForm({ ...proposalForm, guests: updated });
                            }}
                            className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs bg-white"
                          />
                          <div className="flex gap-2">
                            <input
                              type="text"
                              placeholder="Organization / Dept"
                              value={guest.organization}
                              onChange={e => {
                                const updated = [...proposalForm.guests];
                                updated[index].organization = e.target.value;
                                setProposalForm({ ...proposalForm, guests: updated });
                              }}
                              className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs bg-white flex-1"
                            />
                            {proposalForm.guests.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  clearPropErr(`guests.${index}.name`);
                                  setProposalForm({
                                    ...proposalForm,
                                    guests: proposalForm.guests.filter((_, i) => i !== index)
                                  });
                                }}
                                className="text-red-500 font-bold px-1.5 hover:text-red-700"
                              >
                                &times;
                              </button>
                            )}
                          </div>
                        </div>
                        {proposalFieldErrors[`guests.${index}.name`] && (
                          <p className="text-[0.625rem] font-medium text-red-600">{proposalFieldErrors[`guests.${index}.name`]}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Event Banner Attach Link + Upload at bottom */}
                <div className="space-y-2 pt-2 border-t border-neutral-200">
                  <label className="block text-xs font-bold text-neutral-ink">
                    Event Picture / Banner URL or Image Upload
                  </label>
                  <input
                    type="text"
                    placeholder="https://drive.google.com/file/d/.../view or direct image URL"
                    value={proposalForm.image_url}
                    onChange={e => {
                      clearPropErr('image_url');
                      setProposalForm({ ...proposalForm, image_url: e.target.value });
                    }}
                    onBlur={() => {
                      const norm = normalizeEventImageUrl(proposalForm.image_url);
                      const next = norm !== proposalForm.image_url ? { ...proposalForm, image_url: norm } : proposalForm;
                      if (norm !== proposalForm.image_url) setProposalForm(next);
                      validatePropField('image_url', next);
                    }}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                      proposalFieldErrors.image_url ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                    }`}
                  />
                  {proposalFieldErrors.image_url && (
                    <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{proposalFieldErrors.image_url}</p>
                  )}
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-green-tint text-brand-green-dark text-xs font-bold border border-brand-green/30 hover:bg-emerald-100">
                      <span>📁 Upload Image</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          try {
                            const dataUri = await compressImage(file, { maxWidth: 1280, maxHeight: 720, quality: 0.72 });
                            setProposalForm(prev => ({ ...prev, image_url: dataUri }));
                          } catch (err) {
                            setProposalError('Failed to process image: ' + err.message);
                          }
                        }}
                      />
                    </label>
                    {proposalForm.image_url && (
                      <button
                        type="button"
                        onClick={() => setProposalForm(prev => ({ ...prev, image_url: '' }))}
                        className="text-xs font-semibold text-red-600 hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  {proposalForm.image_url && (
                    <div className="mt-2 h-28 w-full rounded-xl overflow-hidden border border-neutral-200 bg-neutral-50 flex items-center justify-center">
                      <img
                        src={normalizeEventImageUrl(proposalForm.image_url)}
                        alt="Preview"
                        className="w-full h-full object-cover"
                        onError={e => handleEventImageError(e, proposalForm.image_url)}
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-neutral-100 shrink-0 bg-neutral-50/80">
                <button
                  type="button"
                  onClick={() => setShowProposalModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg text-neutral-600 hover:bg-neutral-200/70"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingProposal}
                  className="btn-primary px-5 py-2 text-xs font-semibold shadow-xs inline-flex items-center gap-1.5"
                >
                  {submittingProposal && <Spinner className="w-3.5 h-3.5" />}
                  Submit Proposal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* REPORT MODAL FOR ORGANISERS */}
      {reportEvt && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs p-3 sm:p-4 md:p-6 flex items-center justify-center animate-fade-in">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-indigo-200 my-auto max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-neutral-100 px-6 py-4 shrink-0 bg-white">
              <div>
                <h3 className="text-lg font-bold font-display text-neutral-ink">
                  Event Completion Report
                </h3>
                <p className="text-xs text-neutral-muted mt-0.5">
                  {reportEvt.title} • 4 event photographs, overview & attendees roster
                </p>
              </div>
              <button
                onClick={() => setReportEvt(null)}
                className="text-neutral-400 hover:text-neutral-700 text-2xl font-bold leading-none p-1.5 rounded-lg hover:bg-neutral-100"
              >
                &times;
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              <div>
                <label className="block text-xs font-bold text-neutral-ink mb-1">
                  Complete Event Overview (Start to End) <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={4}
                  value={reportOverview}
                  onChange={e => setReportOverview(e.target.value)}
                  placeholder="Document the event highlights, turnout, key community milestones, impact numbers..."
                  className="w-full text-xs rounded-xl border border-neutral-300 p-3 focus:border-brand-green focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-ink mb-1">
                  4 Event Photographs (URLs or Data URIs)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[0, 1, 2, 3].map(idx => (
                    <div key={idx} className="space-y-1.5">
                      <div className="flex gap-1.5 items-center">
                        <input
                          type="text"
                          placeholder={`Photo #${idx + 1} Image URL`}
                          value={reportPhotos[idx] || ''}
                          onChange={e => {
                            const next = [...reportPhotos];
                            next[idx] = e.target.value;
                            setReportPhotos(next);
                          }}
                          className="flex-1 text-xs rounded-lg border border-neutral-300 px-3 py-1.5 focus:border-brand-green focus:outline-none"
                        />
                        <label className="cursor-pointer shrink-0 px-2.5 py-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-[0.6875rem] font-bold text-neutral-700 border border-neutral-300">
                          📁 Upload
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              try {
                                const optimizedDataUri = await downscaleImageFile(file, 1280, 1280, 0.75);
                                const next = [...reportPhotos];
                                next[idx] = optimizedDataUri;
                                setReportPhotos(next);
                              } catch (err) {
                                alert('Failed to optimize image: ' + err.message);
                              }
                            }}
                          />
                        </label>
                      </div>
                      {reportPhotos[idx] && (
                        <div className="relative h-24 w-full rounded-lg overflow-hidden border border-neutral-200 bg-neutral-50 flex items-center justify-center">
                          <img
                            src={reportPhotos[idx]}
                            alt={`Photo ${idx + 1}`}
                            className="h-full w-full object-cover"
                            onError={e => { e.target.style.display = 'none'; }}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const next = [...reportPhotos];
                              next[idx] = '';
                              setReportPhotos(next);
                            }}
                            className="absolute top-1 right-1 bg-black/60 hover:bg-red-600 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs leading-none"
                            title="Remove photo"
                          >
                            &times;
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between px-6 py-4 border-t border-neutral-100 bg-neutral-50/80 shrink-0">
              <button
                type="button"
                disabled={generatingPdf}
                onClick={handleDownloadPdfReport}
                className="px-4 py-2 text-xs font-bold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 inline-flex items-center gap-1.5 shadow-xs"
              >
                {generatingPdf ? <Spinner className="w-3.5 h-3.5" /> : '📥'} Download Single PDF Report
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setReportEvt(null)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg text-neutral-600 hover:bg-neutral-200/70"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={submittingReport}
                  onClick={handleSaveReport}
                  className="btn-primary px-5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {submittingReport && <Spinner className="w-3.5 h-3.5" />} Save Report
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EDIT EVENT MODAL FOR ORGANISERS */}
      {editingOrganiserEvt && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs p-3 sm:p-4 md:p-6 flex items-center justify-center animate-fade-in">
          <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl border border-brand-green-tint my-auto max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-neutral-100 px-6 py-4 shrink-0 bg-white">
              <div>
                <h3 className="text-lg font-bold font-display text-neutral-ink">
                  Edit Drive Details
                </h3>
                <p className="text-xs text-neutral-muted mt-0.5">
                  Update venue, schedule, or details for "{editingOrganiserEvt.title}".
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrganiserEvt(null)}
                className="text-neutral-400 hover:text-neutral-700 text-2xl font-bold leading-none p-1"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSaveEditEvent} noValidate className="flex flex-col flex-1 overflow-hidden">
              <div className="p-6 overflow-y-auto space-y-4 flex-1">
                {editEventError && (
                  <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-800">
                    {editEventError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Event Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={editEventForm.title}
                    onChange={e => {
                      clearEditErr('title');
                      setEditEventForm({ ...editEventForm, title: e.target.value });
                    }}
                    onBlur={() => validateEditField('title')}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                      editEventFieldErrors.title ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                    }`}
                  />
                  {editEventFieldErrors.title && (
                    <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{editEventFieldErrors.title}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Description &amp; Narrative *
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={editEventForm.description}
                    onChange={e => {
                      clearEditErr('description');
                      setEditEventForm({ ...editEventForm, description: e.target.value });
                    }}
                    onBlur={() => validateEditField('description')}
                    className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                      editEventFieldErrors.description ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                    }`}
                  />
                  {editEventFieldErrors.description && (
                    <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{editEventFieldErrors.description}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Venue / Assembly Point *
                    </label>
                    <input
                      type="text"
                      required
                      value={editEventForm.venue}
                      onChange={e => {
                        clearEditErr('venue');
                        setEditEventForm({ ...editEventForm, venue: e.target.value });
                      }}
                      onBlur={() => validateEditField('venue')}
                      className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                        editEventFieldErrors.venue ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    />
                    {editEventFieldErrors.venue && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{editEventFieldErrors.venue}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Google Maps URL
                    </label>
                    <input
                      type="url"
                      placeholder="https://maps.app.goo.gl/..."
                      value={editEventForm.location_url}
                      onChange={e => {
                        clearEditErr('location_url');
                        setEditEventForm({ ...editEventForm, location_url: e.target.value });
                      }}
                      onBlur={() => validateEditField('location_url')}
                      className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                        editEventFieldErrors.location_url ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    />
                    {editEventFieldErrors.location_url && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{editEventFieldErrors.location_url}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Start Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={editEventForm.start_date}
                      onChange={e => {
                        clearEditErr('start_date');
                        clearEditErr('end_date');
                        setEditEventForm({ ...editEventForm, start_date: e.target.value });
                      }}
                      onBlur={() => validateEditField('start_date')}
                      className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                        editEventFieldErrors.start_date ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    />
                    {editEventFieldErrors.start_date && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{editEventFieldErrors.start_date}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      End Date
                    </label>
                    <input
                      type="date"
                      value={editEventForm.end_date}
                      onChange={e => {
                        clearEditErr('end_date');
                        clearEditErr('end_time');
                        setEditEventForm({ ...editEventForm, end_date: e.target.value });
                      }}
                      onBlur={() => validateEditField('end_date')}
                      className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                        editEventFieldErrors.end_date ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    />
                    {editEventFieldErrors.end_date && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{editEventFieldErrors.end_date}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Start Time
                    </label>
                    <input
                      type="time"
                      value={editEventForm.start_time}
                      onChange={e => {
                        clearEditErr('start_time');
                        clearEditErr('end_time');
                        setEditEventForm({ ...editEventForm, start_time: e.target.value });
                      }}
                      onBlur={() => validateEditField('start_time')}
                      className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                        editEventFieldErrors.start_time ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    />
                    {editEventFieldErrors.start_time && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{editEventFieldErrors.start_time}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      End Time
                    </label>
                    <input
                      type="time"
                      value={editEventForm.end_time}
                      onChange={e => {
                        clearEditErr('end_time');
                        setEditEventForm({ ...editEventForm, end_time: e.target.value });
                      }}
                      onBlur={() => validateEditField('end_time')}
                      className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                        editEventFieldErrors.end_time ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green'
                      }`}
                    />
                    {editEventFieldErrors.end_time && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{editEventFieldErrors.end_time}</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-neutral-100 bg-neutral-50/80 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingOrganiserEvt(null)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg text-neutral-600 hover:bg-neutral-200/70"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="btn-primary px-5 py-2 text-xs font-semibold shadow-xs inline-flex items-center gap-1.5"
                >
                  {savingEdit && <Spinner className="w-3.5 h-3.5" />}
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Certificate Preview Modal */}
      {previewCert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-4">
              <div>
                <h3 className="text-base font-extrabold text-neutral-900 font-display">
                  Official Certificate of Appreciation
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {previewCert.event_title} &bull; {previewCert.volunteer_name}
                </p>
              </div>
              <button
                onClick={() => {
                  if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
                  setPreviewCert(null);
                  setPreviewBlobUrl(null);
                }}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="mt-4 flex items-center justify-center rounded-xl bg-neutral-900 p-3 min-h-[320px]">
              {previewBlobUrl ? (
                <img src={previewBlobUrl} alt="Certificate Preview" className="max-h-[60vh] max-w-full rounded shadow-lg object-contain" />
              ) : (
                <div className="py-12 text-center text-white text-xs">
                  <Spinner className="mx-auto h-6 w-6 text-brand-yellow mb-2" />
                  Rendering high-resolution certificate with verification QR...
                </div>
              )}
            </div>

            <div className="mt-4 flex items-center justify-end gap-3 pt-3 border-t">
              <button
                onClick={() => {
                  if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
                  setPreviewCert(null);
                  setPreviewBlobUrl(null);
                }}
                className="px-4 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-bold"
              >
                Close
              </button>
              <button
                onClick={() => handleDownloadCertificate(previewCert)}
                disabled={downloadingCertId === previewCert.event_id}
                className="btn-primary text-xs font-bold px-4 py-2 flex items-center gap-1.5"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                <span>{downloadingCertId === previewCert.event_id ? 'Generating...' : 'Download Certificate (PNG)'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function VolunteerTasksFeed({ userProfile }) {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [updatingId, setUpdatingId] = useState(null);

  // Subtasks expansion and loading state
  const [expandedTasks, setExpandedTasks] = useState({});
  const [subtasksData, setSubtasksData] = useState({});
  const [subtaskLoading, setSubtaskLoading] = useState({});

  // Task Lead Modals
  const [leadSubtaskModalTaskId, setLeadSubtaskModalTaskId] = useState(null);
  const [leadSubtaskTitle, setLeadSubtaskTitle] = useState('');
  const [leadSubtaskDesc, setLeadSubtaskDesc] = useState('');
  const [leadSubtaskPoints, setLeadSubtaskPoints] = useState(0);
  const [leadSubtaskAssignees, setLeadSubtaskAssignees] = useState([]);
  const [leadSubtaskSubmitting, setLeadSubtaskSubmitting] = useState(false);

  const [leadAssignModalTaskId, setLeadAssignModalTaskId] = useState(null);
  const [leadNewAssignees, setLeadNewAssignees] = useState([]);
  const [leadAssignSubmitting, setLeadAssignSubmitting] = useState(false);

  const fetchTasks = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    const res = await getTasks();
    if (showLoading) setLoading(false);
    if (res.ok && Array.isArray(res.data?.tasks)) {
      setTasks(res.data.tasks);
      setError('');
    } else if (showLoading) {
      setError(res.data?.error || 'Unable to load tasks.');
    }
  };

  useEffect(() => {
    fetchTasks(true);
  }, []);
  usePolling(() => fetchTasks(false), 30000);

  const handleStatusChange = async (taskId, newStatus) => {
    setUpdatingId(taskId);
    const res = await updateTaskStatus(taskId, newStatus);
    setUpdatingId(null);
    if (res.ok) {
      setSuccessMsg(`Task marked as ${TASK_STATUS_CONFIG[newStatus]?.label || newStatus}. Status updated.`);
      setTasks(prev => prev.map(t => (t.id === taskId ? { ...t, status: newStatus } : t)));
      setTimeout(() => setSuccessMsg(''), 4000);
    } else {
      setError(res.data?.error || 'Failed to update task status.');
    }
  };

  // Toggle subtasks expansion
  const toggleSubtasks = async (taskId) => {
    const isExpanded = !expandedTasks[taskId];
    setExpandedTasks(prev => ({ ...prev, [taskId]: isExpanded }));

    if (isExpanded && !subtasksData[taskId]) {
      setSubtaskLoading(prev => ({ ...prev, [taskId]: true }));
      const res = await getSubtasks(taskId);
      setSubtaskLoading(prev => ({ ...prev, [taskId]: false }));
      if (res.ok) {
        setSubtasksData(prev => ({ ...prev, [taskId]: res.data?.subtasks || [] }));
      }
    }
  };

  // Member marks their individual subtask completion
  const handleMemberSubtaskStatus = async (taskId, subtaskId, newStatus) => {
    setUpdatingId(subtaskId);
    const res = await updateSubtaskMemberStatus(taskId, subtaskId, newStatus);
    setUpdatingId(null);
    if (res.ok && res.data?.subtask) {
      setSuccessMsg(`Your status on subtask updated to "${newStatus}".`);
      setSubtasksData(prev => ({
        ...prev,
        [taskId]: (prev[taskId] || []).map(s => s.id === subtaskId ? res.data.subtask : s)
      }));
      fetchTasks(false);
      setTimeout(() => setSuccessMsg(''), 4000);
    } else {
      setError(res.data?.error || 'Failed to update subtask status.');
    }
  };

  // Task Lead creates a subtask
  const handleLeadCreateSubtask = async (e) => {
    e.preventDefault();
    if (!leadSubtaskTitle.trim() || !leadSubtaskModalTaskId) return;

    setLeadSubtaskSubmitting(true);
    const payload = {
      title: leadSubtaskTitle.trim(),
      description: leadSubtaskDesc.trim(),
      points: Number(leadSubtaskPoints) || 0,
      assignees: leadSubtaskAssignees
    };

    const res = await createSubtask(leadSubtaskModalTaskId, payload);
    setLeadSubtaskSubmitting(false);

    if (res.ok) {
      setSuccessMsg('Subtask created and assigned successfully.');
      setSubtasksData(prev => ({
        ...prev,
        [leadSubtaskModalTaskId]: [...(prev[leadSubtaskModalTaskId] || []), res.data?.subtask]
      }));
      setExpandedTasks(prev => ({ ...prev, [leadSubtaskModalTaskId]: true }));
      setLeadSubtaskModalTaskId(null);
      setLeadSubtaskTitle('');
      setLeadSubtaskDesc('');
      setLeadSubtaskPoints(0);
      setLeadSubtaskAssignees([]);
      fetchTasks(false);
      setTimeout(() => setSuccessMsg(''), 4000);
    } else {
      setError(res.data?.error || 'Failed to create subtask.');
    }
  };

  // Task Lead assigns additional members to task
  const handleLeadAssignMembers = async (e) => {
    e.preventDefault();
    if (leadNewAssignees.length === 0 || !leadAssignModalTaskId) return;

    setLeadAssignSubmitting(true);
    const res = await assignMembersToTask(leadAssignModalTaskId, leadNewAssignees);
    setLeadAssignSubmitting(false);

    if (res.ok) {
      setSuccessMsg('Team members successfully assigned to task.');
      setLeadAssignModalTaskId(null);
      setLeadNewAssignees([]);
      fetchTasks(false);
      setTimeout(() => setSuccessMsg(''), 4000);
    } else {
      setError(res.data?.error || 'Failed to assign members.');
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        {[1, 2, 3].map(i => (
          <div key={i} className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <div className="h-5 w-40 bg-neutral-200 rounded" />
              <div className="h-5 w-24 bg-neutral-200 rounded-full" />
            </div>
            <div className="h-4 w-2/3 bg-neutral-100 rounded" />
          </div>
        ))}
      </div>
    );
  }

  if (tasks.length === 0) {
    return (
      <div className="py-12 text-center bg-white rounded-2xl border border-brand-green-tint/60 p-8">
        <div className="w-12 h-12 rounded-full bg-brand-green-tint text-brand-green mx-auto flex items-center justify-center mb-3">
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
          </svg>
        </div>
        <h4 className="font-bold text-neutral-ink text-base font-display">No Tasks Assigned Yet</h4>
        <p className="text-xs text-neutral-muted mt-1 max-w-sm mx-auto">
          You currently have no tasks assigned by the Master Administrator or your department coordinators. When an operational task is assigned, it will appear here.
        </p>
      </div>
    );
  }

  const todoCount = tasks.filter(t => t.status === 'TODO' || t.status === 'NOT_STARTED').length;
  const inProgressCount = tasks.filter(t => t.status === 'IN_PROGRESS').length;
  const completedCount = tasks.filter(t => t.status === 'COMPLETED').length;
  const warningCount = tasks.filter(t => {
    const w = getTaskWarningState(t);
    return w.level === 'FIRST_WARNING' || w.level === 'YELLOW_WARNING' || w.level === 'RED_WARNING' || w.level === 'OVERDUE';
  }).length;

  return (
    <div className="space-y-5">
      {successMsg && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 text-xs font-semibold text-emerald-900 flex items-center justify-between animate-in fade-in">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            {successMsg}
          </div>
          <button onClick={() => setSuccessMsg('')} className="text-xs text-emerald-700 font-bold">Dismiss</button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs font-semibold text-red-900 flex items-center justify-between animate-in fade-in">
          <span>{error}</span>
          <button onClick={() => setError('')} className="text-xs text-red-700 font-bold">Dismiss</button>
        </div>
      )}

      {/* Progress counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
        <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-2.5 sm:p-3 text-center">
          <div className="text-[0.6875rem] font-bold text-neutral-500 uppercase">To Do</div>
          <div className="text-xl font-bold font-display text-neutral-800 mt-0.5">{todoCount}</div>
        </div>
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-2.5 sm:p-3 text-center">
          <div className="text-[0.6875rem] font-bold text-blue-700 uppercase">In Progress</div>
          <div className="text-xl font-bold font-display text-blue-900 mt-0.5">{inProgressCount}</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 sm:p-3 text-center">
          <div className="text-[0.6875rem] font-bold text-emerald-700 uppercase">Completed</div>
          <div className="text-xl font-bold font-display text-emerald-900 mt-0.5">{completedCount}</div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-center">
          <div className="text-[0.6875rem] font-bold text-rose-700 uppercase">Warnings / Due</div>
          <div className="text-xl font-bold font-display text-rose-900 mt-0.5 flex items-center justify-center gap-1.5">
            {warningCount > 0 && <span className="h-2 w-2 rounded-full bg-rose-600 animate-ping" />}
            {warningCount}
          </div>
        </div>
      </div>

      {/* Task cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {tasks.map(t => {
          const statusCfg = TASK_STATUS_CONFIG[t.status] || TASK_STATUS_CONFIG.TODO;
          const priorityCfg = TASK_PRIORITY_CONFIG[t.priority] || TASK_PRIORITY_CONFIG.MEDIUM;
          const warning = getTaskWarningState(t);

          const isLead = Array.isArray(t.leads) && t.leads.some(l => l.id === userProfile?.id || l.username === userProfile?.username);
          const isDeptTask = userProfile?.department && Array.isArray(t.departments) && t.departments.some(d => d.toLowerCase().trim() === userProfile.department.toLowerCase().trim());
          const isDirectAssignee = t.assignee_id === userProfile?.id || (Array.isArray(t.assignees) && t.assignees.some(a => a.id === userProfile?.id || a.username === userProfile?.username));

          const formattedDeadline = t.deadline
            ? new Date(t.deadline).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
              })
            : 'No deadline';

          const formattedPreDeadline = t.pre_deadline
            ? new Date(t.pre_deadline).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
              })
            : null;

          const isUpdating = updatingId === t.id;
          const taskSubtasks = subtasksData[t.id] || (Array.isArray(t.subtasks) ? t.subtasks : []);
          const isSubtasksExpanded = Boolean(expandedTasks[t.id]);

          return (
            <div
              key={t.id}
              className={`rounded-2xl border p-5 shadow-xs transition-all flex flex-col justify-between ${warning.cardClass}`}
            >
              <div className="space-y-3.5">
                {/* Header Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[0.6875rem] font-bold border ${priorityCfg.bg} ${priorityCfg.text} ${priorityCfg.border}`}>
                      {priorityCfg.label}
                    </span>

                    {t.category && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[0.6875rem] font-bold bg-neutral-100 text-neutral-800 border border-neutral-300">
                        📁 {t.category}
                      </span>
                    )}

                    {Number(t.hours) > 0 && (
                      <span
                        title="Total task hours (divided equally across subtasks and assignees)"
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[0.6875rem] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200"
                      >
                        ⏱️ {Number(t.hours)}h
                        {Array.isArray(t.subtasks) && t.subtasks.length > 0
                          ? ` (${Math.round((Number(t.hours) / t.subtasks.length) * 10) / 10}h/subtask)`
                          : Array.isArray(t.assignees) && t.assignees.length > 1
                          ? ` (${Math.round((Number(t.hours) / t.assignees.length) * 10) / 10}h/member)`
                          : ''}
                      </span>
                    )}

                    {isLead && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.6875rem] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                        👑 Task Lead
                      </span>
                    )}
                  </div>

                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.6875rem] font-bold border ${statusCfg.bg} ${statusCfg.text} ${statusCfg.border}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${statusCfg.dot}`} />
                    {statusCfg.label}
                  </span>
                </div>

                {/* Warning Alert Banner (if active) */}
                {warning.level !== 'NONE' && warning.level !== 'ON_TRACK' && (
                  <div className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${warning.badgeClass}`}>
                    <div className="flex items-center gap-2">
                      <span className="text-base">⚠️</span>
                      <div>
                        <div className="font-bold text-xs">{warning.label}</div>
                        <div className="text-[0.6875rem] opacity-90">{warning.message}</div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Title */}
                <h4 className={`text-base font-bold font-display leading-snug ${
                  t.status?.toUpperCase() === 'COMPLETED' ? 'line-through text-neutral-400' : 'text-neutral-ink'
                }`}>
                  {t.title}
                </h4>

                {/* Description */}
                <p className={`text-xs leading-relaxed ${t.status?.toUpperCase() === 'COMPLETED' ? 'text-neutral-400' : 'text-neutral-muted'}`}>
                  {t.description}
                </p>

                {/* Assignment Scoping Tags */}
                <div className="flex flex-wrap gap-1.5 pt-1 text-[0.6875rem]">
                  {isDeptTask && (
                    <span className="bg-emerald-50 text-emerald-900 border border-emerald-200 rounded-md px-2 py-0.5 font-medium">
                      🏢 Assigned to your Department ({userProfile?.department?.replace(' Department', '')})
                    </span>
                  )}
                  {isDirectAssignee && (
                    <span className="bg-blue-50 text-blue-900 border border-blue-200 rounded-md px-2 py-0.5 font-medium">
                      👤 Assigned directly to you
                    </span>
                  )}
                </div>

                {/* Deadlines Section */}
                <div className="pt-2 border-t border-neutral-100 text-xs text-neutral-600 space-y-1">
                  {formattedPreDeadline && (
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-neutral-700">⏳ Pre-Deadline:</span>
                      <span className="font-mono text-neutral-800">{formattedPreDeadline}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-neutral-700">🎯 Final Deadline:</span>
                    <span className="font-mono font-bold text-neutral-900">{formattedDeadline}</span>
                  </div>
                </div>

                {/* Files & Links */}
                {((Array.isArray(t.files) && t.files.length > 0) || (Array.isArray(t.links) && t.links.length > 0)) && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100 text-[0.6875rem]">
                    {Array.isArray(t.files) && t.files.map((file, idx) => (
                      <a
                        key={idx}
                        href={file.data || file.url || '#'}
                        download={file.name}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 font-semibold transition-colors"
                      >
                        📎 {file.name}
                      </a>
                    ))}
                    {Array.isArray(t.links) && t.links.map((link, idx) => (
                      <a
                        key={idx}
                        href={link.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 font-semibold transition-colors"
                      >
                        🔗 {link.title || 'Link'} &rarr;
                      </a>
                    ))}
                  </div>
                )}

                {/* Subtasks Accordion */}
                <div className="border border-neutral-200 rounded-xl bg-white p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => toggleSubtasks(t.id)}
                      className="text-xs font-bold text-brand-green-dark flex items-center gap-1.5"
                    >
                      <span>Subtasks ({t.completed_subtasks || 0}/{t.total_subtasks || 0})</span>
                      <span>{isSubtasksExpanded ? '▲' : '▼'}</span>
                    </button>

                    {isLead && (
                      <button
                        type="button"
                        onClick={() => setLeadSubtaskModalTaskId(t.id)}
                        className="text-[0.6875rem] font-bold text-amber-800 bg-amber-100 hover:bg-amber-200 px-2.5 py-0.5 rounded-lg transition-colors"
                      >
                        + Add Subtask
                      </button>
                    )}
                  </div>

                  {isSubtasksExpanded && (
                    <div className="space-y-2 pt-2 border-t border-neutral-100 animate-in fade-in">
                      {subtaskLoading[t.id] ? (
                        <p className="text-xs text-neutral-400">Loading subtasks...</p>
                      ) : taskSubtasks.length === 0 ? (
                        <p className="text-xs text-neutral-400 italic">No subtasks created for this task yet.</p>
                      ) : (
                        taskSubtasks.map(s => {
                          const assignees = Array.isArray(s.assignees) ? s.assignees : [];
                          const myAssignment = assignees.find(a => a.id === userProfile?.id || a.username === userProfile?.username);
                          const isAssignedToMe = Boolean(myAssignment);
                          const myStatus = myAssignment ? myAssignment.status : (s.completed ? 'COMPLETED' : 'NOT_STARTED');

                          return (
                            <div key={s.id} className="p-2.5 rounded-lg border border-neutral-200 bg-neutral-50/70 space-y-2 text-xs">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <span className={`font-semibold ${myStatus === 'COMPLETED' ? 'line-through text-neutral-400' : 'text-neutral-800'}`}>
                                    {s.title}
                                  </span>
                                  {s.points > 0 && (
                                    <span className="ml-1.5 text-[0.625rem] text-brand-green-dark font-bold">
                                      ⭐ {s.points} pts
                                    </span>
                                  )}
                                </div>

                                {/* My Individual Subtask Action */}
                                {isAssignedToMe && (
                                  <div className="shrink-0 flex items-center gap-1">
                                    {myStatus !== 'COMPLETED' ? (
                                      <button
                                        disabled={updatingId === s.id}
                                        onClick={() => handleMemberSubtaskStatus(t.id, s.id, myStatus === 'IN_PROGRESS' ? 'COMPLETED' : 'IN_PROGRESS')}
                                        className={`px-2 py-1 rounded text-[0.6875rem] font-bold transition-all ${
                                          myStatus === 'IN_PROGRESS'
                                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                            : 'bg-blue-600 hover:bg-blue-700 text-white'
                                        }`}
                                      >
                                        {updatingId === s.id ? '...' : myStatus === 'IN_PROGRESS' ? '✓ Mark My Part Done' : 'Start Working'}
                                      </button>
                                    ) : (
                                      <span className="text-[0.625rem] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">
                                        ✓ Completed by You
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>

                              {/* Subtask Assignees Pill List */}
                              {assignees.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1 text-[0.625rem]">
                                  <span className="text-neutral-400 font-medium">Assigned Team:</span>
                                  {assignees.map((a, idx) => (
                                    <span
                                      key={idx}
                                      className={`px-1.5 py-0.5 rounded border font-semibold ${
                                        a.status === 'COMPLETED'
                                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                          : a.status === 'IN_PROGRESS'
                                          ? 'bg-blue-50 text-blue-800 border-blue-200'
                                          : 'bg-neutral-100 text-neutral-600 border-neutral-200'
                                      }`}
                                    >
                                      {a.name}: {a.status === 'COMPLETED' ? 'Done ✓' : a.status === 'IN_PROGRESS' ? 'Working ⟳' : 'Pending'}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Task Card Footer Actions */}
              <div className="pt-4 mt-4 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[0.6875rem] font-bold text-neutral-muted">Task Status:</span>
                  {isLead && (
                    <button
                      type="button"
                      onClick={() => setLeadAssignModalTaskId(t.id)}
                      className="text-[0.6875rem] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 px-2 py-0.5 rounded-lg border border-blue-200 transition-colors"
                    >
                      + Assign Team Members
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {(t.status === 'TODO' || t.status === 'NOT_STARTED') && (
                    <button
                      disabled={isUpdating}
                      onClick={() => handleStatusChange(t.id, 'IN_PROGRESS')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-all inline-flex items-center gap-1"
                    >
                      {isUpdating && <Spinner className="w-3 h-3" />}
                      Start Working
                    </button>
                  )}

                  {t.status === 'IN_PROGRESS' && (
                    <button
                      disabled={isUpdating}
                      onClick={() => handleStatusChange(t.id, 'COMPLETED')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-all inline-flex items-center gap-1"
                    >
                      {isUpdating && <Spinner className="w-3 h-3" />}
                      ✓ Mark Completed
                    </button>
                  )}

                  {t.status?.toUpperCase() === 'COMPLETED' && (
                    <span className="inline-flex items-center gap-1 px-3 py-1 text-xs font-bold text-emerald-800 bg-emerald-100 rounded-lg">
                      ✓ Done
                    </span>
                  )}

                  {/* Manual Selector */}
                  <select
                    disabled={isUpdating}
                    value={t.status}
                    onChange={e => handleStatusChange(t.id, e.target.value)}
                    className="text-xs font-semibold px-2 py-1 rounded-lg border border-neutral-300 bg-white text-neutral-700 focus:outline-none cursor-pointer"
                  >
                    <option value="NOT_STARTED">Not Started</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="COMPLETED">Completed</option>
                  </select>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* TASK LEAD: CREATE SUBTASK MODAL */}
      {leadSubtaskModalTaskId && (
        <div className="fixed inset-0 z-50 bg-black/60 p-4 flex items-center justify-center animate-fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-neutral-200">
            <div className="flex items-center justify-between border-b pb-3 mb-4">
              <h3 className="font-bold text-base text-neutral-900 font-display">
                Create Subtask (Task Lead Delegation)
              </h3>
              <button onClick={() => setLeadSubtaskModalTaskId(null)} className="text-xl font-bold text-neutral-400">&times;</button>
            </div>
            <form onSubmit={handleLeadCreateSubtask} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">Subtask Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Coordinate water tanker logistics"
                  value={leadSubtaskTitle}
                  onChange={e => setLeadSubtaskTitle(e.target.value)}
                  className="w-full text-xs rounded-lg border border-neutral-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">Detailed Description</label>
                <textarea
                  rows={2}
                  placeholder="Instructions for the assigned team..."
                  value={leadSubtaskDesc}
                  onChange={e => setLeadSubtaskDesc(e.target.value)}
                  className="w-full text-xs rounded-lg border border-neutral-300 px-3 py-2"
                />
              </div>

              <MemberSearchPicker
                label="Assign Members to this Subtask"
                placeholder="Type member name, email, or TNV ID..."
                selectedMembers={leadSubtaskAssignees}
                onSelectMember={m => setLeadSubtaskAssignees(prev => [...prev, m])}
                onRemoveMember={id => setLeadSubtaskAssignees(prev => prev.filter(m => m.id !== id))}
              />

              <div className="flex justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setLeadSubtaskModalTaskId(null)}
                  className="px-3 py-1.5 text-xs text-neutral-600 rounded-lg hover:bg-neutral-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={leadSubtaskSubmitting}
                  className="btn-primary px-4 py-1.5 text-xs font-bold"
                >
                  {leadSubtaskSubmitting ? 'Creating...' : 'Create Subtask'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TASK LEAD: ASSIGN TEAM MEMBERS MODAL */}
      {leadAssignModalTaskId && (
        <div className="fixed inset-0 z-50 bg-black/60 p-4 flex items-center justify-center animate-fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-neutral-200">
            <div className="flex items-center justify-between border-b pb-3 mb-4">
              <h3 className="font-bold text-base text-neutral-900 font-display">
                Assign Members to Task
              </h3>
              <button onClick={() => setLeadAssignModalTaskId(null)} className="text-xl font-bold text-neutral-400">&times;</button>
            </div>
            <form onSubmit={handleLeadAssignMembers} className="space-y-4">
              <MemberSearchPicker
                label="Search and Add Volunteers"
                placeholder="Type name, email, or TNV ID to add to task..."
                selectedMembers={leadNewAssignees}
                onSelectMember={m => setLeadNewAssignees(prev => [...prev, m])}
                onRemoveMember={id => setLeadNewAssignees(prev => prev.filter(m => m.id !== id))}
                helpText="These volunteers will be notified and see the task on their dashboard."
              />

              <div className="flex justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setLeadAssignModalTaskId(null)}
                  className="px-3 py-1.5 text-xs text-neutral-600 rounded-lg hover:bg-neutral-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={leadAssignSubmitting || leadNewAssignees.length === 0}
                  className="btn-primary px-4 py-1.5 text-xs font-bold"
                >
                  {leadAssignSubmitting ? 'Assigning...' : 'Assign Members'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const [paymentNotice, setPaymentNotice] = useState(() => location.state?.message || '');
  const [volunteerRegNotice, setVolunteerRegNotice] = useState(() => Boolean(location.state?.volunteerRegistered));
  const [profile, setProfile] = useState(null);
  const [links, setLinks] = useState(null);
  const [documents, setDocuments] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Active Sidebar Navigation Tab
  // 'overview' | 'profile' | 'membership' | 'idcard' | 'appointment' | 'whatsapp' | 'donate'
  const [activeTab, setActiveTab] = useState(() => {
    const params = new URLSearchParams(location.search);
    return params.get('tab') || 'overview';
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [idCardSide, setIdCardSide] = useState('front'); // 'front' | 'back'
  const [showSignOutModal, setShowSignOutModal] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tabFromUrl = params.get('tab') || 'overview';
    if (tabFromUrl !== activeTab) {
      setActiveTab(tabFromUrl);
    }
  }, [location.search]);

  const switchTab = (tab) => {
    setActiveTab(tab);
    setSidebarOpen(false);
    navigate({ pathname: '/dashboard', search: tab === 'overview' ? '' : `?tab=${encodeURIComponent(tab)}` });
  };

  const activeTabRef = useRef(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // Trap browser Back button when on root Overview dashboard
  useEffect(() => {
    if (activeTab === 'overview') {
      const currentState = window.history.state;
      if (!currentState?.tnvVolunteerGuard) {
        window.history.pushState({ tnvVolunteerGuard: true }, '', window.location.href);
      }
    }

    const handlePopState = () => {
      if (activeTabRef.current === 'overview') {
        window.history.pushState({ tnvVolunteerGuard: true }, '', '/dashboard');
        setShowSignOutModal(true);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [activeTab]);

  // Initial UPI Payment Modal (for unverified / first-time fee)
  const [showPayModal, setShowPayModal] = useState(false);
  const [utr, setUtr] = useState('');
  const [payLoading, setPayLoading] = useState(false);
  const [payMessage, setPayMessage] = useState('');

  // Help & Support Desk State
  const [supportTickets, setSupportTickets] = useState([]);
  const [loadingSupport, setLoadingSupport] = useState(false);
  const [showNewComplaintModal, setShowNewComplaintModal] = useState(false);
  const [complaintCategory, setComplaintCategory] = useState('technical'); // 'technical' | 'work_related'
  const [complaintSubject, setComplaintSubject] = useState('');
  const [complaintMessage, setComplaintMessage] = useState('');
  const [submittingComplaint, setSubmittingComplaint] = useState(false);
  const [complaintError, setComplaintError] = useState('');
  const [complaintSuccess, setComplaintSuccess] = useState('');
  const [supportFilter, setSupportFilter] = useState('all'); // 'all' | 'new' | 'in_progress' | 'resolved'

  // Active Task Warnings for Overview Alert Banner
  const [activeTaskWarnings, setActiveTaskWarnings] = useState([]);

  const loadTaskWarnings = async () => {
    try {
      const res = await getTasks();
      if (res.ok && Array.isArray(res.data?.tasks)) {
        const warnings = res.data.tasks.filter(t => {
          const w = getTaskWarningState(t);
          return w.level === 'FIRST_WARNING' || w.level === 'YELLOW_WARNING' || w.level === 'RED_WARNING' || w.level === 'OVERDUE';
        });
        setActiveTaskWarnings(warnings);
      }
    } catch (_e) {}
  };

  useEffect(() => {
    loadTaskWarnings();
  }, []);
  usePolling(loadTaskWarnings, 60000);

  const loadSupportTickets = async () => {
    setLoadingSupport(true);
    const res = await getMySupportTickets();
    setLoadingSupport(false);
    if (res.ok) {
      setSupportTickets(res.items || []);
    }
  };

  useEffect(() => {
    if (activeTab === 'support' || activeTab === 'overview') {
      loadSupportTickets();
    }
  }, [activeTab]);

  const handleComplaintSubmit = async (e) => {
    e.preventDefault();
    setComplaintError('');
    setComplaintSuccess('');

    if (!complaintSubject.trim()) {
      setComplaintError('Please enter a subject.');
      return;
    }
    if (!complaintMessage.trim()) {
      setComplaintError('Please provide full details of your complaint or issue.');
      return;
    }

    setSubmittingComplaint(true);
    const res = await submitMemberComplaint({
      category: complaintCategory,
      subject: complaintSubject.trim(),
      message: complaintMessage.trim()
    });
    setSubmittingComplaint(false);

    if (!res.ok) {
      setComplaintError(res.error || 'Failed to submit complaint.');
      return;
    }

    setComplaintSuccess(`Your complaint has been registered with Ticket #${res.ticket_number}.`);
    setComplaintSubject('');
    setComplaintMessage('');
    // Requirement: clicking submit on any panel should close that panel
    setShowNewComplaintModal(false);
    loadSupportTickets();
    setTimeout(() => setComplaintSuccess(''), 5000);
  };

  // Payment Renewal Modal & State (Requirement 5)
  const [renewalModalOpen, setRenewalModalOpen] = useState(false);
  const [renewalUtr, setRenewalUtr] = useState('');
  const [renewalLoading, setRenewalLoading] = useState(false);
  const [renewalSuccess, setRenewalSuccess] = useState(null);
  const [renewalError, setRenewalError] = useState('');

  // Dynamic Payment History Ledger (Requirement 4 & 5)
  const [paymentHistory, setPaymentHistory] = useState([]);

  // Volunteer Certificates Spotlight State
  const [overviewCertificates, setOverviewCertificates] = useState([]);
  const [myPoints, setMyPoints] = useState(null);
  const [overviewDownloadingCertId, setOverviewDownloadingCertId] = useState(null);
  const [overviewPreviewCert, setOverviewPreviewCert] = useState(null);
  const [overviewPreviewBlobUrl, setOverviewPreviewBlobUrl] = useState(null);
  const [profileMoreOpen, setProfileMoreOpen] = useState(false);
  const [copiedMemberId, setCopiedMemberId] = useState(false);

  const fetchOverviewCertificates = async () => {
    try {
      const token = getToken();
      if (!token) return;
      const res = await fetch('/api/certificates/my-certificates', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.certificates)) {
        setOverviewCertificates(data.certificates);
      }
    } catch (_e) {}
  };

  const handleOverviewPreviewCertificate = async (cert) => {
    try {
      setOverviewPreviewCert(cert);
      setOverviewPreviewBlobUrl(null);
      const blob = await renderVolunteerCertificateBlob(cert);
      const url = URL.createObjectURL(blob);
      setOverviewPreviewBlobUrl(url);
    } catch (err) {
      alert('Error generating certificate preview: ' + err.message);
      setOverviewPreviewCert(null);
    }
  };

  const handleOverviewDownloadCertificate = async (cert) => {
    try {
      setOverviewDownloadingCertId(cert.event_id);
      await downloadVolunteerCertificate(cert);
    } catch (err) {
      alert('Error downloading certificate: ' + err.message);
    } finally {
      setOverviewDownloadingCertId(null);
    }
  };

  const loadData = async () => {
    setLoading(true);
    setError('');

    const res = await getMyProfile();
    if (res.ok && res.data) {
      const p = res.data.profile || res.data;
      setProfile(p);

      // Payment history comes only from the server: nothing is shown until a payment is recorded
      const paidAt = p.membership_paid_at || p.paid_at || null;
      const validReceiptNo = (p.receipt_no && p.receipt_no !== 'Issued')
        ? p.receipt_no
        : null; // no made-up numbers: they open someone else's receipt

      setPaymentHistory(
        p.membership_paid
          ? [{
              id: 'membership',
              receipt_no: validReceiptNo,
              purpose: 'Annual Volunteer Membership',
              amount: MEMBERSHIP_FEE,
              date: formatDate(paidAt) || 'Recorded',
              valid_until: validUntil(paidAt),
              payment_mode: 'UPI',
              utr: p.utr || p.gateway_ref || '',
              status: 'PAID'
            }]
          : []
      );

      if (p.status === 'approved') {
        const [lRes, dRes] = await Promise.all([getMyLinks(), getMemberDocuments()]);
        if (lRes.ok) setLinks(lRes.data);
        if (dRes.ok) setDocuments(dRes.data);
      }
    } else {
      setError('You are not logged in, or your session has expired.');
    }
    setLoading(false);
  };

  useEffect(() => {
    loadData();
    fetchOverviewCertificates();
  }, []);
  usePolling(fetchOverviewCertificates, 60000);

  useEffect(() => {
    if (profile?.status !== 'approved' || !profile?.tnv_id) return;
    getPortfolio(profile.tnv_id).then(res => {
      if (res.ok && res.data?.portfolio?.stats) {
        setMyPoints(res.data.portfolio.stats);
      }
    });
  }, [profile?.status, profile?.tnv_id]);

  const handleLogout = () => {
    setShowSignOutModal(true);
  };

  const confirmLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const handlePayNow = async e => {
    e.preventDefault();
    if (!utr.trim()) return;

    setPayLoading(true);
    const res = await recordPayment({
      profile_id: profile.id,
      utr: utr.trim(),
      payment_mode: 'UPI_QR'
    });
    setPayLoading(false);

    if (res.ok && res.data?.status === 'paid') {
      setPayMessage(`Payment recorded. Receipt: ${res.data.receipt_no}`);
      setTimeout(() => {
        setShowPayModal(false);
        setPayMessage('');
        loadData();
      }, 1200);
    } else {
      setPayMessage(res.data?.error || "We couldn't confirm this payment. Please check the reference number and try again.");
    }
  };

  // Payment Renewal Submission Handler (Requirement 5)
  const handleRenewalSubmit = async e => {
    e.preventDefault();
    if (!renewalUtr.trim()) {
      setRenewalError('Please enter your 12-digit UPI transaction reference (UTR) number.');
      return;
    }

    setRenewalLoading(true);
    setRenewalError('');

    const res = await recordPayment({
      profile_id: profile.id,
      utr: renewalUtr.trim(),
      payment_mode: 'UPI_QR'
    });
    setRenewalLoading(false);

    if (res.ok && res.data?.status === 'paid' && res.data.receipt_no && res.data.receipt_no !== profile.receipt_no) {
      setRenewalSuccess({ receipt_no: res.data.receipt_no, valid_until: validUntil(res.data.paid_at || new Date()) });
      setRenewalUtr('');
      loadData();
    } else if (res.ok && res.data?.status === 'paid') {
      setRenewalError('This year\'s membership fee is already paid. Renewal opens when your membership is due.');
    } else {
      setRenewalError(res.data?.error || "We couldn't confirm this payment. Please check the reference number and try again.");
    }
  };

  if (loading) {
    return (
      <div className="flex h-screen bg-neutral-bg font-sans antialiased text-neutral-ink overflow-hidden animate-pulse">
        {/* Skeleton Sidebar */}
        <aside className="hidden lg:flex w-72 h-full flex-col justify-between bg-brand-green-dark text-slate-200 shrink-0">
          <div>
            <div className="p-6 border-b border-emerald-950/60 flex items-center gap-3.5">
              <div className="h-11 w-11 rounded-full bg-white/20" />
              <div className="space-y-2">
                <div className="h-4 w-32 bg-white/20 rounded" />
                <div className="h-3 w-24 bg-white/10 rounded" />
              </div>
            </div>
            <div className="p-4 space-y-2">
              {[1, 2, 3, 4, 5, 6, 7].map(i => (
                <div key={i} className="h-10 rounded-xl bg-white/10 w-full" />
              ))}
            </div>
          </div>
        </aside>

        {/* Skeleton Main Content */}
        <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
          {/* Skeleton Topbar */}
          <div className="h-16 border-b border-neutral-200 bg-white px-6 flex items-center justify-between shrink-0">
            <div className="h-6 w-36 bg-neutral-200 rounded" />
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-full bg-neutral-200" />
              <div className="h-8 w-24 rounded-lg bg-neutral-200" />
            </div>
          </div>

          {/* Skeleton Overview Body */}
          <div className="p-6 sm:p-8 space-y-6 max-w-7xl">
            {/* Hero banner skeleton */}
            <div className="rounded-2xl border border-brand-green-tint bg-white p-6 sm:p-8 shadow-sm flex items-center gap-5">
              <div className="h-16 w-16 rounded-2xl bg-neutral-200 shrink-0" />
              <div className="space-y-2 flex-1">
                <div className="h-6 w-48 bg-neutral-200 rounded" />
                <div className="h-4 w-64 bg-neutral-200 rounded" />
                <div className="flex gap-2 pt-1">
                  <div className="h-5 w-24 bg-neutral-200 rounded-full" />
                  <div className="h-5 w-28 bg-neutral-200 rounded-full" />
                </div>
              </div>
            </div>

            {/* Content card skeleton */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 rounded-2xl border border-brand-green-tint bg-white p-6 shadow-sm space-y-4">
                <div className="h-5 w-40 bg-neutral-200 rounded" />
                <div className="space-y-3">
                  {[1, 2, 3, 4].map(i => (
                    <div key={i} className="h-12 bg-neutral-100 rounded-lg w-full" />
                  ))}
                </div>
              </div>
              <div className="rounded-2xl border border-brand-green-tint bg-white p-6 shadow-sm space-y-4">
                <div className="h-5 w-32 bg-neutral-200 rounded" />
                <div className="h-20 bg-neutral-100 rounded-lg w-full" />
                <div className="h-20 bg-neutral-100 rounded-lg w-full" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-[#F7F9FB] px-4 py-16">
        <div className="w-full max-w-md rounded-2xl border border-neutral-muted/20 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-brand-green-tint text-brand-green-dark">
            <svg className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m0 0v2m0-2h2m-2 0H10m11-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <h1 className="font-display text-2xl font-bold text-neutral-ink">Sign In Required</h1>
          <p className="mt-2 text-sm text-neutral-muted">{error || 'Please sign in to access your volunteer member dashboard.'}</p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <Link to="/login" className="btn-primary min-h-tap inline-flex items-center justify-center px-6 text-sm font-bold">
              Sign In
            </Link>
            <Link to="/register" className="btn-outline min-h-tap inline-flex items-center justify-center px-6 text-sm font-bold">
              Register as Volunteer
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isApproved = profile.status === 'approved';
  const isPaid = Boolean(profile.membership_paid);
  // Proof sent but admin has not approved it yet: not paid until approval
  const paymentPending = !isPaid && profile.payment_status === 'pending_verification';
  const isAdmin = profile.role === 'master_admin' || profile.role === 'dept_admin' || profile.role === 'admin';
  const initial = (profile.full_name || 'V').trim().charAt(0).toUpperCase();
  const photoSrc = profile.photo_path || profile.photo_url || '';
  const renderAvatar = (boxClass, textClass = 'text-2xl') => (
    <div className={`flex shrink-0 items-center justify-center overflow-hidden bg-brand-green-dark font-display font-black text-brand-yellow ${boxClass}`}>
      {photoSrc ? (
        <img
          src={photoSrc}
          alt={profile.full_name || 'Member photo'}
          className="h-full w-full object-cover"
          onError={e => { e.currentTarget.style.display = 'none'; }}
        />
      ) : (
        <span className={textClass}>{initial}</span>
      )}
    </div>
  );
  const joinedDate = new Date(profile.created_at || Date.now()).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  const authToken = getToken();
  const cacheKey = profile.approved_at || profile.updated_at || profile.status || '1';
  const idCardPdfUrl = `/api/id-card/${profile.id}.pdf?v=${encodeURIComponent(cacheKey)}${authToken ? `&t=${encodeURIComponent(authToken)}` : ''}`;
  const apptPdfUrl = `/api/appointment/${profile.id}.pdf?v=${encodeURIComponent(cacheKey)}${authToken ? `&t=${encodeURIComponent(authToken)}` : ''}`;
  const canonicalId = canonicalMemberId(profile);
  const memberId = formatDisplayMemberId(profile);
  const handleCopyMemberId = () => {
    if (!canonicalId) return;
    navigator.clipboard?.writeText(canonicalId).catch(() => {});
    setCopiedMemberId(true);
    setTimeout(() => setCopiedMemberId(false), 1800);
  };

  // Dynamic Joining Date & Validity (+1 Year)
  const regDateObj = new Date(profile.approved_at || profile.membership_paid_at || profile.created_at || Date.now());
  const validRegDate = isNaN(regDateObj.getTime()) ? new Date() : regDateObj;
  const pad2 = n => String(n).padStart(2, '0');
  const joiningDateFormatted = `${pad2(validRegDate.getDate())}-${pad2(validRegDate.getMonth() + 1)}-${validRegDate.getFullYear()}`;
  const validityDateFormatted = `${pad2(validRegDate.getDate())}-${pad2(validRegDate.getMonth() + 1)}-${validRegDate.getFullYear() + 1}`;
  const dynamicStartYear = validRegDate.getFullYear();
  const dynamicYearString = `${dynamicStartYear} - ${dynamicStartYear + 1}`;
  const salutation = (profile.gender && String(profile.gender).toLowerCase() === 'female') ? 'Ms.' : 'Mr.';
  const membershipLabels = getMembershipCtaLabels({ isPaid, paymentHistory });
  const currentValidity = membershipLabels.validityText;
  const totalAmountPaid = paymentHistory.reduce((acc, curr) => acc + (curr.amount || MEMBERSHIP_FEE), 0);
  const hasProfileMoreDetails = Boolean(
    profile.motivation ||
    profile.previous_works ||
    profile.previous_experience ||
    (Array.isArray(profile.skills) && profile.skills.length > 0) ||
    profile.willing_to_lead === true ||
    profile.native_same_as_volunteering === false
  );

  return (
    <div className="flex h-screen bg-neutral-bg font-sans antialiased text-neutral-ink overflow-hidden">
      {/* =================================================================== */}
      {/* 1. TNV CIVIC FOREST GREEN SIDEBAR                                   */}
      {/* =================================================================== */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-72 h-full flex-col justify-between bg-brand-green-dark text-slate-200 transition-transform duration-300 lg:relative lg:translate-x-0 shrink-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col flex-1 min-h-0">
          {/* Organization Brand Header */}
          <div className="flex items-center gap-3.5 border-b border-emerald-950/60 px-6 py-5 shrink-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white p-1 shadow-sm">
              <img src="/tnv-logo.png" alt="TNV" className="h-full w-full object-contain" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate font-display text-sm font-extrabold tracking-wide text-white">
                Tamil Nadu Volunteers
              </h2>
              <p className="truncate text-xs font-semibold text-brand-yellow font-display">TNV Volunteer Hub</p>
            </div>
          </div>

          {/* Members with admin access switch between their dashboard and admin */}
          {isAdmin && <ModeSwitch mode="member" />}

          {/* Section: MAIN NAVIGATION */}
          <div className="flex-1 overflow-y-auto px-4 py-4 overscroll-contain no-scrollbar">
            <div className="px-3 text-[0.6875rem] font-bold uppercase tracking-wider text-emerald-300/60 font-display">
              MAIN NAVIGATION
            </div>

            <nav className="mt-2 space-y-1">
              {/* Overview Tab */}
              <button
                type="button"
                onClick={() => switchTab('overview')}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-semibold transition-all ${
                  activeTab === 'overview'
                    ? 'bg-brand-green text-white shadow-sm font-bold'
                    : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-3">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
                  </svg>
                  <span>Dashboard Overview</span>
                </div>
                {activeTab === 'overview' && <span className="h-2 w-2 rounded-full bg-brand-yellow" />}
              </button>

              {/* Requirement 4: Dedicated Volunteer Profile Tab */}
              <button
                type="button"
                onClick={() => switchTab('profile')}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-semibold transition-all ${
                  activeTab === 'profile'
                    ? 'bg-brand-green text-white shadow-sm font-bold'
                    : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-3">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                  <span>Volunteer Profile</span>
                </div>
                {activeTab === 'profile' && (
                  <span className="h-2 w-2 rounded-full bg-brand-yellow" />
                )}
              </button>

              {/* Public Portfolio Link */}
              {isApproved && profile.tnv_id ? (
                <Link
                  to={portfolioPath(profile.full_name, profile.tnv_id)}
                  className="flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-semibold text-emerald-100/75 hover:bg-white/10 hover:text-white transition-all"
                >
                  <div className="flex items-center gap-3">
                    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
                    </svg>
                    <span>My Portfolio</span>
                  </div>
                  <span className="text-xs font-bold text-brand-yellow">
                    {myPoints ? `${myPoints.points || 0} pts` : '↗'}
                  </span>
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => switchTab('profile')}
                  className="flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-semibold text-emerald-100/75 hover:bg-white/10 hover:text-white transition-all"
                >
                  <div className="flex items-center gap-3">
                    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
                    </svg>
                    <span>My Portfolio</span>
                  </div>
                  <span className="text-[0.625rem] font-semibold text-emerald-200/70">Pending</span>
                </button>
              )}

              {/* Requirement 5: Membership & Renewal Tab */}
              <button
                type="button"
                onClick={() => switchTab('membership')}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-semibold transition-all ${
                  activeTab === 'membership'
                    ? 'bg-brand-green text-white shadow-sm font-bold'
                    : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-3">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  <span>Membership & Renewal</span>
                </div>
                {activeTab === 'membership' ? (
                  <span className="h-2 w-2 rounded-full bg-brand-yellow" />
                ) : (
                  <span className="text-xs text-emerald-300/60">&rarr;</span>
                )}
              </button>

              {isApproved && (
                <>
                  {/* Generate ID Card Tab */}
                  <button
                    type="button"
                    onClick={() => switchTab('idcard')}
                    className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium transition-all ${
                      activeTab === 'idcard'
                        ? 'bg-brand-green text-white shadow-sm font-bold'
                        : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V8a2 2 0 00-2-2h-5m-4 0V5a2 2 0 114 0v1m-4 0a2 2 0 104 0m-5 8a2 2 0 100-4 2 2 0 000 4zm0 0c1.306 0 2.417.835 2.83 2M9 14a3.001 3.001 0 00-2.83 2M15 11h3m-3 4h2" />
                      </svg>
                      <span>Generate ID Card</span>
                    </div>
                    <span className="text-xs text-emerald-300/60">&rarr;</span>
                  </button>

                  {/* Appointment Letter Tab */}
                  <button
                    type="button"
                    onClick={() => switchTab('appointment')}
                    className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium transition-all ${
                      activeTab === 'appointment'
                        ? 'bg-brand-green text-white shadow-sm font-bold'
                        : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                      <span>Appointment Letter</span>
                    </div>
                    <span className="text-xs text-emerald-300/60">&rarr;</span>
                  </button>

                  {/* WhatsApp Community Tab */}
                  <button
                    type="button"
                    onClick={() => switchTab('whatsapp')}
                    className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium transition-all ${
                      activeTab === 'whatsapp'
                        ? 'bg-brand-green text-white shadow-sm font-bold'
                        : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                      </svg>
                      <span>WhatsApp Community</span>
                    </div>
                    <span className="text-xs text-emerald-300/60">&rarr;</span>
                  </button>

                  {/* Events & Drives Tab */}
                  <button
                    type="button"
                    onClick={() => switchTab('events')}
                    className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium transition-all ${
                      activeTab === 'events'
                        ? 'bg-brand-green text-white shadow-sm font-bold'
                        : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                      <span>Events & Drives</span>
                    </div>
                    <span className="text-xs text-emerald-300/60">&rarr;</span>
                  </button>

                  {/* My Tasks Tab */}
                  <button
                    type="button"
                    onClick={() => switchTab('tasks')}
                    className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium transition-all ${
                      activeTab === 'tasks'
                        ? 'bg-brand-green text-white shadow-sm font-bold'
                        : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                      </svg>
                      <span>My Tasks</span>
                    </div>
                    {activeTaskWarnings.length > 0 ? (
                      <span className="flex items-center gap-1 bg-red-500 text-white text-[0.625rem] font-bold px-1.5 py-0.5 rounded-full animate-pulse shadow-xs">
                        {activeTaskWarnings.length}
                      </span>
                    ) : (
                      <span className="text-xs text-emerald-300/60">&rarr;</span>
                    )}
                  </button>
                </>
              )}

              {/* About TNV Tab */}
              <button
                type="button"
                onClick={() => switchTab('about')}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium transition-all ${
                  activeTab === 'about'
                    ? 'bg-brand-green text-white shadow-sm font-bold'
                    : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-3">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                  </svg>
                  <span>About TNV</span>
                </div>
                <span className="text-xs text-emerald-300/60">&rarr;</span>
              </button>

              {/* Help & Support Tab */}
              <button
                type="button"
                onClick={() => switchTab('support')}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium transition-all ${
                  activeTab === 'support'
                    ? 'bg-brand-green text-white shadow-sm font-bold'
                    : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-3">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 5.636l-3.536 3.536m0 5.656l3.536 3.536M9.172 9.172L5.636 5.636m3.536 9.192l-3.536 3.536M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-5 0a4 4 0 11-8 0 4 4 0 018 0z" />
                  </svg>
                  <span>Help & Support</span>
                </div>
                {supportTickets.some(t => t.status === 'resolved') ? (
                  <span className="flex h-2 w-2 rounded-full bg-brand-yellow" title="Resolution available" />
                ) : (
                  <span className="text-xs text-emerald-300/60">&rarr;</span>
                )}
              </button>

              {/* Donate Tab */}
              <button
                type="button"
                onClick={() => switchTab('donate')}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium transition-all ${
                  activeTab === 'donate'
                    ? 'bg-brand-green text-white shadow-sm font-bold'
                    : 'text-emerald-100/75 hover:bg-white/10 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-3">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                  </svg>
                  <span>Donate Now</span>
                </div>
                <span className="text-xs text-emerald-300/60">&rarr;</span>
              </button>
            </nav>
          </div>
        </div>

        {/* User Card at Bottom of Sidebar */}
        <div className="border-t border-emerald-950/60 p-4 shrink-0">
          <div className="flex items-center justify-between rounded-xl bg-black/20 border border-white/5 p-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-yellow font-black font-display text-neutral-900 shadow-sm">
                {initial}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-white">{profile.full_name}</div>
                <div className="flex items-center gap-1.5 text-[0.6875rem] text-brand-yellow font-medium">
                  <span className="h-1.5 w-1.5 rounded-full bg-brand-yellow animate-pulse" />
                  <span className="capitalize">{isApproved ? 'Verified Member' : 'Applicant'}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              <span>Logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Sidebar Overlay on Mobile */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
        />
      )}

      {/* =================================================================== */}
      {/* 2. MAIN APPLICATION WORKSPACE CANVAS                                */}
      {/* =================================================================== */}
      <div className="flex flex-1 flex-col h-full overflow-hidden min-w-0">
        {/* Top Header Bar */}
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-brand-green-tint/80 bg-white px-4 sm:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="rounded-lg p-2 text-neutral-700 hover:bg-neutral-bg lg:hidden"
              aria-label="Toggle sidebar"
            >
              <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>

            <div>
              <h1 className="font-display text-base sm:text-lg font-bold text-brand-green-dark">
                {activeTab === 'profile'
                  ? 'Volunteer Profile & History'
                  : activeTab === 'membership'
                  ? 'Membership Status & Renewal'
                  : activeTab === 'idcard'
                  ? 'Official Identity Card'
                  : activeTab === 'appointment'
                  ? 'Official Appointment Order'
                  : activeTab === 'whatsapp'
                  ? 'District WhatsApp Network'
                  : activeTab === 'events'
                  ? 'Civic Action & Volunteer Drives'
                  : activeTab === 'tasks'
                  ? 'My Volunteer Task Assignments'
                  : activeTab === 'support'
                  ? 'Helpdesk & Grievance Redressal'
                  : activeTab === 'donate'
                  ? 'Support & Donations'
                  : 'Volunteer Dashboard'}
              </h1>
              <div className="text-[0.6875rem] text-neutral-muted">Tamil Nadu Volunteers / Member Workspace</div>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4">
            {/* Quick Renewal Action in Top Bar */}
            <button
              type="button"
              onClick={() => setRenewalModalOpen(true)}
              className="inline-flex min-h-tap items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-yellow hover:bg-amber-400 text-neutral-900 font-extrabold text-xs shadow-xs transition-all font-display focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              <span>{membershipLabels.actionLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => switchTab('profile')}
              aria-label="Open volunteer profile"
              title={canonicalId}
              className="flex min-h-tap items-center gap-2.5 rounded-xl border border-brand-green-tint/80 bg-neutral-bg/60 px-2.5 py-1 text-left hover:bg-brand-green-tint/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green"
            >
              {renderAvatar('h-8 w-8 rounded-full ring-2 ring-brand-green/20', 'text-xs')}
              <span className="hidden sm:block max-w-[140px]">
                <span className="block truncate text-xs font-bold text-neutral-ink">{profile.full_name}</span>
                <span className="block truncate font-mono text-[0.625rem] text-neutral-muted">{memberId}</span>
              </span>
            </button>
          </div>
        </header>

        {/* Main Scrollable Content */}
        <main className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-8 space-y-6">

          {/* Volunteer Registration Success Notice */}
          {volunteerRegNotice && (
            <div className="rounded-2xl border border-emerald-300 bg-emerald-50/90 p-4 shadow-sm flex items-start justify-between gap-3 animate-in fade-in">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <div>
                  <h4 className="font-bold text-xs sm:text-sm text-emerald-950">Registration Successful</h4>
                  <p className="text-xs text-emerald-800 mt-0.5 leading-relaxed">
                    Welcome to Tamil Nadu Volunteers! Your volunteer registration is complete and active in your volunteer portal.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVolunteerRegNotice(false)}
                className="text-xs font-bold text-emerald-700 hover:text-emerald-900 px-2 py-1 rounded-lg hover:bg-emerald-100"
              >
                ✕
              </button>
            </div>
          )}

          {/* Payment Proof Submitted Banner Notice */}
          {paymentNotice && (
            <div className="rounded-2xl border border-emerald-300 bg-emerald-50/90 p-4 shadow-sm flex items-start justify-between gap-3 animate-in fade-in">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <div>
                  <h4 className="font-bold text-xs sm:text-sm text-emerald-950">Payment Proof Submitted Successfully</h4>
                  <p className="text-xs text-emerald-800 mt-0.5 leading-relaxed">
                    {paymentNotice} Our administrative team is reconciling with our HDFC account. Your official receipt will be generated and emailed once verified.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPaymentNotice('')}
                className="text-xs font-bold text-emerald-700 hover:text-emerald-900 px-2 py-1 rounded-lg hover:bg-emerald-100"
              >
                ✕
              </button>
            </div>
          )}

          <BirthdayBanner />

          {/* =============================================================== */}
          {/* VIEW 1: VOLUNTEER PROFILE SECTION (Requirement 4)               */}
          {/* =============================================================== */}
          {activeTab === 'profile' && (
            <div className="space-y-6 animate-in fade-in duration-200">
              {/* Profile Hero Header Card */}
              <div className="rounded-2xl border border-brand-green-tint bg-white p-6 sm:p-8 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                  <div className="flex items-center gap-5">
                    {renderAvatar('h-20 w-20 sm:h-24 sm:w-24 rounded-2xl shadow-md ring-4 ring-brand-green-tint', 'text-3xl')}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-2xl font-black text-neutral-ink">
                          {profile.full_name}
                        </h2>
                        <span className="rounded-full bg-brand-green-tint px-2.5 py-0.5 text-xs font-bold text-brand-green-dark border border-brand-green/30 font-display">
                          {isApproved ? 'Verified Member' : 'Application in Progress'}
                        </span>
                      </div>
                      <p className="text-xs text-neutral-500 mt-1 flex flex-wrap items-center gap-1.5">
                        <span>@{profile.username} &bull; Member ID:</span>
                        <strong className="font-mono text-neutral-900" title={canonicalId}>{memberId}</strong>
                        <button
                          type="button"
                          onClick={handleCopyMemberId}
                          title={`Copy full ID (${canonicalId})`}
                          className="rounded border border-neutral-300 bg-white px-1.5 py-0.5 text-[0.625rem] font-semibold text-neutral-700 hover:bg-neutral-100"
                        >
                          {copiedMemberId ? 'Copied' : 'Copy'}
                        </button>
                        <span>&bull; Enrolled {joinedDate}</span>
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-100 px-2.5 py-1 font-semibold text-neutral-700 border border-neutral-200">
                          <svg className="h-3.5 w-3.5 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                          {profile.district_name || 'Tamil Nadu'}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 border border-emerald-200">
                          <svg className="h-3.5 w-3.5 text-emerald-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
                          {profile.wing_to_join || profile.wing || '—'}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 font-bold text-amber-900 border border-amber-200 font-display">
                          <svg className="h-3.5 w-3.5 text-amber-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
                          {membershipLabels.validityBadgeText}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Profile Action Buttons */}
                  <div className="flex flex-wrap sm:flex-col gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setRenewalModalOpen(true)}
                      className="btn-register py-2.5 px-5 text-xs font-bold shadow-sm font-display flex items-center justify-center gap-1.5"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                      </svg>
                      <span>{membershipLabels.actionLabelWithAmount}</span>
                    </button>
                    <a
                      href={idCardPdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-outline py-2.5 px-5 text-xs font-bold font-display flex items-center justify-center gap-1.5"
                    >
                      <span>Official ID Card (PDF)</span>
                    </a>
                  </div>
                </div>
              </div>

              <PortfolioCard />

              {/* 3-Column Profile Information Grid (Equal Height + More Expansion) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
                {/* 1. Personal & Contact Details */}
                <div className="flex flex-col justify-between h-full rounded-2xl border border-brand-green-tint/80 bg-white p-6 shadow-sm space-y-4">
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 pb-3 border-b border-brand-green-tint">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-green-tint text-brand-green">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                        </svg>
                      </span>
                      <h3 className="font-display text-sm font-bold text-brand-green-dark">Personal Information</h3>
                    </div>

                    <div className="space-y-3 text-xs">
                      <div>
                        <span className="text-neutral-500 block">Registered Mobile</span>
                        <span className="font-mono font-bold text-neutral-900 text-sm">{profile.phone || '—'}</span>
                      </div>
                      <div>
                        <span className="text-neutral-500 block">Email Address</span>
                        <span className="font-semibold text-neutral-900 break-all">{profile.email || '—'}</span>
                      </div>
                      <div>
                        <span className="text-neutral-500 block">Date of Birth &amp; Gender</span>
                        <span className="font-semibold text-neutral-900">{[profile.dob, profile.gender].filter(Boolean).join(' • ') || '—'}</span>
                      </div>
                      <div>
                        <span className="text-neutral-500 block">Blood Group</span>
                        {profile.blood_group ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 mt-0.5 rounded-full bg-rose-50 text-rose-700 font-bold border border-rose-200">
                            {profile.blood_group}
                          </span>
                        ) : (
                          <span className="font-semibold text-neutral-900">—</span>
                        )}
                      </div>
                      <div>
                        <span className="text-neutral-500 block">Aadhaar (Masked)</span>
                        <span className="font-mono font-semibold text-neutral-700">{profile.aadhaar || profile.aadhaar_last4 ? `•••• •••• ${profile.aadhaar_last4 || String(profile.aadhaar).slice(-4)}` : '—'}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. District & Location Details */}
                <div className="flex flex-col justify-between h-full rounded-2xl border border-brand-green-tint/80 bg-white p-6 shadow-sm space-y-4">
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 pb-3 border-b border-brand-green-tint">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-green-tint text-brand-green">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                          <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                        </svg>
                      </span>
                      <h3 className="font-display text-sm font-bold text-brand-green-dark">Location &amp; Jurisdiction</h3>
                    </div>

                    <div className="space-y-3 text-xs">
                      <div>
                        <span className="text-neutral-500 block">Volunteering District</span>
                        <span className="font-bold text-neutral-900 text-sm">{profile.volunteering_district || profile.district_name || '—'}</span>
                      </div>
                      {profile.native_same_as_volunteering === false && (profile.native_district || profile.native_state) && (
                        <div>
                          <span className="text-neutral-500 block">Native District</span>
                          <span className="font-semibold text-neutral-900">
                            {[profile.native_district, profile.native_state && profile.native_state !== 'Tamil Nadu' ? profile.native_state : null].filter(Boolean).join(', ') || '—'}
                          </span>
                        </div>
                      )}
                      <div>
                        <span className="text-neutral-500 block">Assembly Constituency</span>
                        <span className="font-semibold text-neutral-900">{profile.assembly_constituency || '—'}</span>
                      </div>
                      <div>
                        <span className="text-neutral-500 block">Area / Village / Locality</span>
                        <span className="font-semibold text-neutral-900">{profile.panchayat || '—'}</span>
                      </div>
                      <div>
                        <span className="text-neutral-500 block">Town / City</span>
                        <span className="font-semibold text-neutral-900">{profile.city || '—'}</span>
                      </div>
                      <div>
                        <span className="text-neutral-500 block">PIN Code</span>
                        <span className="font-mono font-semibold text-neutral-900">{profile.pincode || '—'}</span>
                      </div>
                      <div>
                        <span className="text-neutral-500 block">Street Address</span>
                        <span className="text-neutral-700 leading-relaxed line-clamp-2">{profile.address || '—'}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. Volunteering Wings & Track Record */}
                <div className="flex flex-col justify-between h-full rounded-2xl border border-brand-green-tint/80 bg-white p-6 shadow-sm space-y-4">
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 pb-3 border-b border-brand-green-tint">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-green-tint text-brand-green">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                        </svg>
                      </span>
                      <h3 className="font-display text-sm font-bold text-brand-green-dark">Volunteering Details</h3>
                    </div>

                    <div className="space-y-3 text-xs">
                      <div>
                        <span className="text-neutral-500 block">Affiliation Type</span>
                        <span className="font-bold text-neutral-900">{profile.affiliation || 'Individual'} {profile.organization_name ? `(${profile.organization_name})` : ''}</span>
                      </div>
                      <div>
                        <span className="text-neutral-500 block">Assigned Wing</span>
                        <span className="font-bold text-brand-green-dark">{profile.wing_to_join || profile.wing || '—'}</span>
                      </div>
                      <div>
                        <span className="text-neutral-500 block">Department</span>
                        <span className="font-semibold text-neutral-900">{profile.department || '—'}</span>
                      </div>
                      <div>
                        <span className="text-neutral-500 block">Mode of Work &amp; Role</span>
                        <span className="font-semibold text-neutral-900">{[profile.mode_of_work, profile.preferred_designation].filter(Boolean).join(' • ') || '—'}</span>
                      </div>
                      <div>
                        <span className="text-neutral-500 block">Past Volunteering Experience</span>
                        <FieldWorkList record={profile} className="mt-1" noteClassName="line-clamp-3" />
                      </div>
                      {profile.motivation && (
                        <div>
                          <span className="text-neutral-500 block">Why You Want to Volunteer</span>
                          <span className="text-neutral-700 leading-relaxed line-clamp-2">{profile.motivation}</span>
                        </div>
                      )}
                      {Array.isArray(profile.skills) && profile.skills.length > 0 && (
                        <div>
                          <span className="text-neutral-500 block">Skills</span>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {profile.skills.slice(0, 4).map(sk => {
                              const lvl = profile.skill_levels && profile.skill_levels[sk];
                              return (
                                <span key={sk} className="rounded-full bg-brand-green-tint px-2 py-0.5 text-[0.6875rem] font-semibold text-brand-green-dark">
                                  {sk}{lvl ? ` · ${lvl}` : ''}
                                </span>
                              );
                            })}
                            {profile.skills.length > 4 && (
                              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[0.6875rem] font-semibold text-neutral-600">
                                +{profile.skills.length - 4} more
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {hasProfileMoreDetails && (
                    <div className="border-t border-neutral-100 pt-3 mt-auto">
                      <button
                        type="button"
                        onClick={() => setProfileMoreOpen(true)}
                        className="text-xs font-bold text-brand-green-dark hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green rounded"
                      >
                        More · View full details &rarr;
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {profileMoreOpen && (
                <div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
                  onClick={() => setProfileMoreOpen(false)}
                >
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Full volunteer profile details"
                    onClick={e => e.stopPropagation()}
                    onKeyDown={e => { if (e.key === 'Escape') setProfileMoreOpen(false); }}
                    className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl space-y-5"
                  >
                    <div className="flex items-center justify-between border-b border-neutral-200 pb-3">
                      <h3 className="font-display text-lg font-bold text-brand-green-dark">Full Volunteer Details</h3>
                      <button
                        type="button"
                        onClick={() => setProfileMoreOpen(false)}
                        aria-label="Close full details"
                        className="rounded-lg px-2.5 py-1 text-sm font-bold text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                      >
                        ✕
                      </button>
                    </div>

                    <div className="space-y-4 text-xs">
                      {profile.native_same_as_volunteering === false && (profile.native_district || profile.native_state) && (
                        <div>
                          <span className="font-bold uppercase tracking-wide text-neutral-500 block mb-1">Native District (Different from Volunteering District)</span>
                          <p className="text-sm text-neutral-900">
                            {[profile.native_district, profile.native_state].filter(Boolean).join(', ')}
                          </p>
                        </div>
                      )}

                      <div>
                        <span className="font-bold uppercase tracking-wide text-neutral-500 block mb-1">
                          {hasFresherExperienceMismatch(profile) ? 'Experience Details' : 'Past Volunteering & Previous Experience'}
                        </span>
                        <FieldWorkList record={profile} />
                      </div>

                      {profile.motivation && (
                        <div>
                          <span className="font-bold uppercase tracking-wide text-neutral-500 block mb-1">Why You Want to Volunteer</span>
                          <p className="text-sm leading-relaxed text-neutral-800 whitespace-pre-line">{profile.motivation}</p>
                        </div>
                      )}

                      {Array.isArray(profile.skills) && profile.skills.length > 0 && (
                        <div>
                          <span className="font-bold uppercase tracking-wide text-neutral-500 block mb-1.5">Skills &amp; Self-Assessment</span>
                          <div className="flex flex-wrap gap-1.5">
                            {profile.skills.map(sk => {
                              const lvl = profile.skill_levels && profile.skill_levels[sk];
                              return (
                                <span key={sk} className="rounded-full bg-brand-green-tint px-2.5 py-1 text-xs font-semibold text-brand-green-dark border border-brand-green/20">
                                  {sk}{lvl ? ` · ${lvl}` : ''}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {profile.willing_to_lead === true && (
                        <div className="rounded-xl border border-brand-green/20 bg-brand-green-tint/20 p-4 space-y-2">
                          <span className="font-bold uppercase tracking-wide text-brand-green-dark block">Leadership Readiness</span>
                          <p className="text-sm text-neutral-800"><strong>Prior Experience:</strong> {profile.leadership_experience || '—'}</p>
                          <p className="text-sm text-neutral-800"><strong>Team Size:</strong> {profile.leadership_team_size || '—'}</p>
                          <p className="text-sm text-neutral-800"><strong>Areas:</strong> {Array.isArray(profile.leadership_areas) && profile.leadership_areas.length ? profile.leadership_areas.join(', ') : '—'}</p>
                          {profile.leadership_initiative && (
                            <p className="text-sm text-neutral-800 whitespace-pre-line"><strong>Initiative Example:</strong> {profile.leadership_initiative}</p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Requirement 4: Official Payment History & Transactions Ledger */}
              <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-6 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-brand-green-tint pb-4">
                  <div>
                    <h3 className="font-display text-base font-bold text-brand-green-dark">
                      Membership Payment History & Receipts
                    </h3>
                    <p className="text-xs text-neutral-muted">
                      Complete verified payment audit log for annual dues, renewals, and receipt PDFs.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRenewalModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-yellow hover:bg-amber-400 text-neutral-900 font-extrabold text-xs shadow-xs transition-all font-display self-start sm:self-auto"
                  >
                    <span>{membershipLabels.actionLabelWithAmount}</span>
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500 border-b border-neutral-200">
                        <th className="pb-3">RECEIPT NO.</th>
                        <th className="pb-3">PURPOSE</th>
                        <th className="pb-3">AMOUNT</th>
                        <th className="pb-3">DATE</th>
                        <th className="pb-3">VALID UNTIL</th>
                        <th className="pb-3">MODE</th>
                        <th className="pb-3">STATUS</th>
                        <th className="pb-3 text-right">OFFICIAL RECEIPT</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {paymentHistory.length === 0 && (
                        <tr><td colSpan={8} className="py-4 text-center text-xs text-neutral-500">No payment recorded yet.</td></tr>
                      )}
                      {paymentHistory.map(item => (
                        <tr key={item.id} className="hover:bg-neutral-50/60 transition-colors">
                          <td className="py-3.5 font-mono font-bold text-neutral-900">{item.receipt_no}</td>
                          <td className="py-3.5 font-semibold text-neutral-800">{item.purpose}</td>
                          <td className="py-3.5 font-mono font-bold text-brand-green">₹{item.amount}</td>
                          <td className="py-3.5 text-neutral-600">{item.date}</td>
                          <td className="py-3.5 font-medium text-emerald-800">{item.valid_until}</td>
                          <td className="py-3.5 text-neutral-600">{item.payment_mode}</td>
                          <td className="py-3.5">
                            <span className="inline-block rounded-full bg-brand-green-tint px-2.5 py-0.5 text-[0.625rem] font-bold text-brand-green-dark border border-brand-green/20">
                              {item.status}
                            </span>
                          </td>
                          <td className="py-3.5 text-right">
                            {item.receipt_no ? (
                              <a
                              href={`/api/receipts/${item.receipt_no}.pdf?download=1`}
                              download={`${item.receipt_no}.pdf`}
                              className="font-display text-xs font-bold text-brand-green hover:underline inline-flex items-center gap-1"
                            >
                              <span>Download PDF</span>
                              <span>&darr;</span>
                            </a>
                            ) : <span className="text-xs text-neutral-500">Receipt pending</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="rounded-xl bg-brand-green-tint/40 border border-brand-green/20 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="text-brand-green-dark">
                    <strong>Total Contributions Recorded:</strong> ₹{totalAmountPaid} &bull; Next renewal due on or before <strong>{currentValidity}</strong>.
                  </div>
                  <div className="text-neutral-500 text-[0.6875rem]">
                    {ENABLE_80G_TAX_BENEFIT ? 'All payments eligible for 80G tax exemption • Official receipts verifiable statewide' : 'Official Payment Acknowledgment Receipts verifiable statewide'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* VIEW 2: MEMBERSHIP STATUS & PAYMENT RENEWAL (Requirement 5)      */}
          {/* =============================================================== */}
          {activeTab === 'membership' && (
            <div className="space-y-6 animate-in fade-in duration-200">
              {/* Membership Renewal Hero Card */}
              <div className="rounded-2xl border-2 border-brand-yellow/50 bg-gradient-to-r from-brand-yellow-tint/40 via-white to-brand-green-tint/30 p-6 sm:p-8 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                  <div>
                    <span className="inline-block rounded-full bg-brand-yellow-tint px-3 py-1 text-xs font-bold uppercase tracking-wider text-amber-900 font-display mb-2 border border-amber-300">
                      Annual Membership Validity
                    </span>
                    <h2 className="font-display text-2xl font-black text-neutral-ink">
                      {isPaid ? 'Membership Fee Paid' : paymentPending ? 'Payment Awaiting Admin Approval' : 'Membership Fee Not Paid Yet'}
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm text-neutral-600 max-w-xl">
                      Your annual contribution of ₹365 (₹1/day) directly sustains volunteer mobilization, crisis relief supplies, and verified identity cards across Tamil Nadu.
                    </p>
                    <div className="mt-4 flex flex-wrap items-center gap-4 text-xs">
                      <div className="flex items-center gap-1.5 font-bold text-emerald-800 bg-brand-green-tint px-3 py-1.5 rounded-xl border border-brand-green/20 font-display">
                        <span>Fee Status:</span>
                        <span className="uppercase">{isPaid ? 'Paid' : paymentPending ? 'Awaiting approval' : 'Not paid'}</span>
                      </div>
                      <div className="flex items-center gap-1.5 font-bold text-amber-900 bg-brand-yellow-tint px-3 py-1.5 rounded-xl border border-amber-300 font-display">
                        <span>Valid Until:</span>
                        <span>{currentValidity}</span>
                      </div>
                      <div className="font-mono text-neutral-600" title={canonicalId}>
                        Volunteer ID: <strong>{memberId}</strong>
                      </div>
                    </div>
                  </div>

                  {/* Pay / Renew Button */}
                  <div className="shrink-0 flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => setRenewalModalOpen(true)}
                      className="btn-register py-3 px-6 text-sm font-bold shadow-md font-display flex items-center justify-center gap-2"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                      </svg>
                      <span>{membershipLabels.actionLabelWithAmount}</span>
                    </button>
                    <span className="text-[0.6875rem] text-center text-neutral-500">
                      Extends membership by 1 full year
                    </span>
                  </div>
                </div>
              </div>

              {/* Renewal Benefits & Guidelines Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-6 shadow-sm space-y-3">
                  <h3 className="font-display text-base font-bold text-brand-green-dark">
                    What is Included in Your Annual Membership
                  </h3>
                  <ul className="space-y-2.5 text-xs text-neutral-700">
                    <li className="flex items-start gap-2">
                      <span className="text-brand-green font-bold">✓</span>
                      <span><strong>Statewide Accredited Volunteer Status:</strong> Recognized identity card valid across 38 districts and government civil bodies.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-brand-green font-bold">✓</span>
                      <span><strong>Disaster Relief Operations:</strong> Priority dispatch and ground support resources during emergency relief drives.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-brand-green font-bold">✓</span>
                      <span><strong>District Command Access:</strong> Entry to private district WhatsApp coordinators group and appointment order.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-brand-green font-bold">✓</span>
                      <span>
                        {ENABLE_80G_TAX_BENEFIT
                          ? <><strong>80G Tax Exemption:</strong> Annual contributions are eligible for income tax benefits under Sec 80G.</>
                          : <><strong>Payment Acknowledgment Receipt:</strong> Annual Supporting Membership Contributions include an official digital Payment Acknowledgment Receipt.</>}
                      </span>
                    </li>
                  </ul>
                </div>

                <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-6 shadow-sm space-y-3">
                  <h3 className="font-display text-base font-bold text-brand-green-dark">
                    How Membership Renewal Works
                  </h3>
                  <div className="space-y-3 text-xs text-neutral-600 leading-relaxed">
                    <p>
                      Tamil Nadu Volunteers follows a transparent annual renewal cycle of ₹365 per year. When you renew, your validity date is automatically extended by 365 days from your existing expiration date.
                    </p>
                    <p>
                      You may renew at any time before or after expiry. Your volunteer profile, member ID, appointment letter, and attendance history remain permanently linked to your profile.
                    </p>
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => setRenewalModalOpen(true)}
                        className="text-brand-green font-bold text-xs hover:underline font-display"
                      >
                        Click here to launch the Renewal Verification Dialog &rarr;
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Payment History in Membership View */}
              <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-6 shadow-sm">
                <h3 className="font-display text-base font-bold text-brand-green-dark mb-4 pb-2 border-b border-brand-green-tint">
                  Transaction & Receipt Archive
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500 border-b border-neutral-200">
                        <th className="pb-3">RECEIPT NUMBER</th>
                        <th className="pb-3">PERIOD</th>
                        <th className="pb-3">AMOUNT</th>
                        <th className="pb-3">DATE</th>
                        <th className="pb-3">STATUS</th>
                        <th className="pb-3 text-right">ACTION</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {paymentHistory.length === 0 && (
                        <tr><td colSpan={8} className="py-4 text-center text-xs text-neutral-500">No payment recorded yet.</td></tr>
                      )}
                      {paymentHistory.map(item => (
                        <tr key={item.id}>
                          <td className="py-3 font-mono font-bold text-neutral-900">{item.receipt_no}</td>
                          <td className="py-3 text-neutral-700">{item.purpose}</td>
                          <td className="py-3 font-mono font-bold text-brand-green">₹{item.amount}</td>
                          <td className="py-3 text-neutral-500">{item.date}</td>
                          <td className="py-3">
                            <span className="rounded-full bg-brand-green-tint px-2 py-0.5 text-[0.625rem] font-bold text-brand-green-dark">
                              PAID
                            </span>
                          </td>
                          <td className="py-3 text-right">
                            {item.receipt_no ? (
                              <a
                              href={`/api/receipts/${item.receipt_no}.pdf`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-brand-green font-bold hover:underline"
                            >
                              Download Receipt &rarr;
                            </a>
                            ) : <span className="text-xs text-neutral-500">Receipt pending</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* VIEW 3: OFFICIAL ID CARD TAB                                     */}
          {/* =============================================================== */}
          {activeTab === 'idcard' && !isApproved && <NotIssuedYet title="Volunteer ID Card" />}
          {activeTab === 'idcard' && isApproved && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-6 sm:p-8 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-brand-green-tint">
                  <div>
                    <h2 className="font-display text-xl font-bold text-brand-green-dark">
                      Official Volunteer Identity Card
                    </h2>
                    <p className="text-xs text-neutral-muted mt-0.5">
                      Government recognized credential card for field deployments and civic drives.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {/* Front / Back Side Switcher */}
                    <div className="inline-flex rounded-xl bg-neutral-100 p-1 border border-neutral-200 text-xs font-bold font-display">
                      <button
                        type="button"
                        onClick={() => setIdCardSide('front')}
                        className={`min-h-tap px-3 py-1.5 rounded-lg transition-all ${
                          idCardSide === 'front' ? 'bg-brand-green text-white shadow-xs' : 'text-neutral-600 hover:text-neutral-900'
                        }`}
                      >
                        Front Side
                      </button>
                      <button
                        type="button"
                        onClick={() => setIdCardSide('back')}
                        className={`min-h-tap px-3 py-1.5 rounded-lg transition-all ${
                          idCardSide === 'back' ? 'bg-brand-green text-white shadow-xs' : 'text-neutral-600 hover:text-neutral-900'
                        }`}
                      >
                        Back Side
                      </button>
                    </div>

                    <a
                      href={idCardPdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-register py-2 px-5 text-xs font-bold shadow-sm font-display inline-flex items-center gap-2"
                    >
                      <span>Download ID Card (PDF)</span>
                      <span>&darr;</span>
                    </a>
                  </div>
                </div>

                {/* Vertical ID Card Graphical Preview */}
                <div className="mt-8 flex flex-col items-center">
                  <div className="relative w-full max-w-[340px] aspect-[2/3] rounded-2xl overflow-hidden shadow-2xl border border-neutral-200 select-none bg-neutral-100">
                    {idCardSide === 'front' ? (
                      /* FRONT SIDE */
                      <div className="relative w-full h-full">
                        <img
                          src="/id-card/front-template.png"
                          alt="ID Card Front Template"
                          className="absolute inset-0 w-full h-full object-cover"
                        />

                        {/* 1. Dynamic Vertical Year (Top Right) */}
                        <div className="absolute top-[8.8%] right-[6.8%] flex flex-col items-center justify-center bg-[#fcfcfd] py-1 px-0.5 z-10">
                          <span className="text-[0.625rem] font-extrabold text-neutral-800 tracking-[0.22em] [writing-mode:vertical-lr]">
                            {dynamicYearString}
                          </span>
                        </div>

                        {/* 2. Volunteer Portrait Photo */}
                        <div className="absolute top-[32.2%] left-[16.25%] w-[33.0%] h-[22.9%] rounded-[14px] overflow-hidden flex items-center justify-center bg-sky-50 z-10 shadow-inner">
                          {profile.photo_path || profile.photo_url ? (
                            <img
                              src={profile.photo_path || profile.photo_url}
                              alt={profile.full_name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center text-sky-700 w-full h-full bg-gradient-to-b from-sky-100 to-sky-200">
                              <span className="font-display text-2xl font-black">{initial}</span>
                              <span className="text-[0.5625rem] font-bold uppercase tracking-wider mt-0.5">Photo</span>
                            </div>
                          )}
                        </div>

                        {/* 3. Name & Role */}
                        <div className="absolute top-[57.6%] left-[14.4%] right-[10%] z-10">
                          <h3 className="font-sans font-black text-[0.8438rem] leading-tight text-[#00321f] uppercase tracking-wide truncate">
                            {profile.full_name}
                          </h3>
                          <p className="font-sans font-bold text-[0.5938rem] leading-tight text-[#873a10] uppercase tracking-wider mt-0.5 truncate">
                            {profile.role || profile.preferred_designation || 'Volunteer'}
                          </p>
                        </div>

                        {/* 4. Dynamic Fields (ID, Mobile, Email, District) - Individually calibrated to align with colons */}
                        <div className="absolute top-[66.3%] -translate-y-1/2 left-[42.5%] right-[8%] font-sans font-black text-[0.5938rem] leading-none text-black truncate z-10">
                          {memberId}
                        </div>
                        <div className="absolute top-[70.1%] -translate-y-1/2 left-[42.5%] right-[8%] font-sans font-black text-[0.5938rem] leading-none text-black truncate z-10">
                          {profile.phone}
                        </div>
                        <div className="absolute top-[73.8%] -translate-y-1/2 left-[42.5%] right-[8%] font-sans font-black text-[0.5625rem] leading-none text-black truncate z-10">
                          {profile.email}
                        </div>
                        <div className="absolute top-[77.6%] -translate-y-1/2 left-[42.5%] right-[8%] font-sans font-black text-[0.5938rem] leading-none text-black truncate z-10">
                          {profile.district_name || 'Tamil Nadu'}
                        </div>
                      </div>
                    ) : (
                      /* BACK SIDE */
                      <div className="relative w-full h-full">
                        <img
                          src="/id-card/back-template.png"
                          alt="ID Card Back Template"
                          className="absolute inset-0 w-full h-full object-cover"
                        />

                        {/* Dynamic Joining Date and Validity */}
                        <div className="absolute top-[56.6%] left-[58.0%] font-sans font-black text-[0.5938rem] leading-none text-black z-10">
                          {joiningDateFormatted}
                        </div>
                        <div className="absolute top-[59.7%] left-[58.0%] font-sans font-black text-[0.5938rem] leading-none text-black z-10">
                          {validityDateFormatted}
                        </div>
                      </div>
                    )}
                  </div>

                  <p className="mt-4 text-xs text-neutral-500 font-medium">
                    Click <strong>{idCardSide === 'front' ? 'Back Side' : 'Front Side'}</strong> above to inspect both sides of your official credential.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* VIEW 4: APPOINTMENT LETTER TAB                                   */}
          {/* =============================================================== */}
          {activeTab === 'appointment' && !isApproved && <NotIssuedYet title="Appointment Letter" />}
          {activeTab === 'appointment' && isApproved && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-6 sm:p-8 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-brand-green-tint">
                  <div>
                    <h2 className="font-display text-xl font-bold text-brand-green-dark">
                      Official Appointment Order
                    </h2>
                    <p className="text-xs text-neutral-muted mt-0.5">
                      Formal appointment letter issued by the Tamil Nadu Volunteers State Directorate.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={apptPdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-2.5 rounded-xl border border-neutral-300 text-neutral-700 hover:bg-neutral-50 text-xs font-bold font-display inline-flex items-center gap-1.5 transition-all shadow-xs"
                    >
                      <span>Open in New Tab</span>
                      <span>&nearr;</span>
                    </a>
                    <a
                      href={`${apptPdfUrl}${apptPdfUrl.includes('?') ? '&' : '?'}download=1`}
                      download={`TNV-Appointment-Letter-${profile.username || 'Volunteer'}.pdf`}
                      className="btn-register py-2.5 px-6 text-xs font-bold shadow-sm font-display inline-flex items-center gap-2"
                    >
                      <span>Download Official Order (PDF)</span>
                      <span>&darr;</span>
                    </a>
                  </div>
                </div>

                {/* 100% Selectable Native Vector PDF Viewer */}
                <div className="mt-8 flex flex-col items-center w-full">
                  <div className="w-full max-w-3xl rounded-2xl overflow-hidden shadow-2xl border border-neutral-200 bg-white">
                    <iframe
                      src={`${apptPdfUrl}#toolbar=0&navpanes=0&view=FitH`}
                      title="Official TNV Appointment Letter"
                      className="w-full h-[460px] sm:h-[780px] lg:h-[950px] border-0 bg-white"
                    />
                  </div>

                  <p className="mt-4 text-xs text-neutral-500 font-medium text-center">
                    This official letter is issued by Tamil Nadu Volunteers State Directorate. Every word is vector-rendered and fully selectable with the blue text cursor.
                  </p>
                </div>
              </div>
            </div>
          )}
          {/* =============================================================== */}
          {/* VIEW 5: WHATSAPP COMMUNITY TAB                                   */}
          {/* =============================================================== */}
          {activeTab === 'whatsapp' && !isApproved && <NotIssuedYet title="District WhatsApp Network" />}
          {activeTab === 'whatsapp' && isApproved && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-6 sm:p-8 shadow-sm">
                <h2 className="font-display text-xl font-bold text-brand-green-dark mb-2">
                  District WhatsApp Command Network
                </h2>
                <p className="text-xs text-neutral-muted mb-6">
                  Join verified district communication groups for real-time task alerts, event volunteering, and coordinator updates.
                </p>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-2xl border border-brand-green/30 bg-brand-green-tint/40 p-5 space-y-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-green text-white font-bold text-lg">
                        WA
                      </div>
                      <div>
                        <h3 className="font-display text-sm font-bold text-brand-green-dark">
                          {profile.district_name || 'District'} Volunteer Network
                        </h3>
                        <p className="text-[0.6875rem] text-neutral-500">Official District Group</p>
                      </div>
                    </div>
                    <p className="text-xs text-neutral-600">
                      Connect with local coordinators in {profile.district_name || 'your district'} for field drives and meeting schedules.
                    </p>
                    <a
                      href="https://wa.me/919087293339"
                      target="_blank"
                      rel="noreferrer"
                      className="btn-register inline-flex w-full items-center justify-center py-2.5 text-xs font-bold"
                    >
                      Connect with District Coordinator &rarr;
                    </a>
                  </div>

                  <div className="rounded-2xl border border-brand-yellow/40 bg-brand-yellow-tint/40 p-5 space-y-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-yellow text-neutral-900 font-bold text-lg">
                        WG
                      </div>
                      <div>
                        <h3 className="font-display text-sm font-bold text-neutral-900">
                          {profile.wing_to_join || profile.wing || 'Youth'} Wing Statewide Group
                        </h3>
                        <p className="text-[0.6875rem] text-neutral-500">State Coordination</p>
                      </div>
                    </div>
                    <p className="text-xs text-neutral-600">
                      Collaborate on specialized state projects including the 1 Crore Palm Plantation and tuition centres.
                    </p>
                    <a
                      href="https://wa.me/919087293339"
                      target="_blank"
                      rel="noreferrer"
                      className="btn inline-flex w-full items-center justify-center rounded-xl bg-brand-green-dark text-white py-2.5 text-xs font-bold hover:bg-brand-green"
                    >
                      Join Wing Coordination &rarr;
                    </a>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* VIEW: EVENTS & DRIVES TAB */}
          {activeTab === 'events' && !isApproved && <NotIssuedYet title="Events & Volunteer Drives" />}
          {activeTab === 'events' && isApproved && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-6 sm:p-8 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 pb-4 border-b border-neutral-100">
                  <div>
                    <h2 className="font-display text-xl font-bold text-brand-green-dark">
                      Field Drives & Civic Events
                    </h2>
                    <p className="text-xs text-neutral-muted mt-0.5">
                      Participate in environmental, relief, and youth empowerment initiatives across Tamil Nadu.
                    </p>
                  </div>
                  <Link
                    to="/events"
                    className="btn-primary text-xs font-semibold px-4 py-2 shrink-0 self-start sm:self-auto"
                  >
                    View Public Calendar &rarr;
                  </Link>
                </div>
                <VolunteerEventsFeed userDistrict={profile?.district_name} userProfile={profile} />
              </div>
            </div>
          )}

          {/* VIEW: MY TASKS TAB */}
          {activeTab === 'tasks' && !isApproved && <NotIssuedYet title="Volunteer Task Assignments" />}
          {activeTab === 'tasks' && isApproved && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-6 sm:p-8 shadow-sm">
                <div className="mb-6 pb-4 border-b border-neutral-100">
                  <h2 className="font-display text-xl font-bold text-brand-green-dark">
                    My Assigned Tasks
                  </h2>
                  <p className="text-xs text-neutral-muted mt-0.5">
                    Field assignments and operational tasks delegated by the Master Administrator. Update your status as you complete each task.
                  </p>
                </div>
                <VolunteerTasksFeed userProfile={profile} />
              </div>
            </div>
          )}

          {/* VIEW: HELP & SUPPORT DESK                                       */}
          {/* =============================================================== */}
          {activeTab === 'support' && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <SupportInquiryBox
                variant="inline"
                idPrefix="vol-tab-sup"
                user={profile}
                referenceOptions={[
                  ...(profile.tnv_id ? [{ value: profile.tnv_id, label: `Volunteer ID (${profile.tnv_id})` }] : []),
                  ...paymentHistory.filter(p => p.receipt_no).map(p => ({ value: p.receipt_no, label: `Receipt (${p.receipt_no})` }))
                ]}
                onTicketsLoaded={setSupportTickets}
              />
              {/* Header Card */}
              <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-6 sm:p-8 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-100 pb-5">
                  <div>
                    <span className="font-display text-xs font-bold uppercase tracking-wider text-brand-green">
                      Grievance Redressal & Support
                    </span>
                    <h2 className="mt-0.5 font-display text-xl font-bold text-brand-green-dark sm:text-2xl">
                      Member Helpdesk
                    </h2>
                    <p className="mt-1 text-xs text-neutral-500 sm:text-sm">
                      Report portal bugs, payment receipt issues, ID card errors, or field work coordination challenges.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewComplaintModal(true);
                      setComplaintError('');
                      setComplaintSuccess('');
                    }}
                    className="inline-flex min-h-tap items-center gap-2 rounded-full bg-brand-green-dark px-6 py-2.5 text-sm font-bold text-white shadow-sm transition-all hover:bg-brand-green"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                    </svg>
                    <span>Raise New Complaint</span>
                  </button>
                </div>

                {/* Quick Summary Counts */}
                <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-neutral-200/80 bg-neutral-50 p-3.5 text-center">
                    <div className="text-2xl font-black text-neutral-800">{supportTickets.length}</div>
                    <div className="text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-500">Total Tickets</div>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 text-center">
                    <div className="text-2xl font-black text-amber-800">
                      {supportTickets.filter(t => t.status === 'new').length}
                    </div>
                    <div className="text-[0.6875rem] font-bold uppercase tracking-wider text-amber-700">Pending Review</div>
                  </div>
                  <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3.5 text-center">
                    <div className="text-2xl font-black text-sky-800">
                      {supportTickets.filter(t => t.status === 'in_progress').length}
                    </div>
                    <div className="text-[0.6875rem] font-bold uppercase tracking-wider text-sky-700">In Progress</div>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 text-center">
                    <div className="text-2xl font-black text-emerald-800">
                      {supportTickets.filter(t => t.status === 'resolved').length}
                    </div>
                    <div className="text-[0.6875rem] font-bold uppercase tracking-wider text-emerald-700">Resolved</div>
                  </div>
                </div>
              </div>

              {/* Complaint Success Alert */}
              {complaintSuccess && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 p-4 text-xs font-bold text-emerald-950 flex items-center justify-between gap-3 shadow-xs animate-in fade-in">
                  <div className="flex flex-wrap items-center gap-2">
                    <svg className="h-4 w-4 text-emerald-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                    <span>{complaintSuccess}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setComplaintSuccess('')}
                    className="text-emerald-700 hover:text-emerald-900"
                  >
                    ✕
                  </button>
                </div>
              )}

              {/* Resolved Notification Banner if Any */}
              {supportTickets.some(t => t.status === 'resolved') && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 text-emerald-950">
                  <div className="flex items-center gap-2.5">
                    <svg className="h-5 w-5 text-emerald-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <p className="text-xs sm:text-sm font-medium">
                      The admin team has responded to one or more of your complaints. You can view the full official resolutions below.
                    </p>
                  </div>
                </div>
              )}

              {/* Complaints List */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                  <h3 className="font-display text-sm font-bold uppercase tracking-wider text-neutral-700">
                    My Complaint History ({supportTickets.length})
                  </h3>

                  {/* Filter Buttons */}
                  <div className="flex items-center gap-1 rounded-xl bg-neutral-100 p-1">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'new', label: 'Pending' },
                      { id: 'in_progress', label: 'In Progress' },
                      { id: 'resolved', label: 'Resolved' }
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setSupportFilter(f.id)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                          supportFilter === f.id
                            ? 'bg-white text-brand-green-dark shadow-xs'
                            : 'text-neutral-600 hover:text-neutral-900'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={loadSupportTickets}
                    disabled={loadingSupport}
                    className="text-xs font-semibold text-brand-green hover:underline disabled:opacity-50"
                  >
                    Refresh Status
                  </button>
                </div>

                {loadingSupport ? (
                  <div className="flex justify-center py-12">
                    <Spinner className="h-6 w-6 text-brand-green" />
                  </div>
                ) : supportTickets.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-12 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-brand-green">
                      <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                      </svg>
                    </div>
                    <h4 className="mt-3 font-display text-base font-bold text-neutral-800">
                      No Complaints or Issues Raised
                    </h4>
                    <p className="mt-1 text-xs text-neutral-500 max-w-sm mx-auto">
                      Have a query about your membership, ID card, or volunteer activities? Raise a ticket above and our administration will address it.
                    </p>
                  </div>
                ) : supportTickets.filter(t => supportFilter === 'all' || t.status === supportFilter).length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-neutral-200 bg-white p-8 text-center text-xs text-neutral-500">
                    No complaints matching the "{supportFilter.replace('_', ' ')}" filter.
                  </div>
                ) : (
                  supportTickets
                    .filter(t => supportFilter === 'all' || t.status === supportFilter)
                    .map((t) => {
                    const isResolved = t.status === 'resolved';
                    const isInProgress = t.status === 'in_progress';

                    return (
                      <div
                        key={t.id || t.ticket_number}
                        className="rounded-2xl border border-neutral-200/80 bg-white p-6 shadow-sm transition-all hover:border-brand-green-tint"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 pb-3.5">
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-xs font-bold text-brand-green-dark">
                              {t.ticket_number}
                            </span>
                            <span className="text-xs text-neutral-400">·</span>
                            <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[0.6875rem] font-bold uppercase tracking-wider ${
                              t.category === 'technical'
                                ? 'bg-indigo-50 text-indigo-700'
                                : 'bg-purple-50 text-purple-700'
                            }`}>
                              {t.category === 'technical' ? 'Technical Issue' : 'Work / Field Grievance'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs text-neutral-400">
                              {t.created_at ? new Date(t.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}
                            </span>
                            <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                              isResolved
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : isInProgress
                                ? 'bg-sky-50 text-sky-800 border-sky-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}>
                              {isResolved ? 'Resolved' : isInProgress ? 'In Progress' : 'Pending Review'}
                            </span>
                          </div>
                        </div>

                        <div className="mt-4">
                          <h4 className="font-display text-base font-bold text-neutral-900">
                            {t.subject}
                          </h4>
                          <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-neutral-700">
                            {t.message}
                          </p>
                        </div>

                        {/* Admin Official Resolution Card */}
                        {t.admin_reply ? (
                          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                            <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider text-emerald-900">
                              <div className="flex flex-wrap items-center gap-2">
                                <svg className="h-4 w-4 text-emerald-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                                </svg>
                                <span>Official Response from TNV Administration</span>
                              </div>
                              {t.replied_at && (
                                <span className="font-normal text-emerald-700">
                                  {new Date(t.replied_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                                </span>
                              )}
                            </div>
                            <p className="mt-2 whitespace-pre-wrap text-sm font-medium leading-relaxed text-emerald-950">
                              {t.admin_reply}
                            </p>
                            {t.replied_by && (
                              <div className="mt-2 text-[0.6875rem] text-emerald-700">
                                Replied by: <strong>{t.replied_by}</strong>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="mt-4 rounded-xl border border-neutral-100 bg-neutral-50/70 p-3 text-xs text-neutral-500">
                            Ticket is under queue review. Your resolution will appear here directly once addressed by admin.
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Modal for Raising New Complaint */}
              {showNewComplaintModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
                  <div className="relative w-full max-w-lg rounded-2xl bg-white p-6 sm:p-8 shadow-xl ring-1 ring-black/5 max-h-[90vh] overflow-y-auto">
                    <div className="flex items-center justify-between border-b border-neutral-100 pb-4">
                      <h3 className="font-display text-lg font-bold text-neutral-900">
                        Raise a Complaint or Support Request
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShowNewComplaintModal(false)}
                        className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                      >
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>

                    {complaintSuccess && (
                      <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-semibold text-emerald-900">
                        {complaintSuccess}
                      </div>
                    )}

                    {complaintError && (
                      <div className="mt-4 rounded-xl bg-rose-50 p-4 text-xs font-semibold text-rose-800 ring-1 ring-rose-200">
                        {complaintError}
                      </div>
                    )}

                    <form onSubmit={handleComplaintSubmit} className="mt-4 space-y-4">
                      {/* Pre-filled Submitter Meta */}
                      <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3 text-xs text-neutral-600">
                        <div className="flex justify-between">
                          <span>Submitter: <strong>{profile.full_name}</strong></span>
                          <span>ID: <strong>{profile.tnv_id || 'Applicant'}</strong></span>
                        </div>
                        <div className="mt-1 flex justify-between">
                          <span>Phone: <strong>{profile.phone}</strong></span>
                          <span>District: <strong>{profile.district_name || profile.district || 'Tamil Nadu'}</strong></span>
                        </div>
                      </div>

                      {/* Category Selection */}
                      <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-neutral-700 mb-2">
                          Complaint Category <span className="text-rose-500">*</span>
                        </label>
                        <div className="grid grid-cols-2 gap-3">
                          <label className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 text-xs font-semibold transition-all ${
                            complaintCategory === 'technical'
                              ? 'border-brand-green bg-brand-green-tint/40 text-brand-green-dark ring-1 ring-brand-green'
                              : 'border-neutral-200 hover:bg-neutral-50 text-neutral-700'
                          }`}>
                            <input
                              type="radio"
                              name="category"
                              value="technical"
                              checked={complaintCategory === 'technical'}
                              onChange={() => setComplaintCategory('technical')}
                              className="text-brand-green focus:ring-brand-green"
                            />
                            <span>Technical Issue (Portal, ID, Payment)</span>
                          </label>

                          <label className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 text-xs font-semibold transition-all ${
                            complaintCategory === 'work_related'
                              ? 'border-brand-green bg-brand-green-tint/40 text-brand-green-dark ring-1 ring-brand-green'
                              : 'border-neutral-200 hover:bg-neutral-50 text-neutral-700'
                          }`}>
                            <input
                              type="radio"
                              name="category"
                              value="work_related"
                              checked={complaintCategory === 'work_related'}
                              onChange={() => setComplaintCategory('work_related')}
                              className="text-brand-green focus:ring-brand-green"
                            />
                            <span>Work / Field Grievance (Events, Tasks)</span>
                          </label>
                        </div>
                      </div>

                      {/* Subject */}
                      <div>
                        <label htmlFor="comp-subject" className="block text-xs font-bold uppercase tracking-wider text-neutral-700">
                          Subject <span className="text-rose-500">*</span>
                        </label>
                        <input
                          id="comp-subject"
                          type="text"
                          required
                          value={complaintSubject}
                          onChange={(e) => setComplaintSubject(e.target.value)}
                          placeholder="Brief summary of your issue"
                          className="mt-1 w-full rounded-xl border border-neutral-300 bg-neutral-50/50 px-3.5 py-2 text-sm text-neutral-900 focus:border-brand-green focus:bg-white focus:outline-none focus:ring-1 focus:ring-brand-green"
                        />
                      </div>

                      {/* Detailed Description */}
                      <div>
                        <label htmlFor="comp-desc" className="block text-xs font-bold uppercase tracking-wider text-neutral-700">
                          Full Issue Details <span className="text-rose-500">*</span>
                        </label>
                        <textarea
                          id="comp-desc"
                          required
                          rows={4}
                          value={complaintMessage}
                          onChange={(e) => setComplaintMessage(e.target.value)}
                          placeholder="Please provide full details so the admin team can investigate and resolve it..."
                          className="mt-1 w-full rounded-xl border border-neutral-300 bg-neutral-50/50 p-3.5 text-sm text-neutral-900 focus:border-brand-green focus:bg-white focus:outline-none focus:ring-1 focus:ring-brand-green"
                        />
                      </div>

                      <div className="flex items-center justify-end gap-3 pt-3">
                        <button
                          type="button"
                          onClick={() => setShowNewComplaintModal(false)}
                          className="rounded-full px-5 py-2 text-xs font-semibold text-neutral-600 hover:bg-neutral-100"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={submittingComplaint}
                          className="inline-flex min-h-tap items-center gap-2 rounded-full bg-brand-green-dark px-6 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-brand-green disabled:opacity-60"
                        >
                          {submittingComplaint ? (
                            <>
                              <Spinner className="h-3.5 w-3.5 text-white" />
                              <span>Submitting...</span>
                            </>
                          ) : (
                            <span>Submit Complaint</span>
                          )}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* VIEW 6: DONATE TAB                                               */}
          {/* =============================================================== */}
          {activeTab === 'donate' && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <VolunteerDonationLedger profile={profile} />
            </div>
          )}

          {activeTab === 'about' && <AboutTnv links={links} isApproved={isApproved} />}

          {/* =============================================================== */}
          {/* VIEW 7: DASHBOARD OVERVIEW (Default)                             */}
          {/* =============================================================== */}
          {activeTab === 'overview' && (
            <div className="space-y-6 animate-in fade-in duration-200">
              {/* Active Task Deadline Warnings Banner */}
              {activeTaskWarnings.length > 0 && (
                <div className="rounded-2xl border-2 border-red-500 bg-red-50/95 p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in fade-in">
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-full bg-red-600 text-white flex items-center justify-center shrink-0 font-bold text-lg animate-pulse shadow-xs">
                      ⚠️
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-bold text-sm sm:text-base text-red-950 font-display">
                          Task Deadline Alert: {activeTaskWarnings.length} Active Warning{activeTaskWarnings.length === 1 ? '' : 's'}
                        </h4>
                        <span className="bg-red-600 text-white text-[0.625rem] font-black px-2 py-0.5 rounded-full uppercase">
                          Action Required
                        </span>
                      </div>
                      <p className="text-xs text-red-800 mt-0.5 leading-relaxed">
                        You have operational task assignments with urgent 1st warnings, yellow warnings (2 days left), or red warnings (1 day left).
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => switchTab('tasks')}
                    className="py-2 px-4 rounded-xl text-xs font-bold font-display shadow-xs bg-red-600 hover:bg-red-700 text-white transition-colors shrink-0"
                  >
                    View My Tasks &rarr;
                  </button>
                </div>
              )}

              {/* Admin Command Center Quick Access Banner (If Admin) */}
              {isAdmin && (
                <div className="rounded-2xl border-2 border-brand-yellow/40 bg-gradient-to-r from-brand-green-dark via-[#14532D] to-brand-green p-5 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-yellow text-neutral-900 font-black shadow-sm">
                      <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                      </svg>
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold uppercase tracking-wider text-brand-yellow font-display">
                          Administrator Command Desk
                        </span>
                        <span className="bg-brand-yellow text-neutral-900 text-[0.625rem] font-black px-2 py-0.5 rounded-full font-display">
                          Statewide Queue
                        </span>
                      </div>
                      <p className="text-xs text-emerald-100 mt-0.5">
                        Manage Applicant Review Queue, telephone Call Logs, 10-Question scoresheets, and appointments.
                      </p>
                    </div>
                  </div>
                  <Link
                    to="/admin"
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-yellow hover:bg-amber-400 px-5 py-2.5 text-xs font-black text-neutral-900 shadow-md transition-all shrink-0 font-display"
                  >
                    <span>Open Admin Queue</span>
                    <span>&rarr;</span>
                  </Link>
                </div>
              )}

              {/* Hero Greeting Banner */}
              <div className="relative overflow-hidden rounded-2xl border border-brand-green-tint bg-gradient-to-r from-brand-green-tint/80 via-white to-brand-yellow-tint/40 p-6 sm:p-8 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                    {renderAvatar('h-16 w-16 sm:h-20 sm:w-20 rounded-2xl shadow-md ring-4 ring-white', 'text-3xl')}

                    <div className="space-y-1.5">
                      <p lang="ta" className="text-base font-bold text-brand-green">வணக்கம், {profile.full_name}!</p>
                      <h2 className="font-display text-xl sm:text-2xl font-black text-brand-green-dark">
                        Welcome, {profile.full_name}!
                      </h2>
                      <div className="text-xs font-medium text-neutral-600 flex flex-wrap items-center gap-1.5">
                        <span>{profile.email || '—'} &bull; ID:</span>
                        <strong className="font-mono text-neutral-900" title={canonicalId}>{memberId}</strong>
                        <button
                          type="button"
                          onClick={handleCopyMemberId}
                          title={`Copy full ID (${canonicalId})`}
                          className="rounded border border-neutral-300 bg-white/80 px-1.5 py-0.5 text-[0.625rem] font-semibold text-neutral-700 hover:bg-neutral-100"
                        >
                          {copiedMemberId ? 'Copied' : 'Copy'}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-xs font-bold bg-brand-green-tint text-brand-green-dark border border-brand-green/30">
                          <span>{isApproved ? 'Active Member' : 'Under Review'}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 border border-neutral-200 px-2.5 py-0.5 text-xs font-semibold text-neutral-700">
                          Joined {joinedDate}
                        </span>
                        <span className="inline-flex items-center rounded-full bg-brand-yellow-tint text-amber-900 border border-amber-300 px-2.5 py-0.5 text-xs font-bold font-display">
                          {membershipLabels.validityBadgeText}
                        </span>
                        {myPoints && (
                          <Link
                            to={portfolioPath(profile.full_name, profile.tnv_id)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-xs font-extrabold text-amber-950 hover:bg-amber-200 transition-colors"
                          >
                            <span>{myPoints.points || 0} Points</span>
                            <span className="font-medium text-amber-800">
                              ({myPoints.event_points || 0} events · {myPoints.task_points || 0} tasks)
                            </span>
                          </Link>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Quick Profile & Renewal Shortcut Buttons */}
                  <div className="flex flex-wrap sm:flex-col gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => switchTab('profile')}
                      className="btn-outline py-2 px-4 text-xs font-bold font-display flex items-center justify-center gap-1.5"
                    >
                      <span>View Volunteer Profile</span>
                      <span>&rarr;</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenewalModalOpen(true)}
                      className="btn-register py-2 px-4 text-xs font-bold font-display flex items-center justify-center gap-1.5"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                      </svg>
                      <span>{membershipLabels.actionLabel}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Official Certificates of Appreciation Spotlight (Overview Tab) */}
              {overviewCertificates.length > 0 && (
                <div className="rounded-2xl border-2 border-brand-yellow/80 bg-gradient-to-r from-amber-50 via-emerald-50/70 to-white p-5 sm:p-6 shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-amber-200/60">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-yellow to-amber-500 text-neutral-900 shadow-sm">
                        <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z" /></svg>
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-black text-brand-green-dark text-base sm:text-lg font-display">
                            Official Certificates of Appreciation ({overviewCertificates.length})
                          </h3>
                          <span className="px-2.5 py-0.5 rounded-full bg-brand-green text-white text-[0.625rem] font-extrabold uppercase font-display tracking-wider">
                            Verified
                          </span>
                        </div>
                        <p className="text-xs text-neutral-600 mt-0.5">
                          Official recognition certificates issued by Tamil Nadu Volunteers State Core for your field drive participation.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => switchTab('events')}
                      className="text-xs font-bold text-brand-green-dark hover:underline flex items-center gap-1 self-start sm:self-auto shrink-0"
                    >
                      <span>View in Drives</span>
                      <span>&rarr;</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {overviewCertificates.map(cert => (
                      <div
                        key={cert.registration_id}
                        className="rounded-xl border border-emerald-200 bg-white p-4 shadow-xs flex flex-col justify-between gap-3 hover:border-emerald-400 transition-all"
                      >
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[0.6875rem] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                Issued &bull; {cert.event_date || '2026'}
                              </span>
                              {cert.event_category && (
                                <span className="text-[0.6875rem] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                                  {cert.event_category}
                                </span>
                              )}
                            </div>
                            <span className="text-[0.6875rem] font-medium text-neutral-500">
                              📍 {cert.event_district}
                            </span>
                          </div>
                          <h4 className="font-extrabold text-neutral-900 font-display text-sm sm:text-base mt-2">
                            {cert.event_title}
                          </h4>
                          <div className="text-xs text-brand-green-dark font-semibold mt-1">
                            Recipient: <span className="font-bold text-neutral-800">{cert.volunteer_name}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pt-3 border-t border-neutral-100">
                          <button
                            type="button"
                            onClick={() => handleOverviewPreviewCertificate(cert)}
                            className="w-full py-2 rounded-lg bg-brand-green hover:bg-brand-green-dark text-white text-xs font-bold transition-colors shadow-xs text-center flex items-center justify-center gap-1.5"
                          >
                            Preview &amp; Download Certificate
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {profile.inactive && (
                <div role="status" className="rounded-2xl border border-amber-300 bg-brand-yellow-tint/60 p-4 text-sm text-neutral-800">
                  <strong>Your profile is inactive.</strong> Members must complete at least 36 hours every 3 months; you have {profile.hours_90d || 0} hours in the last 3 months. Complete assigned tasks or join events to become active again.
                </div>
              )}

              {isApproved && profile.role !== 'master_admin' && profile.role !== 'admin' && (
                <div className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-bold text-neutral-ink">
                        3-Month Activity Requirement (36 hrs mandatory)
                      </h3>
                      <p className="text-xs text-neutral-muted mt-0.5">
                        Tasks ({profile.task_hours_90d || 0}h) + Events ({profile.event_hours_90d || 0}h) in the last 90 days
                      </p>
                    </div>
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold border ${
                      (profile.hours_90d || 0) >= 36
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : profile.inactive
                        ? 'bg-rose-50 text-rose-800 border-rose-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}>
                      {profile.hours_90d || 0} / 36 hrs
                    </span>
                  </div>
                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-neutral-100">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        (profile.hours_90d || 0) >= 36 ? 'bg-brand-green' : profile.inactive ? 'bg-rose-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.round(((profile.hours_90d || 0) / 36) * 100))}%` }}
                    />
                  </div>
                </div>
              )}
              <VerificationProgress profile={profile} isPaid={isPaid} paymentPending={paymentPending} isApproved={isApproved} onPay={() => navigate('/register/payment', { state: { profile } })} />

              {/* Membership at a glance and what to do next: one plain panel, no tiles */}
              <section className="grid overflow-hidden rounded-2xl border border-neutral-200 bg-white lg:grid-cols-[1.4fr_1fr]">
                <div className="p-5 sm:p-6">
                  <h3 className="font-display text-base font-bold text-neutral-ink">Your membership</h3>
                  <dl className="mt-3 divide-y divide-neutral-100">
                    {[
                      { label: 'Membership fee', value: isPaid ? `₹${totalAmountPaid} paid` : paymentPending ? 'Awaiting approval' : 'Not paid yet', note: isPaid ? `Valid until ${currentValidity}` : paymentPending ? 'Admin is checking your payment proof' : 'Pay ₹365 to complete your membership', tab: 'membership' },
                      { label: 'District and wing', value: profile.district_name || 'Tamil Nadu', note: profile.wing_to_join || profile.wing || 'Wing not assigned yet', tab: 'whatsapp' },
                      { label: 'Category', value: profile.affiliation || 'Individual', note: 'Your profile and details', tab: 'profile' },
                      { label: 'ID card and letter', value: isApproved ? 'Ready to download' : 'After approval', note: isApproved ? 'ID card and appointment letter (PDF)' : 'Issued when the admin team approves you', tab: 'idcard' }
                    ].map(row => (
                      <div key={row.label}>
                        <button
                          type="button"
                          onClick={() => switchTab(row.tab)}
                          className="group flex w-full items-center justify-between gap-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green rounded-lg"
                        >
                          <dt className="w-28 sm:w-36 shrink-0 text-sm text-neutral-muted">{row.label}</dt>
                          <dd className="min-w-0 flex-1 text-right sm:text-left">
                            <span className="block truncate text-sm font-semibold text-neutral-ink group-hover:text-brand-green-dark">{row.value}</span>
                            <span className="block truncate text-xs text-neutral-muted">{row.note}</span>
                          </dd>
                          <span aria-hidden="true" className="hidden text-neutral-400 transition-colors duration-150 group-hover:text-brand-green sm:inline">&rarr;</span>
                        </button>
                      </div>
                    ))}
                  </dl>
                </div>

                <div className="border-t border-neutral-200 bg-neutral-bg/60 p-5 sm:p-6 lg:border-l lg:border-t-0">
                  <h3 className="font-display text-base font-bold text-neutral-ink">
                    {isApproved ? 'Next up' : 'Unlocks on approval'}
                  </h3>
                  {isApproved ? (
                    <ul className="mt-3 space-y-4">
                      <li>
                        <p className="text-sm font-semibold text-neutral-ink">Events and field drives</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-neutral-muted">
                          Tree planting, clean-ups and relief work in {profile?.district_name || 'Tamil Nadu'}.
                        </p>
                        <button type="button" onClick={() => switchTab('events')} className="mt-1.5 text-xs font-bold text-brand-green hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green rounded">
                          See events &rarr;
                        </button>
                      </li>
                      <li>
                        <p className="text-sm font-semibold text-neutral-ink">Your tasks</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-neutral-muted">
                          Work your district team has given you, and where you report progress.
                        </p>
                        <button type="button" onClick={() => switchTab('tasks')} className="mt-1.5 text-xs font-bold text-brand-green hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green rounded">
                          Open tasks &rarr;
                        </button>
                      </li>
                    </ul>
                  ) : (
                    <ul className="mt-3 space-y-3 text-xs leading-relaxed text-neutral-muted">
                      <li>
                        <p className="text-sm font-semibold text-neutral-ink">Official ID Card &amp; Appointment Letter</p>
                        <p className="mt-0.5">Generated automatically once our admin team completes your verification call and approves your application.</p>
                      </li>
                      <li>
                        <p className="text-sm font-semibold text-neutral-ink">District WhatsApp, Events &amp; Tasks</p>
                        <p className="mt-0.5">Full access to {profile?.district_name || 'Tamil Nadu'} drives, attendance certificates, and task assignments unlocks on approval.</p>
                      </li>
                    </ul>
                  )}
                </div>
              </section>

              {/* For unverified applicants: hype TNV Achievements & show live Social Updates */}
              {!isApproved && (
                <>
                  <section className="rounded-2xl border border-brand-green-tint bg-white p-5 sm:p-6 shadow-sm">
                    <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-brand-green">Why TNV Matters</p>
                        <h3 className="font-display text-lg font-bold text-brand-green-dark">
                          What You&rsquo;re Joining — TNV Achievements
                        </h3>
                      </div>
                      <span className="text-xs font-medium text-neutral-muted">From tamilnaduvolunteers.org</span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {ACHIEVEMENTS.map(item => (
                        <div key={item.title} className="rounded-xl border border-brand-green-tint/80 bg-neutral-bg/50 p-4">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display text-lg font-extrabold text-brand-green-dark">{item.metric}</span>
                            <span className="rounded-full bg-brand-green-tint px-2 py-0.5 text-[0.625rem] font-bold text-brand-green-dark">{item.tag}</span>
                          </div>
                          <p className="mt-1.5 text-sm font-bold text-neutral-ink">{item.title}</p>
                          <p className="mt-1 text-xs leading-relaxed text-neutral-muted">{item.detail}</p>
                        </div>
                      ))}
                    </div>
                  </section>

                  <div className="overflow-hidden rounded-2xl border border-brand-green-tint bg-white shadow-sm">
                    <SocialFeeds />
                  </div>
                </>
              )}

              {/* Two Column Section: Payment Ledger Preview & Recent Activity */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Left Card: Payment History Preview */}
                <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-6 shadow-sm">
                  <div className="flex items-center justify-between border-b border-brand-green-tint/80 pb-3">
                    <h3 className="font-display text-base font-bold text-brand-green-dark">Payment History</h3>
                    <button
                      type="button"
                      onClick={() => switchTab('profile')}
                      className="text-xs font-bold text-brand-green hover:underline font-display"
                    >
                      View Full Profile &rarr;
                    </button>
                  </div>

                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500 border-b border-neutral-100">
                          <th className="pb-2.5">RECEIPT</th>
                          <th className="pb-2.5">AMOUNT</th>
                          <th className="pb-2.5">DATE</th>
                          <th className="pb-2.5">STATUS</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {paymentHistory.length === 0 && (
                          <tr><td colSpan={4} className="py-4 text-center text-xs text-neutral-500">No payment recorded yet.</td></tr>
                        )}
                        {paymentHistory.map(p => (
                          <tr key={p.id}>
                            <td className="py-2.5 font-mono font-bold text-neutral-900">
                              <a
                                href={`/api/receipts/${p.receipt_no}.pdf`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-brand-green hover:underline inline-flex items-center gap-1"
                                title="Download Official Receipt PDF"
                              >
                                <span>{p.receipt_no}</span>
                                <svg className="w-3 h-3 text-brand-green" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                                </svg>
                              </a>
                            </td>
                            <td className="py-2.5 font-mono font-bold text-brand-green">₹{p.amount}</td>
                            <td className="py-2.5 text-neutral-500">{p.date}</td>
                            <td className="py-2.5">
                              <a
                                href={`/api/receipts/${p.receipt_no}.pdf`}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded-full bg-brand-green-tint px-2.5 py-0.5 text-[0.625rem] font-bold text-brand-green-dark hover:bg-brand-green hover:text-white transition-colors inline-flex items-center gap-1"
                              >
                                <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                </svg>
                                <span>{p.status} (PDF)</span>
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="mt-4 pt-3 border-t border-neutral-100 flex items-center justify-between">
                    <span className="text-xs text-neutral-500">Valid until {currentValidity}</span>
                    <button
                      type="button"
                      onClick={() => setRenewalModalOpen(true)}
                      className="text-xs font-bold text-amber-800 bg-brand-yellow-tint border border-amber-300 px-3 py-1 rounded-lg hover:bg-brand-yellow transition-colors font-display"
                    >
                      Renew (+1 Year)
                    </button>
                  </div>
                </div>

                {/* Right Card: Quick Actions & Credentials */}
                <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-6 shadow-sm flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between border-b border-brand-green-tint/80 pb-3">
                      <h3 className="font-display text-base font-bold text-brand-green-dark">Issued Documents</h3>
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${isApproved ? 'bg-brand-green-tint text-brand-green-dark' : 'bg-brand-yellow-tint text-amber-900'}`}>
                        {isApproved ? 'Issued' : 'After approval'}
                      </span>
                    </div>

                    {!isApproved ? (
                      <p className="mt-4 text-xs text-neutral-600">
                        Your ID card and appointment letter are issued when the admin team approves your registration. They will appear here and be sent to {profile.email || 'your registered email'}.
                      </p>
                    ) : (
                    <div className="mt-4 space-y-3 text-xs">
                      <div className="flex items-center justify-between p-3 rounded-xl border border-brand-green/20 bg-brand-green-tint/20">
                        <div>
                          <div className="font-bold text-neutral-900">Official Volunteer ID Card</div>
                          <div className="text-[0.6875rem] text-neutral-500">Includes QR Code & District Badge</div>
                        </div>
                        <a
                          href={`${idCardPdfUrl}${idCardPdfUrl.includes('?') ? '&' : '?'}download=1`}
                          download={`TNV-ID-Card-${profile.username || 'Volunteer'}.pdf`}
                          className="btn-outline px-3 py-1.5 text-xs font-bold font-display"
                        >
                          Download PDF
                        </a>
                      </div>

                      <div className="flex items-center justify-between p-3 rounded-xl border border-brand-green/20 bg-brand-green-tint/20">
                        <div>
                          <div className="font-bold text-neutral-900">Appointment Order Letter</div>
                          <div className="text-[0.6875rem] text-neutral-500">Signed by State Chairman & Secretary</div>
                        </div>
                        <a
                          href={`${apptPdfUrl}${apptPdfUrl.includes('?') ? '&' : '?'}download=1`}
                          download={`TNV-Appointment-Letter-${profile.username || 'Volunteer'}.pdf`}
                          className="btn-outline px-3 py-1.5 text-xs font-bold font-display"
                        >
                          Download PDF
                        </a>
                      </div>
                    </div>
                    )}
                  </div>

                  <div className="mt-4 pt-3 border-t border-neutral-100 flex items-center justify-between">
                    <span className="text-[0.6875rem] text-neutral-500">Need to update district or wing?</span>
                    <a
                      href="https://wa.me/919087293339"
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-bold text-brand-green hover:underline font-display"
                    >
                      Contact Support &rarr;
                    </a>
                  </div>
                </div>
              </div>

              <SupportInquiryBox
                variant="inline"
                idPrefix="vol-overview-sup"
                user={profile}
                referenceOptions={[
                  ...(profile.tnv_id ? [{ value: profile.tnv_id, label: `Volunteer ID (${profile.tnv_id})` }] : []),
                  ...paymentHistory.filter(p => p.receipt_no).map(p => ({ value: p.receipt_no, label: `Receipt (${p.receipt_no})` }))
                ]}
                onTicketsLoaded={setSupportTickets}
              />
            </div>
          )}

          {activeTab !== 'overview' && activeTab !== 'support' && (
            <SupportInquiryBox
              variant="launcher"
              idPrefix="vol-sub-sup"
              user={profile}
              referenceOptions={[
                ...(profile.tnv_id ? [{ value: profile.tnv_id, label: `Volunteer ID (${profile.tnv_id})` }] : []),
                ...paymentHistory.filter(p => p.receipt_no).map(p => ({ value: p.receipt_no, label: `Receipt (${p.receipt_no})` }))
              ]}
              onTicketsLoaded={setSupportTickets}
            />
          )}
        </main>
      </div>

      {/* =================================================================== */}
      {/* 3. MEMBERSHIP RENEWAL MODAL (Requirement 5)                         */}
      {/* =================================================================== */}
      {renewalModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-900/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-neutral-200 overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between px-6 py-4 bg-brand-green-dark text-white font-display">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-yellow text-neutral-900 font-black text-sm">
                  ₹
                </span>
                <h3 className="text-base font-bold">Annual Membership Renewal</h3>
              </div>
              <button
                type="button"
                onClick={() => { setRenewalModalOpen(false); setRenewalSuccess(null); setRenewalError(''); }}
                className="text-emerald-200 hover:text-white text-xl font-bold p-1 rounded-lg"
              >
                &times;
              </button>
            </div>

            <div className="p-6">
              {renewalSuccess ? (
                <div className="py-6 text-center space-y-4">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-green-tint text-brand-green">
                    <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <h4 className="font-display text-2xl font-extrabold text-brand-green-dark">
                    Membership Successfully Renewed!
                  </h4>
                  <p className="text-sm text-neutral-600 max-w-sm mx-auto">
                    Your Tamil Nadu Volunteers membership has been extended for another year. Validity extended to <strong className="text-neutral-900 font-bold">{renewalSuccess.valid_until}</strong>.
                  </p>
                  <div className="rounded-xl border border-brand-green-tint bg-brand-green-tint/30 p-3 text-xs font-mono font-bold text-brand-green-dark">
                    Renewal Receipt: {renewalSuccess.receipt_no}
                  </div>
                  <div className="pt-2 flex flex-col sm:flex-row gap-2.5 justify-center">
                    <a
                      href={`/api/receipts/${renewalSuccess.receipt_no}.pdf`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-outline px-5 py-2 text-xs font-bold font-display"
                    >
                      Download Renewal Receipt (PDF)
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setRenewalModalOpen(false);
                        setRenewalSuccess(null);
                        switchTab('profile');
                      }}
                      className="btn-register px-6 py-2 text-xs font-bold font-display"
                    >
                      View in Volunteer Profile &rarr;
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleRenewalSubmit} className="space-y-4">
                  {/* Renewal Details Card */}
                  <div className="rounded-xl border border-brand-green-tint/80 bg-brand-green-tint/30 p-4 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-neutral-600">Member Name:</span>
                      <span className="font-bold text-neutral-900">{profile.full_name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-600">Volunteer ID:</span>
                      <span className="font-mono font-bold text-brand-green-dark">{memberId}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-600">Renewal Term:</span>
                      <span className="font-semibold text-neutral-800">1 Year Extension (Annual Renewal)</span>
                    </div>
                    <div className="flex justify-between border-t border-brand-green-tint pt-2">
                      <span className="text-neutral-800 font-bold">Annual Contribution:</span>
                      <span className="font-mono font-extrabold text-brand-green text-sm">₹365</span>
                    </div>
                  </div>

                  {/* QR & UPI info */}
                  <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-center">
                    <div className="text-xs text-neutral-600 mb-2">
                      Scan via GPay, PhonePe, Paytm, BHIM or any UPI App:
                    </div>
                    <div className="inline-block rounded-xl border border-brand-green bg-white px-4 py-2 shadow-xs">
                      <span className="font-mono text-sm font-bold text-brand-green-dark">
                        tnvvolunteers@sbi
                      </span>
                    </div>
                    <div className="mt-1 text-[0.6875rem] text-neutral-500">
                      Amount: ₹365 (₹1/day for volunteer community projects)
                    </div>
                  </div>

                  {/* UTR Input */}
                  <div>
                    <label htmlFor="renewalUtrInput" className="mb-1 block text-xs font-bold text-neutral-800">
                      Enter UPI Reference / UTR Number *
                    </label>
                    <input
                      id="renewalUtrInput"
                      type="text"
                      required
                      value={renewalUtr}
                      onChange={e => setRenewalUtr(e.target.value)}
                      placeholder="12-digit UPI reference number"
                      className="block w-full rounded-xl border border-neutral-300 px-3.5 py-2.5 text-sm font-mono focus:border-brand-green focus:ring-1 focus:ring-brand-green focus:outline-none"
                    />
                    <p className="mt-1 text-[0.6875rem] text-neutral-500">
                      12-digit transaction ID from your UPI payment success screen.
                    </p>
                    {renewalError && (
                      <p className="mt-1.5 text-xs font-medium text-rose-600" role="alert">
                        {renewalError}
                      </p>
                    )}
                  </div>

                  <div className="flex gap-2.5 pt-2">
                    <button
                      type="submit"
                      disabled={renewalLoading}
                      className="flex-1 py-3 px-4 rounded-xl bg-brand-yellow hover:bg-amber-400 text-neutral-900 font-extrabold text-xs shadow-sm transition-all flex items-center justify-center font-display"
                    >
                      {renewalLoading ? <Spinner className="mr-2 h-4 w-4" /> : null}
                      Verify & Confirm Renewal (₹365)
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenewalModalOpen(false)}
                      className="px-4 py-3 rounded-xl border border-neutral-300 hover:bg-neutral-100 text-neutral-700 text-xs font-bold transition-all"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Overview Certificate Preview Modal */}
      {overviewPreviewCert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-4">
              <div>
                <h3 className="text-base font-extrabold text-neutral-900 font-display">
                  Official Certificate of Appreciation
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {overviewPreviewCert.event_title} &bull; {overviewPreviewCert.volunteer_name}
                </p>
              </div>
              <button
                onClick={() => {
                  if (overviewPreviewBlobUrl) URL.revokeObjectURL(overviewPreviewBlobUrl);
                  setOverviewPreviewCert(null);
                  setOverviewPreviewBlobUrl(null);
                }}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="mt-4 flex items-center justify-center rounded-xl bg-neutral-900 p-3 min-h-[320px]">
              {overviewPreviewBlobUrl ? (
                <img src={overviewPreviewBlobUrl} alt="Certificate Preview" className="max-h-[60vh] max-w-full rounded shadow-lg object-contain" />
              ) : (
                <div className="py-12 text-center text-white text-xs">
                  <Spinner className="mx-auto h-6 w-6 text-brand-yellow mb-2" />
                  Rendering high-resolution certificate with verification QR...
                </div>
              )}
            </div>

            <div className="mt-4 flex items-center justify-end gap-3 pt-3 border-t">
              <button
                onClick={() => {
                  if (overviewPreviewBlobUrl) URL.revokeObjectURL(overviewPreviewBlobUrl);
                  setOverviewPreviewCert(null);
                  setOverviewPreviewBlobUrl(null);
                }}
                className="px-4 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-bold"
              >
                Close
              </button>
              <button
                onClick={() => handleOverviewDownloadCertificate(overviewPreviewCert)}
                disabled={overviewDownloadingCertId === overviewPreviewCert.event_id}
                className="btn-primary text-xs font-bold px-4 py-2 flex items-center gap-1.5"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                <span>{overviewDownloadingCertId === overviewPreviewCert.event_id ? 'Generating...' : 'Download Certificate (PNG)'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation modal before signing out */}
      <SignOutModal
        isOpen={showSignOutModal}
        onConfirm={confirmLogout}
        onCancel={() => setShowSignOutModal(false)}
      />
    </div>
  );
}

// Registration → fee → admin verification (call + interview) → approval → documents.
// Payment and verification are tracked separately: verification never waits on payment.
function VerificationProgress({ profile, isPaid, paymentPending, isApproved, onPay }) {
  const called = profile.call_status && !['Not Called', 'not_called'].includes(profile.call_status);
  const verStatus = profile.verification_status || (isApproved ? 'verified' : (profile.status === 'rejected' ? 'rejected' : 'unverified'));
  const payRef = profile.gateway_ref || profile.receipt_no || 'Recorded';
  const verBadge = verStatus === 'verified'
    ? { label: 'Verified', cls: 'bg-brand-green-tint text-brand-green-dark' }
    : verStatus === 'needs_info'
      ? { label: 'Needs Info', cls: 'bg-orange-100 text-orange-900' }
      : verStatus === 'rejected'
        ? { label: 'Rejected', cls: 'bg-rose-100 text-rose-900' }
        : { label: 'Pending Verification', cls: 'bg-brand-yellow-tint text-amber-900' };
  const steps = [
    { label: 'Registration saved', done: true, note: formatDate(profile.created_at) },
    { label: 'Membership fee', done: isPaid, note: isPaid ? 'Paid' : paymentPending ? 'Awaiting admin approval' : 'Not paid yet', separate: true },
    { label: 'Admin call and interview', done: isApproved || called, note: isApproved || called ? 'Done' : 'Our team will call you' },
    { label: 'Approval and role', done: isApproved, note: isApproved ? (profile.role || 'Approved') : 'Pending' },
    { label: 'ID card and appointment letter', done: isApproved, note: isApproved ? 'Issued' : 'After approval' }
  ];
  return (
    <section className="rounded-2xl border border-brand-green-tint/80 bg-white p-5 sm:p-6 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
        <h3 className="font-display text-base font-bold text-brand-green-dark">Your verification progress</h3>
        <span className={`w-fit rounded-full px-3 py-1 text-xs font-bold ${verBadge.cls}`}>
          {verBadge.label}
        </span>
      </div>
      <ol className="grid gap-3 sm:grid-cols-5">
        {steps.map((st, i) => (
          <li key={st.label} className="flex sm:flex-col gap-3 sm:gap-2 min-w-0">
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${st.done ? 'bg-brand-green text-white' : 'bg-neutral-100 text-neutral-500 border border-neutral-200'}`}>
              {st.done ? '✓' : i + 1}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-neutral-900">{st.label}</p>
              <p className="text-[0.6875rem] text-neutral-500">{st.note}</p>
            </div>
          </li>
        ))}
      </ol>
      {verStatus === 'needs_info' && (
        <p className="mt-4 rounded-xl border border-orange-200 bg-orange-50 p-3 text-xs text-orange-950">
          <strong>Action Needed:</strong> {profile.verification_note || 'Our verification team requested additional details. Please contact support or reply via Queries & Support.'}
        </p>
      )}
      {verStatus === 'rejected' && (
        <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-950">
          <strong>Application Not Approved:</strong> {profile.rejection_reason || profile.verification_note || 'Please reach out via Queries & Support if you need clarification.'}
        </p>
      )}
      {verStatus === 'unverified' && (
        <p className="mt-4 rounded-xl bg-brand-yellow-tint/60 p-3 text-xs text-neutral-800">
          {isPaid
            ? `Payment received (Ref #${payRef}). Verification is in progress and is typically completed the same day.`
            : 'Our admin team will verify your registration within 48 hours. Payment and verification are separate steps.'}
        </p>
      )}
      {!isPaid && !paymentPending && (
        <button type="button" onClick={onPay} className="btn-register mt-3 min-h-tap px-5 text-xs font-bold">
          Pay ₹{MEMBERSHIP_FEE} membership fee
        </button>
      )}
    </section>
  );
}

function NotIssuedYet({ title }) {
  return (
    <div className="rounded-2xl border border-brand-green-tint/80 bg-white p-8 text-center shadow-sm">
      <h2 className="font-display text-xl font-bold text-brand-green-dark">{title}</h2>
      <span className="mt-2 inline-block rounded-full bg-brand-yellow-tint px-3 py-1 text-xs font-bold text-amber-900">Issued after approval</span>
      <p className="mx-auto mt-3 max-w-md text-sm text-neutral-600">
        Once the admin team approves your registration, your {title.toLowerCase()} is generated, shown here and sent to your registered email.
      </p>
    </div>
  );
}

// TNV's story: vision, mission, activities, leadership, events and achievements, plus how to connect
function AboutTnv({ links, isApproved }) {
  const groupLink = (Array.isArray(links?.links) ? links.links : []).find(l => l.kind === 'district')?.url || null;
  const card = 'rounded-2xl border border-brand-green-tint/80 bg-white p-5 sm:p-6 shadow-sm';
  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-brand-green-dark p-6 sm:p-8 text-white shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wider text-brand-yellow">{ORG.nameTa}</p>
        <h2 className="mt-1 font-display text-2xl font-black">{ORG.name}</h2>
        <p className="mt-1 font-display text-sm text-brand-yellow">{ORG.motto}</p>
        <p className="mt-4 max-w-3xl text-sm text-emerald-50/90">{ORG.about}</p>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className={card}>
          <h3 className="font-display text-base font-bold text-brand-green-dark">Our vision</h3>
          <p className="mt-2 text-sm text-neutral-700">{ORG.vision}</p>
        </section>
        <section className={card}>
          <h3 className="font-display text-base font-bold text-brand-green-dark">Our mission</h3>
          <p className="mt-2 text-sm text-neutral-700">{ORG.mission}</p>
        </section>
      </div>

      <section className={card}>
        <h3 className="font-display text-base font-bold text-brand-green-dark">What we do</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {PROGRAMS.map(p => (
            <div key={p.name} className="rounded-xl bg-neutral-bg p-4">
              <p className="text-sm font-bold text-neutral-900">{p.name}</p>
              <p className="mt-1 text-xs text-neutral-600">{p.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className={card}>
        <h3 className="font-display text-base font-bold text-brand-green-dark">Our achievements</h3>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {IMPACT.map(i => (
            <div key={i.label} className="rounded-xl bg-brand-green-tint/50 p-3 text-center">
              <p className="font-display text-lg font-black text-brand-green-dark">{i.value.toLocaleString('en-IN')}+</p>
              <p className="text-[0.6875rem] text-neutral-600">{i.label}</p>
            </div>
          ))}
        </div>
        <ul className="mt-4 space-y-1.5 text-xs text-neutral-700">
          {CREDENTIALS.map(c => (
            <li key={c.label}><strong className="text-neutral-900">{c.label}:</strong> {c.detail}</li>
          ))}
        </ul>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className={card}>
          <h3 className="font-display text-base font-bold text-brand-green-dark">Leadership</h3>
          <ul className="mt-3 space-y-2">
            {MANAGEMENT.map(m => (
              <li key={m.name} className="text-sm"><strong className="text-neutral-900">{m.name}</strong><span className="block text-xs text-neutral-500">{m.role}</span></li>
            ))}
          </ul>
        </section>
        <section className={card}>
          <h3 className="font-display text-base font-bold text-brand-green-dark">Events and news</h3>
          <ul className="mt-3 space-y-2 text-sm">
            {NEWS.map(n => (
              <li key={n.text}>
                {n.href ? (
                  <a href={n.href} target="_blank" rel="noopener noreferrer" className="text-brand-green hover:underline">{n.text}</a>
                ) : (
                  <Link to={n.to} className="text-brand-green hover:underline">{n.text}</Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className={card}>
        <h3 className="font-display text-base font-bold text-brand-green-dark">Follow and join the community</h3>
        <div className="mt-4 flex flex-wrap gap-2">
          {SOCIAL_LINKS.map(l => (
            <a key={l.name} href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-tap items-center gap-2 rounded-xl border border-brand-green-tint px-3 text-xs font-bold text-brand-green-dark hover:bg-brand-green-tint">
              <SocialIcon name={l.icon} className="h-4 w-4" />
              {l.name}
            </a>
          ))}
          <a href={`https://wa.me/${CONTACT.whatsapp}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-tap items-center gap-2 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700">
            WhatsApp TNV
          </a>
          {groupLink ? (
            <a href={groupLink} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-tap items-center gap-2 rounded-xl bg-brand-green px-3 text-xs font-bold text-white hover:bg-brand-green-dark">
              Join your district WhatsApp group
            </a>
          ) : (
            <span className="inline-flex min-h-tap items-center rounded-xl bg-neutral-100 px-3 text-xs text-neutral-600">
              {isApproved ? 'Your district group link will be shared by your coordinator.' : 'Your district WhatsApp group link appears after approval.'}
            </span>
          )}
        </div>
      </section>
    </div>
  );
}
