import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { getToken } from '../../lib/session.js';
import { inputClass } from '../form/FormField.jsx';
import MemberSearchPicker from '../MemberSearchPicker.jsx';
import Spinner from '../Spinner.jsx';

// Admin > Project Management: list, detail and create/edit for projects.
// Server: server/routes/projects.js (see "TNV Hub Projects Section Plan").

const STATUS_STYLE = {
  planning: 'bg-sky-50 text-sky-800 border-sky-200',
  active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  on_hold: 'bg-amber-50 text-amber-900 border-amber-200',
  completed: 'bg-brand-green-tint text-brand-green-dark border-brand-green/30',
  cancelled: 'bg-neutral-100 text-neutral-600 border-neutral-200'
};
const STATUS_LABEL = { planning: 'Planning', active: 'Active', on_hold: 'On Hold', completed: 'Completed', cancelled: 'Cancelled' };

// "4. Technology & Digital Systems Department" -> "Technology & Digital Systems"
const shortDept = d => String(d || '').replace(/^\d+\.\s*/, '').replace(/\s*Department$/i, '');
const shortWing = w => String(w || '').split(/\s+[—-]\s+/)[0];

const fmtDate = d => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const todayISO = () => new Date().toISOString().slice(0, 10);
const isOverdue = p => p.end_date && p.end_date < todayISO() && !['completed', 'cancelled'].includes(p.status);

function StatusBadge({ status }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold ${STATUS_STYLE[status] || STATUS_STYLE.planning}`}>
      {STATUS_LABEL[status] || status}
    </span>
  );
}

function DeptChip({ department }) {
  return (
    <span className="inline-flex max-w-full items-center truncate rounded-full bg-brand-yellow-tint px-2.5 py-0.5 text-[0.6875rem] font-semibold text-neutral-ink">
      {shortDept(department)}
    </span>
  );
}

function Field({ label, htmlFor, error, hint, children, className = '' }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold text-neutral-ink">{label}</label>
      {children}
      {hint && !error && <p className="mt-1 text-xs text-neutral-muted">{hint}</p>}
      {error && <p className="mt-1 text-xs font-medium text-status-no-answer" role="alert">{error}</p>}
    </div>
  );
}

const card = 'rounded-2xl border border-brand-green-tint bg-white p-5 shadow-sm sm:p-6';
const sectionTitle = 'font-display text-base font-bold text-brand-green-dark';

// ---------------------------------------------------------------- form
function ProjectForm({ initial, config, onCancel, onSaved }) {
  const editing = Boolean(initial && initial.id);
  const [form, setForm] = useState(() => ({
    name: initial?.name || '',
    department: initial?.department || '',
    status: initial?.status || 'planning',
    start_date: initial?.start_date || '',
    end_date: initial?.end_date || '',
    description: initial?.description || '',
    lead: initial?.lead || null,
    members: (initial?.members || []).filter(m => !initial?.lead || m.id !== initial.lead.id),
    tools: initial?.tools || [],
    extra: initial?.extra || {}
  }));
  const [preset, setPreset] = useState({ tools: [], fields: [] });
  const [otherTool, setOtherTool] = useState('');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const set = (k, v) => {
    setForm(f => ({ ...f, [k]: v }));
    if (errors[k]) setErrors(e => ({ ...e, [k]: undefined }));
  };

  // Tool presets and extra fields follow the department
  useEffect(() => {
    if (!form.department) {
      setPreset({ tools: [], fields: [] });
      return;
    }
    let live = true;
    api(`/api/project-config?department=${encodeURIComponent(form.department)}`, { token: getToken() }).then(res => {
      if (live && res.ok) setPreset({ tools: res.data.tools || [], fields: res.data.fields || [] });
    });
    return () => { live = false; };
  }, [form.department]);

  const changeDepartment = value => {
    const filled = Object.values(form.extra || {}).some(v => v !== '' && v != null);
    if (filled && value !== form.department &&
        !window.confirm('Changing the department removes the department details you filled in. Change it?')) return;
    setForm(f => ({ ...f, department: value, extra: value === f.department ? f.extra : {} }));
    if (errors.department) setErrors(e => ({ ...e, department: undefined }));
  };

  // Functional updates, so quick taps never undo each other
  const toggleTool = name =>
    setForm(f => ({ ...f, tools: f.tools.includes(name) ? f.tools.filter(t => t !== name) : [...f.tools, name] }));

  const addOtherTool = () => {
    const name = otherTool.trim();
    if (!name) return;
    setForm(f => (f.tools.some(t => t.toLowerCase() === name.toLowerCase()) ? f : { ...f, tools: [...f.tools, name] }));
    setOtherTool('');
  };

  const deptsByWing = useMemo(() => {
    const groups = {};
    (config.departments || []).forEach(d => { (groups[d.wing] = groups[d.wing] || []).push(d.name); });
    return groups;
  }, [config.departments]);

  const submit = async e => {
    e.preventDefault();
    setFormError('');
    const local = {};
    if (form.name.trim().length < 3) local.name = 'Enter a project name of at least 3 characters.';
    if (!form.department) local.department = 'Choose a department.';
    if (!form.lead) local.lead = 'Choose a project lead.';
    if (form.start_date && form.end_date && form.end_date < form.start_date) local.end_date = 'The end date cannot be before the start date.';
    if (form.status !== 'planning' && !form.start_date) local.start_date = 'Add a start date once the project is past Planning.';
    if (Object.keys(local).length) {
      setErrors(local);
      document.getElementById(`project-${Object.keys(local)[0]}`)?.focus();
      return;
    }
    setSaving(true);
    const body = { ...form, members: [form.lead, ...form.members.filter(m => m.id !== form.lead.id)] };
    const res = editing
      ? await api(`/api/projects/${encodeURIComponent(initial.id)}`, { method: 'PATCH', token: getToken(), body })
      : await api('/api/projects', { method: 'POST', token: getToken(), body });
    setSaving(false);
    if (res.ok) {
      onSaved(res.data.project);
      return;
    }
    if (res.data?.errors) setErrors(res.data.errors);
    setFormError(res.status === 0 || res.status >= 500
      ? "We couldn't reach the server, so the project wasn't saved. Your entries are still here. Please try again."
      : res.data?.error || 'The project could not be saved. Please check the highlighted fields.');
  };

  const extraValue = key => (form.extra && form.extra[key]) || '';
  const setExtra = (key, v) => setForm(f => ({ ...f, extra: { ...f.extra, [key]: v } }));

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button type="button" onClick={onCancel} className="text-sm font-semibold text-brand-green hover:underline">&larr; Back</button>
          <h2 className="mt-1 font-display text-2xl font-bold text-neutral-ink">{editing ? 'Edit project' : 'New project'}</h2>
        </div>
      </div>

      {/* 1. Basics */}
      <section className={card}>
        <h3 className={sectionTitle}>Basics</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Project name *" htmlFor="project-name" error={errors.name} className="sm:col-span-2">
            <input id="project-name" value={form.name} maxLength={120} onChange={e => set('name', e.target.value)} className={inputClass(errors.name)} />
          </Field>
          <Field label="Department *" htmlFor="project-department" error={errors.department}
            hint="Decides which tools are suggested and which extra details are asked for.">
            <select id="project-department" value={form.department} onChange={e => changeDepartment(e.target.value)} className={inputClass(errors.department)}>
              <option value="">Choose a department…</option>
              {Object.entries(deptsByWing).map(([wing, list]) => (
                <optgroup key={wing} label={shortWing(wing)}>
                  {list.map(d => <option key={d} value={d}>{shortDept(d)}</option>)}
                </optgroup>
              ))}
            </select>
          </Field>
          <div>
            <p className="mb-1.5 block text-sm font-semibold text-neutral-ink">Project lead *</p>
            {form.lead ? (
              <div id="project-lead" tabIndex={-1} className="flex min-h-tap items-center justify-between gap-2 rounded-lg border border-neutral-muted/40 bg-white px-3 py-2">
                <span className="truncate text-sm font-semibold text-neutral-ink">{form.lead.name}</span>
                <button type="button" onClick={() => set('lead', null)} className="shrink-0 text-xs font-semibold text-rose-700 hover:underline">Change</button>
              </div>
            ) : (
              <div id="project-lead" tabIndex={-1}>
                <MemberSearchPicker
                  label=""
                  placeholder="Search a volunteer by name or TNV ID…"
                  selectedMembers={[]}
                  onSelectMember={m => set('lead', { id: m.id, name: m.name, tnv_id: m.tnv_id })}
                  onRemoveMember={() => {}}
                />
              </div>
            )}
            {errors.lead && <p className="mt-1 text-xs font-medium text-status-no-answer" role="alert">{errors.lead}</p>}
          </div>
          <Field label="Description" htmlFor="project-description" className="sm:col-span-2">
            <textarea id="project-description" rows={4} value={form.description} onChange={e => set('description', e.target.value)}
              placeholder="What is this project for, and what does done look like?" className={inputClass(false)} />
          </Field>
        </div>
      </section>

      {/* 2. Timeline */}
      <section className={card}>
        <h3 className={sectionTitle}>Timeline</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <Field label="Status" htmlFor="project-status" error={errors.status}>
            <select id="project-status" value={form.status} onChange={e => set('status', e.target.value)} className={inputClass(errors.status)}>
              {(config.statuses || []).map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </Field>
          <Field label="Start date" htmlFor="project-start_date" error={errors.start_date}>
            <input id="project-start_date" type="date" value={form.start_date} onChange={e => set('start_date', e.target.value)} className={inputClass(errors.start_date)} />
          </Field>
          <Field label="End date" htmlFor="project-end_date" error={errors.end_date}>
            <input id="project-end_date" type="date" value={form.end_date} min={form.start_date || undefined} onChange={e => set('end_date', e.target.value)} className={inputClass(errors.end_date)} />
          </Field>
        </div>
      </section>

      {/* 3. Team */}
      <section className={card}>
        <h3 className={sectionTitle}>Team</h3>
        <p className="mt-1 text-xs text-neutral-muted">The project lead is on the team automatically.</p>
        <div className="mt-4">
          <MemberSearchPicker
            label="Team members"
            placeholder="Search volunteers to add…"
            selectedMembers={form.members}
            excludeIds={form.lead ? [form.lead.id] : []}
            onSelectMember={m => setForm(f => ({ ...f, members: [...f.members, { id: m.id, name: m.name, tnv_id: m.tnv_id }] }))}
            onRemoveMember={id => setForm(f => ({ ...f, members: f.members.filter(m => m.id !== id) }))}
          />
        </div>
      </section>

      {/* 4. Tools */}
      <section className={card}>
        <h3 className={sectionTitle}>Tools</h3>
        <p className="mt-1 text-xs text-neutral-muted">
          {form.department ? `Suggested for ${shortDept(form.department)}. Tap to add or remove.` : 'Choose a department to see suggested tools.'}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {[...preset.tools.map(t => t.name), ...form.tools.filter(t => !preset.tools.some(p => p.name === t))].map(name => {
            const on = form.tools.includes(name);
            return (
              <button key={name} type="button" onClick={() => toggleTool(name)} aria-pressed={on}
                className={`min-h-[36px] rounded-full border px-3.5 text-sm font-semibold transition-colors ${on
                  ? 'border-brand-green bg-brand-green text-white'
                  : 'border-neutral-300 bg-white text-neutral-700 hover:border-brand-green'}`}>
                {on ? '✓ ' : ''}{name}
              </button>
            );
          })}
        </div>
        <div className="mt-4 flex max-w-md gap-2">
          <label htmlFor="project-other-tool" className="sr-only">Add another tool</label>
          <input id="project-other-tool" value={otherTool} maxLength={40} onChange={e => setOtherTool(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addOtherTool(); } }}
            placeholder="Another tool, e.g. Notion" className={inputClass(false)} />
          <button type="button" onClick={addOtherTool} className="shrink-0 rounded-lg border border-brand-green px-4 text-sm font-bold text-brand-green hover:bg-brand-green-tint">Add tool</button>
        </div>
      </section>

      {/* 5. Department details */}
      {preset.fields.length > 0 && (
        <section className={card}>
          <h3 className={sectionTitle}>{shortDept(form.department)} details</h3>
          <p className="mt-1 text-xs text-neutral-muted">Optional details for this department.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {preset.fields.map(f => {
              const id = `project-extra-${f.key}`;
              const err = errors[`extra.${f.key}`];
              return (
                <Field key={f.key} label={f.label} htmlFor={id} error={err}>
                  {f.type === 'select' ? (
                    <select id={id} value={extraValue(f.key)} onChange={e => setExtra(f.key, e.target.value)} className={inputClass(err)}>
                      <option value="">Choose…</option>
                      {(f.options || []).map(o => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input id={id} value={extraValue(f.key)} onChange={e => setExtra(f.key, e.target.value)}
                      type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'url' ? 'url' : 'text'}
                      placeholder={f.type === 'url' ? 'https://' : undefined} className={inputClass(err)} />
                  )}
                </Field>
              );
            })}
          </div>
        </section>
      )}

      {formError && <p role="alert" className="rounded-xl border border-status-no-answer/40 bg-white p-4 text-sm font-medium text-status-no-answer">{formError}</p>}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} className="min-h-tap rounded-xl border-2 border-neutral-300 px-5 text-sm font-bold text-neutral-700 hover:bg-neutral-50">Cancel</button>
        <button type="submit" disabled={saving} className="btn-primary min-h-tap inline-flex items-center justify-center gap-2 px-6 text-sm font-bold">
          {saving && <Spinner className="h-4 w-4" />}
          {editing ? 'Save changes' : 'Create project'}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- detail
function ProjectDetail({ projectId, config, onBack, onEdit, onChanged }) {
  const [state, setState] = useState({ loading: true, error: '', project: null, canEdit: false, canArchive: false });
  const [statusDraft, setStatusDraft] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await api(`/api/projects/${encodeURIComponent(projectId)}`, { token: getToken() });
    if (res.ok) {
      setState({ loading: false, error: '', project: res.data.project, canEdit: res.data.can_edit, canArchive: res.data.can_archive });
      setStatusDraft(res.data.project.status);
    } else {
      setState(s => ({ ...s, loading: false, error: res.data?.error || "We couldn't load this project." }));
    }
  };
  useEffect(() => { load(); }, [projectId]);

  const p = state.project;
  const needsNote = statusDraft === 'completed' || statusDraft === 'cancelled';

  const saveStatus = async () => {
    setBusy(true);
    const res = await api(`/api/projects/${encodeURIComponent(p.id)}`, { method: 'PATCH', token: getToken(), body: { status: statusDraft, status_note: note } });
    setBusy(false);
    if (res.ok) {
      setNote('');
      setState(s => ({ ...s, project: res.data.project }));
      onChanged();
    } else {
      window.alert(res.data?.error || "The status wasn't changed. Please try again.");
    }
  };

  const archive = async () => {
    if (!window.confirm(`Archive "${p.name}"? It will be hidden from the projects list. It is not deleted.`)) return;
    setBusy(true);
    const res = await api(`/api/projects/${encodeURIComponent(p.id)}`, { method: 'DELETE', token: getToken() });
    setBusy(false);
    if (res.ok) { onChanged(); onBack(); } else window.alert(res.data?.error || "The project wasn't archived. Please try again.");
  };

  if (state.loading) return <div className="grid min-h-[40vh] place-items-center"><Spinner className="h-8 w-8 text-brand-green" /></div>;
  if (state.error) {
    return (
      <div className={card}>
        <button type="button" onClick={onBack} className="text-sm font-semibold text-brand-green hover:underline">&larr; All projects</button>
        <p role="alert" className="mt-4 text-sm font-medium text-status-no-answer">{state.error}</p>
      </div>
    );
  }

  const extraFields = Object.entries(p.extra || {});
  const daysLeft = p.end_date ? Math.ceil((new Date(`${p.end_date}T00:00:00`) - new Date(`${todayISO()}T00:00:00`)) / 86400000) : null;

  return (
    <div className="space-y-5">
      <div>
        <button type="button" onClick={onBack} className="text-sm font-semibold text-brand-green hover:underline">&larr; All projects</button>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-bold text-neutral-ink sm:text-3xl">{p.name}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <DeptChip department={p.department} />
              <StatusBadge status={p.status} />
              {isOverdue(p) && <span className="text-xs font-bold text-rose-700">Past end date</span>}
            </div>
          </div>
          <div className="flex gap-2">
            {state.canEdit && (
              <button type="button" onClick={() => onEdit(p)} className="min-h-tap rounded-xl border-2 border-brand-green px-4 text-sm font-bold text-brand-green-dark hover:bg-brand-green-tint">Edit project</button>
            )}
            {state.canArchive && (
              <button type="button" onClick={archive} disabled={busy} className="min-h-tap rounded-xl border-2 border-rose-200 px-4 text-sm font-bold text-rose-700 hover:bg-rose-50">Archive project</button>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <section className={card}>
            <h3 className={sectionTitle}>Overview</h3>
            <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-neutral-700">{p.description || 'No description yet.'}</p>
            <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-3">
              <div><dt className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Lead</dt><dd className="mt-1 font-semibold text-neutral-ink">{p.lead?.name}</dd></div>
              <div><dt className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Dates</dt><dd className="mt-1 text-neutral-ink">{fmtDate(p.start_date)} – {fmtDate(p.end_date)}</dd></div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Time left</dt>
                <dd className={`mt-1 font-semibold ${isOverdue(p) ? 'text-rose-700' : 'text-neutral-ink'}`}>
                  {['completed', 'cancelled'].includes(p.status) ? STATUS_LABEL[p.status]
                    : daysLeft == null ? 'No end date'
                      : daysLeft < 0 ? `${-daysLeft} days overdue` : daysLeft === 0 ? 'Ends today' : `${daysLeft} days`}
                </dd>
              </div>
            </dl>
          </section>

          <section className={card}>
            <h3 className={sectionTitle}>Team ({(p.members || []).length})</h3>
            <ul className="mt-3 divide-y divide-neutral-100">
              {(p.members || []).map(m => (
                <li key={m.id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-green-tint text-sm font-bold text-brand-green-dark" aria-hidden="true">
                      {String(m.name || '?').trim().charAt(0).toUpperCase()}
                    </span>
                    <span className="truncate text-sm font-semibold text-neutral-ink">{m.name}</span>
                  </span>
                  <span className="text-xs font-semibold text-neutral-500">{m.role === 'lead' ? 'Lead' : 'Member'}{m.tnv_id ? ` · ${m.tnv_id}` : ''}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="space-y-5">
          {state.canEdit && (
            <section className={card}>
              <h3 className={sectionTitle}>Status</h3>
              <label htmlFor="project-status-quick" className="sr-only">Project status</label>
              <select id="project-status-quick" value={statusDraft} onChange={e => setStatusDraft(e.target.value)} className={`${inputClass(false)} mt-3`}>
                {(config.statuses || []).map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
              {statusDraft !== p.status && (
                <>
                  {needsNote && (
                    <>
                      <label htmlFor="project-status-note" className="mt-3 block text-sm font-semibold text-neutral-ink">Note (optional)</label>
                      <input id="project-status-note" value={note} maxLength={300} onChange={e => setNote(e.target.value)}
                        placeholder={statusDraft === 'cancelled' ? 'Why was it cancelled?' : 'What was delivered?'} className={`${inputClass(false)} mt-1`} />
                    </>
                  )}
                  <button type="button" onClick={saveStatus} disabled={busy} className="btn-primary mt-3 min-h-tap w-full text-sm font-bold">
                    Change to {STATUS_LABEL[statusDraft]}
                  </button>
                </>
              )}
            </section>
          )}

          <section className={card}>
            <h3 className={sectionTitle}>Tools</h3>
            {(p.tools || []).length ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {p.tools.map(t => <span key={t} className="rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1 text-sm font-semibold text-neutral-700">{t}</span>)}
              </div>
            ) : <p className="mt-3 text-sm text-neutral-muted">No tools added.</p>}
          </section>

          {extraFields.length > 0 && (
            <section className={card}>
              <h3 className={sectionTitle}>{shortDept(p.department)} details</h3>
              <dl className="mt-3 space-y-2.5 text-sm">
                {extraFields.map(([k, v]) => (
                  <div key={k} className="flex flex-wrap justify-between gap-2">
                    <dt className="text-neutral-500">{k.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())}</dt>
                    <dd className="min-w-0 break-all font-semibold text-neutral-ink">
                      {/^https?:\/\//.test(v) ? <a href={v} target="_blank" rel="noopener noreferrer" className="text-brand-green hover:underline">{v}</a> : v}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          <section className={card}>
            <h3 className={sectionTitle}>History</h3>
            <ol className="mt-3 space-y-2.5 text-sm">
              {[...(p.history || [])].reverse().slice(0, 10).map((h, i) => (
                <li key={i} className="border-l-2 border-brand-green-tint pl-3">
                  <p className="font-semibold text-neutral-ink">{h.from ? `${STATUS_LABEL[h.from]} → ${STATUS_LABEL[h.status]}` : h.note || STATUS_LABEL[h.status]}</p>
                  <p className="text-xs text-neutral-500">{h.by} · {new Date(h.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                  {h.from && h.note && <p className="mt-0.5 text-xs text-neutral-700">{h.note}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- list
export default function ProjectManager() {
  const [config, setConfig] = useState({ departments: [], statuses: [] });
  const [list, setList] = useState({ loading: true, error: '', projects: [], canCreate: false });
  const [filters, setFilters] = useState({ q: '', department: '', status: '' });
  const [view, setView] = useState({ name: 'list' }); // list | detail | form

  const loadList = async () => {
    const res = await api('/api/projects', { token: getToken() });
    if (res.ok) setList({ loading: false, error: '', projects: res.data.projects || [], canCreate: res.data.can_create });
    else setList(s => ({ ...s, loading: false, error: res.status === 0 || res.status >= 500 ? "We couldn't reach the server. Please try again in a moment." : res.data?.error || "We couldn't load the projects." }));
  };

  useEffect(() => {
    api('/api/project-config', { token: getToken() }).then(res => { if (res.ok) setConfig(res.data); });
    loadList();
  }, []);

  const shown = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    return list.projects.filter(p =>
      (!filters.department || p.department === filters.department) &&
      (!filters.status || p.status === filters.status) &&
      (!q || [p.name, p.description, p.lead?.name, ...(p.tools || [])].some(v => String(v || '').toLowerCase().includes(q))));
  }, [list.projects, filters]);

  const counts = useMemo(() => {
    const c = {};
    list.projects.forEach(p => { c[p.status] = (c[p.status] || 0) + 1; });
    return c;
  }, [list.projects]);

  if (view.name === 'form') {
    return (
      <ProjectForm
        initial={view.project}
        config={config}
        onCancel={() => setView(view.project ? { name: 'detail', id: view.project.id } : { name: 'list' })}
        onSaved={p => { loadList(); setView({ name: 'detail', id: p.id }); }}
      />
    );
  }
  if (view.name === 'detail') {
    return (
      <ProjectDetail
        projectId={view.id}
        config={config}
        onBack={() => setView({ name: 'list' })}
        onEdit={p => setView({ name: 'form', project: p })}
        onChanged={loadList}
      />
    );
  }

  const filtering = filters.q || filters.department || filters.status;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-neutral-ink">Projects <span className="text-neutral-400">({list.projects.length})</span></h2>
          <p className="mt-1 text-sm text-neutral-muted">Track projects across every department: who leads them, who is on the team, and where they stand.</p>
        </div>
        {list.canCreate && (
          <button type="button" onClick={() => setView({ name: 'form', project: null })} className="btn-primary min-h-tap px-5 text-sm font-bold">+ New project</button>
        )}
      </div>

      {/* Status counts double as quick filters */}
      <div className="flex flex-wrap gap-2">
        {[['', 'All', list.projects.length], ...(config.statuses || []).map(s => [s.id, s.label, counts[s.id] || 0])].map(([id, label, n]) => (
          <button key={id || 'all'} type="button" onClick={() => setFilters(f => ({ ...f, status: id }))} aria-pressed={filters.status === id}
            className={`min-h-[36px] rounded-full border px-3.5 text-sm font-semibold ${filters.status === id
              ? 'border-brand-green bg-brand-green text-white' : 'border-neutral-200 bg-white text-neutral-700 hover:border-brand-green'}`}>
            {label} <span className="opacity-70">{n}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <div>
          <label htmlFor="projects-search" className="sr-only">Search projects</label>
          <input id="projects-search" type="search" value={filters.q} onChange={e => setFilters(f => ({ ...f, q: e.target.value }))}
            placeholder="Search by project, lead or tool" className={inputClass(false)} />
        </div>
        <div>
          <label htmlFor="projects-department" className="sr-only">Department</label>
          <select id="projects-department" value={filters.department} onChange={e => setFilters(f => ({ ...f, department: e.target.value }))} className={inputClass(false)}>
            <option value="">All departments</option>
            {(config.departments || []).map(d => <option key={d.name} value={d.name}>{shortDept(d.name)}</option>)}
          </select>
        </div>
      </div>

      {list.loading ? (
        <div className="grid min-h-[30vh] place-items-center"><Spinner className="h-8 w-8 text-brand-green" /></div>
      ) : list.error ? (
        <div className={card}>
          <p role="alert" className="text-sm font-medium text-status-no-answer">{list.error}</p>
          <button type="button" onClick={loadList} className="mt-3 text-sm font-bold text-brand-green hover:underline">Try again</button>
        </div>
      ) : shown.length === 0 ? (
        <div className={`${card} text-center`}>
          <p className="font-display text-lg font-bold text-neutral-ink">{filtering ? 'No projects match these filters' : 'No projects yet'}</p>
          <p className="mt-1 text-sm text-neutral-muted">
            {filtering ? 'Try another department or status, or clear the search.' : 'Create the first project to start tracking work across departments.'}
          </p>
          {filtering ? (
            <button type="button" onClick={() => setFilters({ q: '', department: '', status: '' })} className="mt-4 text-sm font-bold text-brand-green hover:underline">Clear filters</button>
          ) : list.canCreate && (
            <button type="button" onClick={() => setView({ name: 'form', project: null })} className="btn-primary mt-4 min-h-tap px-5 text-sm font-bold">Create the first project</button>
          )}
        </div>
      ) : (
        <>
          {/* Table on larger screens */}
          <div className="hidden overflow-hidden rounded-2xl border border-brand-green-tint bg-white shadow-sm md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-neutral-50 text-xs uppercase tracking-wide text-neutral-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Project</th>
                  <th className="px-4 py-3 font-semibold">Lead</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Dates</th>
                  <th className="px-4 py-3 font-semibold">Team</th>
                  <th className="px-4 py-3 font-semibold">Tools</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {shown.map(p => (
                  <tr key={p.id} onClick={() => setView({ name: 'detail', id: p.id })} className="cursor-pointer hover:bg-brand-green-tint/30">
                    <td className="max-w-[320px] px-4 py-3">
                      <button type="button" onClick={e => { e.stopPropagation(); setView({ name: 'detail', id: p.id }); }}
                        className="block max-w-full truncate text-left font-bold text-neutral-ink hover:text-brand-green">{p.name}</button>
                      <div className="mt-1"><DeptChip department={p.department} /></div>
                    </td>
                    <td className="px-4 py-3 text-neutral-700">{p.lead?.name}</td>
                    <td className="px-4 py-3"><StatusBadge status={p.status} /></td>
                    <td className={`whitespace-nowrap px-4 py-3 ${isOverdue(p) ? 'font-semibold text-rose-700' : 'text-neutral-700'}`}>
                      {fmtDate(p.start_date)} – {fmtDate(p.end_date)}
                    </td>
                    <td className="px-4 py-3 text-neutral-700">{p.member_count}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {(p.tools || []).slice(0, 3).map(t => <span key={t} className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-700">{t}</span>)}
                        {(p.tools || []).length > 3 && <span className="text-xs font-semibold text-neutral-500">+{p.tools.length - 3}</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cards on phones */}
          <ul className="space-y-3 md:hidden">
            {shown.map(p => (
              <li key={p.id}>
                <button type="button" onClick={() => setView({ name: 'detail', id: p.id })} className={`${card} block w-full text-left`}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold text-neutral-ink">{p.name}</span>
                    <StatusBadge status={p.status} />
                  </div>
                  <div className="mt-2"><DeptChip department={p.department} /></div>
                  <p className="mt-2 text-xs text-neutral-600">Lead: {p.lead?.name} · {p.member_count} on team</p>
                  <p className={`mt-1 text-xs ${isOverdue(p) ? 'font-semibold text-rose-700' : 'text-neutral-500'}`}>{fmtDate(p.start_date)} – {fmtDate(p.end_date)}</p>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
