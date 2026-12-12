import { useState, useEffect, useRef } from 'react';
import { searchVolunteers } from '../lib/taskService.js';
import Spinner from './Spinner.jsx';

export default function MemberSearchPicker({
  label = 'Select Members',
  placeholder = 'Type name, TNV ID, email, or department to search...',
  selectedMembers = [],
  onSelectMember,
  onRemoveMember,
  excludeIds = [],
  required = false,
  helpText = ''
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Debounced search query
  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const handler = setTimeout(async () => {
      try {
        const res = await searchVolunteers(query.trim());
        if (res.ok && Array.isArray(res.data?.volunteers)) {
          const excludedSet = new Set(excludeIds.concat(selectedMembers.map(m => m.id)));
          const filtered = res.data.volunteers.filter(v => !excludedSet.has(v.id));
          setResults(filtered);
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

    return () => clearTimeout(handler);
  }, [query, selectedMembers, excludeIds]);

  const handleSelect = (member) => {
    if (onSelectMember) {
      onSelectMember(member);
    }
    setQuery('');
    setResults([]);
    setIsOpen(false);
  };

  return (
    <div className="space-y-2" ref={dropdownRef}>
      <div className="flex items-center justify-between">
        <label className="block text-xs font-bold text-neutral-ink">
          {label} {required && <span className="text-red-500">*</span>}
        </label>
        {selectedMembers.length > 0 && (
          <span className="text-[0.6875rem] font-semibold text-brand-green-dark">
            {selectedMembers.length} selected
          </span>
        )}
      </div>

      {/* Selected Member Chips */}
      {selectedMembers.length > 0 && (
        <div className="flex flex-wrap gap-1.5 p-2 bg-neutral-50 rounded-xl border border-neutral-200">
          {selectedMembers.map(member => (
            <span
              key={member.id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-brand-green/30 text-xs font-semibold text-neutral-800 shadow-2xs group"
            >
              <span className="w-5 h-5 rounded-full bg-brand-green-tint text-brand-green-dark flex items-center justify-center text-[0.625rem] font-bold shrink-0">
                {(member.name || member.full_name || 'V').charAt(0).toUpperCase()}
              </span>
              <span className="truncate max-w-[140px] sm:max-w-[200px]">
                {member.name || member.full_name}
              </span>
              {member.department && (
                <span className="text-[0.625rem] text-neutral-400 font-normal hidden sm:inline">
                  • {member.department.replace(' Department', '')}
                </span>
              )}
              {onRemoveMember && (
                <button
                  type="button"
                  onClick={() => onRemoveMember(member.id)}
                  className="text-neutral-400 hover:text-red-600 rounded-full p-0.5 ml-0.5 transition-colors"
                  title="Remove"
                  aria-label={`Remove ${member.name}`}
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Search Input Field */}
      <div className="relative">
        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-neutral-400">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </div>

        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onFocus={() => {
            if (results.length > 0) setIsOpen(true);
          }}
          placeholder={placeholder}
          className="w-full rounded-lg border border-neutral-muted/30 pl-9 pr-8 py-2 text-xs sm:text-sm focus:border-brand-green focus:outline-none focus:ring-1 focus:ring-brand-green placeholder:text-neutral-400 bg-white"
        />

        {loading && (
          <div className="absolute inset-y-0 right-0 pr-2.5 flex items-center pointer-events-none">
            <Spinner className="w-3.5 h-3.5 text-brand-green" />
          </div>
        )}

        {/* Autocomplete Results Dropdown */}
        {isOpen && results.length > 0 && (
          <div className="absolute z-50 mt-1 w-full rounded-xl bg-white border border-neutral-200 shadow-xl max-h-56 overflow-y-auto overscroll-contain divide-y divide-neutral-100 animate-in fade-in zoom-in-95 duration-100">
            {results.map(volunteer => (
              <button
                key={volunteer.id}
                type="button"
                onClick={() => handleSelect(volunteer)}
                className="w-full text-left px-3.5 py-2.5 hover:bg-neutral-50 flex items-center justify-between gap-3 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-full bg-brand-green text-white font-bold flex items-center justify-center text-xs shrink-0 font-display">
                    {(volunteer.name || 'V').charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-neutral-900 truncate">
                      {volunteer.name}
                      {volunteer.tnv_id && (
                        <span className="ml-1.5 text-[0.625rem] font-mono font-medium text-neutral-500 bg-neutral-100 px-1.5 py-0.5 rounded">
                          {volunteer.tnv_id}
                        </span>
                      )}
                      {volunteer.registration_type === 'club' && (
                        <span className="ml-1.5 text-[0.625rem] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                          TNV Club{volunteer.organization_name ? ` · ${volunteer.organization_name}` : ''}
                        </span>
                      )}
                    </div>
                    <div className="text-[0.6875rem] text-neutral-500 truncate flex items-center gap-1.5 mt-0.5">
                      <span>{volunteer.district || 'Tamil Nadu'}</span>
                      {volunteer.department && (
                        <>
                          <span>•</span>
                          <span className="text-brand-green-dark font-medium truncate">
                            {volunteer.department}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <span className="text-xs text-brand-green font-bold shrink-0 opacity-0 group-hover:opacity-100">
                  + Add
                </span>
              </button>
            ))}
          </div>
        )}

        {isOpen && query.trim() && !loading && results.length === 0 && (
          <div className="absolute z-50 mt-1 w-full rounded-xl bg-white border border-neutral-200 p-3 text-center text-xs text-neutral-500 shadow-lg">
            No registered members found matching &quot;{query}&quot;
          </div>
        )}
      </div>

      {helpText && (
        <p className="text-[0.6875rem] text-neutral-muted">
          {helpText}
        </p>
      )}
    </div>
  );
}
