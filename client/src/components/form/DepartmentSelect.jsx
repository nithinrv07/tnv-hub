import { useEffect, useRef, useState } from 'react';

/**
 * Custom Department dropdown showing bold selectable department headers with
 * readable medium-dark sub-department listings underneath.
 */
export default function DepartmentSelect({
  id,
  departments = [],
  value = '',
  onChange,
  disabled = false,
  invalid = false,
  describedBy
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const close = e => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = e => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const displayLabel = value ? value.replace(/^\d+\.\s*/, '') : '';

  return (
    <div ref={rootRef} className="relative w-full">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={() => !disabled && setOpen(prev => !prev)}
        className={`flex min-h-tap w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left text-base transition-all focus:outline-none focus:ring-2 ${
          invalid
            ? 'border-status-no-answer bg-white focus:ring-status-no-answer/40'
            : open
              ? 'border-brand-green bg-white ring-2 ring-brand-green/30'
              : 'border-neutral-muted/40 bg-white hover:border-brand-green/60'
        } ${disabled ? 'cursor-not-allowed bg-neutral-100 text-neutral-400' : 'cursor-pointer text-neutral-ink'}`}
      >
        <span className={`truncate ${displayLabel ? 'font-medium text-neutral-ink' : 'text-neutral-muted/70'}`}>
          {displayLabel || (disabled ? 'Select a wing first' : 'Select Department')}
        </span>
        <svg
          className={`h-4 w-4 shrink-0 text-neutral-500 transition-transform duration-150 ${open ? 'rotate-180 text-brand-green' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && !disabled && (
        <div
          role="listbox"
          aria-label="Departments"
          className="absolute left-0 right-0 z-30 mt-1.5 max-h-[28rem] sm:max-h-[34rem] overflow-y-auto rounded-xl border border-neutral-200 bg-white p-2.5 shadow-2xl space-y-2.5"
        >
          {departments.map(dept => {
            const cleanName = dept.name.replace(/^\d+\.\s*/, '');
            const selected = value === dept.name;
            return (
              <div key={dept.name} className="rounded-xl border border-neutral-200/80 overflow-hidden">
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(dept.name);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-base font-bold transition-colors ${
                    selected
                      ? 'bg-brand-green-tint text-brand-green-dark'
                      : 'bg-neutral-50/90 text-neutral-900 hover:bg-brand-green-tint/50 hover:text-brand-green-dark'
                  }`}
                >
                  <span>{cleanName}</span>
                  <span
                    className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${
                      selected ? 'border-brand-green' : 'border-neutral-400'
                    }`}
                  >
                    {selected && <span className="h-2.5 w-2.5 rounded-full bg-brand-green" />}
                  </span>
                </button>
                {(dept.items || []).length > 0 && (
                  <ul className="bg-white px-5 py-2.5 space-y-1.5">
                    {dept.items.map(sub => (
                      <li key={sub} className="text-sm font-medium text-neutral-700 leading-relaxed">
                        ↳ {sub}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
