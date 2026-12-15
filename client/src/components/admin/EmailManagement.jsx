import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Spinner from '../Spinner.jsx';
import { TEMPLATE_PRESETS, MERGE_TAGS, interpolateMergeTags } from '../../lib/emailPresets.js';
import {
  getCommunicationDonors,
  dispatchCommunicationEmail,
  sendCommunicationTestEmail,
  getEmailTemplates,
  createEmailTemplate,
  updateEmailTemplate,
  deleteEmailTemplate,
  getEmailHistory,
  deleteEmailHistory
} from '../../lib/adminService.js';

const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;
const ACCEPT_ATTR = '.pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.csv,.txt';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const formatBytes = bytes => {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const formatWhen = iso => (iso
  ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })
  : '—');

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export default function EmailManagement({ members = [], adminEmail = '' }) {
  const [activeTab, setActiveTab] = useState('compose'); // compose | templates | history
  const [notice, setNotice] = useState(null); // { tone: 'ok' | 'error' | 'info', text }

  // Targeting
  const [targetMode, setTargetMode] = useState('members'); // members | donors | single | manual
  const [statusFilter, setStatusFilter] = useState('approved'); // all | approved | pending | blocked
  const [districtFilter, setDistrictFilter] = useState('');
  const [constituencyFilter, setConstituencyFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState([]);

  // Donors
  const [donors, setDonors] = useState([]);
  const [donorsLoading, setDonorsLoading] = useState(false);
  const [selectedDonorEmails, setSelectedDonorEmails] = useState([]);

  // Single & Manual
  const [singleEmail, setSingleEmail] = useState('');
  const [singleName, setSingleName] = useState('');
  const [singleDistrict, setSingleDistrict] = useState('');
  const [manualText, setManualText] = useState('');

  // Composer
  const [presetKey, setPresetKey] = useState('announcement');
  const [subject, setSubject] = useState(TEMPLATE_PRESETS.announcement.defaultSubject);
  const [body, setBody] = useState(TEMPLATE_PRESETS.announcement.defaultBody);
  const [hasCta, setHasCta] = useState(true);
  const [ctaText, setCtaText] = useState(TEMPLATE_PRESETS.announcement.defaultCtaText);
  const [ctaUrl, setCtaUrl] = useState(TEMPLATE_PRESETS.announcement.defaultCtaUrl);
  const [attachments, setAttachments] = useState([]); // [{ id, filename, contentType, size, content }]
  const [testTo, setTestTo] = useState(adminEmail);
  const [sendingTest, setSendingTest] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const fileInputRef = useRef(null);
  const bodyRef = useRef(null);

  // Templates
  const [templates, setTemplates] = useState([]);
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [tplModal, setTplModal] = useState(null); // null | { mode: 'create' | 'edit', item? }
  const [tplForm, setTplForm] = useState({ name: '', template_type: 'announcement', subject: '', body: '', hasCta: false, cta_text: '', cta_url: '' });
  const [tplSaving, setTplSaving] = useState(false);
  const [previewTpl, setPreviewTpl] = useState(null);

  // History
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [viewingHistory, setViewingHistory] = useState(null);

  const loadTemplates = useCallback(async () => {
    setTemplatesLoading(true);
    const res = await getEmailTemplates();
    setTemplates(res.ok ? res.data.templates || [] : []);
    setTemplatesLoading(false);
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    const res = await getEmailHistory();
    setHistory(res.ok ? res.data.history || [] : []);
    setHistoryLoading(false);
  }, []);

  const loadDonors = useCallback(async () => {
    setDonorsLoading(true);
    const res = await getCommunicationDonors();
    setDonors(res.ok ? res.data.donors || [] : []);
    setDonorsLoading(false);
  }, []);

  useEffect(() => {
    loadTemplates();
    loadHistory();
  }, [loadTemplates, loadHistory]);

  useEffect(() => {
    if (targetMode === 'donors' && donors.length === 0 && !donorsLoading) {
      loadDonors();
    }
  }, [targetMode, donors.length, donorsLoading, loadDonors]);

  // Member filtering
  const memberPool = useMemo(
    () => (members || []).filter(m => m && m.role !== 'master_admin' && EMAIL_RE.test(String(m.email || '').trim())),
    [members]
  );

  const districts = useMemo(
    () => Array.from(new Set(memberPool.map(m => m.district_name).filter(Boolean))).sort(),
    [memberPool]
  );

  const constituencies = useMemo(
    () => Array.from(new Set(
      memberPool
        .filter(m => !districtFilter || m.district_name === districtFilter)
        .map(m => m.assembly_constituency)
        .filter(Boolean)
    )).sort(),
    [memberPool, districtFilter]
  );

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memberPool.filter(m => {
      if (statusFilter === 'blocked' && !m.blocked) return false;
      if (statusFilter === 'approved' && (m.blocked || m.status !== 'approved')) return false;
      if (statusFilter === 'pending' && (m.blocked || m.status !== 'pending')) return false;
      if (districtFilter && m.district_name !== districtFilter) return false;
      if (constituencyFilter && m.assembly_constituency !== constituencyFilter) return false;
      if (q && ![m.full_name, m.email, m.phone, m.tnv_id, m.district_name].some(v => String(v || '').toLowerCase().includes(q))) {
        return false;
      }
      return true;
    });
  }, [memberPool, statusFilter, districtFilter, constituencyFilter, search]);

  const filteredDonors = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return donors;
    return donors.filter(d => [d.name, d.email, d.phone, d.district].some(v => String(v || '').toLowerCase().includes(q)));
  }, [donors, search]);

  const manualRecipients = useMemo(() => {
    const tokens = manualText.split(/[\n,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
    const seen = new Set();
    const valid = [];
    for (const email of tokens) {
      if (EMAIL_RE.test(email) && !seen.has(email)) {
        seen.add(email);
        valid.push({ email, name: email.split('@')[0] });
      }
    }
    return valid;
  }, [manualText]);

  const resolvedRecipients = useMemo(() => {
    if (targetMode === 'members') {
      const set = new Set(selectedMemberIds);
      return memberPool
        .filter(m => set.has(m.id))
        .map(m => ({
          email: String(m.email).trim().toLowerCase(),
          name: m.full_name,
          district: m.district_name,
          constituency: m.assembly_constituency
        }));
    }
    if (targetMode === 'donors') {
      const set = new Set(selectedDonorEmails);
      return donors
        .filter(d => set.has(d.email))
        .map(d => ({ email: d.email, name: d.name, district: d.district }));
    }
    if (targetMode === 'single') {
      const clean = singleEmail.trim().toLowerCase();
      if (!EMAIL_RE.test(clean)) return [];
      return [{ email: clean, name: singleName.trim() || undefined, district: singleDistrict.trim() || undefined }];
    }
    return manualRecipients;
  }, [targetMode, selectedMemberIds, memberPool, selectedDonorEmails, donors, singleEmail, singleName, singleDistrict, manualRecipients]);

  const totalAttachmentBytes = useMemo(
    () => attachments.reduce((sum, a) => sum + (a.size || 0), 0),
    [attachments]
  );

  const applyPreset = key => {
    const p = TEMPLATE_PRESETS[key] || TEMPLATE_PRESETS.announcement;
    setPresetKey(key);
    setSubject(p.defaultSubject);
    setBody(p.defaultBody);
    setHasCta(Boolean(p.defaultCtaText && p.defaultCtaUrl));
    setCtaText(p.defaultCtaText || '');
    setCtaUrl(p.defaultCtaUrl || '');
  };

  const applyCustomTemplate = tpl => {
    setPresetKey(tpl.template_type || 'announcement');
    setSubject(tpl.subject || '');
    setBody(tpl.body || '');
    setHasCta(Boolean(tpl.cta_text && tpl.cta_url));
    setCtaText(tpl.cta_text || '');
    setCtaUrl(tpl.cta_url || '');
    setActiveTab('compose');
    setNotice({ tone: 'info', text: `Loaded template "${tpl.name}" into the composer.` });
  };

  const insertMergeTag = tag => {
    const el = bodyRef.current;
    if (!el) {
      setBody(prev => `${prev}${tag}`);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = body.slice(0, start) + tag + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + tag.length, start + tag.length);
    });
  };

  const handleFilesSelected = async e => {
    const files = Array.from(e.target.files || []);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!files.length) return;
    setNotice(null);

    if (attachments.length + files.length > MAX_ATTACHMENTS) {
      setNotice({ tone: 'error', text: `You can attach at most ${MAX_ATTACHMENTS} files per email.` });
      return;
    }

    let runningBytes = totalAttachmentBytes;
    const added = [];
    for (const file of files) {
      if (runningBytes + file.size > MAX_ATTACHMENT_BYTES) {
        setNotice({ tone: 'error', text: `Adding "${file.name}" would exceed the 3 MB total attachment limit.` });
        return;
      }
      try {
        const content = await readFileAsBase64(file);
        runningBytes += file.size;
        added.push({
          id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          filename: file.name,
          contentType: file.type || 'application/octet-stream',
          size: file.size,
          content
        });
      } catch (err) {
        setNotice({ tone: 'error', text: err.message });
        return;
      }
    }
    setAttachments(prev => [...prev, ...added]);
  };

  const handleSendTest = async () => {
    setNotice(null);
    const to = testTo.trim();
    if (!EMAIL_RE.test(to)) {
      setNotice({ tone: 'error', text: 'Enter a valid test recipient email address.' });
      return;
    }
    setSendingTest(true);
    const res = await sendCommunicationTestEmail({
      to,
      subject: subject.trim(),
      message: body.trim(),
      templatePreset: presetKey,
      ctaText: hasCta ? ctaText.trim() : undefined,
      ctaUrl: hasCta ? ctaUrl.trim() : undefined,
      attachments: attachments.map(({ filename, contentType, content }) => ({ filename, contentType, content }))
    });
    setSendingTest(false);
    if (res.ok) {
      const loggedOnly = res.data?.entry?.status === 'logged';
      setNotice({
        tone: 'ok',
        text: loggedOnly
          ? `Test email logged for ${to} (no external mail provider configured).`
          : `Test email sent to ${to}.`
      });
    } else {
      setNotice({ tone: 'error', text: res.data?.error || 'Could not send test email.' });
    }
  };

  const handleDispatch = async () => {
    setConfirmOpen(false);
    setNotice(null);
    setDispatching(true);
    const res = await dispatchCommunicationEmail({
      recipients: resolvedRecipients,
      subject: subject.trim(),
      message: body.trim(),
      templatePreset: presetKey,
      ctaText: hasCta ? ctaText.trim() : undefined,
      ctaUrl: hasCta ? ctaUrl.trim() : undefined,
      attachments: attachments.map(({ filename, contentType, content }) => ({ filename, contentType, content }))
    });
    setDispatching(false);
    if (res.ok) {
      const d = res.data;
      setNotice({
        tone: 'ok',
        text: `Dispatched to ${d.total} recipient${d.total === 1 ? '' : 's'}: ${d.sent} sent${d.queued ? `, ${d.queued} queued` : ''}${d.failed ? `, ${d.failed} failed` : ''}.`
      });
      loadHistory();
    } else {
      setNotice({ tone: 'error', text: res.data?.error || 'Dispatch failed. Please try again.' });
    }
  };

  const openTemplateModal = (mode, item = null) => {
    setTplModal({ mode, item });
    if (mode === 'edit' && item) {
      setTplForm({
        name: item.name || '',
        template_type: item.template_type || 'announcement',
        subject: item.subject || '',
        body: item.body || '',
        hasCta: Boolean(item.cta_text && item.cta_url),
        cta_text: item.cta_text || '',
        cta_url: item.cta_url || ''
      });
    } else {
      setTplForm({
        name: '',
        template_type: 'announcement',
        subject: '',
        body: '',
        hasCta: false,
        cta_text: '',
        cta_url: ''
      });
    }
  };

  const saveTemplate = async e => {
    e.preventDefault();
    setTplSaving(true);
    const payload = {
      name: tplForm.name.trim(),
      template_type: tplForm.template_type,
      subject: tplForm.subject.trim(),
      body: tplForm.body.trim(),
      cta_text: tplForm.hasCta ? tplForm.cta_text.trim() : null,
      cta_url: tplForm.hasCta ? tplForm.cta_url.trim() : null
    };
    const res = tplModal?.mode === 'edit' && tplModal.item
      ? await updateEmailTemplate(tplModal.item.id, payload)
      : await createEmailTemplate(payload);
    setTplSaving(false);
    if (res.ok) {
      setTplModal(null);
      loadTemplates();
      setNotice({ tone: 'ok', text: `Template "${payload.name}" saved.` });
    } else {
      setNotice({ tone: 'error', text: res.data?.error || 'Could not save template.' });
    }
  };

  const removeTemplate = async item => {
    const res = await deleteEmailTemplate(item.id);
    if (res.ok) {
      setTemplates(prev => prev.filter(t => t.id !== item.id));
      setNotice({ tone: 'ok', text: `Deleted template "${item.name}".` });
    } else {
      setNotice({ tone: 'error', text: res.data?.error || 'Could not delete template.' });
    }
  };

  const removeHistory = async item => {
    const res = await deleteEmailHistory(item.id);
    if (res.ok) {
      setHistory(prev => prev.filter(h => h.id !== item.id));
      if (viewingHistory?.id === item.id) setViewingHistory(null);
      setNotice({ tone: 'ok', text: 'History entry deleted.' });
    } else {
      setNotice({ tone: 'error', text: res.data?.error || 'Could not delete history entry.' });
    }
  };

  const previewRecipient = resolvedRecipients[0] || {
    name: 'Arun Kumar',
    email: 'volunteer@example.com',
    district: 'Chennai',
    constituency: 'Saidapet'
  };
  const preset = TEMPLATE_PRESETS[presetKey] || TEMPLATE_PRESETS.announcement;
  const canSend = resolvedRecipients.length > 0 && subject.trim() && body.trim() && !dispatching;

  return (
    <section className="space-y-5">
      {/* Header + Tabs */}
      <div className="bg-white rounded-2xl shadow-sm border border-brand-green-tint p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-brand-green-dark text-base sm:text-lg font-display">Email Management</h3>
            <p className="text-xs text-neutral-muted mt-0.5">
              Compose targeted emails with file attachments, manage reusable templates, and review broadcast history.
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-neutral-100 p-1 self-start sm:self-auto">
            {[
              ['compose', 'Compose & Send'],
              ['templates', `Templates (${templates.length})`],
              ['history', `History (${history.length})`]
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  activeTab === id ? 'bg-white text-brand-green-dark shadow-sm' : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {notice && (
          <div
            className={`mt-4 rounded-xl px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-2 ${
              notice.tone === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : notice.tone === 'info'
                  ? 'bg-blue-50 text-blue-800 border border-blue-200'
                  : 'bg-rose-50 text-rose-700 border border-rose-200'
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="font-bold opacity-70 hover:opacity-100">✕</button>
          </div>
        )}
      </div>

      {/* TAB 1: COMPOSE & SEND */}
      {activeTab === 'compose' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left: Recipients + Composer */}
          <div className="xl:col-span-7 space-y-5">
            {/* Step 1: Audience Targeting */}
            <div className="bg-white rounded-2xl shadow-sm border border-brand-green-tint p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-bold text-sm text-brand-green-dark font-display">1. Choose Recipients</h4>
                <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-brand-green-tint text-brand-green-dark">
                  {resolvedRecipients.length} selected
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  ['members', 'Members'],
                  ['donors', 'Donors'],
                  ['single', 'Single Email'],
                  ['manual', 'Manual Bulk']
                ].map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTargetMode(m)}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold transition ${
                      targetMode === m
                        ? 'border-brand-green bg-brand-green-tint text-brand-green-dark'
                        : 'border-neutral-200 text-neutral-600 hover:bg-neutral-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {targetMode === 'members' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <select
                      value={statusFilter}
                      onChange={e => setStatusFilter(e.target.value)}
                      className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs"
                    >
                      <option value="approved">Approved Members</option>
                      <option value="pending">Pending Approval</option>
                      <option value="blocked">Blocked</option>
                      <option value="all">All Statuses</option>
                    </select>
                    <select
                      value={districtFilter}
                      onChange={e => { setDistrictFilter(e.target.value); setConstituencyFilter(''); }}
                      className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs"
                    >
                      <option value="">All Districts</option>
                      {districts.map(d => <option key={d} value={d}>{d}</option>)}
                    </select>
                    <select
                      value={constituencyFilter}
                      onChange={e => setConstituencyFilter(e.target.value)}
                      className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs"
                    >
                      <option value="">All Constituencies</option>
                      {constituencies.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      placeholder="Search name, email, TNV ID..."
                      className="flex-1 min-w-[180px] rounded-lg border border-neutral-300 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setSelectedMemberIds(filteredMembers.map(m => m.id))}
                      className="px-2.5 py-1.5 rounded-lg border border-neutral-300 text-xs font-bold hover:bg-neutral-50"
                    >
                      Select All ({filteredMembers.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedMemberIds([])}
                      className="px-2.5 py-1.5 rounded-lg border border-neutral-300 text-xs font-bold hover:bg-neutral-50"
                    >
                      Clear
                    </button>
                  </div>

                  <div className="max-h-52 overflow-y-auto border border-neutral-200 rounded-xl divide-y divide-neutral-100">
                    {filteredMembers.length === 0 ? (
                      <p className="p-4 text-center text-xs text-neutral-500">No members with valid emails match these filters.</p>
                    ) : (
                      filteredMembers.slice(0, 200).map(m => {
                        const checked = selectedMemberIds.includes(m.id);
                        return (
                          <label key={m.id} className="flex items-center gap-3 px-3 py-2 text-xs hover:bg-neutral-50 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => setSelectedMemberIds(prev => checked ? prev.filter(x => x !== m.id) : [...prev, m.id])}
                              className="rounded border-neutral-300 text-brand-green"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-neutral-800 truncate">{m.full_name}</p>
                              <p className="text-[0.6875rem] text-neutral-500 truncate">
                                {m.email} {m.district_name ? `· ${m.district_name}` : ''}
                              </p>
                            </div>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {targetMode === 'donors' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      placeholder="Search donor name or email..."
                      className="flex-1 min-w-[180px] rounded-lg border border-neutral-300 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setSelectedDonorEmails(filteredDonors.map(d => d.email))}
                      className="px-2.5 py-1.5 rounded-lg border border-neutral-300 text-xs font-bold hover:bg-neutral-50"
                    >
                      Select All ({filteredDonors.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedDonorEmails([])}
                      className="px-2.5 py-1.5 rounded-lg border border-neutral-300 text-xs font-bold hover:bg-neutral-50"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="max-h-52 overflow-y-auto border border-neutral-200 rounded-xl divide-y divide-neutral-100">
                    {donorsLoading ? (
                      <div className="p-4 text-center"><Spinner className="mx-auto" /></div>
                    ) : filteredDonors.length === 0 ? (
                      <p className="p-4 text-center text-xs text-neutral-500">No donors with email addresses found.</p>
                    ) : (
                      filteredDonors.map(d => {
                        const checked = selectedDonorEmails.includes(d.email);
                        return (
                          <label key={d.email} className="flex items-center gap-3 px-3 py-2 text-xs hover:bg-neutral-50 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => setSelectedDonorEmails(prev => checked ? prev.filter(x => x !== d.email) : [...prev, d.email])}
                              className="rounded border-neutral-300 text-brand-green"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-neutral-800 truncate">{d.name}</p>
                              <p className="text-[0.6875rem] text-neutral-500 truncate">{d.email}</p>
                            </div>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {targetMode === 'single' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="email"
                    value={singleEmail}
                    onChange={e => setSingleEmail(e.target.value)}
                    placeholder="Recipient email *"
                    className="rounded-lg border border-neutral-300 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={singleName}
                    onChange={e => setSingleName(e.target.value)}
                    placeholder="Recipient name (optional)"
                    className="rounded-lg border border-neutral-300 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={singleDistrict}
                    onChange={e => setSingleDistrict(e.target.value)}
                    placeholder="District (optional)"
                    className="rounded-lg border border-neutral-300 px-3 py-2 text-xs"
                  />
                </div>
              )}

              {targetMode === 'manual' && (
                <div className="space-y-1.5">
                  <textarea
                    rows={4}
                    value={manualText}
                    onChange={e => setManualText(e.target.value)}
                    placeholder="Paste email addresses separated by commas, semicolons, or new lines..."
                    className="w-full rounded-xl border border-neutral-300 p-3 text-xs font-mono"
                  />
                  <p className="text-[0.6875rem] text-neutral-500">
                    {manualRecipients.length} valid unique email{manualRecipients.length === 1 ? '' : 's'} detected.
                  </p>
                </div>
              )}
            </div>

            {/* Step 2: Message, Presets & Attachments */}
            <div className="bg-white rounded-2xl shadow-sm border border-brand-green-tint p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-bold text-sm text-brand-green-dark font-display">2. Compose Email</h4>
                {templates.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={e => {
                      const tpl = templates.find(t => t.id === e.target.value);
                      if (tpl) applyCustomTemplate(tpl);
                      e.target.value = '';
                    }}
                    className="rounded-lg border border-neutral-300 px-2.5 py-1 text-xs"
                  >
                    <option value="">Load saved template...</option>
                    {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                )}
              </div>

              {/* Preset Pills */}
              <div className="flex flex-wrap gap-1.5">
                {Object.values(TEMPLATE_PRESETS).map(p => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => applyPreset(p.key)}
                    className={`px-2.5 py-1 rounded-full text-[0.6875rem] font-bold border transition ${
                      presetKey === p.key
                        ? 'border-brand-green bg-brand-green text-white'
                        : 'border-neutral-200 bg-neutral-50 text-neutral-700 hover:bg-neutral-100'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">Subject</label>
                <input
                  type="text"
                  value={subject}
                  onChange={e => setSubject(e.target.value)}
                  placeholder="Email subject..."
                  className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-bold text-neutral-700">Message Body</label>
                  <div className="flex flex-wrap gap-1">
                    {MERGE_TAGS.map(m => (
                      <button
                        key={m.tag}
                        type="button"
                        onClick={() => insertMergeTag(m.tag)}
                        title={`Insert ${m.tag}`}
                        className="px-2 py-0.5 rounded bg-neutral-100 hover:bg-brand-green-tint text-[0.6875rem] font-mono text-neutral-700"
                      >
                        {m.tag}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  ref={bodyRef}
                  rows={8}
                  value={body}
                  onChange={e => setBody(e.target.value)}
                  placeholder="Write your email message..."
                  className="w-full rounded-xl border border-neutral-300 p-3 text-sm"
                />
              </div>

              {/* Optional CTA */}
              <div className="rounded-xl border border-neutral-200 p-3 space-y-2.5">
                <label className="flex items-center gap-2 text-xs font-bold text-neutral-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasCta}
                    onChange={e => setHasCta(e.target.checked)}
                    className="rounded border-neutral-300 text-brand-green"
                  />
                  Include Call-to-Action Button
                </label>
                {hasCta && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={ctaText}
                      onChange={e => setCtaText(e.target.value)}
                      placeholder="Button label (e.g. Open Dashboard)"
                      className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="url"
                      value={ctaUrl}
                      onChange={e => setCtaUrl(e.target.value)}
                      placeholder="https://..."
                      className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                )}
              </div>

              {/* File Attachments */}
              <div className="rounded-xl border border-dashed border-neutral-300 bg-neutral-50/60 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-neutral-800">
                      Attachments ({attachments.length}/{MAX_ATTACHMENTS}) · {formatBytes(totalAttachmentBytes)} / 3 MB
                    </p>
                    <p className="text-[0.6875rem] text-neutral-500">
                      PDF, images, Word, Excel, CSV, or TXT files.
                    </p>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={ACCEPT_ATTR}
                    onChange={handleFilesSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={attachments.length >= MAX_ATTACHMENTS}
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg border border-brand-green text-brand-green-dark bg-white text-xs font-bold hover:bg-brand-green-tint disabled:opacity-50"
                  >
                    + Attach Files
                  </button>
                </div>

                {attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {attachments.map(att => (
                      <div
                        key={att.id}
                        className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white border border-neutral-200 text-xs"
                      >
                        <span className="font-medium text-neutral-800 max-w-[180px] truncate">{att.filename}</span>
                        <span className="text-[0.6875rem] text-neutral-500">{formatBytes(att.size)}</span>
                        <button
                          type="button"
                          onClick={() => setAttachments(prev => prev.filter(x => x.id !== att.id))}
                          className="text-rose-600 font-bold hover:text-rose-800"
                          title="Remove attachment"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Test + Send Actions */}
              <div className="pt-2 border-t border-neutral-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <input
                    type="email"
                    value={testTo}
                    onChange={e => setTestTo(e.target.value)}
                    placeholder="Test email address"
                    className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs w-48"
                  />
                  <button
                    type="button"
                    disabled={sendingTest}
                    onClick={handleSendTest}
                    className="px-3 py-1.5 rounded-lg border border-neutral-300 text-xs font-bold hover:bg-neutral-50 disabled:opacity-50"
                  >
                    {sendingTest ? 'Sending...' : 'Send Test'}
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!canSend}
                  onClick={() => setConfirmOpen(true)}
                  className="px-4 py-2 rounded-xl bg-brand-green text-white text-xs font-bold hover:bg-brand-green-dark disabled:opacity-50"
                >
                  {dispatching ? 'Dispatching...' : `Review & Send (${resolvedRecipients.length})`}
                </button>
              </div>
            </div>
          </div>

          {/* Right: Live Preview */}
          <div className="xl:col-span-5 bg-white rounded-2xl shadow-sm border border-brand-green-tint p-4 sm:p-5 space-y-3 xl:sticky xl:top-4">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-sm text-brand-green-dark font-display">Live Email Preview</h4>
              <span className="text-[0.6875rem] text-neutral-500">Sample: {previewRecipient.name || previewRecipient.email}</span>
            </div>
            <div className="rounded-xl border border-neutral-200 overflow-hidden bg-neutral-100">
              <div className="bg-brand-green px-4 py-3 text-white">
                <p className="font-bold text-sm">Tamil Nadu Volunteers</p>
                <p className="text-[0.6875rem] text-amber-300">தமிழ்நாடு தன்னார்வலர்கள்</p>
              </div>
              <div className="bg-white p-4 space-y-3">
                <span className={`inline-block px-2.5 py-0.5 rounded-full text-[0.6875rem] font-bold border ${preset.badgeClass}`}>
                  {preset.badge}
                </span>
                <p className="text-xs font-bold text-neutral-500">
                  Subject: <span className="text-neutral-900">{interpolateMergeTags(subject, previewRecipient) || '—'}</span>
                </p>
                <div className="text-xs text-neutral-700 whitespace-pre-wrap leading-relaxed border-t border-neutral-100 pt-3">
                  {interpolateMergeTags(body, previewRecipient) || 'Your message will appear here...'}
                </div>
                {hasCta && ctaText.trim() && ctaUrl.trim() && (
                  <div className="pt-2">
                    <span className="inline-block px-4 py-2 rounded-lg bg-brand-green text-white text-xs font-bold">
                      {interpolateMergeTags(ctaText, previewRecipient)}
                    </span>
                  </div>
                )}
                {attachments.length > 0 && (
                  <div className="pt-2 border-t border-neutral-100">
                    <p className="text-[0.6875rem] font-bold text-neutral-500 mb-1">Attachments ({attachments.length}):</p>
                    <div className="flex flex-wrap gap-1.5">
                      {attachments.map(a => (
                        <span key={a.id} className="px-2 py-0.5 rounded bg-neutral-100 text-[0.6875rem] text-neutral-700">
                          {a.filename} ({formatBytes(a.size)})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TEMPLATES */}
      {activeTab === 'templates' && (
        <div className="bg-white rounded-2xl shadow-sm border border-brand-green-tint p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h4 className="font-bold text-sm text-brand-green-dark font-display">Saved Email Templates</h4>
              <p className="text-xs text-neutral-muted">Create reusable templates with merge tags for quick dispatches.</p>
            </div>
            <button
              type="button"
              onClick={() => openTemplateModal('create')}
              className="px-3.5 py-2 rounded-xl bg-brand-green text-white text-xs font-bold hover:bg-brand-green-dark"
            >
              + New Template
            </button>
          </div>

          {templatesLoading ? (
            <div className="py-8 text-center"><Spinner className="mx-auto" /></div>
          ) : templates.length === 0 ? (
            <p className="py-10 text-center text-xs text-neutral-500">No custom templates saved yet. Click &quot;+ New Template&quot; to create one.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {templates.map(tpl => {
                const p = TEMPLATE_PRESETS[tpl.template_type] || TEMPLATE_PRESETS.announcement;
                return (
                  <div key={tpl.id} className="rounded-xl border border-neutral-200 p-4 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h5 className="font-bold text-sm text-neutral-900 truncate">{tpl.name}</h5>
                        <span className={`px-2 py-0.5 rounded-full text-[0.625rem] font-bold border ${p.badgeClass}`}>
                          {p.label}
                        </span>
                      </div>
                      <p className="text-xs font-medium text-neutral-700 truncate">{tpl.subject}</p>
                      <p className="text-xs text-neutral-500 line-clamp-3 whitespace-pre-wrap">{tpl.body}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100">
                      <button
                        type="button"
                        onClick={() => applyCustomTemplate(tpl)}
                        className="px-2.5 py-1 rounded-lg bg-brand-green text-white text-xs font-bold hover:bg-brand-green-dark"
                      >
                        Use in Composer
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTpl(tpl)}
                        className="px-2.5 py-1 rounded-lg border border-neutral-300 text-xs font-bold hover:bg-neutral-50"
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => openTemplateModal('edit', tpl)}
                        className="px-2.5 py-1 rounded-lg border border-neutral-300 text-xs font-bold hover:bg-neutral-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => removeTemplate(tpl)}
                        className="px-2.5 py-1 rounded-lg border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-50 ml-auto"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: BROADCAST HISTORY */}
      {activeTab === 'history' && (
        <div className="bg-white rounded-2xl shadow-sm border border-brand-green-tint p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h4 className="font-bold text-sm text-brand-green-dark font-display">Broadcast History</h4>
              <p className="text-xs text-neutral-muted">Past campaigns dispatched from Email Management.</p>
            </div>
            <button
              type="button"
              onClick={loadHistory}
              className="px-3 py-1.5 rounded-lg border border-neutral-300 text-xs font-bold hover:bg-neutral-50"
            >
              Refresh
            </button>
          </div>

          {historyLoading ? (
            <div className="py-8 text-center"><Spinner className="mx-auto" /></div>
          ) : history.length === 0 ? (
            <p className="py-10 text-center text-xs text-neutral-500">No broadcasts sent from Email Management yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 text-neutral-500 uppercase text-[0.625rem]">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Subject</th>
                    <th className="py-2 pr-3">Recipients</th>
                    <th className="py-2 pr-3">Attachments</th>
                    <th className="py-2 pr-3">Sender</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {history.map(item => (
                    <tr key={item.id} className="hover:bg-neutral-50">
                      <td className="py-2.5 pr-3 whitespace-nowrap text-neutral-600">{formatWhen(item.created_at)}</td>
                      <td className="py-2.5 pr-3 font-bold text-neutral-900 max-w-xs truncate">{item.subject}</td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <span className="text-emerald-700 font-bold">{item.sent_count} sent</span>
                        {item.queued_count > 0 && <span className="text-amber-700 ml-1">· {item.queued_count} queued</span>}
                        {item.failed_count > 0 && <span className="text-rose-700 ml-1">· {item.failed_count} failed</span>}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap text-neutral-600">
                        {item.attachments?.length ? `${item.attachments.length} file(s)` : '—'}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap text-neutral-600">{item.sender_name}</td>
                      <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => setViewingHistory(item)}
                          className="px-2 py-1 rounded border border-neutral-300 font-bold hover:bg-neutral-100"
                        >
                          Details
                        </button>
                        <button
                          type="button"
                          onClick={() => removeHistory(item)}
                          className="px-2 py-1 rounded border border-rose-200 text-rose-700 font-bold hover:bg-rose-50"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* CONFIRM DISPATCH MODAL */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <h4 className="font-bold text-base text-brand-green-dark font-display">Confirm Email Dispatch</h4>
            <div className="text-xs text-neutral-700 space-y-1.5 bg-neutral-50 rounded-xl p-3 border border-neutral-200">
              <p><strong>Recipients:</strong> {resolvedRecipients.length}</p>
              <p><strong>Subject:</strong> {subject}</p>
              <p><strong>Attachments:</strong> {attachments.length ? attachments.map(a => a.filename).join(', ') : 'None'}</p>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmOpen(false)} className="px-3.5 py-2 rounded-xl border border-neutral-300 text-xs font-bold">
                Cancel
              </button>
              <button type="button" onClick={handleDispatch} className="px-4 py-2 rounded-xl bg-brand-green text-white text-xs font-bold hover:bg-brand-green-dark">
                Send Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CREATE/EDIT TEMPLATE MODAL */}
      {tplModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={saveTemplate} className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3 shadow-xl max-h-[90vh] overflow-y-auto">
            <h4 className="font-bold text-base text-brand-green-dark font-display">
              {tplModal.mode === 'edit' ? 'Edit Template' : 'New Email Template'}
            </h4>
            <input
              required
              type="text"
              value={tplForm.name}
              onChange={e => setTplForm(f => ({ ...f, name: e.target.value }))}
              placeholder="Template name *"
              className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs"
            />
            <select
              value={tplForm.template_type}
              onChange={e => setTplForm(f => ({ ...f, template_type: e.target.value }))}
              className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs"
            >
              {Object.values(TEMPLATE_PRESETS).map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
            <input
              required
              type="text"
              value={tplForm.subject}
              onChange={e => setTplForm(f => ({ ...f, subject: e.target.value }))}
              placeholder="Subject *"
              className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-xs"
            />
            <textarea
              required
              rows={6}
              value={tplForm.body}
              onChange={e => setTplForm(f => ({ ...f, body: e.target.value }))}
              placeholder="Message body *"
              className="w-full rounded-xl border border-neutral-300 p-3 text-xs"
            />
            <label className="flex items-center gap-2 text-xs font-bold text-neutral-700">
              <input
                type="checkbox"
                checked={tplForm.hasCta}
                onChange={e => setTplForm(f => ({ ...f, hasCta: e.target.checked }))}
              />
              Include CTA Button
            </label>
            {tplForm.hasCta && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={tplForm.cta_text}
                  onChange={e => setTplForm(f => ({ ...f, cta_text: e.target.value }))}
                  placeholder="CTA text"
                  className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="url"
                  value={tplForm.cta_url}
                  onChange={e => setTplForm(f => ({ ...f, cta_url: e.target.value }))}
                  placeholder="https://..."
                  className="rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs"
                />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setTplModal(null)} className="px-3.5 py-2 rounded-xl border border-neutral-300 text-xs font-bold">
                Cancel
              </button>
              <button type="submit" disabled={tplSaving} className="px-4 py-2 rounded-xl bg-brand-green text-white text-xs font-bold hover:bg-brand-green-dark">
                {tplSaving ? 'Saving...' : 'Save Template'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PREVIEW TEMPLATE MODAL */}
      {previewTpl && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3 shadow-xl">
            <h4 className="font-bold text-base text-brand-green-dark font-display">{previewTpl.name}</h4>
            <p className="text-xs font-bold text-neutral-700">Subject: {previewTpl.subject}</p>
            <div className="text-xs text-neutral-700 whitespace-pre-wrap bg-neutral-50 p-3 rounded-xl border border-neutral-200 max-h-72 overflow-y-auto">
              {previewTpl.body}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPreviewTpl(null)} className="px-3.5 py-2 rounded-xl border border-neutral-300 text-xs font-bold">Close</button>
              <button
                type="button"
                onClick={() => { const t = previewTpl; setPreviewTpl(null); applyCustomTemplate(t); }}
                className="px-4 py-2 rounded-xl bg-brand-green text-white text-xs font-bold"
              >
                Use in Composer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VIEW HISTORY MODAL */}
      {viewingHistory && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3 shadow-xl max-h-[90vh] overflow-y-auto">
            <h4 className="font-bold text-base text-brand-green-dark font-display">Broadcast Details</h4>
            <div className="text-xs space-y-1 text-neutral-700">
              <p><strong>Date:</strong> {formatWhen(viewingHistory.created_at)}</p>
              <p><strong>Sender:</strong> {viewingHistory.sender_name} ({viewingHistory.sender_email})</p>
              <p><strong>Subject:</strong> {viewingHistory.subject}</p>
              <p><strong>Delivery:</strong> {viewingHistory.sent_count} sent · {viewingHistory.queued_count} queued · {viewingHistory.failed_count} failed (Total {viewingHistory.total_recipients})</p>
              {viewingHistory.recipient_sample?.length > 0 && (
                <p><strong>Sample Recipients:</strong> {viewingHistory.recipient_sample.join(', ')}</p>
              )}
              {viewingHistory.attachments?.length > 0 && (
                <p><strong>Attachments:</strong> {viewingHistory.attachments.map(a => `${a.filename} (${formatBytes(a.size)})`).join(', ')}</p>
              )}
            </div>
            <div className="text-xs text-neutral-700 whitespace-pre-wrap bg-neutral-50 p-3 rounded-xl border border-neutral-200">
              {viewingHistory.message_body}
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setViewingHistory(null)} className="px-4 py-2 rounded-xl bg-brand-green text-white text-xs font-bold">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
