import { useState } from 'react';
import { getToken } from '../../lib/session.js';
import { api } from '../../lib/api.js';
import { ENABLE_80G_TAX_BENEFIT } from '../../lib/membershipConfig.js';
import Spinner from '../Spinner.jsx';

function formatIssueDate(iso) {
  if (!iso) return 'Pending Verification';
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function CollaborationLetter({ org, letter, compact = false, onOpenFull }) {
  const [downloading, setDownloading] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [notice, setNotice] = useState(null);

  if (!org) return null;

  const isVerified = Boolean(letter?.is_verified ?? (org.status === 'approved' && org.is_verified !== false));
  const orgCode = letter?.org_code || org.org_code || 'PENDING-ID';
  const refId = letter?.reference_id || `TNV-CL-${orgCode.replace(/^TNV-ORG-/, '') || 'PENDING'}`;
  const seenLoc = new Set();
  const locationParts = [org.city, org.district_name, org.state]
    .map(v => String(v || '').trim())
    .filter(v => {
      if (!v) return false;
      const k = v.toLowerCase();
      if (seenLoc.has(k)) return false;
      seenLoc.add(k);
      return true;
    });
  const locationText = letter?.location || locationParts.join(', ') || 'Tamil Nadu, India';
  const issueDate = formatIssueDate(letter?.issued_at || (isVerified ? (org.decided_at || org.created_at) : null));
  const statusLabel = isVerified ? 'Verified Partner' : 'Pending Verification';

  const handleDownloadPdf = async () => {
    setDownloading(true);
    setNotice(null);
    try {
      const token = getToken();
      const res = await fetch('/api/ngo/collaboration-letter/pdf', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error('Could not generate PDF');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `TNV-Collaboration-Letter-${orgCode}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (_e) {
      setNotice({ ok: false, text: 'Could not download Collaboration Letter PDF. Try printing the letter instead.' });
    } finally {
      setDownloading(false);
    }
  };

  const handleEmailLetter = async () => {
    setEmailing(true);
    setNotice(null);
    const res = await api('/api/ngo/collaboration-letter/email', {
      method: 'POST',
      token: getToken(),
      body: {}
    });
    setEmailing(false);
    if (res.ok) {
      setNotice({ ok: true, text: res.data?.message || 'Collaboration letter sent to your registered organisation email.' });
    } else {
      setNotice({ ok: false, text: res.data?.error || 'Could not email the Collaboration Letter right now.' });
    }
  };

  const handlePrint = () => {
    const win = window.open('', '_blank', 'width=880,height=960');
    if (!win) return;
    const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Partner of Tamil Nadu Volunteers - ${esc(orgCode)}</title>
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #16241b; margin: 0; }
  .sheet { position: relative; max-width: 720px; margin: 16px auto; border: 2px solid #124d29; padding: 36px 42px; background: #fff; }
  .watermark { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; font: 900 32px Arial, sans-serif; color: rgba(180, 83, 9, 0.12); transform: rotate(-22deg); letter-spacing: .08em; text-align: center; }
  .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #d4b055; padding-bottom: 14px; margin-bottom: 22px; }
  .brand { font: 800 20px Arial, sans-serif; color: #124d29; }
  .sub { font: 600 11px Arial, sans-serif; color: #4b5563; margin-top: 2px; }
  .badge { font: 700 11px Arial, sans-serif; padding: 5px 10px; border-radius: 999px; border: 1px solid ${isVerified ? '#10b981' : '#f59e0b'}; background: ${isVerified ? '#ecfdf5' : '#fffbeb'}; color: ${isVerified ? '#065f46' : '#92400e'}; }
  h1 { font: 800 22px Arial, sans-serif; color: #124d29; margin: 0 0 6px; }
  .meta { width: 100%; border-collapse: collapse; margin: 18px 0; font: 13px Arial, sans-serif; }
  .meta td { border: 1px solid #e5e7eb; padding: 8px 12px; }
  .meta td:first-child { width: 34%; color: #4b5563; font-weight: 700; background: #f9fafb; }
  p { font-size: 14px; line-height: 1.7; }
  .sig { margin-top: 44px; display: flex; justify-content: space-between; align-items: flex-end; font: 12px Arial, sans-serif; }
  .sig-box { border-top: 1px solid #6b7280; padding-top: 6px; min-width: 220px; }
  @media print { .sheet { border-width: 1.5px; margin: 0; } }
</style></head><body><div class="sheet">
${!isVerified ? '<div class="watermark">PROVISIONAL ACKNOWLEDGMENT<br>PENDING VERIFICATION</div>' : ''}
<div class="hdr">
  <div><div class="brand">TAMIL NADU VOLUNTEERS</div><div class="sub">Official Institutional &amp; NGO Partnership Record</div></div>
  <span class="badge">${esc(statusLabel)}</span>
</div>
<h1>Partner of Tamil Nadu Volunteers</h1>
<p>Reference ID: <strong>${esc(refId)}</strong></p>
<table class="meta">
  <tr><td>Organisation Name</td><td><strong>${esc(org.organisation_name)}</strong></td></tr>
  <tr><td>Organisation ID</td><td><strong>${esc(orgCode)}</strong></td></tr>
  <tr><td>Location</td><td>${esc(locationText)}</td></tr>
  <tr><td>Verification Status</td><td>${esc(statusLabel)}</td></tr>
  <tr><td>Issue Date</td><td>${esc(issueDate)}</td></tr>
</table>
<p>${isVerified
  ? `This letter formally confirms that <strong>${esc(org.organisation_name)}</strong> (${esc(orgCode)}) is recognised as a <strong>Verified Partner</strong> of Tamil Nadu Volunteers for joint social impact programmes, community initiatives, and district-level volunteer coordination.`
  : `This provisional acknowledgment confirms receipt of the partnership application for <strong>${esc(org.organisation_name)}</strong> (${esc(orgCode)}). Official Verified Partner status will be issued upon verification by Tamil Nadu Volunteers.`}</p>
<div class="sig">
  <div class="sig-box"><strong>Authorised Signatory</strong><br>Tamil Nadu Volunteers Trust</div>
  <div style="color:#6b7280">Document Ref: ${esc(refId)}</div>
</div>
</div><script>window.onload = () => setTimeout(() => window.print(), 250);<\/script></body></html>`);
    win.document.close();
  };

  if (compact) {
    return (
      <div className={`rounded-2xl border p-5 shadow-sm ${isVerified ? 'border-emerald-200 bg-emerald-50/40' : 'border-amber-200 bg-amber-50/50'}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.6875rem] font-bold ${isVerified ? 'border-emerald-300 bg-white text-emerald-800' : 'border-amber-300 bg-white text-amber-900'}`}>
              {isVerified ? 'Verified Partner' : 'Pending Verification'}
            </span>
            <h3 className="mt-2 font-display text-base font-bold text-brand-green-dark">
              Partner of Tamil Nadu Volunteers
            </h3>
            <p className="mt-0.5 text-xs text-neutral-700">
              Collaboration Letter · Org ID <span className="font-mono font-bold">{orgCode}</span> · Ref <span className="font-mono">{refId}</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloading}
              className="btn-primary min-h-tap rounded-xl px-3.5 py-2 text-xs font-bold inline-flex items-center gap-1.5"
            >
              {downloading && <Spinner className="h-3.5 w-3.5" />}
              {downloading ? 'Preparing PDF…' : 'Download Letter (PDF)'}
            </button>
            {onOpenFull && (
              <button
                type="button"
                onClick={onOpenFull}
                className="btn-outline min-h-tap rounded-xl px-3.5 py-2 text-xs font-bold"
              >
                Preview Letter
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <section className="rounded-2xl bg-white p-5 sm:p-6 shadow-sm ring-1 ring-brand-green-tint/80 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-brand-green-dark">
            Collaboration Letter — Partner of Tamil Nadu Volunteers
          </h3>
          <p className="text-xs text-neutral-muted">
            {isVerified
              ? 'Official collaboration acknowledgment ready for download, print, or email.'
              : 'Provisional acknowledgment shown while verification is in progress.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloading}
            className="btn-primary min-h-tap rounded-xl px-4 py-2 text-xs font-bold inline-flex items-center gap-1.5"
          >
            {downloading && <Spinner className="h-3.5 w-3.5" />}
            {downloading ? 'Downloading…' : 'Download PDF'}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="btn-outline min-h-tap rounded-xl px-4 py-2 text-xs font-bold"
          >
            Print View
          </button>
          <button
            type="button"
            onClick={handleEmailLetter}
            disabled={emailing}
            className="btn-outline min-h-tap rounded-xl px-4 py-2 text-xs font-bold inline-flex items-center gap-1.5"
          >
            {emailing && <Spinner className="h-3.5 w-3.5" />}
            {emailing ? 'Sending…' : 'Email Letter'}
          </button>
        </div>
      </div>

      {notice && (
        <p role="status" className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${notice.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          {notice.text}
        </p>
      )}

      {/* Printable/Visual Certificate Frame */}
      <div className="relative overflow-hidden rounded-2xl border-2 border-brand-green/40 bg-[#FCFDFC] p-6 sm:p-8 shadow-inner">
        {!isVerified && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20 grid place-items-center select-none"
          >
            <span className="-rotate-12 text-center font-display text-2xl sm:text-3xl font-black uppercase tracking-widest text-amber-700/20">
              Provisional · Pending Verification
            </span>
          </div>
        )}

        <div className="relative z-10 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#D4B055] pb-4">
            <div className="flex items-center gap-3">
              <img src="/tnv-logo.png" alt="TNV" className="h-12 w-12 rounded-full bg-white object-contain p-1 ring-1 ring-brand-green/20" />
              <div>
                <p className="font-display text-base font-extrabold text-brand-green-dark">TAMIL NADU VOLUNTEERS</p>
                <p className="text-xs text-neutral-600">Registered Social Welfare &amp; Civic Action Trust</p>
              </div>
            </div>
            <span className={`rounded-full border px-3 py-1 text-xs font-bold ${isVerified ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
              {statusLabel}
            </span>
          </div>

          <div>
            <h4 className="font-display text-xl font-black text-brand-green-dark">
              Partner of Tamil Nadu Volunteers
            </h4>
            <p className="mt-0.5 text-xs font-mono text-neutral-600">
              Reference ID: {refId} · Issue Date: {issueDate}
            </p>
          </div>

          <dl className="grid gap-3 rounded-xl border border-neutral-200 bg-white p-4 sm:grid-cols-2">
            <div>
              <dt className="text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-500">Organisation Name</dt>
              <dd className="mt-0.5 text-sm font-bold text-neutral-ink">{org.organisation_name}</dd>
            </div>
            <div>
              <dt className="text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-500">Organisation ID</dt>
              <dd className="mt-0.5 font-mono text-sm font-bold text-brand-green-dark">{orgCode}</dd>
            </div>
            <div>
              <dt className="text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-500">Location</dt>
              <dd className="mt-0.5 text-sm font-medium text-neutral-ink">{locationText}</dd>
            </div>
            <div>
              <dt className="text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-500">Verification Status</dt>
              <dd className="mt-0.5 text-sm font-bold text-neutral-ink">{statusLabel}</dd>
            </div>
          </dl>

          <p className="text-sm leading-relaxed text-neutral-800">
            {isVerified ? (
              <>
                This Collaboration Letter formally recognises <strong>{org.organisation_name}</strong> (<span className="font-mono font-semibold">{orgCode}</span>) as a <strong>Verified Partner</strong> of Tamil Nadu Volunteers for joint grassroots volunteering, civic campaigns, and community initiatives across Tamil Nadu.
              </>
            ) : (
              <>
                Provisional acknowledgment for <strong>{org.organisation_name}</strong> (<span className="font-mono font-semibold">{orgCode}</span>). Your partnership application is currently <strong>Pending Verification</strong> by Tamil Nadu Volunteers; official Verified Partner status and endorsement will take effect once verified.
              </>
            )}
          </p>

          {ENABLE_80G_TAX_BENEFIT && (
            <p className="text-xs text-neutral-600">
              Note: Monetary donations made to Tamil Nadu Volunteers Trust remain governed by applicable Section 80G compliance terms.
            </p>
          )}

          <div className="flex flex-wrap items-end justify-between gap-4 border-t border-neutral-200 pt-5 text-xs">
            <div className="min-w-[210px]">
              <div className="h-8 border-b border-neutral-400" />
              <p className="mt-1.5 font-bold text-neutral-ink">Authorised Signatory</p>
              <p className="text-neutral-600">Tamil Nadu Volunteers Trust (Governing Council)</p>
            </div>
            <p className="font-mono text-[0.6875rem] text-neutral-500">
              Org ID: {orgCode} · Ref: {refId}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
