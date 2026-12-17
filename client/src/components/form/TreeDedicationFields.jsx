import { inputClass } from './FormField.jsx';
import {
  TREE_DEDICATION_OCCASIONS,
  TREE_PLANTATION_COPY
} from '../../lib/membershipConfig.js';
import { sanitizeSingleLine, validatePersonName } from '../../lib/collabValidation.js';

export const EMPTY_TREE_DEDICATION = () => ({
  dedicate_for: 'self',
  honoree_name: '',
  occasion: '',
  custom_occasion: '',
  note: ''
});

export function validateTreeDedicationClient(dedication = {}) {
  const errs = {};
  if (dedication.dedicate_for !== 'other') return errs;
  const nameErr = validatePersonName(dedication.honoree_name, 'Honoree / Dedicatee full name');
  if (nameErr) errs.honoree_name = nameErr;
  if (dedication.occasion === 'Other') {
    const custom = sanitizeSingleLine(dedication.custom_occasion || '');
    if (custom.length < 2 || custom.length > 50) {
      errs.custom_occasion = 'Specify the occasion (2–50 characters).';
    }
  }
  if (String(dedication.note || '').trim().length > 300) {
    errs.dedication_note = 'Dedication note must be 300 characters or fewer.';
  }
  return errs;
}

export default function TreeDedicationFields({
  value,
  onChange,
  errors = {},
  onBlurField,
  idPrefix = 'tree'
}) {
  const current = value || EMPTY_TREE_DEDICATION();
  const isOther = current.dedicate_for === 'other';
  const noteLen = (current.note || '').length;

  const update = (key, val) => onChange({ ...current, [key]: val });

  return (
    <div className="rounded-2xl border border-brand-green/25 bg-brand-green-tint/20 p-5 space-y-4">
      <div>
        <h3 className="font-display text-base font-bold text-brand-green-dark">
          Tree Plantation Dedication
        </h3>
        <p className="mt-1 text-sm font-semibold text-neutral-ink">
          {TREE_PLANTATION_COPY.en}{' '}
          <span lang="ta" translate="no" className="notranslate text-brand-green-dark">
            ({TREE_PLANTATION_COPY.ta})
          </span>
        </p>
        <p className="mt-1 text-xs leading-relaxed text-neutral-700">
          {TREE_PLANTATION_COPY.subtext}
        </p>
      </div>

      <fieldset className="min-w-0">
        <legend className="mb-2 block text-sm font-semibold text-neutral-ink">
          Who should the tree be dedicated to?
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ['self', 'In my own name'],
            ['other', "In someone else's name"]
          ].map(([mode, labelText]) => (
            <label
              key={mode}
              className="flex min-h-tap cursor-pointer items-center gap-2.5 rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-neutral-ink has-[:checked]:border-brand-green has-[:checked]:bg-brand-green-tint/40"
            >
              <input
                type="radio"
                name={`${idPrefix}-dedicate-for`}
                value={mode}
                checked={current.dedicate_for === mode}
                onChange={() => {
                  if (mode === 'self') {
                    onChange({ ...EMPTY_TREE_DEDICATION(), dedicate_for: 'self' });
                  } else {
                    update('dedicate_for', 'other');
                  }
                }}
                className="h-4 w-4 accent-brand-green"
              />
              <span>{labelText}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {isOther && (
        <div className="grid gap-4 rounded-xl border border-brand-green/20 bg-white p-4 sm:grid-cols-2 [&>*]:min-w-0">
          <div className="min-w-0">
            <label htmlFor={`${idPrefix}-honoree_name`} className="mb-1 block text-sm font-semibold text-neutral-ink">
              Honoree / Dedicatee Full Name <span className="text-status-no-answer">*</span>
            </label>
            <input
              id={`${idPrefix}-honoree_name`}
              type="text"
              maxLength={100}
              value={current.honoree_name}
              onChange={e => update('honoree_name', e.target.value)}
              onBlur={() => onBlurField?.('honoree_name')}
              aria-invalid={Boolean(errors.honoree_name)}
              aria-describedby={errors.honoree_name ? `${idPrefix}-honoree_name-error` : undefined}
              placeholder="Enter full name of the person"
              className={inputClass(errors.honoree_name)}
            />
            {errors.honoree_name && (
              <p id={`${idPrefix}-honoree_name-error`} role="alert" className="mt-1 text-xs font-medium text-status-no-answer">
                {errors.honoree_name}
              </p>
            )}
          </div>

          <div className="min-w-0">
            <label htmlFor={`${idPrefix}-occasion`} className="mb-1 block text-sm font-semibold text-neutral-ink">
              Occasion <span className="text-xs font-normal text-neutral-500">(Optional)</span>
            </label>
            <select
              id={`${idPrefix}-occasion`}
              value={current.occasion}
              onChange={e => {
                const nextOcc = e.target.value;
                onChange({
                  ...current,
                  occasion: nextOcc,
                  custom_occasion: nextOcc === 'Other' ? current.custom_occasion : ''
                });
              }}
              className={inputClass(errors.occasion)}
            >
              <option value="">Select occasion (optional)…</option>
              {TREE_DEDICATION_OCCASIONS.map(occ => (
                <option key={occ} value={occ}>{occ}</option>
              ))}
            </select>
          </div>

          {current.occasion === 'Other' && (
            <div className="sm:col-span-2 min-w-0">
              <label htmlFor={`${idPrefix}-custom_occasion`} className="mb-1 block text-sm font-semibold text-neutral-ink">
                Specify Occasion <span className="text-status-no-answer">*</span>
              </label>
              <input
                id={`${idPrefix}-custom_occasion`}
                type="text"
                maxLength={50}
                value={current.custom_occasion}
                onChange={e => update('custom_occasion', e.target.value)}
                onBlur={() => onBlurField?.('custom_occasion')}
                aria-invalid={Boolean(errors.custom_occasion)}
                aria-describedby={errors.custom_occasion ? `${idPrefix}-custom_occasion-error` : undefined}
                placeholder="e.g. Retirement, Graduation, Festival"
                className={inputClass(errors.custom_occasion)}
              />
              {errors.custom_occasion && (
                <p id={`${idPrefix}-custom_occasion-error`} role="alert" className="mt-1 text-xs font-medium text-status-no-answer">
                  {errors.custom_occasion}
                </p>
              )}
            </div>
          )}

          <div className="sm:col-span-2 min-w-0">
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor={`${idPrefix}-dedication_note`} className="block text-sm font-semibold text-neutral-ink">
                Short Dedication Note / Wish <span className="text-xs font-normal text-neutral-500">(Optional)</span>
              </label>
              <span className={`text-xs font-medium tabular-nums ${noteLen > 300 ? 'text-status-no-answer' : 'text-neutral-500'}`}>
                {noteLen} / 300
              </span>
            </div>
            <textarea
              id={`${idPrefix}-dedication_note`}
              rows={2}
              maxLength={300}
              value={current.note}
              onChange={e => update('note', e.target.value)}
              onBlur={() => onBlurField?.('dedication_note')}
              aria-invalid={Boolean(errors.dedication_note)}
              aria-describedby={errors.dedication_note ? `${idPrefix}-dedication_note-error` : undefined}
              placeholder="Write a short tribute, wish, or message…"
              className={inputClass(errors.dedication_note)}
            />
            {errors.dedication_note && (
              <p id={`${idPrefix}-dedication_note-error`} role="alert" className="mt-1 text-xs font-medium text-status-no-answer">
                {errors.dedication_note}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
