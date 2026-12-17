import { useEffect, useRef, useState } from 'react';
import { inputClass } from './FormField.jsx';
import { clampToMaxWords, countWords, formatWordCount } from '../../lib/volunteeringHelpers.js';

/**
 * Compact textarea that expands into an elevated floating panel on click/focus
 * so long responses can be comfortably drafted and reviewed, with a hard word cap.
 */
export default function ExpandableWordTextarea({
  id,
  name,
  label,
  value = '',
  onChange,
  onBlur,
  maxWords = 150,
  placeholder = '',
  error = null,
  helperText = '',
  describedBy
}) {
  const [expanded, setExpanded] = useState(false);
  const [limitReached, setLimitReached] = useState(false);
  const rootRef = useRef(null);
  const compactRef = useRef(null);
  const expandedRef = useRef(null);
  const wordCount = countWords(value);

  useEffect(() => {
    if (!expanded) return;
    requestAnimationFrame(() => {
      if (expandedRef.current) {
        expandedRef.current.focus();
        const len = expandedRef.current.value.length;
        expandedRef.current.setSelectionRange(len, len);
      }
    });

    const handlePointerDown = e => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setExpanded(false);
        onBlur?.();
      }
    };
    const handleKeyDown = e => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setExpanded(false);
        onBlur?.();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [expanded, onBlur]);

  const handleTextChange = e => {
    const raw = e.target.value;
    const { value: nextVal, truncated } = clampToMaxWords(raw, maxWords);
    setLimitReached(truncated || countWords(nextVal) >= maxWords);
    onChange(nextVal);
  };

  const handleBlurInside = e => {
    // Only close & fire blur if focus moved completely outside the widget
    if (rootRef.current && e.relatedTarget && rootRef.current.contains(e.relatedTarget)) {
      return;
    }
    if (!expanded) {
      onBlur?.();
      return;
    }
    setExpanded(false);
    onBlur?.();
  };

  const showLimitNotice = limitReached && wordCount >= maxWords;

  return (
    <div ref={rootRef} className="relative w-full min-w-0">
      <textarea
        ref={compactRef}
        id={id}
        name={name}
        rows={2}
        value={value}
        onFocus={() => setExpanded(true)}
        onClick={() => setExpanded(true)}
        onChange={handleTextChange}
        onBlur={handleBlurInside}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        placeholder={placeholder}
        className={`${inputClass(error)} resize-none transition-colors cursor-text`}
      />

      {expanded && (
        <div
          role="dialog"
          aria-label={`${label || 'Text'} expanded editor`}
          className="absolute left-0 right-0 top-0 z-50 rounded-2xl border-2 border-brand-green bg-white p-4 shadow-2xl space-y-2.5 animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-brand-green-dark">
              {label || 'Expanded Editor'}
            </span>
            <div className="flex items-center gap-3">
              <span className={`text-xs font-semibold tabular-nums ${wordCount >= maxWords ? 'text-amber-700' : 'text-neutral-600'}`}>
                {formatWordCount(wordCount)} / {maxWords} max
              </span>
              <button
                type="button"
                onClick={() => {
                  setExpanded(false);
                  onBlur?.();
                }}
                className="rounded-lg bg-brand-green px-3 py-1 text-xs font-bold text-white hover:bg-brand-green-dark"
              >
                Done
              </button>
            </div>
          </div>

          <textarea
            ref={expandedRef}
            rows={6}
            value={value}
            onChange={handleTextChange}
            onBlur={handleBlurInside}
            aria-invalid={error ? true : undefined}
            placeholder={placeholder}
            className={`${inputClass(error)} min-h-[140px] leading-relaxed`}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-neutral-500">Press Esc or click outside to collapse.</span>
            {showLimitNotice && (
              <span role="status" className="font-semibold text-amber-700">
                Limit reached: {maxWords} words maximum
              </span>
            )}
          </div>
        </div>
      )}

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-neutral-600 font-medium">
          {wordCount > 0 ? `${formatWordCount(wordCount)} (${maxWords} max)` : helperText}
        </span>
        {showLimitNotice && !expanded && (
          <span role="status" className="font-semibold text-amber-700">
            Limit reached: {maxWords} words maximum
          </span>
        )}
      </div>
    </div>
  );
}
