import { useEffect, useState } from 'react';
import {
  getCollabRequests,
  decideCollabRequest,
  getCollabActivities,
  decideCollabActivity
} from '../../lib/adminService.js';
import { sanitizeMultiLine } from '../../lib/collabValidation.js';
import Spinner from '../Spinner.jsx';

export default function AdminCollabOps({ mode = 'requests' }) {
  const isRequests = mode === 'requests';
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState({});
  const [itemErrors, setItemErrors] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    const res = isRequests ? await getCollabRequests() : await getCollabActivities();
    setLoading(false);
    if (!res.ok) {
      setError(res.data?.error || 'Could not load partner items.');
      return;
    }
    setItems(isRequests ? (res.data?.requests || []) : (res.data?.activities || []));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const handleRequestDecision = async (item, status) => {
    const cleanNote = sanitizeMultiLine(notes[item.id] ?? item.admin_notes ?? '');
    if ((status === 'Rejected' || status === 'Needs Info') && cleanNote.length < 5) {
      setItemErrors(prev => ({ ...prev, [item.id]: 'Please enter a response note (at least 5 characters) before rejecting or requesting info.' }));
      document.getElementById(`collab-note-${item.id}`)?.focus();
      return;
    }
    setItemErrors(prev => ({ ...prev, [item.id]: '' }));
    setBusyId(item.id);
    setError('');
    const res = await decideCollabRequest({ id: item.id, status, admin_notes: cleanNote });
    setBusyId(null);
    if (!res.ok) {
      setError(res.data?.error || 'Could not update request.');
      return;
    }
    setItems(prev => prev.map(x => (x.id === item.id ? res.data.request : x)));
  };

  const handleActivityDecision = async (item, status) => {
    const cleanNote = sanitizeMultiLine(notes[item.id] ?? item.moderation_notes ?? '');
    if (status === 'Cancelled' && cleanNote.length < 5) {
      setItemErrors(prev => ({ ...prev, [item.id]: 'Please enter a moderation note (at least 5 characters) when declining/cancelling.' }));
      document.getElementById(`collab-note-${item.id}`)?.focus();
      return;
    }
    setItemErrors(prev => ({ ...prev, [item.id]: '' }));
    setBusyId(item.id);
    setError('');
    const res = await decideCollabActivity({ id: item.id, status, moderation_notes: cleanNote });
    setBusyId(null);
    if (!res.ok) {
      setError(res.data?.error || 'Could not update activity.');
      return;
    }
    setItems(prev => prev.map(x => (x.id === item.id ? res.data.activity : x)));
  };

  return (
    <section className="bg-white rounded-2xl shadow-sm border border-brand-green-tint p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-brand-green-dark text-base font-display">
            {isRequests ? 'Partner Requests to TNV' : 'Partner Tasks & Events Review'}
          </h3>
          <p className="text-xs text-neutral-muted mt-0.5">
            {isRequests
              ? 'Approve or respond to Partner requests. Approving "Volunteer Contact Access" unlocks linked volunteer contact details for that organisation.'
              : 'Review partner-submitted Tasks & Events before publishing.'}
          </p>
        </div>
        <button type="button" onClick={load} className="btn-outline min-h-tap px-3 text-xs font-bold">
          Refresh
        </button>
      </div>

      {error && <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-semibold text-rose-800">{error}</p>}

      {loading ? (
        <div className="py-10 text-center"><Spinner className="mx-auto" /></div>
      ) : items.length === 0 ? (
        <p className="py-10 text-center text-sm text-neutral-500">
          {isRequests ? 'No partner requests submitted yet.' : 'No partner tasks or events submitted yet.'}
        </p>
      ) : (
        <ul className="space-y-4">
          {items.map(item => (
            <li key={item.id} className="rounded-xl border border-neutral-200 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-[0.6875rem]">
                    <span className="font-mono font-bold text-brand-green-dark">{item.org_code || item.org_id}</span>
                    <span className="font-semibold text-neutral-700">{item.organisation_name}</span>
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 font-bold text-neutral-700">
                      {isRequests ? item.request_type : `${item.activity_type} · ${item.mode}`}
                    </span>
                    <span className="rounded-full border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-bold text-neutral-800">
                      {item.status}
                    </span>
                  </div>
                  <h4 className="mt-1 font-display text-sm font-bold text-neutral-900">
                    {isRequests ? item.subject : item.title}
                  </h4>
                </div>
                <span className="text-xs text-neutral-500">
                  {new Date(item.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                </span>
              </div>

              <p className="text-xs text-neutral-700 whitespace-pre-line">
                {isRequests ? item.details : item.description}
              </p>

              <div className="space-y-2 border-t border-neutral-100 pt-3">
                <input
                  id={`collab-note-${item.id}`}
                  type="text"
                  maxLength={500}
                  aria-invalid={Boolean(itemErrors[item.id])}
                  value={notes[item.id] ?? (isRequests ? item.admin_notes : item.moderation_notes) ?? ''}
                  onChange={e => {
                    setNotes(prev => ({ ...prev, [item.id]: e.target.value }));
                    if (itemErrors[item.id]) setItemErrors(prev => ({ ...prev, [item.id]: '' }));
                  }}
                  onBlur={() => {
                    const v = String(notes[item.id] ?? '').trim();
                    if (v.length > 500) setItemErrors(prev => ({ ...prev, [item.id]: 'Note cannot exceed 500 characters.' }));
                  }}
                  placeholder={isRequests ? 'Admin response note (required to Reject or Needs Info)…' : 'Moderation note (optional)…'}
                  className={`w-full rounded-lg border px-3 py-2 text-xs ${itemErrors[item.id] ? 'border-rose-500' : 'border-neutral-300'}`}
                />
                {itemErrors[item.id] && <p className="text-[0.6875rem] font-semibold text-rose-600">{itemErrors[item.id]}</p>}
                <div className="flex flex-wrap gap-2">
                  {isRequests ? (
                    <>
                      <button type="button" disabled={busyId === item.id} onClick={() => handleRequestDecision(item, 'Approved')} className="px-3 py-1.5 rounded-lg bg-brand-green text-white text-xs font-bold hover:bg-brand-green-dark disabled:opacity-50">
                        Approve
                      </button>
                      <button type="button" disabled={busyId === item.id} onClick={() => handleRequestDecision(item, 'Needs Info')} className="px-3 py-1.5 rounded-lg border border-blue-200 text-blue-800 text-xs font-bold hover:bg-blue-50 disabled:opacity-50">
                        Needs Info
                      </button>
                      <button type="button" disabled={busyId === item.id} onClick={() => handleRequestDecision(item, 'Rejected')} className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-50 disabled:opacity-50">
                        Reject
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" disabled={busyId === item.id} onClick={() => handleActivityDecision(item, 'Published')} className="px-3 py-1.5 rounded-lg bg-brand-green text-white text-xs font-bold hover:bg-brand-green-dark disabled:opacity-50">
                        Publish
                      </button>
                      <button type="button" disabled={busyId === item.id} onClick={() => handleActivityDecision(item, 'Pending Review')} className="px-3 py-1.5 rounded-lg border border-amber-200 text-amber-800 text-xs font-bold hover:bg-amber-50 disabled:opacity-50">
                        Pending Review
                      </button>
                      <button type="button" disabled={busyId === item.id} onClick={() => handleActivityDecision(item, 'Cancelled')} className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-50 disabled:opacity-50">
                        Cancel
                      </button>
                    </>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
