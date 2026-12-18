import { Fragment, useState, useEffect, useMemo } from 'react';
import {
  getEvents,
  createEvent,
  updateEvent,
  updateEventStatus,
  deleteEvent,
  getEventParticipants,
  getEventAttendance,
  reviewEventProposal,
  toggleCheckout,
  toggleEventRatingVisibility,
  submitEventReport,
  getEventReport,
  eventPhase,
  PHASE_BADGES,
  EVENT_STATUSES,
  STATUS_BADGES,
  bulkImportEventRegistrations
} from '../../lib/eventService.js';
import {
  downloadEventRegistrationTemplate,
  parseEventRegistrationSheet
} from '../../lib/eventExcelTemplate.js';
import { validateEventForm } from '../../lib/eventValidation.js';
import {
  TN_DISTRICTS as BASE_DISTRICTS,
  EVENT_CATEGORIES,
  EVENT_DEPARTMENTS,
  WINGS as BASE_WINGS,
  matchesCategory,
  matchesDepartment
} from '../../lib/eventCategories.js';
import {
  compressImage,
  normalizeEventImageUrl,
  handleEventImageError
} from '../../lib/image.js';
import { generateEventReportPdf } from '../../lib/eventReportPdf.js';
import {
  exportParticipantsAsExcel,
  exportParticipantsAsPdf
} from '../../lib/participantExport.js';
import OrganiserSearchInput from '../OrganiserSearchInput.jsx';
import Spinner from '../Spinner.jsx';
import usePolling from '../../lib/usePolling.js';

const INITIAL_FORM = {
  title: '',
  category: 'Palm seed plantation',
  department: 'Field Operations Department',
  description: '',
  district: '',
  venue: '',
  wing: 'Operations Wing',
  start_date: '',
  end_date: '',
  start_time: '09:00',
  end_time: '17:00',
  capacity: 0,
  points: 50,
  status: 'Published',
  show_average_rating: false,
  scanner_username: '',
  scanner_password: '',
  organizer_name: '',
  image_url: '',
  tags: '',
  organisers: [
    { name: '', designation: 'Lead Coordinator', phone: '', email: '', user_id: '' },
    { name: '', designation: 'Co-Organiser', phone: '', email: '', user_id: '' }
  ],
  guests: [
    { name: '', designation: '', organization: '' }
  ],
  location_url: ''
};

const TN_DISTRICTS = BASE_DISTRICTS.includes('All Districts') ? BASE_DISTRICTS : ['All Districts', ...BASE_DISTRICTS];
const SELECTABLE_DISTRICTS = BASE_DISTRICTS.filter(d => d !== 'All Districts');
const CATEGORIES = EVENT_CATEGORIES.includes('All Categories') ? EVENT_CATEGORIES : ['All Categories', ...EVENT_CATEGORIES];
const DEPARTMENTS = EVENT_DEPARTMENTS.includes('All Departments') ? EVENT_DEPARTMENTS : ['All Departments', ...EVENT_DEPARTMENTS];
const WINGS = BASE_WINGS.includes('All Wings') ? BASE_WINGS : ['All Wings', ...BASE_WINGS];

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


export default function EventManager({ initialStatusFilter = 'all' }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Filters
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter);
  const [districtFilter, setDistrictFilter] = useState('all');
  const [wingFilter, setWingFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editingMinRegistered, setEditingMinRegistered] = useState(0);
  const [formData, setFormData] = useState(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const clearFieldError = (key) => {
    setFieldErrors(prev => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const validateSingleField = (key, nextData = formData) => {
    const res = validateEventForm(nextData, {
      isEdit: Boolean(editingId),
      minRegisteredCount: editingMinRegistered
    });
    setFieldErrors(prev => {
      const next = { ...prev };
      if (res.errors[key]) next[key] = res.errors[key];
      else delete next[key];
      return next;
    });
  };

  // Inline Event Detail & Management Workspace
  const [detailEventId, setDetailEventId] = useState(null);
  const detailEvent = useMemo(
    () => events.find(e => e.id === detailEventId) || null,
    [events, detailEventId]
  );

  useEffect(() => {
    if (detailEventId) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [detailEventId]);

  // Delete Confirmation
  const [deleteId, setDeleteId] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Status Updating state
  const [updatingStatusId, setUpdatingStatusId] = useState(null);

  // Volunteers Roster Modal
  const [rosterEvent, setRosterEvent] = useState(null);
  const [rosterParticipants, setRosterParticipants] = useState([]);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [rosterError, setRosterError] = useState('');
  const [rosterSearch, setRosterSearch] = useState('');
  // user id -> 'present' | 'absent', as marked by the volunteers themselves
  const [rosterAttendance, setRosterAttendance] = useState({});
  // Accompanying persons expanded registration IDs (inline row expansion)
  const [expandedCompanionIds, setExpandedCompanionIds] = useState({});
  const toggleCompanionRow = (regId) => {
    setExpandedCompanionIds(prev => ({ ...prev, [regId]: !prev[regId] }));
  };

  // Excel Bulk Import state (Template download + Preview + Chunked upload)
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importPreview, setImportPreview] = useState(null);
  const [importingBulk, setImportingBulk] = useState(false);
  const [importProgress, setImportProgress] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [importError, setImportError] = useState('');

  const loadRosterData = async (evtId, showSpinner = false) => {
    if (!evtId) return;
    if (showSpinner) setLoadingRoster(true);
    const [att, res] = await Promise.all([
      getEventAttendance(evtId),
      getEventParticipants(evtId, null, { fresh: true })
    ]);
    if (showSpinner) setLoadingRoster(false);
    if (att.ok && Array.isArray(att.data?.attendance)) {
      setRosterAttendance(Object.fromEntries(att.data.attendance.map(a => [a.user_id, a.status])));
    }
    if (res.ok && Array.isArray(res.data?.participants)) {
      setRosterParticipants(res.data.participants);
      setRosterError('');
    } else if (showSpinner) {
      setRosterError(res.data?.error || 'Unable to load registered volunteers roster.');
    }
  };

  const handleOpenRoster = async (evt, { openImport = false } = {}) => {
    setRosterEvent(evt);
    setRosterError('');
    setRosterSearch('');
    setRosterAttendance({});
    setExpandedCompanionIds({});
    setShowImportPanel(Boolean(openImport));
    setImportPreview(null);
    setImportProgress(null);
    setImportResult(null);
    setImportError('');
    await loadRosterData(evt.id, true);
  };

  const handleSelectImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !rosterEvent) return;

    setImportError('');
    setImportResult(null);
    try {
      const parsed = await parseEventRegistrationSheet(file, rosterParticipants);
      if (!parsed.rows || parsed.rows.length === 0) {
        setImportError('No data rows found in the uploaded Excel sheet.');
        setImportPreview(null);
        return;
      }
      setImportPreview({
        fileName: file.name,
        sheetName: parsed.sheetName,
        rows: parsed.rows
      });
    } catch (err) {
      setImportError(err.message || 'Could not read Excel file. Ensure it uses the .xlsx, .xls, or .csv format.');
      setImportPreview(null);
    }
  };

  const handleConfirmBulkImport = async () => {
    if (!rosterEvent || !importPreview) return;
    const readyRows = importPreview.rows.filter(r => r.status === 'ready');
    const preSkippedDuplicates = importPreview.rows.filter(r => r.status === 'duplicate').length;

    if (readyRows.length === 0) {
      setImportError('There are no valid non-duplicate rows ready to upload.');
      return;
    }

    const totalNewAttendees = readyRows.reduce((s, r) => s + (r.attendeeCount || 1), 0);
    const currentHeadcount = rosterParticipants.reduce(
      (sum, p) => sum + (Array.isArray(p.attendees) && p.attendees.length > 0 ? p.attendees.length : 1),
      0
    );
    const cap = Number(rosterEvent.capacity) || 0;
    if (cap > 0 && (currentHeadcount + totalNewAttendees) > cap) {
      setImportError(
        `Upload stopped: event capacity (${cap}) would be exceeded. Remaining spots: ${Math.max(0, cap - currentHeadcount)}, uploaded rows require ${totalNewAttendees} attendee spots.`
      );
      return;
    }

    setImportingBulk(true);
    setImportError('');
    setImportResult(null);

    const BATCH_SIZE = 20;
    const batches = [];
    for (let i = 0; i < readyRows.length; i += BATCH_SIZE) {
      batches.push(readyRows.slice(i, i + BATCH_SIZE));
    }

    const totals = {
      addedRegs: 0,
      addedAttendees: 0,
      linkedMembers: 0,
      skippedDups: preSkippedDuplicates,
      errorsCount: 0,
      emailSummary: { total: 0, sent: 0, logged: 0, queued: 0, failed: 0, skipped: 0 }
    };

    for (let b = 0; b < batches.length; b++) {
      setImportProgress({ doneBatches: b, totalBatches: batches.length });
      const res = await bulkImportEventRegistrations(rosterEvent.id, batches[b]);
      if (!res.ok) {
        setImportingBulk(false);
        setImportProgress(null);
        setImportError(res.data?.error || `Batch ${b + 1} failed during upload.`);
        await loadRosterData(rosterEvent.id, false);
        await loadEvents(false);
        return;
      }

      totals.addedRegs += res.data?.added_registrations || 0;
      totals.addedAttendees += res.data?.added_attendees || 0;
      totals.linkedMembers += res.data?.linked_members || 0;
      totals.skippedDups += Array.isArray(res.data?.skipped_duplicates) ? res.data.skipped_duplicates.length : 0;
      totals.errorsCount += Array.isArray(res.data?.errors) ? res.data.errors.length : 0;

      const es = res.data?.email_summary || {};
      totals.emailSummary.total += es.total || 0;
      totals.emailSummary.sent += es.sent || 0;
      totals.emailSummary.logged += es.logged || 0;
      totals.emailSummary.queued += es.queued || 0;
      totals.emailSummary.failed += es.failed || 0;
      totals.emailSummary.skipped += es.skipped || 0;
    }

    setImportingBulk(false);
    setImportProgress(null);
    setImportResult(totals);
    setImportPreview(null);
    await loadRosterData(rosterEvent.id, false);
    await loadEvents(false);
    showToast(`Imported ${totals.addedRegs} registration(s) (${totals.addedAttendees} QR passes generated)!`);
  };

  // Real-time 2s polling while Volunteers Roster modal is open
  usePolling(() => { if (rosterEvent?.id) return loadRosterData(rosterEvent.id, false); }, 10000, { enabled: Boolean(rosterEvent?.id) });

  // Export registered attendees (1 row per person including accompanying) using standardized Excel/PDF layout
  const handleExportParticipants = async (evt, format = 'xlsx', preloadedParticipants = null) => {
    let list = Array.isArray(preloadedParticipants) ? preloadedParticipants : null;
    if (!list) {
      const res = await getEventParticipants(evt.id, null, { fresh: true });
      if (!res.ok || !Array.isArray(res.data?.participants)) {
        setError(res.data?.error || 'Failed to fetch participants for export.');
        return;
      }
      list = res.data.participants;
    }

    let exportedCount;
    try {
      exportedCount = format === 'pdf'
        ? await exportParticipantsAsPdf(evt, list)
        : await exportParticipantsAsExcel(evt, list);
    } catch (err) {
      setError('Export failed: ' + err.message);
      return;
    }

    if (!exportedCount) {
      showToast('No registered attendees to export yet.');
      return;
    }
    showToast(`Exported ${exportedCount} attendee record(s) as ${format.toUpperCase()}.`);
  };

  // Sync initialStatusFilter if prop changes
  useEffect(() => {
    if (initialStatusFilter) {
      setStatusFilter(initialStatusFilter);
    }
  }, [initialStatusFilter]);

  // Load events
  const loadEvents = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    const res = await getEvents();
    if (showLoading) setLoading(false);
    if (res.ok && Array.isArray(res.data?.events)) {
      setEvents(res.data.events);
      setError('');
    } else if (showLoading) {
      setError(res.data?.error || 'Unable to load events. Please refresh.');
    }
  };

  useEffect(() => {
    loadEvents(true);
  }, []);
  usePolling(() => loadEvents(false), 30000, { enabled: !isModalOpen });

  // State for Review, Scanner Creds & Report
  const [reviewingId, setReviewingId] = useState(null);
  const [rejectModalEvt, setRejectModalEvt] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [approvedCredsModal, setApprovedCredsModal] = useState(null);

  const [reportModalEvt, setReportModalEvt] = useState(null);
  const [reportOverview, setReportOverview] = useState('');
  const [reportPhotos, setReportPhotos] = useState(['', '', '', '']);
  const [submittingReport, setSubmittingReport] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  const showToast = (msg) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), 4000);
  };

  // Metrics
  const metrics = useMemo(() => {
    const total = events.length;
    const pending = events.filter(e => e.status === 'Pending Approval').length;
    const published = events.filter(e => e.status === 'Published').length;
    const ongoing = events.filter(e => e.status === 'Ongoing').length;
    const draft = events.filter(e => e.status === 'Draft').length;
    const completed = events.filter(e => e.status === 'Completed').length;
    const cancelled = events.filter(e => e.status === 'Cancelled').length;
    const rejected = events.filter(e => e.status === 'Rejected').length;
    const totalVolunteers = events.reduce((sum, e) => sum + (e.registered_count || 0), 0);
    return { total, pending, published, ongoing, draft, completed, cancelled, rejected, totalVolunteers };
  }, [events]);

  // Filtered Events
  const filteredEvents = useMemo(() => {
    return events.filter(e => {
      // Status filter
      if (statusFilter !== 'all' && e.status.toLowerCase() !== statusFilter.toLowerCase()) {
        return false;
      }
      // District filter
      if (districtFilter !== 'all' && districtFilter !== 'All Districts') {
        const d = (e.district || '').toLowerCase();
        if (d !== 'all districts' && d !== 'statewide' && d !== districtFilter.toLowerCase()) {
          return false;
        }
      }
      // Wing filter
      if (wingFilter !== 'all' && wingFilter !== 'All Wings') {
        const w = (e.wing || '').toLowerCase();
        if (w !== 'all wings' && w !== wingFilter.toLowerCase()) {
          return false;
        }
      }
      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const inTitle = (e.title || '').toLowerCase().includes(q);
        const inDesc = (e.description || '').toLowerCase().includes(q);
        const inVenue = (e.venue || '').toLowerCase().includes(q);
        const inDist = (e.district || '').toLowerCase().includes(q);
        if (!inTitle && !inDesc && !inVenue && !inDist) return false;
      }
      return true;
    });
  }, [events, statusFilter, districtFilter, wingFilter, searchQuery]);

  // Open Create Modal
  const handleOpenCreate = () => {
    setEditingId(null);
    setEditingMinRegistered(0);
    setFormData(INITIAL_FORM);
    setModalError('');
    setFieldErrors({});
    setIsModalOpen(true);
  };

  // Open Edit Page
  const handleOpenEdit = (evt) => {
    setEditingId(evt.id);
    setEditingMinRegistered(evt.registered_count || 0);
    setFormData({
      title: evt.title || '',
      category: evt.category || 'Palm seed plantation',
      department: evt.department || evt.wing || 'Field Operations Department',
      description: evt.description || '',
      district: evt.district || '',
      venue: evt.venue || '',
      wing: evt.wing || 'Operations Wing',
      start_date: evt.start_date || '',
      end_date: evt.end_date || evt.start_date || '',
      start_time: evt.start_time || '09:00',
      end_time: evt.end_time || '17:00',
      capacity: evt.capacity === null || evt.capacity === undefined || evt.capacity === '' ? 0 : evt.capacity,
      points: evt.points !== undefined ? evt.points : 50,
      status: evt.status || 'Published',
      show_average_rating: Boolean(evt.show_average_rating),
      scanner_username: evt.scanner_username || '',
      scanner_password: evt.scanner_password || '',
      organizer_name: evt.organizer_name || '',
      image_url: evt.image_url || evt.banner_url || '',
      tags: Array.isArray(evt.tags) ? evt.tags.join(', ') : (evt.tags || ''),
      organisers: Array.isArray(evt.organisers) && evt.organisers.length > 0
        ? evt.organisers.map(o => ({ email: '', user_id: '', ...o }))
        : [
            { name: evt.organizer_name || '', designation: 'Lead Coordinator', phone: evt.organizer_contact || '', email: '', user_id: '' },
            { name: '', designation: 'Co-Organiser', phone: '', email: '', user_id: '' }
          ],
      guests: Array.isArray(evt.guests) && evt.guests.length > 0
        ? evt.guests
        : [{ name: '', designation: '', organization: '' }],
      location_url: evt.location_url || ''
    });
    setModalError('');
    setFieldErrors({});
    setIsModalOpen(true);
  };

  // Save Event
  const handleSubmitForm = async (e) => {
    e.preventDefault();

    const validation = validateEventForm(formData, {
      isEdit: Boolean(editingId),
      minRegisteredCount: editingMinRegistered
    });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      setModalError(validation.firstError || 'Please fix the highlighted validation errors.');
      setTimeout(() => {
        const el = document.querySelector('[data-event-form] [aria-invalid="true"]');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.focus();
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }, 20);
      return;
    }

    const validOrganisers = formData.organisers.filter(p => p.name && p.name.trim());
    setSubmitting(true);
    setModalError('');
    setFieldErrors({});

    const parsedCap = formData.capacity === '' || formData.capacity === null || formData.capacity === undefined
      ? 0
      : Math.max(0, parseInt(formData.capacity, 10) || 0);
    const parsedPoints = formData.points === '' || formData.points === null || formData.points === undefined
      ? 50
      : Math.max(0, parseInt(formData.points, 10) || 0);
    const normalizedBanner = normalizeEventImageUrl(formData.image_url);

    const payload = {
      ...formData,
      title: formData.title.trim(),
      category: formData.category.trim(),
      department: (formData.department || formData.wing || 'Field Operations Department').trim(),
      description: formData.description.trim(),
      district: formData.district.trim(),
      venue: formData.venue.trim(),
      capacity: parsedCap,
      points: parsedPoints,
      tags: formData.tags ? formData.tags.split(',').map(t => t.trim()).filter(Boolean) : [],
      organisers: validOrganisers,
      organizer_contact: validOrganisers[0]?.phone || '',
      guests: formData.guests.filter(g => g.name && g.name.trim()),
      image_url: normalizedBanner,
      banner_url: normalizedBanner,
      location_url: formData.location_url.trim(),
      ...(formData.scanner_username?.trim() ? { scanner_username: formData.scanner_username.trim() } : {}),
      ...(formData.scanner_password?.trim() ? { scanner_password: formData.scanner_password.trim() } : {})
    };

    let res;
    if (editingId) {
      res = await updateEvent(editingId, payload);
    } else {
      res = await createEvent(payload);
    }

    setSubmitting(false);

    if (res.ok && res.data?.event) {
      setIsModalOpen(false);
      showToast(
        editingId
          ? 'Event updated successfully.'
          : 'New event created successfully.'
      );
      loadEvents();
    } else {
      if (res.data?.fieldErrors) setFieldErrors(res.data.fieldErrors);
      setModalError(res.data?.error || 'Failed to save event.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Proposal Review Actions
  const handleApproveProposal = async (evt) => {
    setReviewingId(evt.id);
    const res = await reviewEventProposal(evt.id, 'approve');
    setReviewingId(null);
    if (res.ok) {
      showToast(`Event "${evt.title}" has been approved and published!`);
      setApprovedCredsModal({
        title: evt.title,
        scanner_username: res.data?.event?.scanner_username,
        scanner_password: res.data?.event?.scanner_password
      });
      loadEvents();
    } else {
      setError(res.data?.error || 'Approval failed.');
    }
  };

  const handleRejectProposal = async (e) => {
    e.preventDefault();
    if (!rejectModalEvt) return;
    if (!rejectReason.trim()) {
      setError('Please provide a reason for the rejection.');
      return;
    }
    setReviewingId(rejectModalEvt.id);
    const res = await reviewEventProposal(rejectModalEvt.id, 'reject', rejectReason.trim());
    setReviewingId(null);
    const rejectedTitle = rejectModalEvt.title;
    setRejectModalEvt(null);
    setRejectReason('');
    if (res.ok) {
      showToast(`Event proposal "${rejectedTitle}" was rejected. Creator has been notified.`);
      loadEvents();
    } else {
      setError(res.data?.error || 'Rejection failed.');
    }
  };

  // Checkout Desk Toggle
  const handleToggleCheckout = async (evt) => {
    const nextVal = !evt.is_checkout_open;
    const res = await toggleCheckout(evt.id, nextVal);
    if (res.ok) {
      showToast(nextVal ? 'Checkout desk opened for attendees!' : 'Checkout desk closed.');
      loadEvents(false);
    } else {
      setError(res.data?.error || 'Failed to update checkout state.');
    }
  };

  // Public Average Star Rating Visibility Toggle (Admin Only)
  const handleToggleRatingVisibility = async (evt) => {
    const nextShow = !evt.show_average_rating;
    const res = await toggleEventRatingVisibility(evt.id, nextShow);
    if (res.ok) {
      showToast(
        nextShow
          ? 'Average star rating is now visible on the public Events page.'
          : 'Average star rating is now hidden on the public Events page.'
      );
      loadEvents(false);
    } else {
      setError(res.data?.error || 'Failed to update public rating visibility.');
    }
  };

  // Completion Report Actions
  const handleOpenReport = (evt) => {
    setReportModalEvt(evt);
    setReportOverview(evt.completion_report?.overview || evt.description || '');
    const defaultPhotos = evt.completion_report?.photos?.length === 4
      ? evt.completion_report.photos
      : (evt.completion_report?.photos || ['', '', '', '']);
    setReportPhotos(defaultPhotos);
  };

  const handleSaveReport = async (e) => {
    e.preventDefault();
    if (!reportModalEvt) return;
    setSubmittingReport(true);
    const res = await submitEventReport(reportModalEvt.id, {
      overview: reportOverview.trim(),
      photos: reportPhotos.filter(Boolean)
    });
    setSubmittingReport(false);
    if (res.ok) {
      showToast('Event completion report saved successfully!');
      setReportModalEvt(null);
      loadEvents(false);
    } else {
      setError(res.data?.error || 'Failed to save report.');
    }
  };

  const handleDownloadPdfReport = async () => {
    if (!reportModalEvt) return;
    try {
      setGeneratingPdf(true);
      const reportData = reportModalEvt.completion_report || {
        overview: reportOverview,
        photos: reportPhotos.filter(Boolean),
        submitted_by: 'Master Admin',
        metrics: {
          total_registered: reportModalEvt.registered_count || 0,
          checked_in: reportModalEvt.registered_count || 0,
          checked_out: reportModalEvt.registered_count || 0
        }
      };
      const doc = await generateEventReportPdf({ event: reportModalEvt, report: reportData });
      doc.save(`TNV_Report_${reportModalEvt.id}.pdf`);
      showToast('Report PDF downloaded!');
    } catch (err) {
      setError('Failed to generate PDF: ' + err.message);
    } finally {
      setGeneratingPdf(false);
    }
  };

  // Quick Status Transition
  const handleStatusChange = async (id, nextStatus) => {
    setUpdatingStatusId(id);
    const res = await updateEventStatus(id, nextStatus);
    setUpdatingStatusId(null);
    if (res.ok) {
      showToast(`Event status updated to "${nextStatus}".`);
      setEvents(prev => prev.map(e => e.id === id ? { ...e, status: nextStatus } : e));
      if (statusFilter !== 'all' && statusFilter.toLowerCase() !== nextStatus.toLowerCase()) {
        setStatusFilter('all');
      }
    } else {
      setError(res.data?.error || 'Failed to update event status.');
    }
  };

  // Delete
  const handleConfirmDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    const res = await deleteEvent(deleteId);
    setDeleting(false);
    if (res.ok) {
      showToast('Event removed successfully.');
      const deleted = deleteId;
      setEvents(prev => prev.filter(e => e.id !== deleted));
      setDeleteId(null);
      if (detailEventId === deleted) setDetailEventId(null);
    } else {
      setError(res.data?.error || 'Failed to delete event.');
    }
  };

  // Full-Page Volunteer Coordination Roster (Inline, no pop-up card)
  if (rosterEvent) {
    const totalRegistered = rosterParticipants.reduce(
      (sum, p) => sum + (Array.isArray(p.attendees) && p.attendees.length > 0 ? p.attendees.length : 1),
      0
    );
    const totalCheckedIn = rosterParticipants.reduce((sum, p) => {
      if (Array.isArray(p.attendees) && p.attendees.length > 0) {
        return sum + p.attendees.filter(a => a && a.checked_in).length;
      }
      return sum + (p.status === 'ATTENDED' || p.checked_in ? 1 : 0);
    }, 0);

    const filteredRoster = rosterParticipants.filter(p => {
      if (!rosterSearch.trim()) return true;
      const q = rosterSearch.toLowerCase();
      const inPrimary =
        (p.volunteer_name && p.volunteer_name.toLowerCase().includes(q)) ||
        (p.volunteer_email && p.volunteer_email.toLowerCase().includes(q)) ||
        (p.volunteer_phone && p.volunteer_phone.includes(q));
      const inCompanions = Array.isArray(p.attendees) && p.attendees.some(a =>
        (a.name && a.name.toLowerCase().includes(q)) ||
        (a.phone && a.phone.includes(q)) ||
        (a.email && a.email.toLowerCase().includes(q))
      );
      return inPrimary || inCompanions;
    });

    return (
      <div className="space-y-6 w-full">
        {/* Top Full-Page Header */}
        <div className="bg-white rounded-2xl border border-brand-green-tint p-5 sm:p-6 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                setRosterEvent(null);
                setExpandedCompanionIds({});
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-green-dark hover:underline"
            >
              &larr; Back to Events Workbench
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl sm:text-2xl font-bold font-display text-neutral-ink">
                {rosterEvent.title}
              </h2>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[0.6875rem] font-bold bg-emerald-100 text-emerald-800">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live Sync
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-neutral-muted">
              <span>📍 {rosterEvent.district}</span>
              <span>•</span>
              <span>📅 {rosterEvent.start_date}</span>
              <span>•</span>
              <span className="font-semibold text-brand-green-dark">
                {totalRegistered}{rosterEvent.capacity > 0 ? ` / ${rosterEvent.capacity}` : ''} Registered
              </span>
              <span>•</span>
              <span className="font-semibold text-emerald-700">
                ✓ {totalCheckedIn} Checked In
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => downloadEventRegistrationTemplate(rosterEvent).catch(err => setError(err.message))}
              className="px-3.5 py-2 text-xs font-bold rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-colors"
            >
              Download Excel Template
            </button>
            {(rosterEvent.status === 'Published' || rosterEvent.status === 'Ongoing') && (
              <button
                type="button"
                onClick={() => setShowImportPanel(v => !v)}
                className={`px-3.5 py-2 text-xs font-bold rounded-xl border transition-colors ${
                  showImportPanel
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-brand-green-tint text-brand-green-dark border-brand-green/30 hover:bg-emerald-100'
                }`}
              >
                {showImportPanel ? 'Hide Excel Import' : 'Import Excel'}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleExportParticipants(rosterEvent, 'xlsx', rosterParticipants)}
              className="px-3.5 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors"
            >
              Export Excel
            </button>
            <button
              type="button"
              onClick={() => handleExportParticipants(rosterEvent, 'pdf', rosterParticipants)}
              className="px-3.5 py-2 text-xs font-bold rounded-xl bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-colors"
            >
              Export PDF
            </button>
            <button
              type="button"
              onClick={() => {
                setRosterEvent(null);
                setExpandedCompanionIds({});
              }}
              className="px-4 py-2 text-xs font-semibold rounded-xl border border-neutral-200 text-neutral-700 hover:bg-neutral-100 transition-colors"
            >
              Back
            </button>
          </div>
        </div>

        {/* Excel Bulk Import Panel */}
        {showImportPanel && (
          <div className="bg-white rounded-2xl border border-indigo-200 p-5 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-100 pb-4">
              <div>
                <h3 className="text-base font-bold font-display text-neutral-ink">
                  Bulk Add Participants from Excel
                </h3>
                <p className="text-xs text-neutral-muted mt-0.5">
                  Download the template, fill rows (primary + optional Companion 1..N columns on the same row), and upload. Unique QR check-in passes are emailed to every email ID automatically.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => downloadEventRegistrationTemplate(rosterEvent).catch(err => setError(err.message))}
                  className="px-3.5 py-2 text-xs font-bold rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-800 border border-neutral-200"
                >
                  Download .xlsx Template
                </button>
                <label className="cursor-pointer px-4 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs inline-flex items-center gap-1.5">
                  Choose Filled Excel (.xlsx / .csv)
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    disabled={importingBulk}
                    onChange={handleSelectImportFile}
                  />
                </label>
              </div>
            </div>

            {importError && (
              <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-800">
                {importError}
              </div>
            )}

            {importProgress && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-indigo-900">
                  <span>Uploading registrations & dispatching QR pass emails...</span>
                  <span>Batch {importProgress.doneBatches + 1} of {importProgress.totalBatches}</span>
                </div>
                <div className="w-full h-2 bg-indigo-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 transition-all"
                    style={{ width: `${Math.round(((importProgress.doneBatches + 1) / importProgress.totalBatches) * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {importResult && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950 space-y-1.5">
                <div className="font-bold text-sm text-emerald-900">
                  Excel Import Complete!
                </div>
                <div className="flex flex-wrap gap-3 font-medium">
                  <span>Added Registrations: <strong>{importResult.addedRegs}</strong></span>
                  <span>Total QR Passes Generated: <strong>{importResult.addedAttendees}</strong></span>
                  <span>TNV Members Linked: <strong>{importResult.linkedMembers}</strong></span>
                  <span>Duplicates Skipped: <strong>{importResult.skippedDups}</strong></span>
                </div>
                <div className="text-[0.6875rem] text-emerald-800">
                  Emails queued/dispatched ({importResult.emailSummary.total} total):{' '}
                  {importResult.emailSummary.sent > 0 && <strong>{importResult.emailSummary.sent} sent </strong>}
                  {importResult.emailSummary.logged > 0 && <strong>{importResult.emailSummary.logged} logged (dev mode) </strong>}
                  {importResult.emailSummary.queued > 0 && (
                    <strong className="text-amber-900">{importResult.emailSummary.queued} queued for daily flush (daily mail limit reached) </strong>
                  )}
                  {importResult.emailSummary.failed > 0 && (
                    <strong className="text-red-700">{importResult.emailSummary.failed} failed </strong>
                  )}
                </div>
              </div>
            )}

            {importPreview && (() => {
              const readyList = importPreview.rows.filter(r => r.status === 'ready');
              const dupList = importPreview.rows.filter(r => r.status === 'duplicate');
              const errList = importPreview.rows.filter(r => r.status === 'invalid');
              const totalNewAttendees = readyList.reduce((s, r) => s + (r.attendeeCount || 1), 0);
              const cap = Number(rosterEvent.capacity) || 0;
              const exceedsCapacity = cap > 0 && (totalRegistered + totalNewAttendees) > cap;

              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-neutral-50 border border-neutral-200 rounded-xl p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-bold text-neutral-ink">File: {importPreview.fileName}</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                        {readyList.length} Ready ({totalNewAttendees} passes)
                      </span>
                      {dupList.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold">
                          {dupList.length} Duplicates (Auto-skip)
                        </span>
                      )}
                      {errList.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold">
                          {errList.length} Invalid (Skipped)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={importingBulk}
                        onClick={() => setImportPreview(null)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-neutral-600 hover:bg-neutral-200"
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        disabled={importingBulk || readyList.length === 0 || exceedsCapacity}
                        onClick={handleConfirmBulkImport}
                        className="btn-primary px-4 py-1.5 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {importingBulk && <Spinner className="w-3.5 h-3.5" />}
                        Confirm Upload & Send QR Emails ({readyList.length})
                      </button>
                    </div>
                  </div>

                  {exceedsCapacity && (
                    <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-bold text-red-800">
                      Capacity limit ({cap}) would be exceeded. Remaining spots: {Math.max(0, cap - totalRegistered)}, while ready rows require {totalNewAttendees} spots. Remove extra rows or increase event capacity first.
                    </div>
                  )}

                  <div className="overflow-x-auto border border-neutral-200 rounded-xl max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-neutral-50 text-neutral-600 font-semibold border-b border-neutral-200 sticky top-0">
                        <tr>
                          <th className="py-2 px-3">Row</th>
                          <th className="py-2 px-3">Name</th>
                          <th className="py-2 px-3">Phone & Email</th>
                          <th className="py-2 px-3">District</th>
                          <th className="py-2 px-3">Companions</th>
                          <th className="py-2 px-3">Validation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {importPreview.rows.map((r, i) => (
                          <tr key={i} className={r.status === 'invalid' ? 'bg-red-50/40' : r.status === 'duplicate' ? 'bg-amber-50/40' : ''}>
                            <td className="py-2 px-3 font-mono text-neutral-500">#{r.rowNumber}</td>
                            <td className="py-2 px-3 font-semibold text-neutral-ink">{r.name || '—'}</td>
                            <td className="py-2 px-3 text-neutral-600">
                              <div>{r.phone || '—'}</div>
                              <div className="text-[0.6875rem] text-neutral-500">{r.email || '—'}</div>
                            </td>
                            <td className="py-2 px-3 text-neutral-600">{r.district || '—'}</td>
                            <td className="py-2 px-3 text-neutral-600">
                              {r.extra_members.length > 0 ? `+${r.extra_members.length} (${r.extra_members.map(m => m.name).join(', ')})` : '0'}
                            </td>
                            <td className="py-2 px-3">
                              {r.status === 'ready' ? (
                                <span className="inline-flex px-2 py-0.5 rounded-full text-[0.625rem] font-bold bg-emerald-100 text-emerald-800">
                                  Ready ({r.attendeeCount} pass{r.attendeeCount > 1 ? 'es' : ''})
                                </span>
                              ) : r.status === 'duplicate' ? (
                                <span className="inline-flex px-2 py-0.5 rounded-full text-[0.625rem] font-bold bg-amber-100 text-amber-900">
                                  Duplicate · {r.skipReason}
                                </span>
                              ) : (
                                <span className="text-[0.6875rem] font-semibold text-red-700">
                                  {r.errors.join('; ')}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* Body */}
        <div className="bg-white rounded-2xl border border-brand-green-tint p-5 sm:p-6 shadow-xs space-y-4">
          {rosterError && (
            <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-800">
              {rosterError}
            </div>
          )}

          {loadingRoster ? (
            <div className="py-16 text-center">
              <Spinner className="mx-auto h-7 w-7 text-brand-green" />
              <p className="mt-2 text-xs text-neutral-muted">Loading volunteer roster...</p>
            </div>
          ) : rosterParticipants.length === 0 ? (
            <div className="py-16 text-center bg-neutral-50 rounded-xl border border-neutral-200">
              <p className="text-sm font-semibold text-neutral-700">No Volunteers Registered Yet</p>
              <p className="text-xs text-neutral-muted mt-1 max-w-md mx-auto">
                Once volunteers click &quot;Volunteer Now&quot; on their dashboard or the events page, their registrations will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <input
                  type="text"
                  placeholder="Search volunteer by name, phone, email, or companion..."
                  value={rosterSearch}
                  onChange={e => setRosterSearch(e.target.value)}
                  className="w-full sm:max-w-md text-xs sm:text-sm rounded-xl border border-neutral-200 px-3.5 py-2 focus:border-brand-green focus:outline-none"
                />
                <span className="text-xs text-neutral-muted font-medium">
                  Showing {filteredRoster.length} of {rosterParticipants.length} registration(s)
                </span>
              </div>

              <div className="overflow-x-auto border border-neutral-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-neutral-50 text-neutral-600 font-semibold border-b border-neutral-200">
                    <tr>
                      <th className="py-3 px-4">Registrant</th>
                      <th className="py-3 px-4">Contact & Emergency</th>
                      <th className="py-3 px-4">District & Address</th>
                      <th className="py-3 px-4">Registered At</th>
                      <th className="py-3 px-4">Gate Check-In</th>
                      <th className="py-3 px-4">Self Attendance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {filteredRoster.map((p, idx) => {
                      const attendees = Array.isArray(p.attendees) ? p.attendees : [];
                      const accompanying = attendees.filter(a => !a.is_primary);
                      const checkedCount = attendees.length > 0
                        ? attendees.filter(a => a.checked_in).length
                        : (p.status === 'ATTENDED' || p.checked_in ? 1 : 0);
                      const totalCount = attendees.length > 0 ? attendees.length : 1;
                      const primaryAtt = attendees.find(a => a.is_primary) || attendees[0];
                      const anyCheckedIn = checkedCount > 0;
                      const regKey = p.id || idx;
                      const isExpanded = Boolean(expandedCompanionIds[regKey]);

                      return (
                        <Fragment key={regKey}>
                          <tr className="hover:bg-neutral-50/60">
                            <td className="py-3 px-4 font-semibold text-neutral-ink">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span>{p.volunteer_name}</span>
                                {(p.participant_category || primaryAtt?.participant_category) && (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[0.625rem] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                    {p.participant_category || primaryAtt?.participant_category}
                                  </span>
                                )}
                                {accompanying.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => toggleCompanionRow(regKey)}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.625rem] font-bold border transition-colors ${
                                      isExpanded
                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                        : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
                                    }`}
                                    title="View accompanying persons"
                                  >
                                    👥 +{accompanying.length} {isExpanded ? '▲' : '▼'}
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-neutral-600">
                              <div>{p.volunteer_phone || '—'}</div>
                              <div className="text-[0.6875rem] text-neutral-400">{p.volunteer_email || '—'}</div>
                              {p.emergency_phone && (
                                <div className="text-[0.625rem] text-amber-800 font-medium">SOS: {p.emergency_phone}</div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-neutral-600">
                              <div>{p.district || '—'}</div>
                              {p.address && (
                                <div className="text-[0.625rem] text-neutral-400 max-w-[220px]" title={p.address}>
                                  {p.address}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-neutral-500 whitespace-nowrap">
                              {p.registered_at ? new Date(p.registered_at).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' }) : '—'}
                            </td>
                            <td className="py-3 px-4">
                              {anyCheckedIn ? (
                                <div className="space-y-0.5">
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[0.625rem] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                    ✓ Checked In{totalCount > 1 ? ` (${checkedCount}/${totalCount})` : ''}
                                  </span>
                                  {primaryAtt?.checked_in_at && (
                                    <div className="text-[0.625rem] text-neutral-500">
                                      {new Date(primaryAtt.checked_in_at).toLocaleTimeString('en-IN')}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[0.625rem] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                  Pending Gate
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              {rosterAttendance[p.user_id] ? (
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[0.625rem] font-bold ${rosterAttendance[p.user_id] === 'present' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                  {rosterAttendance[p.user_id] === 'present' ? 'Present' : 'Absent'}
                                </span>
                              ) : (
                                <span className="text-[0.6875rem] text-neutral-400">Not marked</span>
                              )}
                            </td>
                          </tr>
                          {isExpanded && accompanying.length > 0 && (
                            <tr key={`${regKey}-companions`} className="bg-indigo-50/40">
                              <td colSpan={6} className="px-4 py-3">
                                <div className="text-[0.6875rem] font-bold uppercase tracking-wider text-indigo-900 mb-2">
                                  Accompanying Persons with {p.volunteer_name} ({accompanying.length})
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                  {accompanying.map((att, ai) => (
                                    <div key={att.ticket_id || ai} className="p-3 rounded-xl bg-white border border-indigo-200 flex items-center justify-between gap-2 text-xs">
                                      <div className="space-y-0.5 min-w-0">
                                        <div className="font-bold text-neutral-ink truncate">
                                          {att.name}
                                          {att.participant_category && (
                                            <span className="ml-1.5 inline-flex px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[0.5625rem] font-semibold border border-emerald-200">
                                              {att.participant_category}
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-neutral-600">📱 {att.phone || '—'}</div>
                                        <div className="text-neutral-500 truncate">✉️ {att.email || '—'}</div>
                                        {att.ticket_id && (
                                          <div className="text-[0.625rem] font-mono text-neutral-400">{att.ticket_id}</div>
                                        )}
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
            </div>
          )}
        </div>
      </div>
    );
  }

  // Full-Page Event Completion Report & PDF (Inline, no pop-up card)
  if (reportModalEvt) {
    return (
      <div className="space-y-6 w-full">
        <div className="bg-white rounded-2xl border border-indigo-200 p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setReportModalEvt(null)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-green-dark hover:underline"
            >
              &larr; Back to Events Workbench
            </button>
            <h2 className="text-xl sm:text-2xl font-bold font-display text-neutral-ink">
              Event Completion Report &amp; PDF
            </h2>
            <p className="text-xs sm:text-sm text-neutral-muted">
              {reportModalEvt.title} &bull; 4 event photographs, overview &amp; attendees roster
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={generatingPdf}
              onClick={handleDownloadPdfReport}
              className="px-4 py-2 text-xs font-bold rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 inline-flex items-center gap-1.5 shadow-xs"
            >
              {generatingPdf ? <Spinner className="w-3.5 h-3.5" /> : '📥'} Download Single PDF Report
            </button>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-brand-green-tint p-5 sm:p-6 shadow-xs space-y-5">
          <div>
            <label className="block text-xs font-bold text-neutral-ink mb-1">
              Complete Event Overview (Start to End) <span className="text-red-500">*</span>
            </label>
            <textarea
              rows={5}
              value={reportOverview}
              onChange={e => setReportOverview(e.target.value)}
              placeholder="Document the highlights, community turnout, activities completed, key impact metrics..."
              className="w-full text-xs sm:text-sm rounded-xl border border-neutral-300 p-3 focus:border-brand-green focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-neutral-ink mb-2">
              4 Event Photographs (URLs or Data URIs)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[0, 1, 2, 3].map(idx => (
                <div key={idx} className="space-y-2">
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
                      className="flex-1 text-xs rounded-lg border border-neutral-300 px-3 py-2 focus:border-brand-green focus:outline-none"
                    />
                    <label className="cursor-pointer shrink-0 px-3 py-2 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-[0.6875rem] font-bold text-neutral-700 border border-neutral-300">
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
                    <div className="relative h-32 w-full rounded-xl overflow-hidden border border-neutral-200 bg-neutral-50 flex items-center justify-center">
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
                        className="absolute top-1.5 right-1.5 bg-black/60 hover:bg-red-600 text-white rounded-full w-6 h-6 flex items-center justify-center text-xs leading-none"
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

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-neutral-100">
            <button
              type="button"
              onClick={() => setReportModalEvt(null)}
              className="px-4 py-2 text-xs font-semibold rounded-xl border border-neutral-200 text-neutral-700 hover:bg-neutral-100"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submittingReport}
              onClick={handleSaveReport}
              className="btn-primary px-6 py-2 text-xs font-bold inline-flex items-center gap-1.5"
            >
              {submittingReport && <Spinner className="w-3.5 h-3.5" />} Save Report
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Full-Page Create / Edit Event Workbench (Item 1)
  if (isModalOpen) {
    const previewUrl = normalizeEventImageUrl(formData.image_url);
    const errCls = (key) => (fieldErrors[key] ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green');
    const errRowCls = (key) => (fieldErrors[key] ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-300 focus:border-brand-green');
    const errText = (key) => fieldErrors[key] && (
      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{fieldErrors[key]}</p>
    );

    return (
      <div className="space-y-6 w-full">
        {/* Top Full-Page Header */}
        <div className="bg-white rounded-2xl border border-brand-green-tint p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-green-dark hover:underline"
            >
              &larr; Back to Events Workbench
            </button>
            <h2 className="text-xl sm:text-2xl font-bold font-display text-neutral-ink">
              {editingId ? 'Edit Event Details' : 'Create New Civic Event'}
            </h2>
            <p className="text-xs sm:text-sm text-neutral-muted">
              Configure event details, mandatory district jurisdiction, organisers, and registration settings.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 text-xs font-semibold rounded-xl border border-neutral-200 text-neutral-700 hover:bg-neutral-100 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>

        <form data-event-form onSubmit={handleSubmitForm} noValidate className="space-y-6">
          {modalError && (
            <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-xs sm:text-sm font-semibold text-red-800">
              {modalError}
            </div>
          )}

          {/* Responsive 2-column Desktop Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Event Core Details & Organisers */}
            <div className="lg:col-span-7 space-y-6">
              <div className="bg-white rounded-2xl border border-brand-green-tint p-5 sm:p-6 shadow-xs space-y-4">
                <h3 className="text-sm font-bold uppercase tracking-wider text-brand-green-dark border-b border-neutral-100 pb-2">
                  1. Event Information
                </h3>

                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Event Title <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Pasumai Tamil Nadu Tree Plantation Drive"
                    value={formData.title}
                    onChange={e => {
                      clearFieldError('title');
                      setFormData({ ...formData, title: e.target.value });
                    }}
                    onBlur={() => validateSingleField('title')}
                    aria-invalid={fieldErrors.title ? 'true' : 'false'}
                    className={`w-full rounded-lg border px-3 py-2.5 text-sm focus:outline-none focus:ring-1 ${errCls('title')}`}
                  />
                  {errText('title')}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Event Category <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={formData.category}
                      onChange={e => {
                        clearFieldError('category');
                        setFormData({ ...formData, category: e.target.value });
                      }}
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${errCls('category')}`}
                    >
                      {CATEGORIES.filter(c => c !== 'All Categories').map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    {errText('category')}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      TNV Department <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={formData.department}
                      onChange={e => {
                        clearFieldError('department');
                        setFormData({ ...formData, department: e.target.value, wing: e.target.value });
                      }}
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${errCls('department')}`}
                    >
                      {DEPARTMENTS.filter(d => d !== 'All Departments').map(d => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                    {errText('department')}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Description &amp; Volunteer Agenda <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    rows={4}
                    required
                    placeholder="Detail the operational plan, volunteer tasks, gathering guidelines (min 10 characters)..."
                    value={formData.description}
                    onChange={e => {
                      clearFieldError('description');
                      setFormData({ ...formData, description: e.target.value });
                    }}
                    onBlur={() => validateSingleField('description')}
                    aria-invalid={fieldErrors.description ? 'true' : 'false'}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${errCls('description')}`}
                  />
                  {errText('description')}
                </div>
              </div>

              {/* Organisers Section (Min 2 required, Autocomplete from TNV Members) */}
              <div className="bg-white rounded-2xl border border-brand-green-tint p-5 sm:p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b border-neutral-100 pb-2">
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-wider text-brand-green-dark">
                      2. Event Organisers (Min. 2 required) <span className="text-red-500">*</span>
                    </h3>
                    <p className="text-[0.6875rem] text-neutral-muted mt-0.5">
                      Type a member&apos;s name to auto-fill all organiser fields from the TNV directory, or enter manually.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFormData({
                      ...formData,
                      organisers: [...formData.organisers, { name: '', designation: 'Co-Organiser', phone: '', email: '', user_id: '' }]
                    })}
                    className="text-xs font-bold text-brand-green hover:underline shrink-0"
                  >
                    + Add Organiser
                  </button>
                </div>

                {errText('organisers')}

                <div className="space-y-3">
                  {formData.organisers.map((person, index) => (
                    <div key={index} className="p-3.5 rounded-xl border border-neutral-200 bg-neutral-50/60 space-y-2.5">
                      <div className="flex items-center justify-between text-[0.6875rem] font-bold text-neutral-500">
                        <span>Organiser #{index + 1}</span>
                        {formData.organisers.length > 2 && (
                          <button
                            type="button"
                            onClick={() => {
                              setFieldErrors({});
                              setFormData({
                                ...formData,
                                organisers: formData.organisers.filter((_, i) => i !== index)
                              });
                            }}
                            className="text-red-600 hover:text-red-800"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[0.6875rem] font-semibold text-neutral-600 mb-1">Full Name *</label>
                          <OrganiserSearchInput
                            required
                            value={person.name}
                            onChange={val => {
                              clearFieldError(`organisers.${index}.name`);
                              clearFieldError('organisers');
                              const updated = [...formData.organisers];
                              updated[index] = { ...updated[index], name: val };
                              setFormData({ ...formData, organisers: updated });
                            }}
                            onSelectMember={member => {
                              clearFieldError(`organisers.${index}.name`);
                              clearFieldError(`organisers.${index}.phone`);
                              clearFieldError(`organisers.${index}.email`);
                              clearFieldError('organisers');
                              const updated = [...formData.organisers];
                              updated[index] = {
                                ...updated[index],
                                name: member.name || '',
                                designation: member.designation || updated[index].designation || (index === 0 ? 'Lead Coordinator' : 'Co-Organiser'),
                                phone: member.phone || updated[index].phone || '',
                                email: member.email || updated[index].email || '',
                                user_id: member.id || ''
                              };
                              setFormData({ ...formData, organisers: updated });
                            }}
                          />
                          {errText(`organisers.${index}.name`)}
                        </div>
                        <div>
                          <label className="block text-[0.6875rem] font-semibold text-neutral-600 mb-1">Role / Designation</label>
                          <input
                            type="text"
                            placeholder="Role / Designation (e.g. Field Lead)"
                            value={person.designation}
                            onChange={e => {
                              const updated = [...formData.organisers];
                              updated[index] = { ...updated[index], designation: e.target.value };
                              setFormData({ ...formData, organisers: updated });
                            }}
                            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs bg-white focus:border-brand-green focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[0.6875rem] font-semibold text-neutral-600 mb-1">Phone Number (10-digit) *</label>
                          <input
                            type="tel"
                            placeholder="10-digit Indian mobile *"
                            value={person.phone || ''}
                            onChange={e => {
                              clearFieldError(`organisers.${index}.phone`);
                              clearFieldError('organisers');
                              const updated = [...formData.organisers];
                              updated[index] = { ...updated[index], phone: e.target.value };
                              setFormData({ ...formData, organisers: updated });
                            }}
                            onBlur={() => validateSingleField(`organisers.${index}.phone`)}
                            aria-invalid={fieldErrors[`organisers.${index}.phone`] ? 'true' : 'false'}
                            className={`w-full rounded-lg border px-2.5 py-1.5 text-xs bg-white focus:outline-none ${errRowCls(`organisers.${index}.phone`)}`}
                          />
                          {errText(`organisers.${index}.phone`)}
                        </div>
                        <div>
                          <label className="block text-[0.6875rem] font-semibold text-neutral-600 mb-1">Email ID</label>
                          <input
                            type="email"
                            placeholder="organiser@example.com"
                            value={person.email || ''}
                            onChange={e => {
                              clearFieldError(`organisers.${index}.email`);
                              const updated = [...formData.organisers];
                              updated[index] = { ...updated[index], email: e.target.value };
                              setFormData({ ...formData, organisers: updated });
                            }}
                            onBlur={() => validateSingleField(`organisers.${index}.email`)}
                            aria-invalid={fieldErrors[`organisers.${index}.email`] ? 'true' : 'false'}
                            className={`w-full rounded-lg border px-2.5 py-1.5 text-xs bg-white focus:outline-none ${errRowCls(`organisers.${index}.email`)}`}
                          />
                          {errText(`organisers.${index}.email`)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Column: Location, Schedule, Capacity, Points, Guests */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-white rounded-2xl border border-brand-green-tint p-5 sm:p-6 shadow-xs space-y-4">
                <h3 className="text-sm font-bold uppercase tracking-wider text-brand-green-dark border-b border-neutral-100 pb-2">
                  3. Location &amp; Schedule
                </h3>

                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    District <span className="text-red-500">*</span>
                  </label>
                  <select
                    required
                    value={formData.district}
                    onChange={e => {
                      clearFieldError('district');
                      setFormData({ ...formData, district: e.target.value });
                    }}
                    onBlur={() => validateSingleField('district')}
                    aria-invalid={fieldErrors.district ? 'true' : 'false'}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${errCls('district')}`}
                  >
                    <option value="">-- Select District --</option>
                    {SELECTABLE_DISTRICTS.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                    <option value="Statewide">Statewide / All Districts</option>
                  </select>
                  {errText('district')}
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Specific Venue / Location Address <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Marina Beach Gathering Point, Chennai"
                    value={formData.venue}
                    onChange={e => {
                      clearFieldError('venue');
                      setFormData({ ...formData, venue: e.target.value });
                    }}
                    onBlur={() => validateSingleField('venue')}
                    aria-invalid={fieldErrors.venue ? 'true' : 'false'}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${errCls('venue')}`}
                  />
                  {errText('venue')}
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Location Link (Google Maps)
                  </label>
                  <input
                    type="url"
                    placeholder="https://maps.google.com/?q=..."
                    value={formData.location_url}
                    onChange={e => {
                      clearFieldError('location_url');
                      setFormData({ ...formData, location_url: e.target.value });
                    }}
                    onBlur={() => validateSingleField('location_url')}
                    aria-invalid={fieldErrors.location_url ? 'true' : 'false'}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${errCls('location_url')}`}
                  />
                  {errText('location_url')}
                  <p className="text-[0.6875rem] text-neutral-muted mt-1">Direct map navigation link shown to registered volunteers and attendees.</p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Start Date <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={formData.start_date}
                      onChange={e => {
                        clearFieldError('start_date');
                        clearFieldError('end_date');
                        setFormData({ ...formData, start_date: e.target.value });
                      }}
                      onBlur={() => validateSingleField('start_date')}
                      aria-invalid={fieldErrors.start_date ? 'true' : 'false'}
                      className={`w-full rounded-lg border px-2.5 py-2 text-xs focus:outline-none ${errCls('start_date')}`}
                    />
                    {errText('start_date')}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      End Date
                    </label>
                    <input
                      type="date"
                      value={formData.end_date}
                      onChange={e => {
                        clearFieldError('end_date');
                        clearFieldError('end_time');
                        setFormData({ ...formData, end_date: e.target.value });
                      }}
                      onBlur={() => validateSingleField('end_date')}
                      aria-invalid={fieldErrors.end_date ? 'true' : 'false'}
                      className={`w-full rounded-lg border px-2.5 py-2 text-xs focus:outline-none ${errCls('end_date')}`}
                    />
                    {errText('end_date')}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Start Time
                    </label>
                    <input
                      type="time"
                      value={formData.start_time}
                      onChange={e => {
                        clearFieldError('start_time');
                        clearFieldError('end_time');
                        setFormData({ ...formData, start_time: e.target.value });
                      }}
                      onBlur={() => validateSingleField('start_time')}
                      aria-invalid={fieldErrors.start_time ? 'true' : 'false'}
                      className={`w-full rounded-lg border px-2.5 py-2 text-xs focus:outline-none ${errCls('start_time')}`}
                    />
                    {errText('start_time')}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      End Time
                    </label>
                    <input
                      type="time"
                      value={formData.end_time}
                      onChange={e => {
                        clearFieldError('end_time');
                        setFormData({ ...formData, end_time: e.target.value });
                      }}
                      onBlur={() => validateSingleField('end_time')}
                      aria-invalid={fieldErrors.end_time ? 'true' : 'false'}
                      className={`w-full rounded-lg border px-2.5 py-2 text-xs focus:outline-none ${errCls('end_time')}`}
                    />
                    {errText('end_time')}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-brand-green-tint p-5 sm:p-6 shadow-xs space-y-4">
                <h3 className="text-sm font-bold uppercase tracking-wider text-brand-green-dark border-b border-neutral-100 pb-2">
                  4. Registration Target, Points &amp; Status
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Registration Target / Capacity
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      placeholder="0 for unlimited"
                      value={formData.capacity}
                      onChange={e => {
                        clearFieldError('capacity');
                        setFormData({ ...formData, capacity: e.target.value });
                      }}
                      onBlur={() => validateSingleField('capacity')}
                      aria-invalid={fieldErrors.capacity ? 'true' : 'false'}
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${errCls('capacity')}`}
                    />
                    {errText('capacity')}
                    <p className="mt-1 text-[0.6875rem] text-neutral-muted">0 = Unlimited capacity (capacity is hidden on the public page).</p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Volunteer Completion Points
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={formData.points}
                      onChange={e => {
                        clearFieldError('points');
                        setFormData({ ...formData, points: e.target.value });
                      }}
                      onBlur={() => validateSingleField('points')}
                      aria-invalid={fieldErrors.points ? 'true' : 'false'}
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${errCls('points')}`}
                    />
                    {errText('points')}
                    <p className="mt-1 text-[0.6875rem] text-neutral-muted">Awarded to checked-in volunteers when event completes.</p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Lifecycle Status
                  </label>
                  <select
                    value={formData.status}
                    onChange={e => {
                      clearFieldError('start_date');
                      setFormData({ ...formData, status: e.target.value });
                    }}
                    className="w-full rounded-lg border border-neutral-muted/30 px-3 py-2 text-sm focus:border-brand-green focus:outline-none"
                  >
                    {EVENT_STATUSES.map(st => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-neutral-200 bg-neutral-50 cursor-pointer hover:bg-neutral-100/70 transition-colors">
                  <input
                    type="checkbox"
                    checked={Boolean(formData.show_average_rating)}
                    onChange={e => setFormData({ ...formData, show_average_rating: e.target.checked })}
                    className="mt-0.5 rounded border-neutral-300 text-brand-green focus:ring-brand-green"
                  />
                  <span className="text-xs leading-snug">
                    <strong className="block text-neutral-ink">Show average star rating on public Events page</strong>
                    <span className="text-neutral-muted text-[0.6875rem]">
                      Hidden by default when an event is created. Enable when you want visitors to see collected checkout star ratings.
                    </span>
                  </span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 mb-1">
                      Scanner Desk Username <span className="font-normal text-neutral-muted">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={formData.scanner_username || ''}
                      onChange={e => setFormData({ ...formData, scanner_username: e.target.value })}
                      placeholder="Auto-generated if blank"
                      className="w-full px-3 py-2 rounded-xl border border-neutral-300 text-sm focus:ring-2 focus:ring-brand-green focus:border-brand-green"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 mb-1">
                      Scanner Desk Password <span className="font-normal text-neutral-muted">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={formData.scanner_password || ''}
                      onChange={e => setFormData({ ...formData, scanner_password: e.target.value })}
                      placeholder="Auto-generated if blank"
                      className="w-full px-3 py-2 rounded-xl border border-neutral-300 text-sm focus:ring-2 focus:ring-brand-green focus:border-brand-green"
                    />
                  </div>
                </div>
              </div>

              {/* Special Guests Section */}
              <div className="bg-white rounded-2xl border border-brand-green-tint p-5 sm:p-6 shadow-xs space-y-3">
                <div className="flex items-center justify-between border-b border-neutral-100 pb-2">
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-wider text-brand-green-dark">
                      5. Special Guests &amp; Dignitaries
                    </h3>
                    <p className="text-[0.6875rem] text-neutral-muted">
                      Highlighted with Name, Designation, and Organization.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFormData({
                      ...formData,
                      guests: [...formData.guests, { name: '', designation: '', organization: '' }]
                    })}
                    className="text-xs font-bold text-brand-green hover:underline"
                  >
                    + Add Guest
                  </button>
                </div>

                <div className="space-y-2">
                  {formData.guests.map((guest, index) => (
                    <div key={index} className="space-y-1">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center bg-neutral-50/60 p-2.5 rounded-xl border border-neutral-200">
                        <input
                          type="text"
                          placeholder="Guest Name"
                          value={guest.name}
                          onChange={e => {
                            clearFieldError(`guests.${index}.name`);
                            const updated = [...formData.guests];
                            updated[index].name = e.target.value;
                            setFormData({ ...formData, guests: updated });
                          }}
                          onBlur={() => validateSingleField(`guests.${index}.name`)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs bg-white focus:outline-none ${errRowCls(`guests.${index}.name`)}`}
                        />
                        <input
                          type="text"
                          placeholder="Designation"
                          value={guest.designation}
                          onChange={e => {
                            const updated = [...formData.guests];
                            updated[index].designation = e.target.value;
                            setFormData({ ...formData, guests: updated });
                          }}
                          className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs bg-white"
                        />
                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder="Organization"
                            value={guest.organization}
                            onChange={e => {
                              const updated = [...formData.guests];
                              updated[index].organization = e.target.value;
                              setFormData({ ...formData, guests: updated });
                            }}
                            className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs bg-white flex-1 min-w-0"
                          />
                          {formData.guests.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                clearFieldError(`guests.${index}.name`);
                                setFormData({
                                  ...formData,
                                  guests: formData.guests.filter((_, i) => i !== index)
                                });
                              }}
                              className="text-red-500 font-bold px-1.5 hover:text-red-700"
                            >
                              &times;
                            </button>
                          )}
                        </div>
                      </div>
                      {errText(`guests.${index}.name`)}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 6. Event Banner Attach Link + Image Upload at Bottom (Item 4) */}
          <div className="bg-white rounded-2xl border border-brand-green-tint p-5 sm:p-6 shadow-xs space-y-4">
            <div className="border-b border-neutral-100 pb-2">
              <h3 className="text-sm font-bold uppercase tracking-wider text-brand-green-dark">
                6. Event Banner / Cover Image
              </h3>
              <p className="text-[0.6875rem] text-neutral-muted mt-0.5">
                Paste any image URL (including public Google Drive share links) or upload an image file directly.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-8 space-y-3">
                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Event Banner / Picture URL
                  </label>
                  <input
                    type="text"
                    placeholder="https://drive.google.com/file/d/.../view or direct image URL"
                    value={formData.image_url}
                    onChange={e => {
                      clearFieldError('image_url');
                      setFormData({ ...formData, image_url: e.target.value });
                    }}
                    onBlur={() => {
                      const norm = normalizeEventImageUrl(formData.image_url);
                      const next = norm !== formData.image_url ? { ...formData, image_url: norm } : formData;
                      if (norm !== formData.image_url) setFormData(next);
                      validateSingleField('image_url', next);
                    }}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${errCls('image_url')}`}
                  />
                  {errText('image_url')}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-green-tint text-brand-green-dark hover:bg-emerald-100 border border-brand-green/30 text-xs font-bold transition-colors">
                    <span>📁 Upload Image File</span>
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
                          setFormData(prev => ({ ...prev, image_url: dataUri }));
                        } catch (err) {
                          setModalError('Failed to process uploaded image: ' + err.message);
                        }
                      }}
                    />
                  </label>

                  {formData.image_url && (
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, image_url: '' }))}
                      className="px-3 py-2 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 border border-red-200 transition-colors"
                    >
                      Remove Banner
                    </button>
                  )}
                </div>
              </div>

              <div className="lg:col-span-4">
                {previewUrl ? (
                  <div className="h-36 w-full rounded-xl overflow-hidden border border-neutral-200 bg-neutral-50 flex items-center justify-center">
                    <img
                      key={previewUrl}
                      src={previewUrl}
                      alt="Event Banner Preview"
                      className="w-full h-full object-cover"
                      onError={e => handleEventImageError(e, formData.image_url)}
                    />
                  </div>
                ) : (
                  <div className="h-36 w-full rounded-xl border border-dashed border-neutral-300 bg-neutral-50 flex flex-col items-center justify-center text-xs text-neutral-400">
                    <span>No banner selected</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Action Bar */}
          <div className="bg-white rounded-2xl border border-brand-green-tint p-4 sm:px-6 flex items-center justify-end gap-3 shadow-xs">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-5 py-2.5 text-xs font-semibold rounded-xl text-neutral-700 hover:bg-neutral-100 border border-neutral-200 transition-colors"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary px-6 py-2.5 text-xs sm:text-sm font-bold shadow-sm inline-flex items-center gap-2"
            >
              {submitting && <Spinner className="w-4 h-4" />}
              {editingId ? 'Save Event Changes' : 'Create & Publish Event'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Toast Alert */}
      {successMsg && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 shadow-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            {successMsg}
          </div>
          <button onClick={() => setSuccessMsg('')} className="text-emerald-700 hover:text-emerald-900 text-xs">Dismiss</button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-900 shadow-sm flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError('')} className="text-red-700 hover:text-red-900 text-xs">Dismiss</button>
        </div>
      )}

      {detailEvent ? (() => {
        const badge = STATUS_BADGES[detailEvent.status] || STATUS_BADGES.Draft;
        const isUpdatingThis = updatingStatusId === detailEvent.id;
        return (
          <div className="space-y-6 animate-fade-in">
            {/* Inline Page Top Header & Primary Actions */}
            <div className="bg-white rounded-2xl border border-brand-green-tint p-5 sm:p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setDetailEventId(null)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-green-dark hover:underline"
                >
                  &larr; Back to Events Workbench
                </button>
                <span className="text-xs text-neutral-muted font-mono">{detailEvent.id}</span>
              </div>

              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="space-y-2 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${badge.bg} ${badge.text} ${badge.border}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
                      {detailEvent.status}
                    </span>

                    {['upcoming', 'live'].includes(eventPhase(detailEvent)) && (detailEvent.status === 'Published' || detailEvent.status === 'Ongoing') && (
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${PHASE_BADGES[eventPhase(detailEvent)].bg} ${PHASE_BADGES[eventPhase(detailEvent)].text} ${PHASE_BADGES[eventPhase(detailEvent)].border}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${PHASE_BADGES[eventPhase(detailEvent)].dot}`} />
                        {PHASE_BADGES[eventPhase(detailEvent)].label}
                      </span>
                    )}

                    <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-medium bg-neutral-100 text-neutral-700">
                      📍 {detailEvent.district}
                    </span>

                    <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-medium bg-brand-green-tint text-brand-green-dark">
                      🏛️ {detailEvent.department || detailEvent.wing}
                    </span>
                  </div>

                  <h2 className={`text-xl sm:text-2xl font-bold font-display leading-snug ${
                    detailEvent.status === 'Completed' ? 'line-through text-neutral-500' : 'text-neutral-ink'
                  }`}>
                    {detailEvent.title}
                  </h2>
                </div>

                {/* Management Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenRoster(detailEvent)}
                    className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-all inline-flex items-center gap-1.5 shadow-xs"
                    title="Open Participants Roster, Excel Template / Import & Export Data"
                  >
                    📊 Participants &amp; Data ({detailEvent.registered_count || 0})
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenReport(detailEvent)}
                    className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-all inline-flex items-center gap-1.5 shadow-xs"
                    title="View or upload 4-photo completion report and generate PDF"
                  >
                    📄 Report {detailEvent.completion_report ? '✓' : ''}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenEdit(detailEvent)}
                    className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-800 transition-all"
                  >
                    Edit Details
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeleteId(detailEvent.id)}
                    className="px-3.5 py-2 text-xs font-semibold rounded-xl text-red-600 hover:bg-red-50 border border-red-200 transition-all"
                    title="Delete Event"
                  >
                    Delete
                  </button>
                </div>
              </div>

              {/* Lifecycle Transition Controls */}
              <div className="pt-3 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[0.6875rem] font-bold text-neutral-muted uppercase tracking-wider">
                    Transition:
                  </span>

                  {detailEvent.status === 'Draft' && (
                    <button
                      type="button"
                      disabled={isUpdatingThis}
                      onClick={() => handleStatusChange(detailEvent.id, 'Published')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 shadow-xs transition-all"
                    >
                      Publish Event
                    </button>
                  )}

                  {detailEvent.status === 'Published' && (
                    <button
                      type="button"
                      disabled={isUpdatingThis}
                      onClick={() => handleStatusChange(detailEvent.id, 'Ongoing')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs transition-all"
                    >
                      Start Drive (Ongoing)
                    </button>
                  )}

                  {detailEvent.status === 'Ongoing' && (
                    <button
                      type="button"
                      disabled={isUpdatingThis}
                      onClick={() => handleStatusChange(detailEvent.id, 'Completed')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-purple-600 text-white hover:bg-purple-700 shadow-xs transition-all"
                    >
                      Mark Completed
                    </button>
                  )}

                  {detailEvent.status === 'Completed' && (
                    <>
                      <span className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-300">
                        ✓ Completed
                      </span>
                      <button
                        type="button"
                        disabled={isUpdatingThis}
                        onClick={() => handleStatusChange(detailEvent.id, 'Ongoing')}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg text-neutral-700 hover:bg-neutral-100 border border-neutral-200 transition-all"
                      >
                        Reopen Drive
                      </button>
                    </>
                  )}

                  {detailEvent.status !== 'Cancelled' && detailEvent.status !== 'Completed' && (
                    <button
                      type="button"
                      disabled={isUpdatingThis}
                      onClick={() => handleStatusChange(detailEvent.id, 'Cancelled')}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg text-red-700 hover:bg-red-50 border border-red-200 transition-all"
                    >
                      Cancel
                    </button>
                  )}

                  {detailEvent.status === 'Cancelled' && (
                    <button
                      type="button"
                      disabled={isUpdatingThis}
                      onClick={() => handleStatusChange(detailEvent.id, 'Draft')}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg text-neutral-700 hover:bg-neutral-100 border border-neutral-200 transition-all"
                    >
                      Reset to Draft
                    </button>
                  )}

                  <select
                    disabled={isUpdatingThis}
                    value={detailEvent.status}
                    onChange={e => handleStatusChange(detailEvent.id, e.target.value)}
                    className="rounded-lg border border-neutral-muted/30 px-2.5 py-1.5 text-xs text-neutral-ink bg-white focus:outline-none"
                  >
                    {EVENT_STATUSES.map(st => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => handleToggleRatingVisibility(detailEvent)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all inline-flex items-center gap-1.5 ${
                      detailEvent.show_average_rating
                        ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                        : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                    }`}
                    title="Control whether the average star rating is visible on the public Events page"
                  >
                    <span>
                      {detailEvent.show_average_rating ? '★ Public Rating: Visible' : '☆ Public Rating: Hidden'}
                    </span>
                    {detailEvent.average_rating && (
                      <span className="text-[0.6875rem] font-bold opacity-80">
                        ({detailEvent.average_rating} · {detailEvent.rating_count || 1})
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* Member Proposal Review Banner */}
              {detailEvent.status === 'Pending Approval' && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="text-xs text-amber-900">
                    <span className="font-bold">Event Proposal submitted by: </span>
                    <span className="font-semibold">{detailEvent.created_by_name || 'Registered Member'}</span>
                    {detailEvent.created_by_email && <span className="text-amber-800"> ({detailEvent.created_by_email})</span>}
                    <p className="text-[0.6875rem] text-amber-700 mt-0.5">
                      Approving publishes the event to the public landing page and generates scanner credentials for organizers.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={reviewingId === detailEvent.id}
                      onClick={() => handleApproveProposal(detailEvent)}
                      className="px-4 py-2 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs inline-flex items-center gap-1 transition-all"
                    >
                      {reviewingId === detailEvent.id ? <Spinner className="w-3 h-3" /> : '✓'} Approve &amp; Publish
                    </button>
                    <button
                      type="button"
                      disabled={reviewingId === detailEvent.id}
                      onClick={() => {
                        setRejectModalEvt(detailEvent);
                        setRejectReason('');
                      }}
                      className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-red-100 text-red-700 hover:bg-red-200 transition-all"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}

              {/* Rejection notice banner */}
              {detailEvent.status === 'Rejected' && detailEvent.rejection_reason && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                  <span className="font-bold">Rejection Reason: </span> {detailEvent.rejection_reason}
                </div>
              )}

              {/* Scanner Desk & Checkout strip for Published/Ongoing */}
              {(detailEvent.status === 'Published' || detailEvent.status === 'Ongoing') && detailEvent.scanner_username && (
                <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs flex-wrap">
                    <span className="font-bold text-neutral-700">📱 QR Scanner:</span>
                    <span className="font-mono bg-white px-2.5 py-1 rounded border border-neutral-200 text-neutral-800">
                      User: <strong>{detailEvent.scanner_username}</strong>
                    </span>
                    <span className="font-mono bg-white px-2.5 py-1 rounded border border-neutral-200 text-neutral-800">
                      Pass: <strong>{detailEvent.scanner_password}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(`Event: ${detailEvent.title}\nScanner User: ${detailEvent.scanner_username}\nScanner Pass: ${detailEvent.scanner_password}`);
                        showToast('Scanner credentials copied!');
                      }}
                      className="text-xs font-bold text-brand-green hover:underline ml-1"
                    >
                      Copy
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleCheckout(detailEvent)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all ${
                      detailEvent.is_checkout_open
                        ? 'bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-200'
                        : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                    }`}
                    title="When open, attendees can check out with rating & feedback to get certificate"
                  >
                    {detailEvent.is_checkout_open ? '🔓 Checkout Open' : '🔒 Open Checkout'}
                  </button>
                </div>
              )}
            </div>

            {/* Event Details Body Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-6">
                <div className="bg-white rounded-2xl border border-brand-green-tint overflow-hidden shadow-xs">
                  {(detailEvent.image_url || detailEvent.banner_url) && (
                    <div className="relative w-full max-h-[540px] bg-neutral-900 border-b border-neutral-100 overflow-hidden flex items-center justify-center">
                      <img
                        src={normalizeEventImageUrl(detailEvent.image_url || detailEvent.banner_url)}
                        alt=""
                        aria-hidden="true"
                        className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-45"
                      />
                      <img
                        src={normalizeEventImageUrl(detailEvent.image_url || detailEvent.banner_url)}
                        alt={detailEvent.title}
                        className="relative z-10 w-full max-h-[540px] object-contain"
                        onError={e => handleEventImageError(e, detailEvent.image_url || detailEvent.banner_url)}
                      />
                    </div>
                  )}
                  <div className="p-5 sm:p-6 space-y-4">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-brand-green-dark mb-1.5">
                        Event Description &amp; Agenda
                      </h3>
                      <p className="whitespace-pre-line text-sm text-neutral-700 leading-relaxed">
                        {detailEvent.description || 'No description provided.'}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-neutral-50 rounded-xl border border-neutral-100 text-xs">
                      <div>
                        <span className="font-bold text-neutral-muted block mb-0.5">Date &amp; Time</span>
                        <span className="font-semibold text-neutral-ink">
                          {detailEvent.start_date}
                          {detailEvent.end_date && detailEvent.end_date !== detailEvent.start_date ? ` to ${detailEvent.end_date}` : ''}{' '}
                          ({detailEvent.start_time} - {detailEvent.end_time})
                        </span>
                      </div>
                      <div>
                        <span className="font-bold text-neutral-muted block mb-0.5">Venue</span>
                        <span className="font-semibold text-neutral-ink">{detailEvent.venue}</span>
                      </div>
                      <div>
                        <span className="font-bold text-neutral-muted block mb-0.5">Registrations &amp; Check-In</span>
                        <span className="font-semibold text-brand-green-dark">
                          👥 {detailEvent.registered_count || 0}{detailEvent.capacity > 0 ? ` / ${detailEvent.capacity}` : ''} Registered
                        </span>
                        <span className="mx-1.5 text-neutral-400">•</span>
                        <span className="font-semibold text-emerald-700">✓ {detailEvent.checked_in_count || 0} Checked In</span>
                      </div>
                      <div>
                        <span className="font-bold text-neutral-muted block mb-0.5">Volunteer Completion Points</span>
                        <span className="font-semibold text-neutral-ink">{detailEvent.points ?? 50} pts</span>
                      </div>
                      {detailEvent.location_url && (
                        <div className="sm:col-span-2 pt-2 border-t border-neutral-200">
                          <a
                            href={detailEvent.location_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-brand-green hover:underline font-semibold"
                          >
                            📍 Open Map Location &rarr;
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 space-y-6">
                {/* Organisers Card */}
                <div className="bg-white rounded-2xl border border-brand-green-tint p-5 sm:p-6 shadow-xs space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-brand-green-dark border-b border-neutral-100 pb-2">
                    Official Event Organisers
                  </h3>
                  {Array.isArray(detailEvent.organisers) && detailEvent.organisers.length > 0 ? (
                    <div className="space-y-2.5">
                      {detailEvent.organisers.map((org, i) => (
                        <div key={i} className="p-3 rounded-xl bg-neutral-50 border border-neutral-200/70 text-xs space-y-1">
                          <div className="font-bold text-neutral-ink">
                            {org.name}{' '}
                            {org.designation && (
                              <span className="font-normal text-neutral-500">({org.designation})</span>
                            )}
                          </div>
                          <div className="font-mono text-neutral-700">📱 {org.phone || 'N/A'}</div>
                          {org.email && <div className="text-neutral-500 break-all">✉️ {org.email}</div>}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-neutral-500">No organiser details listed.</p>
                  )}
                </div>

                {/* Special Guests Card */}
                {Array.isArray(detailEvent.guests) && detailEvent.guests.some(g => g.name) && (
                  <div className="bg-white rounded-2xl border border-brand-green-tint p-5 sm:p-6 shadow-xs space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-900 border-b border-neutral-100 pb-2">
                      🌟 Special Guests &amp; Dignitaries
                    </h3>
                    <div className="space-y-2">
                      {detailEvent.guests.filter(g => g.name).map((g, i) => (
                        <div key={i} className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs">
                          <div className="font-bold text-emerald-950">{g.name}</div>
                          <div className="text-emerald-800 mt-0.5">
                            {g.designation || 'Honored Guest'}{g.organization ? `, ${g.organization}` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })() : (
        <>
      {/* Top Banner & Primary Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-brand-green-tint shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-block rounded-full bg-brand-green-tint px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-brand-green-dark">
              Lifecycle Coordination
            </span>
            <span className="text-xs text-neutral-muted">• 38 Districts & State Secretariat</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-neutral-ink mt-1">
            TNV Event Management Workbench
          </h2>
          <p className="text-xs sm:text-sm text-neutral-muted mt-0.5">
            Coordinate public drives, volunteer rallies, workshops, and monitor lifecycle transitions from Draft to Completion.
          </p>
        </div>
        <button
          onClick={handleOpenCreate}
          className="btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold shadow-sm shrink-0"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v16m8-8H4" />
          </svg>
          Create New Event
        </button>
      </div>

      {/* Status Metrics Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          { label: 'All Events', count: metrics.total, key: 'all', color: 'border-brand-green-tint bg-white text-neutral-ink' },
          { label: 'Pending Approval', count: metrics.pending, key: 'Pending Approval', color: 'border-amber-300 bg-amber-50 text-amber-900', pulse: metrics.pending > 0 },
          { label: 'Ongoing', count: metrics.ongoing, key: 'Ongoing', color: 'border-emerald-200 bg-emerald-50 text-emerald-900', pulse: true },
          { label: 'Published', count: metrics.published, key: 'Published', color: 'border-blue-200 bg-blue-50 text-blue-900' },
          { label: 'Drafts', count: metrics.draft, key: 'Draft', color: 'border-neutral-muted/20 bg-neutral-50 text-neutral-800' },
          { label: 'Completed', count: metrics.completed, key: 'Completed', color: 'border-purple-200 bg-purple-50 text-purple-900' },
          { label: 'Cancelled', count: metrics.cancelled, key: 'Cancelled', color: 'border-red-200 bg-red-50 text-red-900' }
        ].map(m => (
          <button
            key={m.key}
            onClick={() => setStatusFilter(m.key)}
            className={`p-3.5 rounded-xl border text-left transition-all ${m.color} ${
              statusFilter.toLowerCase() === m.key.toLowerCase() ? 'ring-2 ring-brand-green shadow-sm' : 'hover:shadow-xs'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-neutral-muted">{m.label}</span>
              {m.pulse && <span className="h-2 w-2 rounded-full bg-emerald-500 animate-ping" />}
            </div>
            <p className="text-2xl font-bold font-display mt-1">{m.count}</p>
          </button>
        ))}
      </div>

      {/* Filters and Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-brand-green-tint shadow-xs flex flex-col md:flex-row gap-3 items-stretch md:items-center">
        {/* Search */}
        <div className="relative flex-1">
          <input
            type="text"
            placeholder="Search events by title, district, venue, or agenda..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full rounded-lg border border-neutral-muted/30 pl-9 pr-4 py-2 text-sm focus:border-brand-green focus:outline-none focus:ring-1 focus:ring-brand-green"
          />
          <svg className="w-4 h-4 text-neutral-muted absolute left-3 top-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </div>

        {/* Status Dropdown */}
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          className="rounded-lg border border-neutral-muted/30 px-3 py-2 text-sm text-neutral-ink focus:border-brand-green focus:outline-none"
        >
          <option value="all">All Statuses ({metrics.total})</option>
          <option value="Pending Approval">Pending Approval ({metrics.pending})</option>
          <option value="Ongoing">Ongoing ({metrics.ongoing})</option>
          <option value="Published">Published ({metrics.published})</option>
          <option value="Draft">Drafts ({metrics.draft})</option>
          <option value="Completed">Completed ({metrics.completed})</option>
          <option value="Cancelled">Cancelled ({metrics.cancelled})</option>
        </select>

        {/* District Dropdown */}
        <select
          value={districtFilter}
          onChange={e => setDistrictFilter(e.target.value)}
          className="rounded-lg border border-neutral-muted/30 px-3 py-2 text-sm text-neutral-ink focus:border-brand-green focus:outline-none"
        >
          {TN_DISTRICTS.map(d => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>

        {/* Wing Dropdown */}
        <select
          value={wingFilter}
          onChange={e => setWingFilter(e.target.value)}
          className="rounded-lg border border-neutral-muted/30 px-3 py-2 text-sm text-neutral-ink focus:border-brand-green focus:outline-none"
        >
          {WINGS.map(w => (
            <option key={w} value={w}>{w}</option>
          ))}
        </select>

        {(statusFilter !== 'all' || districtFilter !== 'all' || wingFilter !== 'all' || searchQuery) && (
          <button
            onClick={() => {
              setStatusFilter('all');
              setDistrictFilter('all');
              setWingFilter('all');
              setSearchQuery('');
            }}
            className="px-3 py-2 text-xs font-semibold text-brand-green hover:underline shrink-0"
          >
            Clear Filters
          </button>
        )}
      </div>

      {/* Events Table / Cards */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-brand-green-tint p-12 text-center">
          <Spinner className="mx-auto h-8 w-8 text-brand-green" />
          <p className="mt-3 text-sm text-neutral-muted">Loading TNV events repository...</p>
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="bg-white rounded-2xl border border-brand-green-tint p-12 text-center">
          <div className="w-12 h-12 rounded-full bg-brand-green-tint text-brand-green mx-auto flex items-center justify-center mb-3">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>
          <h3 className="font-bold text-neutral-ink text-base font-display">No Events Found</h3>
          <p className="text-xs text-neutral-muted mt-1 max-w-sm mx-auto">
            No events match your current filter settings. Adjust your filters or click "Create New Event" to publish a new one.
          </p>
          <button
            onClick={handleOpenCreate}
            className="btn-primary mt-4 px-4 py-2 text-xs font-semibold"
          >
            Create Event
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="text-xs font-semibold text-neutral-muted px-1">
            Showing {filteredEvents.length} of {events.length} total events
          </div>

          <div className="grid grid-cols-1 gap-4">
            {filteredEvents.map(evt => {
              const badge = STATUS_BADGES[evt.status] || STATUS_BADGES.Draft;

              return (
                <div
                  key={evt.id}
                  onClick={() => setDetailEventId(evt.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDetailEventId(evt.id);
                    }
                  }}
                  className="bg-white rounded-2xl border border-brand-green-tint p-5 shadow-xs hover:shadow-md hover:border-brand-green/50 transition-all cursor-pointer flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between group"
                >
                  {/* Clean Event Card Summary */}
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${badge.bg} ${badge.text} ${badge.border}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
                        {evt.status}
                      </span>

                      {['upcoming', 'live'].includes(eventPhase(evt)) && (evt.status === 'Published' || evt.status === 'Ongoing') && (
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${PHASE_BADGES[eventPhase(evt)].bg} ${PHASE_BADGES[eventPhase(evt)].text} ${PHASE_BADGES[eventPhase(evt)].border}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${PHASE_BADGES[eventPhase(evt)].dot}`} />
                          {PHASE_BADGES[eventPhase(evt)].label}
                        </span>
                      )}

                      <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-medium bg-neutral-100 text-neutral-700">
                        📍 {evt.district}
                      </span>

                      <span className="inline-block px-2.5 py-0.5 rounded-md text-xs font-medium bg-brand-green-tint text-brand-green-dark">
                        🏛️ {evt.department || evt.wing}
                      </span>

                      <span className="text-xs text-neutral-muted font-mono">
                        {evt.id}
                      </span>
                    </div>

                    <div className="flex items-start gap-3">
                      {(evt.image_url || evt.banner_url) && (
                        <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0 border border-neutral-200 hidden sm:block">
                          <img
                            src={normalizeEventImageUrl(evt.image_url || evt.banner_url)}
                            alt={evt.title}
                            className="w-full h-full object-cover"
                            onError={e => handleEventImageError(e, evt.image_url || evt.banner_url)}
                          />
                        </div>
                      )}
                      <div>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setDetailEventId(evt.id);
                          }}
                          className={`text-left text-base sm:text-lg font-bold font-display leading-snug group-hover:text-brand-green-dark group-hover:underline transition-colors ${
                            evt.status === 'Completed' ? 'line-through text-neutral-500' : 'text-neutral-ink'
                          }`}
                        >
                          {evt.title}
                        </button>

                        {evt.description && (
                          <p className="text-xs sm:text-sm text-neutral-muted line-clamp-2 leading-relaxed mt-0.5">
                            {evt.description}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Metadata strip */}
                    <div className="flex flex-wrap items-center gap-y-1 gap-x-4 text-xs text-neutral-muted pt-1">
                      <span className="inline-flex items-center gap-1">
                        📅 {evt.start_date} {evt.end_date && evt.end_date !== evt.start_date ? `to ${evt.end_date}` : ''}
                      </span>

                      <span className="inline-flex items-center gap-1">
                        🕒 {evt.start_time} - {evt.end_time}
                      </span>

                      <span className="inline-flex items-center gap-1">
                        📍 {evt.venue}
                      </span>

                      <span className="inline-flex items-center gap-1 font-semibold text-brand-green-dark">
                        👥 {evt.registered_count || 0}{evt.capacity > 0 ? ` / ${evt.capacity}` : ''} Registered
                      </span>

                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                        ✓ {evt.checked_in_count || 0} Checked In
                      </span>

                      {evt.average_rating && (
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.6875rem] font-bold border ${
                          evt.show_average_rating
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-neutral-100 text-neutral-600 border-neutral-200'
                        }`}>
                          ★ {evt.average_rating} ({evt.rating_count || 1}) · {evt.show_average_rating ? 'Visible' : 'Hidden'}
                        </span>
                      )}
                    </div>
                  </div>

                  <span className="text-xs font-bold text-brand-green-dark shrink-0 inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                    Open &amp; Manage &rarr;
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
        </>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {deleteId && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs p-3 sm:p-4 flex items-center justify-center animate-fade-in">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-red-200 text-center my-auto">
            <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 mx-auto flex items-center justify-center mb-3">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </div>
            <h4 className="font-bold text-neutral-ink text-base font-display">Delete Event?</h4>
            <p className="text-xs text-neutral-muted mt-1">
              Are you sure you want to remove this event from the system? This action cannot be undone.
            </p>
            <div className="flex items-center justify-center gap-3 mt-5">
              <button
                onClick={() => setDeleteId(null)}
                disabled={deleting}
                className="px-4 py-2 text-xs font-semibold rounded-lg text-neutral-600 hover:bg-neutral-100"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 inline-flex items-center gap-1.5"
              >
                {deleting && <Spinner className="w-3.5 h-3.5" />}
                Delete Event
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REJECT PROPOSAL MODAL */}
      {rejectModalEvt && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs p-3 sm:p-4 flex items-center justify-center animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-red-200 my-auto">
            <h4 className="font-bold text-neutral-ink text-base font-display">Reject Event Proposal</h4>
            <p className="text-xs text-neutral-muted mt-1">
              Rejecting "<strong>{rejectModalEvt.title}</strong>". Please provide the reason below; this explanation will be emailed to the submitting member ({rejectModalEvt.created_by_email || 'member'}).
            </p>
            <form onSubmit={handleRejectProposal} className="mt-4 space-y-3">
              <textarea
                required
                rows={3}
                value={rejectReason}
                onChange={e => setRejectReason(e.target.value)}
                placeholder="e.g. Incomplete venue permissions, schedule overlap with state drive..."
                className="w-full text-xs rounded-xl border border-neutral-300 p-3 focus:border-red-500 focus:outline-none"
              />
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRejectModalEvt(null)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg text-neutral-600 hover:bg-neutral-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reviewingId === rejectModalEvt.id}
                  className="px-4 py-1.5 text-xs font-bold rounded-lg bg-red-600 text-white hover:bg-red-700 inline-flex items-center gap-1.5 shadow-xs"
                >
                  {reviewingId === rejectModalEvt.id && <Spinner className="w-3.5 h-3.5" />}
                  Confirm Rejection
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* APPROVED SCANNER CREDS MODAL */}
      {approvedCredsModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs p-3 sm:p-4 flex items-center justify-center animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-emerald-200 text-center my-auto">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 mx-auto flex items-center justify-center mb-3 text-xl font-bold">
              ✓
            </div>
            <h4 className="font-bold text-neutral-ink text-base font-display">Event Approved & Published!</h4>
            <p className="text-xs text-neutral-muted mt-1">
              "<strong>{approvedCredsModal.title}</strong>" is now live on the public landing page.
            </p>
            <div className="bg-emerald-50 rounded-xl p-4 border border-emerald-200 text-left my-4 space-y-2">
              <div className="text-[0.6875rem] font-bold uppercase tracking-wider text-emerald-800">
                Organizer QR Scanner Credentials
              </div>
              <div className="text-xs text-emerald-950 font-mono space-y-1">
                <div>Username: <strong className="bg-white px-2 py-0.5 rounded border border-emerald-300">{approvedCredsModal.scanner_username}</strong></div>
                <div>Password: <strong className="bg-white px-2 py-0.5 rounded border border-emerald-300">{approvedCredsModal.scanner_password}</strong></div>
              </div>
              <p className="text-[0.6875rem] text-emerald-700 pt-1">
                These credentials were automatically emailed to all appointed organizers for attendee QR check-in on drive day.
              </p>
            </div>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(`Event: ${approvedCredsModal.title}\nScanner User: ${approvedCredsModal.scanner_username}\nScanner Pass: ${approvedCredsModal.scanner_password}`);
                  showToast('Credentials copied to clipboard!');
                }}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-800"
              >
                Copy Credentials
              </button>
              <button
                type="button"
                onClick={() => setApprovedCredsModal(null)}
                className="btn-primary px-5 py-2 text-xs font-bold"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
