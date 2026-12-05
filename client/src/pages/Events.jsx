import { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  getEvents,
  registerForEvent,
  submitCheckout,
  lookupCertificate,
  lookupEventPasses,
  STATUS_BADGES,
  eventPhase,
  PHASE_BADGES
} from '../lib/eventService.js';
import {
  TN_DISTRICTS,
  EVENT_CATEGORIES,
  EVENT_DEPARTMENTS,
  PARTICIPANT_CATEGORIES,
  matchesCategory,
  matchesDepartment
} from '../lib/eventCategories.js';
import {
  normalizeEventImageUrl,
  handleEventImageError
} from '../lib/image.js';
import {
  validateRegistrationForm,
  validateLookupPhoneOrTicket,
  validateCheckoutFeedback,
  normalizeParticipantCategory
} from '../lib/eventValidation.js';
import { getToken } from '../lib/session.js';
import { getCurrentUser } from '../lib/authService.js';
import Spinner from '../components/Spinner.jsx';
import QRCode from 'qrcode';
import { composeEventPass } from '../lib/eventPass.js';

function initialDistrictFilter(searchParams) {
  const requested = searchParams.get('district');
  if (!requested) return 'All Districts';
  return TN_DISTRICTS.find(district => district.toLowerCase() === requested.toLowerCase()) || 'All Districts';
}
function getEventCategory(event) {
  const firstTag = Array.isArray(event.tags) ? event.tags[0] : event.tags;
  return event.category || event.category_name || firstTag || 'Civic Drive';
}

function formatEventDate(value) {
  if (!value) return '';
  const isoDate = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoDate) return `${isoDate[3]}/${isoDate[2]}/${isoDate[1]}`;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-GB').format(date);
}

function getEventMapsUrl(event) {
  if (event.location_url) {
    const trimmed = event.location_url.trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return trimmed;
    }
    if (trimmed.startsWith('maps.') || trimmed.startsWith('goo.gl') || trimmed.startsWith('google.com/maps')) {
      return `https://${trimmed}`;
    }
  }
  const primaryLocation = [event.location, event.venue]
    .find(value => typeof value === 'string' && value.trim())
    ?.trim();
  const district = typeof event.district === 'string' ? event.district.trim() : '';
  const location = primaryLocation
    ? district && !primaryLocation.toLowerCase().includes(district.toLowerCase())
      ? `${primaryLocation}, ${district}`
      : primaryLocation
    : district;
  if (!location) return null;

  const query = new URLSearchParams({ api: '1', query: location });
  return `https://www.google.com/maps/search/?${query.toString()}`;
}

export default function Events() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  // Filters
  const [selectedDistrict, setSelectedDistrict] = useState(() => initialDistrictFilter(searchParams));
  const [selectedCategory, setSelectedCategory] = useState('All Categories');
  const [selectedDepartment, setSelectedDepartment] = useState('All Departments');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all', 'Ongoing', 'Published'
  const [search, setSearch] = useState('');
  
  // Modals & User Interaction
  const [selectedEventId, setSelectedEventId] = useState(() => searchParams.get('event'));
  const [registerModalEvent, setRegisterModalEvent] = useState(null);
  const [isMemberRegMode, setIsMemberRegMode] = useState(false);
  const [regForm, setRegForm] = useState({
    name: '',
    phone: '',
    email: '',
    district: '',
    category: '',
    emergency_phone: '',
    address: '',
    extra_members: []
  });
  const [submittingReg, setSubmittingReg] = useState(false);
  const [regSuccessData, setRegSuccessData] = useState(null);
  const [successQrs, setSuccessQrs] = useState({});
  const [passImages, setPassImages] = useState({});
  const [regError, setRegError] = useState('');
  const [regFieldErrors, setRegFieldErrors] = useState({});
  const [showQrLookupMode, setShowQrLookupMode] = useState(false);
  const [qrLookupPhone, setQrLookupPhone] = useState('');
  const [qrLookupFieldError, setQrLookupFieldError] = useState('');
  const [lookingUpQr, setLookingUpQr] = useState(false);

  const clearRegFieldError = (key) => {
    setRegFieldErrors(prev => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const validateRegSingleField = (key, nextData = regForm) => {
    const res = validateRegistrationForm(nextData);
    setRegFieldErrors(prev => {
      const next = { ...prev };
      if (res.errors[key]) next[key] = res.errors[key];
      else delete next[key];
      return next;
    });
  };

  // Checkout Modal State
  const [checkoutModalEvent, setCheckoutModalEvent] = useState(null);
  const [checkoutPhone, setCheckoutPhone] = useState('');
  const [checkoutFieldError, setCheckoutFieldError] = useState('');
  const [checkoutMultipleAttendees, setCheckoutMultipleAttendees] = useState(null);
  const [checkoutSelectedTicketId, setCheckoutSelectedTicketId] = useState('');
  const [checkoutRating, setCheckoutRating] = useState(1);
  const [checkoutFeedback, setCheckoutFeedback] = useState('');
  const [checkoutFeedbackError, setCheckoutFeedbackError] = useState('');
  const [submittingCheckout, setSubmittingCheckout] = useState(false);
  const [checkoutSuccessMsg, setCheckoutSuccessMsg] = useState('');
  const [checkoutError, setCheckoutError] = useState('');

  // Certificate Modal State
  const [certModalEvent, setCertModalEvent] = useState(null);
  const [certPhone, setCertPhone] = useState('');
  const [certFieldError, setCertFieldError] = useState('');
  const [certMultipleAttendees, setCertMultipleAttendees] = useState(null);
  const [certSelectedTicketId, setCertSelectedTicketId] = useState('');
  const [lookingUpCert, setLookingUpCert] = useState(false);
  const [certResult, setCertResult] = useState(null);
  const [certPreviewUrl, setCertPreviewUrl] = useState('');
  const [loadingCertPreview, setLoadingCertPreview] = useState(false);
  const [certPreviewError, setCertPreviewError] = useState('');
  const [certError, setCertError] = useState('');
  const [downloadingCert, setDownloadingCert] = useState(false);
  const certCanvasRef = useRef(null);
  const passHandledRef = useRef('');
  const [detailScrollY, setDetailScrollY] = useState(0);
  const [detailBannerHeight, setDetailBannerHeight] = useState(0);

  // Toast
  const [toast, setToast] = useState('');
  const [toastMapsUrl, setToastMapsUrl] = useState(null);

  const closeEventDetails = () => {
    setSelectedEventId(null);
    if (searchParams.has('event')) {
      const next = new URLSearchParams(searchParams);
      next.delete('event');
      setSearchParams(next, { replace: true });
    }
  };

  const load = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    const res = await getEvents({ public: 'true' });
    if (showLoading) setLoading(false);
    if (res.ok && Array.isArray(res.data?.events)) {
      setEvents(res.data.events);
      setError('');
    } else if (showLoading) {
      setError('Unable to load upcoming events at this moment.');
    }
  };

  useEffect(() => {
    load(true);
    const interval = setInterval(() => {
      // Don't background-refresh while user is filling a modal
      if (!registerModalEvent && !checkoutModalEvent && !certModalEvent) {
        load(false);
      }
    }, 5000);
    const onFocus = () => {
      if (!registerModalEvent && !checkoutModalEvent && !certModalEvent) {
        load(false);
      }
    };
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [registerModalEvent, checkoutModalEvent, certModalEvent]);

  // Deep-link support from confirmation email "View Pass ->" (/events?event=<id>&pass=<ticket_id>)
  useEffect(() => {
    const passParam = (searchParams.get('pass') || '').trim();
    const eventParam = (searchParams.get('event') || '').trim();
    if (!passParam || !eventParam || events.length === 0) return;
    const key = `${eventParam}::${passParam}`;
    if (passHandledRef.current === key) return;

    const matchedEvt = events.find(e => String(e.id) === eventParam);
    if (!matchedEvt) return;
    passHandledRef.current = key;

    (async () => {
      setSelectedEventId(null);
      setRegError('');
      setRegFieldErrors({});
      setQrLookupFieldError('');
      setShowQrLookupMode(true);
      setRegisterModalEvent(matchedEvt);
      setLookingUpQr(true);
      const res = await lookupEventPasses(matchedEvt.id, { ticket_id: passParam });
      setLookingUpQr(false);
      if (res.ok && Array.isArray(res.data?.attendees)) {
        const qrs = await generateQrMapForAttendees(res.data.attendees);
        setSuccessQrs(qrs);
        setRegSuccessData({ ...res.data, is_lookup: true });
      } else {
        setRegSuccessData(null);
        setRegError(res.data?.error || 'Could not locate this event pass. Enter your mobile number below to retrieve it.');
      }
    })();
  }, [events, searchParams]);

  useEffect(() => {
    const closeOnEscape = (e) => {
      if (e.key === 'Escape') {
        closeEventDetails();
        setRegisterModalEvent(null);
        setCheckoutModalEvent(null);
        setCertModalEvent(null);
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (selectedEventId || registerModalEvent || checkoutModalEvent || certModalEvent) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [selectedEventId, registerModalEvent, checkoutModalEvent, certModalEvent]);

  useEffect(() => {
    let cancelled = false;
    setPassImages({});
    const attendees = regSuccessData?.attendees;
    if (!registerModalEvent || !Array.isArray(attendees) || attendees.length === 0) return;

    const primaryPhone = attendees.find(a => a.is_primary)?.phone || regForm.phone || '';
    const extraCount = attendees.length - 1;

    (async () => {
      const entries = await Promise.all(
        attendees.map(async (att) => {
          const qrDataUrl = successQrs[att.ticket_id];
          if (!qrDataUrl) return null;
          try {
            const url = await composeEventPass({
              eventTitle: registerModalEvent.title,
              name: att.name,
              qrDataUrl,
              mobile: att.phone || primaryPhone,
              members: att.is_primary ? extraCount : null
            });
            return [att.ticket_id, url];
          } catch (_e) {
            return null;
          }
        })
      );
      if (cancelled) return;
      const next = {};
      for (const entry of entries) {
        if (entry) next[entry[0]] = entry[1];
      }
      setPassImages(next);
    })();

    return () => {
      cancelled = true;
    };
  }, [regSuccessData, successQrs, registerModalEvent]);

  // Smooth scroll-linked banner resize on inline event details page (resizes cleanly and scrolls up without bounce)
  useEffect(() => {
    if (!selectedEventId) {
      setDetailScrollY(0);
      setDetailBannerHeight(0);
      return;
    }
    setDetailScrollY(window.scrollY || 0);
    setDetailBannerHeight(0);
    let rafId = null;
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        setDetailScrollY(window.scrollY || 0);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [selectedEventId]);

  const showToast = (msg, event = null) => {
    setToast(msg);
    setToastMapsUrl(event ? getEventMapsUrl(event) : null);
    setTimeout(() => setToast(''), 6000);
  };

  const handleShareEvent = async (evt, e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    const shareUrl = `${window.location.origin}/events?event=${encodeURIComponent(evt.id)}`;
    const shareTitle = evt.title || 'TNV Event';
    const shareText = `Join "${shareTitle}" (${evt.district || 'Tamil Nadu'}) on Tamil Nadu Volunteers!`;
    if (navigator.share) {
      try {
        await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
        return;
      } catch (_err) {
        // User cancelled or share failed; fall back to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Event share link copied to clipboard!');
    } catch (_err) {
      showToast(`Share link: ${shareUrl}`);
    }
  };

  // Open "Register if already a member"
  const handleOpenMemberRegister = (evt, openQrTab = false) => {
    const token = getToken();
    const user = getCurrentUser();
    if (!token && !openQrTab) {
      navigate('/login', {
        state: {
          from: '/events',
          autoOpenEventId: evt.id,
          message: `Please sign in with your TNV credentials to register for "${evt.title}".`
        }
      });
      return;
    }
    const profile = user?.profile || {};
    const mappedCat = normalizeParticipantCategory(profile.work_study_status || '') || '';
    setIsMemberRegMode(true);
    setRegForm({
      name: profile.full_name || user?.full_name || '',
      phone: profile.phone || '',
      email: profile.email || '',
      district: profile.district_name || '',
      category: mappedCat,
      emergency_phone: '',
      address: profile.address || '',
      extra_members: []
    });
    setRegError('');
    setRegFieldErrors({});
    setQrLookupFieldError('');
    setRegSuccessData(null);
    setShowQrLookupMode(Boolean(openQrTab));
    setQrLookupPhone(profile.phone || '');
    setRegisterModalEvent(evt);
  };

  // Open "Register only for this event" (Visitor)
  const handleOpenVisitorRegister = (evt, openQrTab = false) => {
    setIsMemberRegMode(false);
    setRegForm({
      name: '',
      phone: '',
      email: '',
      district: '',
      category: '',
      emergency_phone: '',
      address: '',
      extra_members: []
    });
    setRegError('');
    setRegFieldErrors({});
    setQrLookupFieldError('');
    setRegSuccessData(null);
    setShowQrLookupMode(Boolean(openQrTab));
    setQrLookupPhone('');
    setRegisterModalEvent(evt);
  };

  const openCheckoutView = (evt) => {
    setCheckoutModalEvent(evt);
    setCheckoutSuccessMsg('');
    setCheckoutError('');
    setCheckoutFieldError('');
    setCheckoutFeedbackError('');
    setCheckoutRating(1);
    setCheckoutFeedback('');
    setCheckoutMultipleAttendees(null);
    setCheckoutSelectedTicketId('');
  };

  const openCertificateView = (evt, prefillPhone = '') => {
    setCertModalEvent(evt);
    setCertPhone(prefillPhone);
    setCertFieldError('');
    setCertError('');
    setCertResult(null);
    setCertPreviewUrl('');
    setCertPreviewError('');
    setCertMultipleAttendees(null);
    setCertSelectedTicketId('');
  };

  // Add extra accompanying attendee
  const handleAddExtraMember = () => {
    setRegForm(prev => ({
      ...prev,
      extra_members: [...prev.extra_members, { name: '', phone: '', email: '', category: '' }]
    }));
  };

  const handleUpdateExtraMember = (index, field, val) => {
    clearRegFieldError(`extra_members.${index}.${field}`);
    setRegForm(prev => {
      const updated = [...prev.extra_members];
      updated[index] = { ...updated[index], [field]: val };
      return { ...prev, extra_members: updated };
    });
  };

  const handleRemoveExtraMember = (index) => {
    setRegFieldErrors(prev => {
      const next = {};
      Object.entries(prev).forEach(([k, v]) => {
        if (!k.startsWith('extra_members.')) next[k] = v;
      });
      return next;
    });
    setRegForm(prev => ({
      ...prev,
      extra_members: prev.extra_members.filter((_, i) => i !== index)
    }));
  };

  const generateQrMapForAttendees = async (attendees) => {
    const qrs = {};
    if (Array.isArray(attendees)) {
      for (const att of attendees) {
        try {
          qrs[att.ticket_id] = await QRCode.toDataURL(att.ticket_id, {
            width: 520,
            margin: 1,
            color: { dark: '#043424', light: '#ffffff' }
          });
        } catch (_e) {}
      }
    }
    return qrs;
  };

  // Lookup existing QR passes by phone number (Item 14)
  const handleLookupExistingQr = async (e) => {
    e.preventDefault();
    if (!registerModalEvent) return;
    const phoneCheck = validateLookupPhoneOrTicket(qrLookupPhone, { allowTicketId: false });
    if (!phoneCheck.ok) {
      setQrLookupFieldError(phoneCheck.error);
      setRegError(phoneCheck.error);
      return;
    }

    setLookingUpQr(true);
    setRegError('');
    setQrLookupFieldError('');
    const res = await lookupEventPasses(registerModalEvent.id, qrLookupPhone.trim());
    setLookingUpQr(false);

    if (res.ok && Array.isArray(res.data?.attendees)) {
      const qrs = await generateQrMapForAttendees(res.data.attendees);
      setSuccessQrs(qrs);
      setRegSuccessData({
        ...res.data,
        is_lookup: true
      });
    } else {
      setRegError(res.data?.error || 'No registration found for this mobile number.');
    }
  };

  // Submit Registration
  const handleSubmitRegistration = async (e) => {
    e.preventDefault();
    if (!registerModalEvent) return;

    const validation = validateRegistrationForm(regForm);
    if (!validation.valid) {
      setRegFieldErrors(validation.errors);
      setRegError(validation.firstError || 'Please fix the highlighted fields below.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setSubmittingReg(true);
    setRegError('');
    setRegFieldErrors({});

    const res = await registerForEvent(registerModalEvent.id, {
      name: regForm.name.trim(),
      phone: regForm.phone.trim(),
      email: regForm.email.trim(),
      district: regForm.district.trim(),
      category: regForm.category,
      participant_category: regForm.category,
      emergency_phone: regForm.emergency_phone.trim(),
      address: regForm.address.trim(),
      extra_members: regForm.extra_members.filter(m => m.name && m.name.trim())
    });

    setSubmittingReg(false);

    if (res.ok) {
      setRegSuccessData(res.data);
      const qrs = await generateQrMapForAttendees(res.data.attendees);
      setSuccessQrs(qrs);
      // Update local events list
      setEvents(prev => prev.map(e => e.id === registerModalEvent.id ? {
        ...e,
        is_registered: true,
        registered_count: res.data?.registered_count ?? ((e.registered_count || 0) + 1)
      } : e));
    } else {
      if (res.data?.fieldErrors) setRegFieldErrors(res.data.fieldErrors);
      setRegError(res.data?.error || 'Registration could not be completed. Please try again.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Submit Checkout & Rating
  const handleSubmitCheckout = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!checkoutModalEvent) return;

    if (checkoutModalEvent.status === 'Completed' || !checkoutModalEvent.is_checkout_open) {
      setCheckoutError('Checkout is closed for this event. Checkout is only available during the event up to the event end time.');
      return;
    }

    if (!checkoutSelectedTicketId) {
      const check = validateLookupPhoneOrTicket(checkoutPhone, { allowTicketId: true });
      if (!check.ok) {
        setCheckoutFieldError(check.error);
        setCheckoutError(check.error);
        return;
      }
    }

    const fbCheck = validateCheckoutFeedback(checkoutFeedback);
    if (!fbCheck.ok) {
      setCheckoutFeedbackError(fbCheck.error);
      setCheckoutError(fbCheck.error);
      return;
    }

    setSubmittingCheckout(true);
    setCheckoutError('');
    setCheckoutFieldError('');
    setCheckoutFeedbackError('');
    setCheckoutSuccessMsg('');

    const res = await submitCheckout(checkoutModalEvent.id, {
      phone: checkoutPhone.trim(),
      ticket_id: checkoutSelectedTicketId || undefined,
      rating: checkoutRating,
      feedback: checkoutFeedback.trim()
    });

    setSubmittingCheckout(false);

    if (res.ok) {
      if (res.data?.multiple) {
        setCheckoutMultipleAttendees(res.data.attendees || []);
        return;
      }
      setCheckoutMultipleAttendees(null);
      setCheckoutSelectedTicketId('');
      setCheckoutSuccessMsg(res.data?.message || 'Thank you! Your feedback has been recorded.');
      // Refresh event rating only if public rating display is enabled
      if (res.data?.show_average_rating && res.data?.average_rating !== undefined) {
        setEvents(prev => prev.map(e => e.id === checkoutModalEvent.id ? {
          ...e,
          show_average_rating: Boolean(res.data.show_average_rating),
          average_rating: res.data.average_rating,
          rating_count: res.data.rating_count
        } : e));
      }
    } else {
      setCheckoutError(res.data?.error || 'Checkout submission failed. Please verify your phone number or ticket ID.');
    }
  };

  // Certificate Lookup
  const handleLookupCertificate = async (e, directTicketId = null) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!certModalEvent) return;

    const lookupQuery = directTicketId
      ? { ticket_id: directTicketId }
      : (certSelectedTicketId
        ? { ticket_id: certSelectedTicketId }
        : { phone: certPhone.trim() });

    if (!lookupQuery.ticket_id) {
      const check = validateLookupPhoneOrTicket(certPhone, { allowTicketId: true });
      if (!check.ok) {
        setCertFieldError(check.error);
        setCertError(check.error);
        return;
      }
    }

    setLookingUpCert(true);
    setCertError('');
    setCertFieldError('');
    setCertResult(null);

    const res = await lookupCertificate(certModalEvent.id, lookupQuery);
    setLookingUpCert(false);

    if (res.ok) {
      if (res.data?.multiple) {
        setCertMultipleAttendees(res.data.attendees || []);
        return;
      }
      setCertMultipleAttendees(null);
      if (res.data?.eligible) {
        setCertResult(res.data);
      } else {
        setCertError('Certificate not yet eligible.');
      }
    } else {
      setCertError(res.data?.error || 'No verified checked-out certificate record found for this mobile number or ticket.');
    }
  };

  // Render personalized Certificate PNG (template background + volunteer name + verification QR)
  const composeCertificateDataUrl = async (certData) => {
    const tmpl = certData?.template;
    if (!tmpl) return '';
    const attendeeName = certData.attendee?.name || 'Volunteer';
    const bgUrl = normalizeEventImageUrl(tmpl.image_url || tmpl.background_image_url);
    if (!bgUrl) throw new Error('Certificate background template not available.');

    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Failed to load certificate template image'));
      img.src = bgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 1200;
    canvas.height = img.naturalHeight || 850;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable');

    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const namePos = tmpl.name_position || { x: 50, y: 50, fontSize: 28, fontColor: '#1a1a1a' };
    const pixelX = ((namePos.x || 50) / 100) * canvas.width;
    const pixelY = ((namePos.y || 50) / 100) * canvas.height;
    const fontSize = Math.round((namePos.fontSize || 28) * (canvas.width / 1200));

    ctx.font = `bold ${fontSize}px "Plus Jakarta Sans", Georgia, serif`;
    ctx.fillStyle = namePos.fontColor || '#1a1a1a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(attendeeName, pixelX, pixelY);

    const qrPos = tmpl.qr_position || { x: 85, y: 80, size: 70 };
    const qrPixelX = ((qrPos.x || 85) / 100) * canvas.width;
    const qrPixelY = ((qrPos.y || 80) / 100) * canvas.height;
    const qrPixelSize = Math.round((qrPos.size || 70) * (canvas.width / 1200));

    const verificationUrl = `${window.location.origin}/verify/certificate/${encodeURIComponent(certData.attendee?.ticket_id || certData.event?.id || 'TNV')}`;
    const qrDataUrl = await QRCode.toDataURL(verificationUrl, {
      margin: 1,
      width: qrPixelSize,
      color: { dark: '#043424', light: '#ffffff' }
    });
    const qrImg = new Image();
    await new Promise((resolve) => {
      qrImg.onload = resolve;
      qrImg.src = qrDataUrl;
    });
    ctx.drawImage(qrImg, qrPixelX - qrPixelSize / 2, qrPixelY - qrPixelSize / 2, qrPixelSize, qrPixelSize);

    return canvas.toDataURL('image/png');
  };

  // Auto-generate personalized certificate preview whenever certResult changes so user views it before downloading
  useEffect(() => {
    let cancelled = false;
    if (!certResult) {
      setCertPreviewUrl('');
      setCertPreviewError('');
      setLoadingCertPreview(false);
      return;
    }
    setLoadingCertPreview(true);
    setCertPreviewError('');
    setCertPreviewUrl('');
    composeCertificateDataUrl(certResult)
      .then((url) => {
        if (!cancelled) {
          setCertPreviewUrl(url);
          setLoadingCertPreview(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setCertPreviewError(err?.message || 'Unable to preview personalized certificate.');
          setLoadingCertPreview(false);
        }
      });
    return () => { cancelled = true; };
  }, [certResult]);

  // Canvas Certificate PNG Downloader (uses already-rendered preview when ready)
  const handleDownloadCertificate = async () => {
    if (!certResult || !certResult.template) return;
    setDownloadingCert(true);
    try {
      const attendeeName = certResult.attendee?.name || 'Volunteer';
      const dataUrl = certPreviewUrl || await composeCertificateDataUrl(certResult);
      if (!dataUrl) {
        showToast('Certificate preview not ready yet.');
        return;
      }
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `TNV_Certificate_${attendeeName.replace(/[^a-zA-Z0-9]/g, '_')}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast(`Certificate downloaded successfully for ${attendeeName}!`);
    } catch (err) {
      showToast('Error generating certificate: ' + err.message);
    } finally {
      setDownloadingCert(false);
    }
  };

  // Filtered Events
  const filtered = useMemo(() => {
    return events.filter(e => {
      // Status filter
      if (statusFilter !== 'all') {
        if (statusFilter.toLowerCase() === 'ongoing' && e.status.toLowerCase() !== 'ongoing') return false;
        if (statusFilter.toLowerCase() === 'published' && e.status.toLowerCase() !== 'published') return false;
      }

      // District filter
      if (selectedDistrict !== 'All Districts') {
        const d = (e.district || '').toLowerCase();
        if (d !== 'all districts' && d !== 'statewide' && d !== selectedDistrict.toLowerCase()) {
          return false;
        }
      }

      // Category filter (using case-insensitive matcher)
      if (selectedCategory !== 'All Categories') {
        const cat = e.category || '';
        const tags = Array.isArray(e.tags) ? e.tags : [];
        if (!matchesCategory(cat, selectedCategory) && !tags.some(t => matchesCategory(t, selectedCategory))) {
          return false;
        }
      }

      // Department filter (using case-insensitive matcher)
      if (selectedDepartment !== 'All Departments') {
        const dep = e.department || e.wing || '';
        if (!matchesDepartment(dep, selectedDepartment)) {
          return false;
        }
      }

      // Search
      if (search.trim()) {
        const q = search.toLowerCase();
        const inTitle = (e.title || '').toLowerCase().includes(q);
        const inVenue = (e.venue || '').toLowerCase().includes(q);
        const inDesc = (e.description || '').toLowerCase().includes(q);
        const inDist = (e.district || '').toLowerCase().includes(q);
        const inCat = (e.category || '').toLowerCase().includes(q);
        const inDep = (e.department || '').toLowerCase().includes(q);
        if (!inTitle && !inVenue && !inDesc && !inDist && !inCat && !inDep) return false;
      }

      return true;
    });
  }, [events, statusFilter, selectedDistrict, selectedCategory, selectedDepartment, search]);

  const selectedEvent = events.find(event => event.id === selectedEventId);

  return (
    <div className="bg-neutral-bg min-h-screen py-10 sm:py-16">
      <div className="container-page max-w-6xl">
        {/* Toast */}
        {toast && (
          <div className="mb-6 rounded-xl border border-brand-green/30 bg-brand-green-tint p-4 text-sm font-semibold text-brand-green-dark shadow-sm flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-brand-green" />
              {toast}
            </div>
            <div className="flex items-center gap-3">
              {toastMapsUrl && (
                <a
                  href={toastMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-bold text-brand-green-dark hover:underline"
                >
                  Open in Maps &rarr;
                </a>
              )}
              <button onClick={() => { setToast(''); setToastMapsUrl(null); }} className="text-xs text-brand-green-dark hover:underline">Dismiss</button>
            </div>
          </div>
        )}

        {!(selectedEvent || registerModalEvent || checkoutModalEvent || certModalEvent) ? (
          <>
        {/* Hero Header */}
        <div className="text-center max-w-3xl mx-auto mb-10">
          <span className="inline-block rounded-full bg-brand-green-tint px-3 py-1 text-xs font-bold uppercase tracking-wider text-brand-green-dark">
            Tamil Nadu Volunteers · State Action Hub
          </span>
          <h1 className="mt-3 font-display text-3xl font-extrabold text-neutral-ink sm:text-4xl lg:text-5xl">
            TNV Events & Volunteer Drives
          </h1>
          <p className="mt-3 text-base text-neutral-muted sm:text-lg">
            Join grassroots civic drives across all 38 districts of Tamil Nadu. Tree plantations, flood preparedness drills, riverbank restorations, and civic leadership workshops.
          </p>
        </div>

        {/* Status Tabs Bar */}
        <div className="bg-white rounded-2xl border border-brand-green-tint p-4 shadow-sm mb-6 flex flex-col md:flex-row gap-4 items-stretch md:items-center justify-between">
          <div className="flex items-center gap-2 p-1 bg-neutral-100 rounded-xl overflow-x-auto">
            <button
              onClick={() => setStatusFilter('all')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${
                statusFilter === 'all'
                  ? 'bg-white text-neutral-ink shadow-xs'
                  : 'text-neutral-muted hover:text-neutral-ink'
              }`}
            >
              All Active Drives ({events.length})
            </button>

            <button
              onClick={() => setStatusFilter('Ongoing')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                statusFilter === 'Ongoing'
                  ? 'bg-brand-green text-white shadow-xs'
                  : 'text-emerald-800 hover:bg-emerald-50'
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${statusFilter === 'Ongoing' ? 'bg-amber-300' : 'bg-emerald-500'} animate-ping`} />
              Ongoing Now ({events.filter(e => e.status === 'Ongoing').length})
            </button>

            <button
              onClick={() => setStatusFilter('Published')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${
                statusFilter === 'Published'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-neutral-muted hover:text-blue-800'
              }`}
            >
              Upcoming ({events.filter(e => e.status === 'Published').length})
            </button>
          </div>

          {/* Search bar & Scanner Desk Link */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:flex-1 max-w-lg">
            <div className="relative min-w-0 flex-1">
              <input
                type="text"
                placeholder="Search drives by name, venue, district..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="min-h-tap w-full rounded-xl border border-neutral-muted/30 pl-9 pr-3 py-2 text-sm sm:text-xs focus:border-brand-green focus:outline-none"
              />
              <svg className="w-4 h-4 text-neutral-muted absolute left-3 top-3.5 sm:top-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>

            <Link
              to="/scanner"
              className="min-h-tap px-3.5 py-2 rounded-xl bg-neutral-900 text-white hover:bg-neutral-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs shrink-0"
              title="Gate Check-In: login with temporary scanner username & password"
            >
              📱 Scanner Desk
            </Link>
          </div>
        </div>

        {/* 3-Way Filter Controls Row */}
        <div className="bg-white rounded-2xl border border-brand-green-tint/80 p-4 shadow-xs mb-8 grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* District Filter */}
          <div>
            <label className="block text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-muted mb-1">
              Filter by District
            </label>
            <select
              value={selectedDistrict}
              onChange={e => setSelectedDistrict(e.target.value)}
              className="w-full rounded-xl border border-neutral-muted/30 px-3 py-2 text-xs font-semibold text-neutral-ink focus:border-brand-green focus:outline-none"
            >
              {['All Districts', ...TN_DISTRICTS].map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          {/* Category Filter */}
          <div>
            <label className="block text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-muted mb-1">
              Filter by Category
            </label>
            <select
              value={selectedCategory}
              onChange={e => setSelectedCategory(e.target.value)}
              className="w-full rounded-xl border border-neutral-muted/30 px-3 py-2 text-xs font-semibold text-neutral-ink focus:border-brand-green focus:outline-none"
            >
              {['All Categories', ...EVENT_CATEGORIES].map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* Department Filter */}
          <div>
            <label className="block text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-muted mb-1">
              Filter by Department
            </label>
            <select
              value={selectedDepartment}
              onChange={e => setSelectedDepartment(e.target.value)}
              className="w-full rounded-xl border border-neutral-muted/30 px-3 py-2 text-xs font-semibold text-neutral-ink focus:border-brand-green focus:outline-none"
            >
              {['All Departments', ...EVENT_DEPARTMENTS].map(dep => (
                <option key={dep} value={dep}>{dep}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Content Grid */}
        {loading ? (
          <div className="bg-white rounded-2xl border border-brand-green-tint p-16 text-center shadow-xs">
            <Spinner className="mx-auto h-8 w-8 text-brand-green" />
            <p className="mt-3 text-sm text-neutral-muted">Fetching latest civic initiatives...</p>
          </div>
        ) : error ? (
          <div className="bg-white rounded-2xl border border-red-200 p-12 text-center text-red-800 shadow-xs">
            <p className="font-semibold">{error}</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-brand-green-tint p-16 text-center shadow-xs">
            <div className="w-12 h-12 rounded-full bg-brand-green-tint text-brand-green mx-auto flex items-center justify-center mb-3">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            </div>
            <h3 className="font-bold text-neutral-ink text-lg font-display">No Events Found</h3>
            <p className="text-xs text-neutral-muted mt-1 max-w-md mx-auto">
              There are currently no events matching your criteria in this selection. Clear filters or check back soon for upcoming field drives.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {filtered.map(evt => {
              const isOngoing = evt.status === 'Ongoing';
              const badge = STATUS_BADGES[evt.status] || STATUS_BADGES.Published;
              const isFull = evt.capacity > 0 && (evt.registered_count || 0) >= evt.capacity;
              const rawPhoto = evt.image_url || evt.banner_url;
              const photo = normalizeEventImageUrl(rawPhoto);

              // All organisers display list
              const organisersList = Array.isArray(evt.organisers) && evt.organisers.length > 0
                ? evt.organisers
                : [{ name: evt.organizer_name || 'TNV Lead', designation: 'Coordinator', phone: evt.organizer_contact || 'N/A', email: '' }];

              return (
                <div
                  key={evt.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedEventId(evt.id)}
                  onKeyDown={e => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedEventId(evt.id);
                    }
                  }}
                  className={`bg-white rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col justify-between cursor-pointer border ${
                    isOngoing ? 'border-brand-green ring-2 ring-brand-green/20' : 'border-brand-green-tint'
                  }`}
                >
                  {/* Event Picture at top (full uncropped banner with blurred ambient frame) */}
                  <div className="relative h-52 sm:h-56 w-full bg-neutral-900 overflow-hidden shrink-0">
                    {photo ? (
                      <>
                        <img
                          src={photo}
                          alt=""
                          aria-hidden="true"
                          className="absolute inset-0 w-full h-full object-cover blur-xl scale-110 opacity-45"
                        />
                        <img
                          src={photo}
                          alt={evt.title}
                          className="relative z-10 w-full h-full object-contain transition-transform duration-500 hover:scale-[1.02]"
                          onError={e => handleEventImageError(e, rawPhoto)}
                        />
                      </>
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-brand-green to-brand-green-dark flex flex-col items-center justify-center p-4 text-center">
                        <span className="text-white/80 font-display font-bold text-base uppercase tracking-wider">Tamil Nadu Volunteers</span>
                        <span className="text-amber-300 text-xs mt-1 font-semibold">{getEventCategory(evt)}</span>
                      </div>
                    )}

                    <div className="absolute z-20 top-3 left-3 flex items-center gap-2">
                      <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold shadow-xs ${
                        isOngoing
                          ? 'bg-emerald-600 text-white'
                          : evt.status === 'Completed'
                          ? 'bg-neutral-800 text-white'
                          : `${badge.bg} ${badge.text} border ${badge.border}`
                      }`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${isOngoing ? 'bg-amber-300 animate-ping' : evt.status === 'Completed' ? 'bg-neutral-400' : badge.dot}`} />
                        {isOngoing ? 'ONGOING NOW' : evt.status === 'Completed' ? 'CONCLUDED' : 'UPCOMING'}
                      </span>
                    </div>

                    <div className="absolute z-20 top-3 right-3 flex items-center gap-1.5">
                      {evt.status !== 'Completed' && (
                        evt.is_checkout_open ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openCheckoutView(evt);
                            }}
                            className="p-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-amber-950 ring-2 ring-white shadow-md transition-transform hover:scale-105"
                            title="Checkout Open · Rate & Checkout"
                            aria-label={`Checkout & Rate for ${evt.title}`}
                          >
                            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                              <path d="M12 2l2.92 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.08-1.01L12 2z" />
                            </svg>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenVisitorRegister(evt, true);
                            }}
                            className="p-2 rounded-xl bg-brand-green hover:bg-brand-green-dark text-white ring-2 ring-white shadow-md transition-transform hover:scale-105"
                            title="Show QR Pass"
                            aria-label={`Show QR Pass for ${evt.title}`}
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h6v6H3V4zm12 0h6v6h-6V4zM3 14h6v6H3v-6zm12 3h2m2 0h2m-6 3h6m-6-6h2m4 0h0" />
                            </svg>
                          </button>
                        )
                      )}
                      <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur-xs text-white">
                        📍 {evt.district}
                      </span>
                    </div>
                  </div>

                  {/* Body Content */}
                  <div className="p-6 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-[0.6875rem] font-bold uppercase tracking-wider text-brand-green-dark">
                        <span>{getEventCategory(evt)}</span>
                        <div className="flex items-center gap-2">
                          {evt.show_average_rating && evt.average_rating && (
                            <span className="inline-flex items-center gap-1 text-[0.6875rem] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                              ★ {evt.average_rating} ({evt.rating_count || 1})
                            </span>
                          )}
                          <span>{evt.department || evt.wing}</span>
                        </div>
                      </div>

                      <h3 className={`text-xl font-bold font-display leading-snug ${
                        evt.status === 'Completed' ? 'line-through text-neutral-500' : 'text-neutral-ink'
                      }`}>
                        {evt.title}
                      </h3>

                      <p className="text-xs leading-relaxed text-neutral-muted line-clamp-2">
                        {evt.description}
                      </p>

                      {/* Info Rows */}
                      <div className="space-y-1.5 pt-2 text-xs text-neutral-600 border-t border-neutral-100">
                        <div className="flex items-center gap-2">
                          <svg className="w-4 h-4 text-brand-green shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          <span>
                            <strong>Date:</strong> {formatEventDate(evt.start_date)} ({evt.start_time} - {evt.end_time})
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <svg className="w-4 h-4 text-brand-green shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                          </svg>
                          <span className="truncate">
                            <strong>Venue:</strong> {evt.venue}
                          </span>
                        </div>

                        {/* All Organisers Details */}
                        <div className="flex items-start gap-2 pt-0.5">
                          <svg className="w-4 h-4 text-brand-green shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                          </svg>
                          <div className="space-y-1 min-w-0 flex-1">
                            <strong className="block text-neutral-800">Organisers:</strong>
                            {organisersList.map((org, oi) => (
                              <div key={oi} className="text-[0.6875rem] text-neutral-600 leading-snug break-words">
                                <span className="font-semibold text-neutral-800">{org.name}</span>
                                {org.designation ? ` · ${org.designation}` : ''}
                                {org.phone ? ` · ${org.phone}` : ''}
                                {org.email ? ` · ${org.email}` : ''}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Guest Highlights */}
                      {Array.isArray(evt.guests) && evt.guests.length > 0 && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-2.5 text-xs">
                          <span className="font-bold text-amber-900 block mb-0.5">Special Guest(s):</span>
                          {evt.guests.slice(0, 2).map((g, gi) => (
                            <span key={gi} className="text-amber-800 font-medium mr-2">
                              ⭐ <strong>{g.name}</strong> ({g.designation})
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Bottom Action Section */}
                    <div className="pt-4 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[0.6875rem] font-semibold text-neutral-muted">
                        <span className="text-brand-green-dark font-bold">{evt.registered_count || 0}</span>
                        {evt.capacity > 0 ? <span> / {evt.capacity} registered</span> : <span> Registered</span>}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => handleShareEvent(evt, e)}
                          className="p-2 rounded-lg border border-neutral-200 bg-white text-neutral-600 hover:text-brand-green-dark hover:border-brand-green/50 hover:bg-emerald-50/50 transition-colors"
                          title="Share Event"
                          aria-label={`Share ${evt.title}`}
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
                          </svg>
                        </button>
                        {evt.status === 'Completed' ? (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openCertificateView(evt);
                              }}
                              className="px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-100 text-emerald-900 hover:bg-emerald-200 transition-colors"
                            >
                              🎓 Certificate
                            </button>
                            <button
                              type="button"
                              disabled
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-neutral-100 text-neutral-400 cursor-not-allowed"
                            >
                              Concluded
                            </button>
                          </>
                        ) : (
                          <>
                            {evt.is_checkout_open && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenVisitorRegister(evt, true);
                                }}
                                className="px-3 py-1.5 text-xs font-bold rounded-lg border border-brand-green/40 bg-emerald-50 text-brand-green-dark hover:bg-emerald-100 transition-colors inline-flex items-center gap-1"
                              >
                                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h6v6H3V4zm12 0h6v6h-6V4zM3 14h6v6H3v-6zm12 3h2m2 0h2m-6 3h6" />
                                </svg>
                                Show QR
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedEventId(evt.id);
                              }}
                              className="btn-primary text-xs font-semibold px-4 py-1.5 shadow-xs"
                            >
                              View & Register &rarr;
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
          </>
        ) : registerModalEvent ? (
          /* FULL-PAGE INLINE: REGISTRATION OR SHOW QR PASS */
          <div className="space-y-6 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setRegisterModalEvent(null);
                  setRegSuccessData(null);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-neutral-200 text-xs font-bold text-neutral-700 hover:bg-neutral-100 shadow-2xs transition-colors"
              >
                &larr; Back to All Events
              </button>
              <span className="text-xs font-semibold text-neutral-muted">
                📍 {registerModalEvent.district} · 📅 {formatEventDate(registerModalEvent.start_date)}
              </span>
            </div>

            <div className="bg-white rounded-2xl border border-brand-green-tint shadow-sm overflow-hidden">
              <div className="p-6 sm:p-8 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-4 bg-white">
                <div>
                  <span className="inline-block rounded-full bg-brand-green-tint px-3 py-1 text-[0.6875rem] font-bold uppercase tracking-wider text-brand-green-dark mb-1.5">
                    {showQrLookupMode
                      ? 'Gate Pass Retrieval'
                      : (isMemberRegMode ? 'TNV Member Registration' : 'Event Registration')}
                  </span>
                  <h2 className="font-display font-extrabold text-xl sm:text-2xl text-neutral-ink">
                    {showQrLookupMode
                      ? 'Show Your Event QR Pass'
                      : (isMemberRegMode ? 'Member Event Registration' : 'Event Pass Registration')}
                  </h2>
                  <p className="text-sm text-neutral-muted mt-1">{registerModalEvent.title}</p>
                </div>

                {!regSuccessData && (
                  <div className="flex items-center gap-2 bg-neutral-100 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setShowQrLookupMode(false);
                        setRegError('');
                      }}
                      className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                        !showQrLookupMode ? 'bg-brand-green text-white shadow-xs' : 'text-neutral-700 hover:bg-white/70'
                      }`}
                    >
                      New Registration
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowQrLookupMode(true);
                        setRegError('');
                      }}
                      className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                        showQrLookupMode ? 'bg-brand-green text-white shadow-xs' : 'text-neutral-700 hover:bg-white/70'
                      }`}
                    >
                      Already Registered? Show QR
                    </button>
                  </div>
                )}
              </div>

              {regSuccessData ? (
                <div className="p-6 sm:p-8 text-center space-y-5 max-w-3xl mx-auto">
                  <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center text-3xl font-bold">
                    ✓
                  </div>
                  <h3 className="font-display text-2xl font-bold text-neutral-ink">
                    {regSuccessData.is_lookup ? 'Your Event QR Pass(es)' : 'Registration Confirmed!'}
                  </h3>
                  <p className="text-sm text-neutral-600 max-w-lg mx-auto">
                    Check-in QR passes for <strong>{regSuccessData.attendees?.length || 1} participant(s)</strong>.
                    You can show or scan these QR passes directly at the gate.
                  </p>

                  {/* QR Tickets Display */}
                  <div className="flex flex-wrap justify-center gap-4 text-left">
                    {regSuccessData.attendees?.map((att, i) => (
                      passImages[att.ticket_id] ? (
                        <div
                          key={i}
                          className="flex flex-col items-center gap-2 p-3 rounded-xl bg-neutral-50 border border-neutral-200"
                        >
                          <img
                            src={passImages[att.ticket_id]}
                            alt={`Event pass for ${att.name} (${att.ticket_id})`}
                            className="w-full max-w-xs rounded-lg border border-neutral-200 shadow-xs"
                          />
                          <div className="text-xs text-neutral-600 font-mono">
                            Ticket: <strong>{att.ticket_id}</strong>
                          </div>
                          <a
                            href={passImages[att.ticket_id]}
                            download={`TNV_Pass_${att.ticket_id}.png`}
                            className="inline-flex items-center justify-center rounded-lg bg-brand-green-dark px-4 py-2 text-xs font-bold text-white hover:bg-brand-green transition-colors"
                          >
                            Download Pass
                          </a>
                        </div>
                      ) : (
                        <div
                          key={i}
                          className={`flex items-center justify-between p-4 rounded-xl bg-neutral-50 border border-neutral-200 gap-4 ${
                            (regSuccessData.attendees?.length || 0) <= 1
                              ? 'w-full max-w-md'
                              : 'w-full md:w-[calc(50%-0.5rem)]'
                          }`}
                        >
                          <div className="space-y-1 flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-neutral-ink text-sm truncate">{att.name}</span>
                              {att.is_primary && (
                                <span className="text-[0.625rem] font-bold px-1.5 py-0.5 rounded bg-brand-green-tint text-brand-green-dark">
                                  Primary Registrant
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-neutral-600 font-mono">
                              Ticket: <strong>{att.ticket_id}</strong>
                            </div>
                            <div className="text-[0.6875rem] text-neutral-500 break-words">
                              Mobile: {att.phone || regForm.phone}
                              {att.email ? ` · ${att.email}` : ''}
                            </div>
                          </div>

                          {successQrs[att.ticket_id] && (
                            <div className="shrink-0 flex flex-col items-center p-2 bg-white rounded-xl border border-neutral-200 shadow-xs">
                              <img src={successQrs[att.ticket_id]} alt={att.ticket_id} className="w-24 h-24" />
                              <span className="text-[0.5625rem] font-bold font-mono text-brand-green-dark mt-1">SCAN AT GATE</span>
                            </div>
                          )}
                        </div>
                      )
                    ))}
                  </div>

                  {!regSuccessData.is_lookup && (() => {
                    const es = regSuccessData.email_status;
                    const emailSent = Boolean(es && es.sent > 0 && !es.failed);
                    const emailQueued = Boolean(es && !emailSent && es.queued > 0);

                    if (emailSent) {
                      return (
                        <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-200 text-left text-xs text-emerald-900 space-y-1">
                          <p className="font-semibold">📧 Confirmation Email Sent</p>
                          <p className="text-[0.6875rem] text-emerald-800">
                            Your QR pass{regSuccessData.attendees?.length > 1 ? 'es have' : ' has'} been emailed to <strong>{regForm.email}</strong>
                            {es.sent > 1 ? ` (plus ${es.sent - 1} companion email${es.sent - 1 > 1 ? 's' : ''})` : ''}. Check your inbox or spam folder, or save/print the passes above.
                          </p>
                        </div>
                      );
                    }

                    if (emailQueued) {
                      return (
                        <div className="p-4 bg-amber-50 rounded-xl border border-amber-200 text-left text-xs text-amber-900 space-y-1">
                          <p className="font-semibold">📧 Email Queued for Delivery</p>
                          <p className="text-[0.6875rem] text-amber-800">
                            Today's automated email quota is full, so your confirmation email for <strong>{regForm.email}</strong> has been queued. Your QR pass{regSuccessData.attendees?.length > 1 ? 'es' : ''} above {regSuccessData.attendees?.length > 1 ? 'are' : 'is'} active right now — screenshot or print {regSuccessData.attendees?.length > 1 ? 'them' : 'it'} for gate check-in!
                          </p>
                        </div>
                      );
                    }

                    const isLogMode = !es || !es.configured || es.provider === 'log';
                    return (
                      <div className="p-4 bg-amber-50 rounded-xl border border-amber-200 text-left text-xs text-amber-900 space-y-1">
                        <p className="font-semibold">📧 Email Dispatch Notice</p>
                        <p className="text-[0.6875rem] text-amber-800">
                          {isLogMode
                            ? <>Registration saved for <strong>{regForm.email}</strong>, but automated email delivery is not configured in this environment (<code className="bg-amber-100 px-1 py-0.5 rounded">SMTP_USER</code>/<code className="bg-amber-100 px-1 py-0.5 rounded">SMTP_PASS</code> or <code className="bg-amber-100 px-1 py-0.5 rounded">RESEND_API_KEY</code>).</>
                            : <>Registration confirmed for <strong>{regForm.email}</strong>, but the confirmation email could not be delivered right now.</>}{' '}
                          Please screenshot, print, or save the QR pass{regSuccessData.attendees?.length > 1 ? 'es' : ''} above for check-in at the event!
                        </p>
                      </div>
                    );
                  })()}

                  <div className="flex items-center justify-center gap-3 pt-2 max-w-md mx-auto">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-xs font-bold transition-all"
                    >
                      🖨️ Print / Save Passes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRegisterModalEvent(null);
                        setRegSuccessData(null);
                      }}
                      className="btn-primary flex-1 py-2.5 px-4 text-xs font-bold"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : showQrLookupMode ? (
                <form onSubmit={handleLookupExistingQr} noValidate className="p-6 sm:p-8 max-w-xl mx-auto space-y-4">
                  {regError && (
                    <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-800">
                      {regError}
                    </div>
                  )}
                  <p className="text-sm text-neutral-600">
                    Already registered for this event? Enter your registered mobile phone number to view your QR check-in pass(es).
                  </p>
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Registered Mobile Phone Number <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="tel"
                      required
                      value={qrLookupPhone}
                      onChange={e => {
                        setQrLookupPhone(e.target.value);
                        setQrLookupFieldError('');
                        setRegError('');
                      }}
                      onBlur={() => {
                        const c = validateLookupPhoneOrTicket(qrLookupPhone, { allowTicketId: false });
                        setQrLookupFieldError(c.ok ? '' : c.error);
                      }}
                      placeholder="e.g. 9840112233"
                      className={`w-full rounded-lg border px-3 py-2.5 text-sm focus:outline-none ${
                        qrLookupFieldError ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                      }`}
                    />
                    {qrLookupFieldError && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{qrLookupFieldError}</p>
                    )}
                  </div>
                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setRegisterModalEvent(null)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg text-neutral-600 hover:bg-neutral-100"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={lookingUpQr}
                      className="btn-primary px-5 py-2.5 text-xs font-bold shadow-sm inline-flex items-center gap-1.5"
                    >
                      {lookingUpQr && <Spinner className="w-3.5 h-3.5" />}
                      Show QR Pass
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleSubmitRegistration} noValidate className="p-6 sm:p-8 space-y-5">
                  {regError && (
                    <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-800">
                      {regError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-neutral-ink mb-1">
                        Full Name <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={regForm.name}
                        onChange={e => {
                          clearRegFieldError('name');
                          setRegForm({ ...regForm, name: e.target.value });
                        }}
                        onBlur={() => validateRegSingleField('name')}
                        placeholder="Your full name"
                        className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                          regFieldErrors.name ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                        }`}
                      />
                      {regFieldErrors.name && (
                        <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{regFieldErrors.name}</p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-neutral-ink mb-1">
                        Mobile Phone (10-digit) <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="tel"
                        required
                        value={regForm.phone}
                        onChange={e => {
                          clearRegFieldError('phone');
                          clearRegFieldError('emergency_phone');
                          setRegForm({ ...regForm, phone: e.target.value });
                        }}
                        onBlur={() => validateRegSingleField('phone')}
                        placeholder="e.g. 9840112233"
                        className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                          regFieldErrors.phone ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                        }`}
                      />
                      {regFieldErrors.phone && (
                        <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{regFieldErrors.phone}</p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-neutral-ink mb-1">
                        Email (for QR Passes) <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="email"
                        required
                        value={regForm.email}
                        onChange={e => {
                          clearRegFieldError('email');
                          setRegForm({ ...regForm, email: e.target.value });
                        }}
                        onBlur={() => validateRegSingleField('email')}
                        placeholder="name@example.com"
                        className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                          regFieldErrors.email ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                        }`}
                      />
                      {regFieldErrors.email && (
                        <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{regFieldErrors.email}</p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-neutral-ink mb-1">
                        District <span className="text-red-500">*</span>
                      </label>
                      <select
                        required
                        value={regForm.district}
                        onChange={e => {
                          clearRegFieldError('district');
                          setRegForm({ ...regForm, district: e.target.value });
                        }}
                        onBlur={() => validateRegSingleField('district')}
                        className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none bg-white ${
                          regFieldErrors.district ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                        }`}
                      >
                        <option value="">-- Select District --</option>
                        {TN_DISTRICTS.filter(d => d !== 'All Districts').map(d => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                      {regFieldErrors.district && (
                        <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{regFieldErrors.district}</p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-neutral-ink mb-1">
                        Category <span className="text-red-500">*</span>
                      </label>
                      <select
                        required
                        value={regForm.category}
                        onChange={e => {
                          clearRegFieldError('category');
                          setRegForm({ ...regForm, category: e.target.value });
                        }}
                        onBlur={() => validateRegSingleField('category')}
                        className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none bg-white ${
                          regFieldErrors.category ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                        }`}
                      >
                        <option value="">-- Select Category --</option>
                        {PARTICIPANT_CATEGORIES.map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                      {regFieldErrors.category && (
                        <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{regFieldErrors.category}</p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-neutral-ink mb-1">
                        Emergency Phone Number
                      </label>
                      <input
                        type="tel"
                        value={regForm.emergency_phone}
                        onChange={e => {
                          clearRegFieldError('emergency_phone');
                          setRegForm({ ...regForm, emergency_phone: e.target.value });
                        }}
                        onBlur={() => validateRegSingleField('emergency_phone')}
                        placeholder="Must differ from primary mobile"
                        className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                          regFieldErrors.emergency_phone ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                        }`}
                      />
                      {regFieldErrors.emergency_phone && (
                        <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{regFieldErrors.emergency_phone}</p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-neutral-ink mb-1">
                        Address
                      </label>
                      <input
                        type="text"
                        value={regForm.address}
                        onChange={e => {
                          clearRegFieldError('address');
                          setRegForm({ ...regForm, address: e.target.value });
                        }}
                        onBlur={() => validateRegSingleField('address')}
                        placeholder="Door no, street, locality, pincode..."
                        className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                          regFieldErrors.address ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                        }`}
                      />
                      {regFieldErrors.address && (
                        <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{regFieldErrors.address}</p>
                      )}
                    </div>
                  </div>

                  {/* Capacity status (hidden when unlimited: 0 or null) */}
                  {registerModalEvent.capacity > 0 && (
                    <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200 text-xs flex items-center justify-between">
                      <span className="text-neutral-600">Event Capacity: <strong>{registerModalEvent.capacity}</strong></span>
                      <span className="text-brand-green-dark font-bold">
                        Available: {Math.max(0, registerModalEvent.capacity - (registerModalEvent.registered_count || 0))} spots
                      </span>
                    </div>
                  )}

                  {/* Extra Accompanying Members (Unlimited) */}
                  <div className="pt-4 border-t border-neutral-100 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <label className="text-xs font-bold text-neutral-ink block">
                          Extra Accompanying Members ({regForm.extra_members.length})
                        </label>
                        <span className="text-[0.6875rem] text-neutral-muted">
                          Accommodate any number of persons with you — individual QR passes will be generated.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddExtraMember}
                        className="text-xs font-bold text-brand-green hover:underline px-3 py-1.5 bg-brand-green-tint rounded-lg"
                      >
                        + Add Member
                      </button>
                    </div>

                    {regForm.extra_members.map((m, idx) => (
                      <div key={idx} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 p-3 bg-neutral-50 rounded-xl border border-neutral-200">
                        <div>
                          <input
                            type="text"
                            placeholder={`Member #${idx + 1} Name *`}
                            value={m.name}
                            onChange={e => handleUpdateExtraMember(idx, 'name', e.target.value)}
                            onBlur={() => validateRegSingleField(`extra_members.${idx}.name`)}
                            className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none bg-white ${
                              regFieldErrors[`extra_members.${idx}.name`] ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                            }`}
                          />
                          {regFieldErrors[`extra_members.${idx}.name`] && (
                            <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{regFieldErrors[`extra_members.${idx}.name`]}</p>
                          )}
                        </div>
                        <div>
                          <input
                            type="tel"
                            placeholder="Phone Number (10-digit) *"
                            value={m.phone}
                            onChange={e => handleUpdateExtraMember(idx, 'phone', e.target.value)}
                            onBlur={() => validateRegSingleField(`extra_members.${idx}.phone`)}
                            className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none bg-white ${
                              regFieldErrors[`extra_members.${idx}.phone`] ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                            }`}
                          />
                          {regFieldErrors[`extra_members.${idx}.phone`] && (
                            <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{regFieldErrors[`extra_members.${idx}.phone`]}</p>
                          )}
                        </div>
                        <div>
                          <select
                            required
                            value={m.category || ''}
                            onChange={e => handleUpdateExtraMember(idx, 'category', e.target.value)}
                            onBlur={() => validateRegSingleField(`extra_members.${idx}.category`)}
                            className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none bg-white ${
                              regFieldErrors[`extra_members.${idx}.category`] ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                            }`}
                          >
                            <option value="">Category *</option>
                            {PARTICIPANT_CATEGORIES.map(c => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                          {regFieldErrors[`extra_members.${idx}.category`] && (
                            <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{regFieldErrors[`extra_members.${idx}.category`]}</p>
                          )}
                        </div>
                        <div>
                          <div className="flex gap-2">
                            <input
                              type="email"
                              placeholder="Mail ID (optional)"
                              value={m.email || ''}
                              onChange={e => handleUpdateExtraMember(idx, 'email', e.target.value)}
                              onBlur={() => validateRegSingleField(`extra_members.${idx}.email`)}
                              className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none bg-white ${
                                regFieldErrors[`extra_members.${idx}.email`] ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveExtraMember(idx)}
                              className="text-red-500 hover:text-red-700 font-bold px-2.5 text-sm"
                              title="Remove Member"
                            >
                              &times;
                            </button>
                          </div>
                          {regFieldErrors[`extra_members.${idx}.email`] && (
                            <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{regFieldErrors[`extra_members.${idx}.email`]}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="pt-4 border-t border-neutral-100 flex items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => setRegisterModalEvent(null)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg text-neutral-600 hover:bg-neutral-100 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submittingReg}
                      className="btn-primary px-6 py-2.5 text-xs font-bold shadow-sm inline-flex items-center gap-1.5"
                    >
                      {submittingReg && <Spinner className="w-3.5 h-3.5" />}
                      Confirm Registration ({1 + regForm.extra_members.length} Passes)
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        ) : checkoutModalEvent ? (
          /* FULL-PAGE INLINE: ATTENDEE CHECKOUT & STAR RATING */
          <div className="space-y-6 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setCheckoutModalEvent(null)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-neutral-200 text-xs font-bold text-neutral-700 hover:bg-neutral-100 shadow-2xs transition-colors"
              >
                &larr; Back to All Events
              </button>
              <span className="text-xs font-semibold text-neutral-muted">
                {checkoutModalEvent.title}
              </span>
            </div>

            <div className="bg-white rounded-2xl border border-brand-green-tint shadow-sm p-6 sm:p-8 max-w-2xl mx-auto space-y-5">
              <div className="border-b border-neutral-100 pb-4">
                <h2 className="font-display font-extrabold text-xl text-neutral-ink">
                  Event Checkout & Feedback
                </h2>
                <p className="text-xs text-neutral-muted mt-1">{checkoutModalEvent.title}</p>
              </div>

              {checkoutSuccessMsg ? (
                <div className="text-center py-6 space-y-4">
                  <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center text-2xl font-bold">
                    ✓
                  </div>
                  <h4 className="font-bold text-lg text-neutral-ink">Checkout Complete!</h4>
                  <p className="text-xs text-neutral-600">{checkoutSuccessMsg}</p>
                  <button
                    type="button"
                    onClick={() => {
                      const prevPhone = checkoutPhone;
                      openCertificateView(checkoutModalEvent, prevPhone);
                      setCheckoutModalEvent(null);
                    }}
                    className="btn-primary px-6 py-2.5 text-xs font-bold mt-2"
                  >
                    Preview &amp; Download Certificate &rarr;
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmitCheckout} noValidate className="space-y-4">
                  {checkoutError && (
                    <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-800">
                      {checkoutError}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Registered Mobile Number or Ticket ID <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. 9840112233 or tkt-..."
                      value={checkoutPhone}
                      onChange={e => {
                        setCheckoutPhone(e.target.value);
                        setCheckoutFieldError('');
                        setCheckoutError('');
                        setCheckoutMultipleAttendees(null);
                        setCheckoutSelectedTicketId('');
                      }}
                      onBlur={() => {
                        const c = validateLookupPhoneOrTicket(checkoutPhone, { allowTicketId: true });
                        setCheckoutFieldError(c.ok ? '' : c.error);
                      }}
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                        checkoutFieldError ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                      }`}
                    />
                    {checkoutFieldError && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{checkoutFieldError}</p>
                    )}
                  </div>

                  {checkoutMultipleAttendees && checkoutMultipleAttendees.length > 0 && (
                    <div className="space-y-2 p-3 bg-amber-50 rounded-xl border border-amber-200">
                      <p className="text-xs font-bold text-amber-900">
                        Multiple participants found under this mobile. Choose participant:
                      </p>
                      <div className="space-y-1.5 max-h-48 overflow-y-auto">
                        {checkoutMultipleAttendees.map((att) => (
                          <div
                            key={att.ticket_id}
                            onClick={() => setCheckoutSelectedTicketId(att.ticket_id)}
                            className={`p-2 rounded-lg text-xs cursor-pointer flex items-center justify-between border ${
                              checkoutSelectedTicketId === att.ticket_id
                                ? 'bg-amber-100 border-amber-400 font-bold text-amber-950'
                                : 'bg-white border-neutral-200 text-neutral-800 hover:bg-neutral-50'
                            }`}
                          >
                            <div>
                              <div>{att.name} {att.is_primary ? '(Primary)' : ''}</div>
                              <div className="text-[0.625rem] text-neutral-500 font-mono">{att.ticket_id}</div>
                            </div>
                            <span className={`text-[0.625rem] px-2 py-0.5 rounded font-bold ${
                              att.checked_out ? 'bg-neutral-200 text-neutral-700' : 'bg-emerald-100 text-emerald-800'
                            }`}>
                              {att.checked_out ? 'Checked Out' : 'Pending'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Event Star Rating: {checkoutRating} / 5 Stars
                    </label>
                    <div className="flex items-center gap-2">
                      {[1, 2, 3, 4, 5].map(star => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setCheckoutRating(star)}
                          className={`text-2xl transition-transform hover:scale-125 ${
                            star <= checkoutRating ? 'text-amber-400' : 'text-neutral-300'
                          }`}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Feedback & Experience Overview <span className="text-red-500">*</span>
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={checkoutFeedback}
                      onChange={e => {
                        setCheckoutFeedback(e.target.value);
                        setCheckoutFeedbackError('');
                        setCheckoutError('');
                      }}
                      onBlur={() => {
                        const c = validateCheckoutFeedback(checkoutFeedback);
                        setCheckoutFeedbackError(c.ok ? '' : c.error);
                      }}
                      placeholder="Share what you liked, learned, or how we can improve (mandatory)..."
                      className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none ${
                        checkoutFeedbackError ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                      }`}
                    />
                    {checkoutFeedbackError && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{checkoutFeedbackError}</p>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setCheckoutModalEvent(null)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg text-neutral-600 hover:bg-neutral-100"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submittingCheckout}
                      className="btn-primary px-5 py-2 text-xs font-bold shadow-sm inline-flex items-center gap-1.5"
                    >
                      {submittingCheckout && <Spinner className="w-3.5 h-3.5" />}
                      Submit Checkout
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        ) : certModalEvent ? (
          /* FULL-PAGE INLINE: CERTIFICATE PREVIEW & DOWNLOAD */
          <div className="space-y-6 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setCertModalEvent(null)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-neutral-200 text-xs font-bold text-neutral-700 hover:bg-neutral-100 shadow-2xs transition-colors"
              >
                &larr; Back to All Events
              </button>
              <span className="text-xs font-semibold text-neutral-muted">
                {certModalEvent.title}
              </span>
            </div>

            <div className="bg-white rounded-2xl border border-brand-green-tint shadow-sm p-6 sm:p-8 max-w-2xl mx-auto space-y-5">
              <div className="border-b border-neutral-100 pb-4">
                <h2 className="font-display font-extrabold text-xl text-neutral-ink">
                  Download Participation Certificate
                </h2>
                <p className="text-xs text-neutral-muted mt-1">{certModalEvent.title}</p>
              </div>

              {certError && (
                <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-800">
                  {certError}
                </div>
              )}

              {certResult ? (
                <div className="space-y-4 text-center">
                  <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-800 mx-auto flex items-center justify-center text-xl font-bold">
                    🎓
                  </div>
                  <h4 className="font-bold text-base text-neutral-ink">
                    Certificate Preview for {certResult.attendee?.name}
                  </h4>
                  <p className="text-xs text-neutral-600">
                    {certResult.event?.title} · {certResult.event?.district}
                  </p>

                  {loadingCertPreview ? (
                    <div className="border border-neutral-200 rounded-xl p-10 bg-neutral-50 flex flex-col items-center justify-center gap-2">
                      <Spinner className="w-7 h-7 text-brand-green" />
                      <span className="text-xs font-semibold text-neutral-600">Rendering personalized certificate preview...</span>
                    </div>
                  ) : certPreviewUrl ? (
                    <div className="border border-neutral-200 rounded-xl overflow-hidden shadow-sm bg-neutral-50">
                      <img
                        src={certPreviewUrl}
                        alt={`Certificate Preview for ${certResult.attendee?.name || 'Volunteer'}`}
                        className="w-full h-auto object-contain"
                      />
                    </div>
                  ) : certPreviewError ? (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-900">
                      {certPreviewError}
                    </div>
                  ) : (certResult.template?.image_url || certResult.template?.background_image_url) ? (
                    <div className="border border-neutral-200 rounded-xl overflow-hidden shadow-xs">
                      <img
                        src={normalizeEventImageUrl(certResult.template.image_url || certResult.template.background_image_url)}
                        alt="Certificate Template Preview"
                        className="w-full h-auto object-cover"
                      />
                    </div>
                  ) : null}

                  <button
                    type="button"
                    disabled={downloadingCert || loadingCertPreview || !certPreviewUrl}
                    onClick={handleDownloadCertificate}
                    className="btn-primary w-full py-2.5 text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {downloadingCert ? <Spinner className="w-4 h-4 text-white" /> : '📥'}
                    {downloadingCert ? 'Generating Certificate...' : 'Download Certificate (PNG)'}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleLookupCertificate} noValidate className="space-y-4">
                  <p className="text-xs text-neutral-600">
                    Certificates are released to participants who completed event attendance and checkout before checkout closed. Enter your registered mobile number or ticket ID below:
                  </p>
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Registered Mobile Number or Ticket ID
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. 9840112233 or tkt-..."
                      value={certPhone}
                      onChange={e => {
                        setCertPhone(e.target.value);
                        setCertFieldError('');
                        setCertError('');
                        setCertMultipleAttendees(null);
                        setCertSelectedTicketId('');
                      }}
                      onBlur={() => {
                        const c = validateLookupPhoneOrTicket(certPhone, { allowTicketId: true });
                        setCertFieldError(c.ok ? '' : c.error);
                      }}
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                        certFieldError ? 'border-red-400 focus:border-red-500 ring-1 ring-red-200' : 'border-neutral-muted/30 focus:border-brand-green'
                      }`}
                    />
                    {certFieldError && (
                      <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{certFieldError}</p>
                    )}
                  </div>

                  {certMultipleAttendees && certMultipleAttendees.length > 0 && (
                    <div className="space-y-2 p-3 bg-amber-50 rounded-xl border border-amber-200">
                      <p className="text-xs font-bold text-amber-900">
                        Multiple participants found under this mobile. Choose participant:
                      </p>
                      <div className="space-y-1.5 max-h-48 overflow-y-auto">
                        {certMultipleAttendees.map((att) => (
                          <div
                            key={att.ticket_id}
                            onClick={() => {
                              setCertSelectedTicketId(att.ticket_id);
                              handleLookupCertificate(null, att.ticket_id);
                            }}
                            className="p-2 rounded-lg text-xs cursor-pointer flex items-center justify-between border bg-white border-neutral-200 text-neutral-800 hover:border-brand-green hover:bg-emerald-50"
                          >
                            <div>
                              <div className="font-bold text-neutral-ink">{att.name} {att.is_primary ? '(Primary)' : ''}</div>
                              <div className="text-[0.625rem] text-neutral-500 font-mono">{att.ticket_id}</div>
                            </div>
                            <span className={`text-[0.625rem] px-2 py-0.5 rounded font-bold ${
                              att.checked_out ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                            }`}>
                              {att.checked_out ? 'Eligible' : 'Needs Checkout'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setCertModalEvent(null)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg text-neutral-600 hover:bg-neutral-100"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={lookingUpCert}
                      className="btn-primary px-5 py-2 text-xs font-bold shadow-sm inline-flex items-center gap-1.5"
                    >
                      {lookingUpCert && <Spinner className="w-3.5 h-3.5" />}
                      Verify & Fetch Certificate
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        ) : selectedEvent ? (
          /* FULL-PAGE INLINE: EVENT FULL DETAILS VIEW */
          <div className="space-y-6 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={closeEventDetails}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-neutral-200 text-xs font-bold text-neutral-700 hover:bg-neutral-100 shadow-2xs transition-colors"
              >
                &larr; Back to All Events
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {selectedEvent.status !== 'Completed' && (
                  selectedEvent.is_checkout_open ? (
                    <button
                      type="button"
                      onClick={() => {
                        openCheckoutView(selectedEvent);
                        closeEventDetails();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-amber-950 ring-2 ring-amber-200 text-xs font-extrabold shadow-sm transition-transform hover:scale-105"
                      title="Checkout Open · Rate & Checkout"
                      aria-label={`Checkout & Rate for ${selectedEvent.title}`}
                    >
                      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M12 2l2.92 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.08-1.01L12 2z" />
                      </svg>
                      <span>Checkout</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        handleOpenVisitorRegister(selectedEvent, true);
                        closeEventDetails();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-green hover:bg-brand-green-dark text-white ring-2 ring-emerald-200 text-xs font-extrabold shadow-sm transition-transform hover:scale-105"
                      title="Show QR Pass"
                      aria-label={`Show QR Pass for ${selectedEvent.title}`}
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h6v6H3V4zm12 0h6v6h-6V4zM3 14h6v6H3v-6zm12 3h2m2 0h2m-6 3h6" />
                      </svg>
                      <span>Show QR</span>
                    </button>
                  )
                )}
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-brand-green-tint text-brand-green-dark">
                  {getEventCategory(selectedEvent)}
                </span>
                <span className="px-3 py-1 rounded-full text-xs font-semibold bg-white border border-neutral-200 text-neutral-700">
                  📍 {selectedEvent.district}
                </span>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-brand-green-tint shadow-sm overflow-hidden">
              {/* Hero Banner: shows full uploaded image uncropped, resizes smoothly and scrolls up on scroll */}
              {(() => {
                const bannerSrc = normalizeEventImageUrl(selectedEvent.image_url || selectedEvent.banner_url);
                const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800;
                const fullH = detailBannerHeight || Math.min(540, Math.round(viewportH * 0.72));
                const minH = Math.min(fullH, 200);
                const dynamicH = Math.max(minH, Math.round(fullH - detailScrollY * 0.42));
                return (
                  <div
                    className="relative w-full bg-neutral-900 overflow-hidden will-change-[height]"
                    style={{ height: `${dynamicH}px` }}
                  >
                    {selectedEvent.image_url || selectedEvent.banner_url ? (
                      <>
                        <img
                          src={bannerSrc}
                          alt=""
                          aria-hidden="true"
                          className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-45"
                        />
                        <img
                          src={bannerSrc}
                          alt={selectedEvent.title}
                          onLoad={(e) => {
                            const imgEl = e.currentTarget;
                            const wrapW = imgEl.parentElement?.clientWidth || 960;
                            if (imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
                              const targetH = Math.round(wrapW * (imgEl.naturalHeight / imgEl.naturalWidth));
                              setDetailBannerHeight(Math.max(220, Math.min(targetH, Math.round(viewportH * 0.78))));
                            }
                          }}
                          onError={e => handleEventImageError(e, selectedEvent.image_url || selectedEvent.banner_url)}
                          className="relative z-10 w-full h-full object-contain"
                        />
                      </>
                    ) : (
                      <div className="w-full h-full bg-gradient-to-r from-brand-green-dark to-brand-green flex items-center justify-center p-6 text-center">
                        <span className="text-white text-2xl font-bold font-display uppercase tracking-wider">{selectedEvent.title}</span>
                      </div>
                    )}
                    <div className="absolute z-20 bottom-4 left-6 flex flex-wrap items-center gap-2">
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-white text-neutral-ink shadow-sm">
                        📍 {selectedEvent.district}
                      </span>
                      <span className="px-3 py-1 rounded-full text-xs font-bold bg-black/70 text-white backdrop-blur-xs">
                        👥 {selectedEvent.registered_count || 0}
                        {selectedEvent.capacity > 0 ? ` / ${selectedEvent.capacity}` : ''} registered
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Body */}
              <div className="p-6 sm:p-8 space-y-6">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-brand-green-dark mb-1.5">
                    <span>{getEventCategory(selectedEvent)}</span>
                    <span>{selectedEvent.department || selectedEvent.wing}</span>
                  </div>
                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-neutral-ink">
                    {selectedEvent.title}
                  </h1>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <div className="lg:col-span-2 space-y-6">
                    {/* Description */}
                    <div className="prose prose-sm text-neutral-ink max-w-none">
                      <p className="whitespace-pre-line text-sm sm:text-base leading-relaxed text-neutral-700">
                        {selectedEvent.description}
                      </p>
                    </div>

                    {/* Details Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 bg-neutral-50 rounded-xl border border-neutral-100 text-xs sm:text-sm">
                      <div>
                        <span className="font-bold text-neutral-muted block mb-0.5 text-xs">Date & Time</span>
                        <span className="font-semibold text-neutral-ink">
                          {formatEventDate(selectedEvent.start_date)} ({selectedEvent.start_time} - {selectedEvent.end_time})
                        </span>
                      </div>
                      <div>
                        <span className="font-bold text-neutral-muted block mb-0.5 text-xs">Venue & Location</span>
                        <span className="font-semibold text-neutral-ink">{selectedEvent.venue}</span>
                      </div>
                      {getEventMapsUrl(selectedEvent) && (
                        <div className="sm:col-span-2 pt-2 border-t border-neutral-200">
                          <a
                            href={getEventMapsUrl(selectedEvent)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-brand-green-dark font-bold hover:underline inline-flex items-center gap-1 text-xs"
                          >
                            📍 Open Location in Google Maps &rarr;
                          </a>
                        </div>
                      )}
                    </div>

                    {/* Distinguished Guests Section */}
                    {Array.isArray(selectedEvent.guests) && selectedEvent.guests.length > 0 && (
                      <div className="space-y-2.5">
                        <h4 className="font-bold text-xs uppercase tracking-wider text-amber-900">
                          Distinguished Guests
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {selectedEvent.guests.map((g, i) => (
                            <div key={i} className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/70 text-xs">
                              <p className="font-bold text-amber-950 text-sm">⭐ {g.name}</p>
                              <p className="text-amber-800 font-medium mt-0.5">{g.designation}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right Sidebar: Official Event Organisers */}
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200/80 space-y-3">
                      <h4 className="font-bold text-xs uppercase tracking-wider text-brand-green-dark">
                        Official Event Organisers
                      </h4>
                      <div className="space-y-2">
                        {Array.isArray(selectedEvent.organisers) && selectedEvent.organisers.length > 0 ? (
                          selectedEvent.organisers.map((org, i) => (
                            <div key={i} className="text-xs p-3 rounded-lg bg-white border border-neutral-100 space-y-1">
                              <div className="font-semibold text-neutral-ink">
                                {org.name} <span className="text-neutral-500 font-normal">({org.designation || 'Coordinator'})</span>
                              </div>
                              <div className="font-mono text-neutral-700">{org.phone || 'N/A'}</div>
                              {org.email && (
                                <div className="text-[0.6875rem] text-neutral-500 break-all">{org.email}</div>
                              )}
                            </div>
                          ))
                        ) : (
                          <div className="text-xs p-2.5 rounded-lg bg-white text-neutral-600">
                            {selectedEvent.organizer_name || 'TNV State Coordinator'}, Phone: {selectedEvent.organizer_contact || 'N/A'}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Long Term Volunteer Notice Banner */}
                <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-4 text-xs text-emerald-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div>
                    <strong className="block font-bold">Thinking long term?</strong>
                    <span>
                      Register as a permanent TNV Volunteer — this event registration will be automatically linked, and{' '}
                      <strong>volunteer points ({selectedEvent.points ?? 50} pts) will be added on completion of this event!</strong>
                    </span>
                  </div>
                  <Link
                    to="/register"
                    className="shrink-0 px-4 py-2 rounded-lg bg-brand-green text-white font-bold text-xs hover:bg-brand-green-dark transition-colors shadow-xs"
                  >
                    Register as Volunteer
                  </Link>
                </div>
              </div>

              {/* Action Buttons Footer */}
              <div className="p-5 sm:p-6 border-t border-neutral-100 bg-neutral-50/90 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => handleShareEvent(selectedEvent, e)}
                    className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 inline-flex items-center gap-1.5"
                    title="Share Event"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
                    </svg>
                    Share
                  </button>
                  {selectedEvent.status !== 'Completed' && selectedEvent.is_checkout_open && (
                    <button
                      type="button"
                      onClick={() => {
                        handleOpenVisitorRegister(selectedEvent, true);
                        closeEventDetails();
                      }}
                      className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-brand-green/40 bg-emerald-50 text-brand-green-dark hover:bg-emerald-100 inline-flex items-center gap-1.5"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h6v6H3V4zm12 0h6v6h-6V4zM3 14h6v6H3v-6zm12 3h2m2 0h2m-6 3h6" />
                      </svg>
                      Show QR
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-end">
                  {selectedEvent.status === 'Completed' ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          openCertificateView(selectedEvent);
                          closeEventDetails();
                        }}
                        className="px-4 py-2.5 text-xs font-bold rounded-xl bg-emerald-100 text-emerald-900 hover:bg-emerald-200 transition-colors"
                      >
                        🎓 Get Participation Certificate
                      </button>
                      <span className="text-xs font-semibold text-neutral-500 py-2">
                        Event Concluded · Registration Closed
                      </span>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          handleOpenMemberRegister(selectedEvent);
                          closeEventDetails();
                        }}
                        className="w-full sm:w-56 min-h-[42px] px-4 py-2.5 text-xs font-bold rounded-xl bg-white border border-brand-green text-brand-green-dark hover:bg-emerald-50 transition-colors inline-flex items-center justify-center text-center"
                      >
                        Register if already a member
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          handleOpenVisitorRegister(selectedEvent);
                          closeEventDetails();
                        }}
                        className="btn-primary w-full sm:w-56 min-h-[42px] px-4 py-2.5 text-xs font-bold border border-brand-green shadow-sm inline-flex items-center justify-center text-center"
                      >
                        Register only for this event
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
