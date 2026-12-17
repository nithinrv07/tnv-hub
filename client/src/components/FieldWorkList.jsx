// Shows a volunteer's past field work: the areas they selected at registration
// (past_field_work) as chips, plus any free-text notes (previous_works) that add
// something beyond the selections. Shows "Not provided" only when both are empty.
export function fieldWorkItems(record) {
  const raw = record?.past_field_work;
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (typeof raw === 'string' && raw.trim()) {
    // Supabase may return a Postgres array literal or a comma list
    return raw.replace(/^\{|\}$/g, '').split(',').map(s => s.replace(/^"|"$/g, '').trim()).filter(Boolean);
  }
  return [];
}

export default function FieldWorkList({ record, className = '', noteClassName = '' }) {
  const items = fieldWorkItems(record);
  const isFresher = items.some(item => /^fresher$/i.test(String(item).trim()));
  const rawNotes = (record?.previous_works || record?.previous_experience || '').trim();
  const hasMismatch = Boolean(
    isFresher &&
    rawNotes &&
    !/^(fresher|nil|none|na|n\/a)$/i.test(rawNotes) &&
    rawNotes !== items.join(', ')
  );
  const notes = isFresher && !hasMismatch ? '' : rawNotes;
  // The server saves the joined selections as previous_works when no notes were
  // typed, so only show notes that say something the chips don't
  const notesAddInfo = notes && notes !== items.join(', ');

  if (!items.length && !notes) {
    return <span className={`text-neutral-500 ${className}`}>—</span>;
  }

  return (
    <div className={className}>
      {items.length > 0 && !hasMismatch && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Past field work">
          {items.map(item => (
            <li
              key={item}
              className="rounded-full border border-brand-green/30 bg-brand-green-tint px-2.5 py-0.5 text-xs font-semibold text-brand-green-dark"
            >
              {item === 'Fresher' ? 'Fresher (no prior field work)' : item}
            </li>
          ))}
        </ul>
      )}
      {hasMismatch && (
        <div className="mb-1 text-[0.6875rem] font-semibold text-neutral-600">Experience details</div>
      )}
      {(notesAddInfo || !items.length || hasMismatch) && (
        <p className={`text-sm leading-relaxed text-neutral-800 ${items.length && !hasMismatch ? 'mt-2' : ''} ${noteClassName}`}>{notes}</p>
      )}
    </div>
  );
}
