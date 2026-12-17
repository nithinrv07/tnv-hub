import { useEffect, useMemo, useRef, useState } from 'react';
import {
  EMPTY_PHONE,
  PHONE_COUNTRIES,
  formatGrouped5,
  parsePhoneInput
} from '../../lib/phone.js';

/**
 * Unified international phone input with searchable country dial-code dropdown
 * (defaults to India +91), smart paste/dial-code extraction, and 5-digit visual grouping.
 */
export default function PhoneInput({
  id,
  value,
  onChange,
  onBlur,
  invalid = false,
  disabled = false,
  autoComplete = 'tel',
  placeholder = '90872 93339',
  describedBy
}) {
  const current = value && typeof value === 'object' ? value : EMPTY_PHONE();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const rootRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    const close = e => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  useEffect(() => {
    if (open) {
      setSearch('');
      setTimeout(() => searchRef.current?.focus(), 0);
    }
  }, [open]);

  const filteredCountries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return PHONE_COUNTRIES;
    const qDigits = q.replace(/^\+/, '');
    return PHONE_COUNTRIES.filter(
      c =>
        c.name.toLowerCase().includes(q) ||
        c.iso.toLowerCase().includes(q) ||
        c.dialCode.includes(q) ||
        (qDigits && c.dialDigits.includes(qDigits))
    );
  }, [search]);

  const displayLocal = formatGrouped5(current.nationalNumber);

  const handleTextChange = e => {
    const raw = e.target.value;
    const prevDigits = current.nationalNumber || '';
    const rawDigits = raw.replace(/\D/g, '');
    // If the user backspaced the auto-inserted space, remove the preceding digit too
    if (raw.length === displayLocal.length - 1 && rawDigits === prevDigits && prevDigits.length >= 5) {
      const shortened = prevDigits.slice(0, -1);
      onChange({
        ...current,
        nationalNumber: shortened,
        e164: shortened ? `${current.countryCode}${shortened}` : ''
      });
      return;
    }
    const parsed = parsePhoneInput(raw, current.countryCode, current.countryIso);
    onChange(parsed);
  };

  const handlePaste = e => {
    const pasted = e.clipboardData?.getData('text');
    if (!pasted) return;
    e.preventDefault();
    const parsed = parsePhoneInput(pasted, current.countryCode, current.countryIso);
    onChange(parsed);
  };

  const selectCountry = country => {
    const maxNational = Math.max(4, 15 - country.dialDigits.length);
    const nationalNumber = (current.nationalNumber || '').slice(0, maxNational);
    onChange({
      countryCode: country.dialCode,
      countryIso: country.iso,
      nationalNumber,
      e164: nationalNumber ? `${country.dialCode}${nationalNumber}` : ''
    });
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative min-w-0">
      <div
        className={`flex w-full min-w-0 min-h-tap items-stretch rounded-lg border bg-white focus-within:ring-2 ${
          disabled ? 'bg-neutral-100 opacity-80' : ''
        } ${
          invalid
            ? 'border-status-no-answer focus-within:ring-status-no-answer/40'
            : 'border-neutral-muted/40 focus-within:border-brand-green focus-within:ring-brand-green/30'
        }`}
      >
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setOpen(o => !o)}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`Country code ${current.countryIso} ${current.countryCode}`}
          className="flex shrink-0 items-center gap-1 rounded-l-lg border-r border-neutral-200 bg-neutral-50 px-2.5 text-sm font-semibold text-neutral-ink hover:bg-neutral-100 focus:outline-none disabled:cursor-not-allowed"
        >
          <span className="text-xs font-bold text-neutral-500">{current.countryIso}</span>
          <span>{current.countryCode}</span>
          <svg className={`h-3.5 w-3.5 text-neutral-500 transition-transform ${open ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
          </svg>
        </button>

        <input
          id={id}
          type="tel"
          inputMode="tel"
          disabled={disabled}
          value={displayLocal}
          onChange={handleTextChange}
          onPaste={handlePaste}
          onBlur={onBlur}
          autoComplete={autoComplete}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className="min-w-0 flex-1 rounded-r-lg bg-transparent px-3 py-2.5 text-base text-neutral-ink placeholder:text-neutral-muted/70 focus:outline-none disabled:cursor-not-allowed"
        />
      </div>

      {open && (
        <div className="absolute left-0 z-30 mt-1.5 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-neutral-200 bg-white shadow-xl">
          <div className="border-b border-neutral-100 p-2">
            <input
              ref={searchRef}
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') setOpen(false);
                if (e.key === 'Enter' && filteredCountries.length > 0) {
                  e.preventDefault();
                  selectCountry(filteredCountries[0]);
                }
              }}
              placeholder="Search country or +code…"
              aria-label="Search country dial code"
              className="w-full rounded-lg border border-neutral-200 px-2.5 py-1.5 text-sm text-neutral-ink focus:border-brand-green focus:outline-none"
            />
          </div>
          <ul role="listbox" className="max-h-60 overflow-y-auto py-1">
            {filteredCountries.length === 0 ? (
              <li className="px-3 py-2 text-xs text-neutral-500">No matching country</li>
            ) : (
              filteredCountries.map(c => {
                const selected = c.iso === current.countryIso && c.dialCode === current.countryCode;
                return (
                  <li key={`${c.iso}-${c.dialCode}`}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => selectCountry(c)}
                      className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${
                        selected ? 'bg-brand-green-tint font-semibold text-brand-green-dark' : 'text-neutral-ink hover:bg-neutral-50'
                      }`}
                    >
                      <span className="truncate pr-2">
                        <span className="mr-1.5 text-xs font-bold text-neutral-500">{c.iso}</span>
                        {c.name}
                      </span>
                      <span className="shrink-0 font-mono text-xs font-semibold text-neutral-600">{c.dialCode}</span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
