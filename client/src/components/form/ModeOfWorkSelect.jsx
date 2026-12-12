import { useEffect, useRef, useState } from 'react';

const SINGLE_MODES = ['Online Volunteering', 'Field Volunteering', 'Supporting Sponsor'];
const ALL_MODES = [...SINGLE_MODES, 'All Three'];

/**
 * Preferred Mode of Work dropdown with radio-style selection circles.
 * Allows picking 1 mode, any 2 of the 3 individual modes, or "All Three".
 */
export default function ModeOfWorkSelect({
  id,
  value = '',
  onChange,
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

  const selectedList = String(value || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  const toggleOption = opt => {
    if (opt === 'All Three') {
      const next = selectedList.includes('All Three') ? [] : ['All Three'];
      onChange(next.join(', '), next);
      if (next.length) setOpen(false);
      return;
    }

    const withoutAll = selectedList.filter(item => item !== 'All Three');
    let next;
    if (withoutAll.includes(opt)) {
      next = withoutAll.filter(item => item !== opt);
    } else if (withoutAll.length < 2) {
      next = [...withoutAll, opt];
    } else {
      // Keep at most 2 individual choices (replace the oldest one)
      next = [withoutAll[1], opt];
    }
    onChange(next.join(', '), next);
  };

  return (
    <div ref={rootRef} className="relative w-full">
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={() => setOpen(prev => !prev)}
        className={`flex min-h-tap w-full items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left text-base transition-all focus:outline-none focus:ring-2 ${
          invalid
            ? 'border-status-no-answer bg-white focus:ring-status-no-answer/40'
            : open
              ? 'border-brand-green bg-white ring-2 ring-brand-green/30'
              : 'border-neutral-muted/40 bg-white hover:border-brand-green/60'
        }`}
      >
        <span className={`truncate ${value ? 'font-medium text-neutral-ink' : 'text-neutral-muted/70'}`}>
          {value || 'Select mode of work'}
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

      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className="absolute left-0 right-0 z-30 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-neutral-200 bg-white p-2.5 shadow-xl space-y-1.5"
        >
          <p className="px-2.5 py-1.5 text-sm font-medium text-neutral-600">
            Select up to 2 modes, or choose All Three
          </p>
          {ALL_MODES.map(opt => {
            const checked = selectedList.includes(opt);
            return (
              <button
                key={opt}
                type="button"
                role="option"
                aria-selected={checked}
                onClick={() => toggleOption(opt)}
                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-3 text-left text-base transition-colors ${
                  checked
                    ? 'bg-brand-green-tint font-bold text-brand-green-dark'
                    : 'font-medium text-neutral-800 hover:bg-neutral-50'
                }`}
              >
                <span
                  className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${
                    checked ? 'border-brand-green' : 'border-neutral-400'
                  }`}
                >
                  {checked && <span className="h-2.5 w-2.5 rounded-full bg-brand-green" />}
                </span>
                <span>{opt}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
