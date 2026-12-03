import { useState, useEffect, useRef } from 'react';
import { searchEventOrganisers } from '../lib/eventService.js';
import Spinner from './Spinner.jsx';

export default function OrganiserSearchInput({
  value = '',
  onChange,
  onSelectMember,
  placeholder = 'Type organiser name, TNV ID, or phone *',
  required = false
}) {
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);
  const skipNextSearchRef = useRef(false);

  useEffect(() => {
    function handleClickOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      return;
    }

    const q = (value || '').trim();
    if (q.length < 1) {
      setResults([]);
      setLoading(false);
      setIsOpen(false);
      return;
    }

    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await searchEventOrganisers(q);
        if (res.ok && Array.isArray(res.data?.volunteers)) {
          setResults(res.data.volunteers);
          setIsOpen(true);
        } else {
          setResults([]);
        }
      } catch (_e) {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [value]);

  const handlePick = (member) => {
    skipNextSearchRef.current = true;
    setIsOpen(false);
    setResults([]);
    if (onSelectMember) {
      onSelectMember(member);
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <div className="relative">
        <input
          type="text"
          required={required}
          placeholder={placeholder}
          value={value}
          onChange={e => onChange && onChange(e.target.value)}
          onFocus={() => {
            if (results.length > 0) setIsOpen(true);
          }}
          className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 pr-7 text-xs bg-white focus:border-brand-green focus:outline-none focus:ring-1 focus:ring-brand-green"
        />
        {loading && (
          <div className="absolute inset-y-0 right-2 flex items-center pointer-events-none">
            <Spinner className="w-3 h-3 text-brand-green" />
          </div>
        )}
      </div>

      {isOpen && results.length > 0 && (
        <div className="absolute z-50 mt-1 w-full min-w-[260px] rounded-xl bg-white border border-neutral-200 shadow-xl max-h-56 overflow-y-auto divide-y divide-neutral-100">
          {results.map(m => (
            <button
              key={m.id}
              type="button"
              onClick={() => handlePick(m)}
              className="w-full text-left px-3 py-2 hover:bg-emerald-50/70 flex items-center justify-between gap-2 transition-colors"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-neutral-900 truncate flex items-center gap-1.5">
                  <span className="truncate">{m.name}</span>
                  {m.tnv_id && (
                    <span className="text-[0.625rem] font-mono text-neutral-500 bg-neutral-100 px-1.5 py-0.5 rounded shrink-0">
                      {m.tnv_id}
                    </span>
                  )}
                </div>
                <div className="text-[0.6875rem] text-neutral-500 truncate mt-0.5">
                  {[m.district, m.phone, m.email].filter(Boolean).join(' • ')}
                </div>
              </div>
              <span className="text-[0.6875rem] font-bold text-brand-green shrink-0">Select</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
