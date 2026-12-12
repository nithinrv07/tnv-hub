import { useEffect, useMemo, useState } from 'react';
import { inputClass } from './FormField.jsx';

const MONTHS = [
  { value: '01', label: 'Jan' },
  { value: '02', label: 'Feb' },
  { value: '03', label: 'Mar' },
  { value: '04', label: 'Apr' },
  { value: '05', label: 'May' },
  { value: '06', label: 'Jun' },
  { value: '07', label: 'Jul' },
  { value: '08', label: 'Aug' },
  { value: '09', label: 'Sep' },
  { value: '10', label: 'Oct' },
  { value: '11', label: 'Nov' },
  { value: '12', label: 'Dec' }
];

function daysInMonth(year, month) {
  const y = Number(year) || 2000;
  const m = Number(month) || 1;
  return new Date(y, m, 0).getDate();
}

/**
 * Advanced Day / Month / Year selector for Date of Birth.
 * Emits standard YYYY-MM-DD strings when all three parts are chosen, or '' when incomplete.
 */
export default function DobSelect({ id, value = '', onChange, invalid, describedBy }) {
  const currentYear = new Date().getFullYear();
  const years = useMemo(() => {
    const arr = [];
    for (let y = currentYear; y >= 1930; y--) arr.push(String(y));
    return arr;
  }, [currentYear]);

  const parseIso = v => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || '').trim());
    return m ? { year: m[1], month: m[2], day: m[3] } : { year: '', month: '', day: '' };
  };

  const [parts, setParts] = useState(() => parseIso(value));

  useEffect(() => {
    const parsed = parseIso(value);
    if (parsed.year && parsed.month && parsed.day) {
      setParts(parsed);
    } else if (!value && parts.year && parts.month && parts.day) {
      setParts({ year: '', month: '', day: '' });
    }
  }, [value]);

  const maxDay = daysInMonth(parts.year, parts.month);
  const days = useMemo(() => {
    const arr = [];
    for (let d = 1; d <= maxDay; d++) arr.push(String(d).padStart(2, '0'));
    return arr;
  }, [maxDay]);

  const updatePart = (key, nextVal) => {
    const next = { ...parts, [key]: nextVal };
    const limit = daysInMonth(next.year, next.month);
    if (next.day && Number(next.day) > limit) {
      next.day = String(limit).padStart(2, '0');
    }
    setParts(next);
    if (next.year && next.month && next.day) {
      onChange(`${next.year}-${next.month}-${next.day}`);
    } else if (value) {
      onChange('');
    }
  };

  const formattedPreview = useMemo(() => {
    if (!parts.year || !parts.month || !parts.day) return '';
    const monthLabel = MONTHS.find(m => m.value === parts.month)?.label || parts.month;
    return `${Number(parts.day)} ${monthLabel} ${parts.year}`;
  }, [parts]);

  const calculatedAge = useMemo(() => {
    if (!parts.year || !parts.month || !parts.day) return null;
    const birthDate = new Date(`${parts.year}-${parts.month}-${parts.day}`);
    if (isNaN(birthDate.getTime())) return null;
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    const mDiff = today.getMonth() - birthDate.getMonth();
    if (mDiff < 0 || (mDiff === 0 && today.getDate() < birthDate.getDate())) {
      age -= 1;
    }
    return age >= 0 ? age : null;
  }, [parts]);

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-3 gap-2" aria-describedby={describedBy}>
        <select
          id={id}
          aria-label="Birth day"
          aria-invalid={invalid || undefined}
          value={parts.day}
          onChange={e => updatePart('day', e.target.value)}
          className={inputClass(invalid)}
        >
          <option value="">Day</option>
          {days.map(d => (
            <option key={d} value={d}>{Number(d)}</option>
          ))}
        </select>

        <select
          id={`${id}-month`}
          aria-label="Birth month"
          aria-invalid={invalid || undefined}
          value={parts.month}
          onChange={e => updatePart('month', e.target.value)}
          className={inputClass(invalid)}
        >
          <option value="">Month</option>
          {MONTHS.map(m => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>

        <select
          id={`${id}-year`}
          aria-label="Birth year"
          aria-invalid={invalid || undefined}
          value={parts.year}
          onChange={e => updatePart('year', e.target.value)}
          className={inputClass(invalid)}
        >
          <option value="">Year</option>
          {years.map(y => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
      </div>
      {formattedPreview && (
        <div className="space-y-1 pt-0.5">
          <p className="text-xs font-semibold text-brand-green-dark">
            Selected DOB: {formattedPreview}
          </p>
          {calculatedAge !== null && (
            <p className="text-base sm:text-lg font-extrabold text-neutral-950">
              Calculated Age: {calculatedAge} years {calculatedAge >= 18 ? '(Eligible)' : '(Must be at least 18 years)'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
