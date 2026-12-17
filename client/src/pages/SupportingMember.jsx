import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { getCurrentUser, saveUser } from '../lib/authService.js';
import { saveToken } from '../lib/session.js';
import { EMPTY_PHONE, parsePhoneInput, validatePhoneValue } from '../lib/phone.js';
import {
  STRICT_EMAIL_RE,
  AREA_LOCALITY_HELPER,
  getPincodeMismatchWarning,
  sanitizeMultiLine,
  sanitizeSingleLine,
  validateLocalityName,
  validatePersonName
} from '../lib/collabValidation.js';
import { SUPPORTING_MEMBERSHIP_PLAN } from '../lib/membershipConfig.js';
import { CHENNAI_ZONES, isChennai, wardsForZone, zoneLabel } from '../data/chennaiZones.js';
import { COUNTRIES, INDIAN_STATES } from '../data/places.js';
import REGISTRATION from '../data/registrationOptions.json';
import { inputClass } from '../components/form/FormField.jsx';
import PhoneInput from '../components/form/PhoneInput.jsx';
import DistrictSelect from '../components/form/DistrictSelect.jsx';
import PasswordInput from '../components/form/PasswordInput.jsx';
import TreeDedicationFields, {
  EMPTY_TREE_DEDICATION,
  validateTreeDedicationClient
} from '../components/form/TreeDedicationFields.jsx';
import Spinner from '../components/Spinner.jsx';

export default function SupportingMember() {
  const navigate = useNavigate();
  const existingUser = getCurrentUser();
  const existingProfile = existingUser?.profile || null;
  const isSignedInVolunteer = Boolean(existingProfile && existingUser?.role !== 'ngo');

  const [form, setForm] = useState(() => ({
    full_name: existingProfile?.full_name || '',
    email: existingProfile?.email || '',
    phone: existingProfile?.phone ? parsePhoneInput(String(existingProfile.phone)) : EMPTY_PHONE(),
    country: existingProfile?.country || 'India',
    state: existingProfile?.state || 'Tamil Nadu',
    home_district: existingProfile?.home_district || '',
    district_id: existingProfile?.district_id ? String(existingProfile.district_id) : '',
    district_name: existingProfile?.district_name || '',
    zone: existingProfile?.zone ? String(existingProfile.zone) : '',
    ward: existingProfile?.ward ? String(existingProfile.ward) : '',
    assembly_constituency: existingProfile?.assembly_constituency || '',
    panchayat: existingProfile?.panchayat || '',
    pincode: existingProfile?.pincode || '',
    password: '',
    confirm_password: '',
    consent: false
  }));
  const [dedication, setDedication] = useState(EMPTY_TREE_DEDICATION);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);
  const idempotencyKeyRef = useRef(
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? `tnv365_${crypto.randomUUID()}`
      : `tnv365_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );

  const residency = form.country !== 'India'
    ? 'abroad'
    : (form.state === 'Tamil Nadu' || !form.state ? 'tamil_nadu' : 'india');
  const inTN = residency === 'tamil_nadu';
  const abroad = residency === 'abroad';
  const inChennai = inTN && isChennai(form.district_id);
  const wards = useMemo(() => wardsForZone(form.zone), [form.zone]);
  const availableConstituencies = useMemo(() => {
    const byDistrict = REGISTRATION.options?.constituencies_by_district || {};
    return form.district_id ? (byDistrict[form.district_id] || []) : [];
  }, [form.district_id]);

  const pincodeWarning = useMemo(
    () => getPincodeMismatchWarning({
      country: form.country,
      state: form.state,
      districtName: form.district_name,
      pincode: form.pincode
    }),
    [form.country, form.state, form.district_name, form.pincode]
  );

  const validateField = (name, nextForm = form, nextDed = dedication) => {
    if (name === 'full_name') return validatePersonName(nextForm.full_name, 'Full name');
    if (name === 'email') {
      return STRICT_EMAIL_RE.test(sanitizeSingleLine(nextForm.email).toLowerCase())
        ? ''
        : 'Enter a valid email address.';
    }
    if (name === 'phone') return validatePhoneValue(nextForm.phone);
    if (name === 'country') return nextForm.country ? '' : 'Select your country.';
    if (name === 'state') return nextForm.country === 'India' && !nextForm.state ? 'Select your state.' : '';
    if (name === 'home_district') return residency === 'india' && !sanitizeSingleLine(nextForm.home_district) ? 'Enter your district.' : '';
    if (name === 'district_id') return nextForm.district_id ? '' : 'Choose a district.';
    if (name === 'zone') return inChennai && !nextForm.zone ? 'Choose the Chennai Corporation zone.' : '';
    if (name === 'ward') return inChennai && !nextForm.ward ? 'Choose the ward.' : '';
    if (name === 'panchayat') return validateLocalityName(nextForm.panchayat);
    if (name === 'pincode') {
      const v = String(nextForm.pincode || '').trim();
      if (abroad) return /^[A-Za-z0-9 -]{3,10}$/.test(v) ? '' : 'Enter your postal code.';
      return /^\d{6}$/.test(v) ? '' : 'PIN code must contain exactly 6 digits.';
    }
    if (!isSignedInVolunteer && name === 'password') {
      return (nextForm.password || '').length >= 6 ? '' : 'Password must be at least 6 characters.';
    }
    if (!isSignedInVolunteer && name === 'confirm_password') {
      return nextForm.confirm_password === nextForm.password ? '' : 'Passwords do not match.';
    }
    if (name === 'consent') {
      return nextForm.consent === true ? '' : 'Please accept the Terms & Conditions and Privacy Policy to continue.';
    }
    if (['honoree_name', 'custom_occasion', 'dedication_note'].includes(name)) {
      return validateTreeDedicationClient(nextDed)[name] || '';
    }
    return '';
  };

  const set = (field, value) => {
    const clearFields = [field];
    setForm(prev => {
      const next = { ...prev, [field]: value };
      if (field === 'country') {
        next.state = value === 'India' ? 'Tamil Nadu' : '';
        next.home_district = '';
        next.district_id = '';
        next.district_name = '';
        next.zone = '';
        next.ward = '';
        next.assembly_constituency = '';
        next.panchayat = '';
        clearFields.push('state', 'home_district', 'district_id', 'zone', 'ward', 'assembly_constituency', 'panchayat');
      }
      if (field === 'state') {
        next.home_district = '';
        next.district_id = '';
        next.district_name = '';
        next.zone = '';
        next.ward = '';
        next.assembly_constituency = '';
        next.panchayat = '';
        clearFields.push('home_district', 'district_id', 'zone', 'ward', 'assembly_constituency', 'panchayat');
      }
      if (field === 'district_id') {
        const matched = REGISTRATION.districts.find(d => String(d.id) === String(value));
        next.district_name = matched ? matched.name : '';
        next.zone = '';
        next.ward = '';
        next.assembly_constituency = '';
        next.panchayat = '';
        clearFields.push('zone', 'ward', 'assembly_constituency', 'panchayat');
      }
      if (field === 'zone') {
        next.ward = '';
        next.assembly_constituency = '';
        clearFields.push('ward', 'assembly_constituency');
      }
      if (field === 'ward') {
        next.assembly_constituency = '';
        clearFields.push('assembly_constituency');
      }
      return next;
    });
    setErrors(prev => {
      const next = { ...prev };
      clearFields.forEach(k => { delete next[k]; });
      return next;
    });
  };

  const orderedFields = () => {
    const list = ['full_name', 'email', 'phone', 'country', 'state', 'home_district', 'district_id', 'zone', 'ward', 'panchayat', 'pincode'];
    if (dedication.dedicate_for === 'other') {
      list.push('honoree_name', 'custom_occasion', 'dedication_note');
    }
    if (!isSignedInVolunteer) list.push('password', 'confirm_password');
    list.push('consent');
    return list;
  };

  const focusField = name => {
    const el = document.getElementById(`sm-${name}`) || document.getElementById(`sm-tree-${name}`);
    el?.focus();
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const handleSubmit = async e => {
    e.preventDefault();
    if (loading) return;
    setFormError('');

    const nextErrs = {};
    orderedFields().forEach(f => {
      const msg = validateField(f);
      if (msg) nextErrs[f] = msg;
    });
    setErrors(nextErrs);
    const firstInvalid = orderedFields().find(f => nextErrs[f]);
    if (firstInvalid) {
      focusField(firstInvalid);
      return;
    }

    setLoading(true);
    const res = await api('/api/supporting-member/register', {
      method: 'POST',
      headers: {
        'Idempotency-Key': idempotencyKeyRef.current
      },
      body: {
        idempotency_key: idempotencyKeyRef.current,
        plan_id: SUPPORTING_MEMBERSHIP_PLAN.id,
        full_name: sanitizeSingleLine(form.full_name),
        email: sanitizeSingleLine(form.email).toLowerCase(),
        phone: form.phone?.e164 || '',
        phone_country_code: form.phone?.countryCode || '+91',
        phone_national: form.phone?.nationalNumber || '',
        residency,
        country: form.country,
        state: sanitizeSingleLine(form.state),
        home_district: sanitizeSingleLine(form.home_district),
        district_id: Number(form.district_id),
        zone: inChennai && form.zone ? Number(form.zone) : null,
        ward: inChennai && form.ward ? Number(form.ward) : null,
        assembly_constituency: inTN ? form.assembly_constituency : '',
        panchayat: inTN ? sanitizeSingleLine(form.panchayat) : '',
        pincode: sanitizeSingleLine(form.pincode),
        tree_dedication: {
          dedicate_for: dedication.dedicate_for,
          honoree_name: sanitizeSingleLine(dedication.honoree_name),
          occasion: dedication.occasion,
          custom_occasion: sanitizeSingleLine(dedication.custom_occasion),
          note: sanitizeMultiLine(dedication.note)
        },
        consent: true,
        ...(isSignedInVolunteer ? {} : { password: form.password, confirm_password: form.confirm_password })
      }
    });
    setLoading(false);

    if (res.ok && res.data?.profile) {
      if (res.data.session?.access_token) {
        saveToken(res.data.session.access_token, res.data.session.refresh_token);
      }
      saveUser({
        username: res.data.profile.email,
        full_name: res.data.profile.full_name,
        role: res.data.profile.role || 'volunteer',
        profile: res.data.profile
      });
      navigate('/register/payment', {
        replace: true,
        state: {
          account: 'supporting_member',
          profile: res.data.profile,
          idempotencyKey: idempotencyKeyRef.current
        }
      });
      return;
    }

    if (res.data?.field && res.data?.error) {
      setErrors({ [res.data.field]: res.data.error });
      focusField(res.data.field);
      return;
    }

    setFormError(res.data?.error || 'Could not start Supporting Membership checkout. Please review your details and try again.');
  };

  return (
    <section className="bg-neutral-bg pt-8 pb-24 sm:pt-12 sm:pb-28">
      <div className="container-page max-w-4xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-extrabold text-brand-green-dark sm:text-3xl">
              Become a Supporting Member
            </h1>
            <p className="mt-1 text-sm text-neutral-700 sm:text-base">
              {SUPPORTING_MEMBERSHIP_PLAN.label} · ₹{SUPPORTING_MEMBERSHIP_PLAN.amountInr} / Year (Just ₹1 per day)
            </p>
          </div>
          <Link to="/join" className="text-sm font-semibold text-brand-green-dark hover:underline">
            &larr; Compare Volunteer &amp; Supporting Member
          </Link>
        </div>

        {isSignedInVolunteer && (
          <div className="mb-6 rounded-2xl border border-brand-green/30 bg-brand-green-tint/30 p-4 text-sm text-brand-green-dark">
            Signed in as <strong>{existingProfile.full_name}</strong> ({existingProfile.email}). Your Supporting Membership will be linked to your existing volunteer account{existingProfile.tnv_id ? ` (${existingProfile.tnv_id})` : ''} without creating a duplicate account.
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-6">
          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-brand-green-tint sm:p-6 space-y-5">
            <h2 className="font-display text-base font-bold text-brand-green-dark">Member Details</h2>
            <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
              <div className="sm:col-span-2 min-w-0">
                <label htmlFor="sm-full_name" className="mb-1 block text-sm font-semibold text-neutral-ink">
                  Member Full Name <span className="text-status-no-answer">*</span>
                </label>
                <input
                  id="sm-full_name"
                  type="text"
                  maxLength={100}
                  value={form.full_name}
                  onChange={e => set('full_name', e.target.value)}
                  onBlur={() => setErrors(p => ({ ...p, full_name: validateField('full_name') }))}
                  aria-invalid={Boolean(errors.full_name)}
                  aria-describedby={errors.full_name ? 'sm-full_name-error' : undefined}
                  placeholder="Enter your full name"
                  className={inputClass(errors.full_name)}
                />
                {errors.full_name && <p id="sm-full_name-error" role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.full_name}</p>}
              </div>

              <div className="min-w-0">
                <label htmlFor="sm-email" className="mb-1 block text-sm font-semibold text-neutral-ink">
                  Email <span className="text-status-no-answer">*</span>
                </label>
                <input
                  id="sm-email"
                  type="email"
                  readOnly={isSignedInVolunteer}
                  value={form.email}
                  onChange={e => set('email', e.target.value)}
                  onBlur={() => setErrors(p => ({ ...p, email: validateField('email') }))}
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? 'sm-email-error' : undefined}
                  placeholder="you@example.org"
                  className={`${inputClass(errors.email)} ${isSignedInVolunteer ? 'bg-neutral-100 text-neutral-700' : ''}`}
                />
                {errors.email && <p id="sm-email-error" role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.email}</p>}
              </div>

              <div className="min-w-0">
                <label htmlFor="sm-phone" className="mb-1 block text-sm font-semibold text-neutral-ink">
                  Phone <span className="text-status-no-answer">*</span>
                </label>
                <PhoneInput
                  id="sm-phone"
                  value={form.phone}
                  onChange={nextPhone => set('phone', nextPhone)}
                  onBlur={() => setErrors(p => ({ ...p, phone: validateField('phone') }))}
                  invalid={Boolean(errors.phone)}
                  describedBy={errors.phone ? 'sm-phone-error' : undefined}
                />
                {errors.phone && <p id="sm-phone-error" role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.phone}</p>}
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-brand-green-tint sm:p-6 space-y-5">
            <h2 className="font-display text-base font-bold text-brand-green-dark">Location</h2>
            <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
              <div className="min-w-0">
                <label htmlFor="sm-country" className="mb-1 block text-sm font-semibold text-neutral-ink">Country <span className="text-status-no-answer">*</span></label>
                <select
                  id="sm-country"
                  value={form.country}
                  onChange={e => set('country', e.target.value)}
                  onBlur={() => setErrors(p => ({ ...p, country: validateField('country') }))}
                  aria-invalid={Boolean(errors.country)}
                  className={inputClass(errors.country)}
                >
                  {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                {errors.country && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.country}</p>}
              </div>

              {form.country === 'India' ? (
                <div className="min-w-0">
                  <label htmlFor="sm-state" className="mb-1 block text-sm font-semibold text-neutral-ink">State / Union Territory <span className="text-status-no-answer">*</span></label>
                  <select
                    id="sm-state"
                    value={form.state}
                    onChange={e => set('state', e.target.value)}
                    onBlur={() => setErrors(p => ({ ...p, state: validateField('state') }))}
                    aria-invalid={Boolean(errors.state)}
                    className={inputClass(errors.state)}
                  >
                    <option value="">Select state…</option>
                    {INDIAN_STATES.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                  {errors.state && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.state}</p>}
                </div>
              ) : (
                <div className="min-w-0">
                  <label htmlFor="sm-state" className="mb-1 block text-sm font-semibold text-neutral-ink">State / Province</label>
                  <input id="sm-state" type="text" value={form.state} onChange={e => set('state', e.target.value)} className={inputClass(false)} />
                </div>
              )}

              {residency === 'india' && (
                <div className="min-w-0">
                  <label htmlFor="sm-home_district" className="mb-1 block text-sm font-semibold text-neutral-ink">District <span className="text-status-no-answer">*</span></label>
                  <input
                    id="sm-home_district"
                    type="text"
                    value={form.home_district}
                    onChange={e => set('home_district', e.target.value)}
                    onBlur={() => setErrors(p => ({ ...p, home_district: validateField('home_district') }))}
                    aria-invalid={Boolean(errors.home_district)}
                    className={inputClass(errors.home_district)}
                  />
                  {errors.home_district && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.home_district}</p>}
                </div>
              )}

              <div className="min-w-0">
                <label htmlFor="sm-district_id" className="mb-1 block text-sm font-semibold text-neutral-ink">
                  Volunteering District <span className="text-status-no-answer">*</span>
                </label>
                <DistrictSelect
                  id="sm-district_id"
                  value={form.district_id}
                  onChange={e => set('district_id', e.target.value)}
                  onBlur={() => setErrors(p => ({ ...p, district_id: validateField('district_id') }))}
                  invalid={Boolean(errors.district_id)}
                />
                <p className="mt-1 text-xs text-neutral-500">Where you plan to volunteer — determines your profile district and district volunteer WhatsApp chapter.</p>
                {errors.district_id && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.district_id}</p>}
              </div>

              {inChennai && (
                <>
                  <div className="min-w-0">
                    <label htmlFor="sm-zone" className="mb-1 block text-sm font-semibold text-neutral-ink">Chennai Corporation Zone <span className="text-status-no-answer">*</span></label>
                    <select
                      id="sm-zone"
                      value={form.zone}
                      onChange={e => set('zone', e.target.value)}
                      onBlur={() => setErrors(p => ({ ...p, zone: validateField('zone') }))}
                      aria-invalid={Boolean(errors.zone)}
                      className={inputClass(errors.zone)}
                    >
                      <option value="">Choose zone…</option>
                      {CHENNAI_ZONES.map(z => <option key={z.no} value={String(z.no)}>{zoneLabel(z)}</option>)}
                    </select>
                    {errors.zone && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.zone}</p>}
                  </div>
                  <div className="min-w-0">
                    <label htmlFor="sm-ward" className="mb-1 block text-sm font-semibold text-neutral-ink">Ward <span className="text-status-no-answer">*</span></label>
                    <select
                      id="sm-ward"
                      disabled={!form.zone}
                      value={form.ward}
                      onChange={e => set('ward', e.target.value)}
                      onBlur={() => setErrors(p => ({ ...p, ward: validateField('ward') }))}
                      aria-invalid={Boolean(errors.ward)}
                      className={inputClass(errors.ward)}
                    >
                      <option value="">{form.zone ? 'Choose ward…' : 'Choose a zone first'}</option>
                      {wards.map(w => <option key={w} value={String(w)}>Ward {w}</option>)}
                    </select>
                    {errors.ward && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.ward}</p>}
                  </div>
                </>
              )}

              {inTN && (
                <>
                  <div className="min-w-0">
                    <label htmlFor="sm-assembly_constituency" className="mb-1 block text-sm font-semibold text-neutral-ink">Assembly Constituency</label>
                    <select
                      id="sm-assembly_constituency"
                      disabled={!form.district_id || availableConstituencies.length === 0}
                      value={form.assembly_constituency}
                      onChange={e => set('assembly_constituency', e.target.value)}
                      className={inputClass(false)}
                    >
                      <option value="">{form.district_id ? 'Select Constituency' : 'Select a district first'}</option>
                      {availableConstituencies.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label htmlFor="sm-panchayat" className="mb-1 block text-sm font-semibold text-neutral-ink">
                      Area / Village / Locality
                    </label>
                    <input
                      id="sm-panchayat"
                      type="text"
                      maxLength={120}
                      value={form.panchayat}
                      onChange={e => set('panchayat', e.target.value)}
                      onBlur={() => setErrors(p => ({ ...p, panchayat: validateField('panchayat') }))}
                      aria-invalid={Boolean(errors.panchayat)}
                      aria-describedby={errors.panchayat ? 'sm-panchayat-error' : 'sm-panchayat-hint'}
                      placeholder="e.g. Adyar, Velachery, Pollachi"
                      className={inputClass(errors.panchayat)}
                    />
                    {!errors.panchayat && <p id="sm-panchayat-hint" className="mt-1 text-xs text-neutral-500">{AREA_LOCALITY_HELPER}</p>}
                    {errors.panchayat && <p id="sm-panchayat-error" role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.panchayat}</p>}
                  </div>
                </>
              )}

              <div className="min-w-0">
                <label htmlFor="sm-pincode" className="mb-1 block text-sm font-semibold text-neutral-ink">
                  {abroad ? 'Postal Code' : 'PIN Code'} <span className="text-status-no-answer">*</span>
                </label>
                <input
                  id="sm-pincode"
                  type="text"
                  inputMode={abroad ? 'text' : 'numeric'}
                  maxLength={abroad ? 10 : 6}
                  value={form.pincode}
                  onChange={e => set('pincode', abroad ? e.target.value : e.target.value.replace(/\D/g, '').slice(0, 6))}
                  onBlur={() => setErrors(p => ({ ...p, pincode: validateField('pincode') }))}
                  aria-invalid={Boolean(errors.pincode)}
                  aria-describedby={errors.pincode ? 'sm-pincode-error' : undefined}
                  placeholder={abroad ? 'Postal code' : '600001'}
                  className={inputClass(errors.pincode)}
                />
                {pincodeWarning && !errors.pincode && <p role="status" className="mt-1 text-xs font-medium text-amber-700">{pincodeWarning}</p>}
                {errors.pincode && <p id="sm-pincode-error" role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.pincode}</p>}
              </div>
            </div>
          </div>

          <TreeDedicationFields
            idPrefix="sm-tree"
            value={dedication}
            onChange={next => {
              setDedication(next);
              setErrors(p => ({ ...p, honoree_name: undefined, custom_occasion: undefined, dedication_note: undefined }));
            }}
            errors={errors}
            onBlurField={f => setErrors(p => ({ ...p, [f]: validateField(f, form, dedication) }))}
          />

          {!isSignedInVolunteer && (
            <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-brand-green-tint sm:p-6 space-y-4">
              <h2 className="font-display text-base font-bold text-brand-green-dark">Account Sign-In</h2>
              <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
                <div className="min-w-0">
                  <label htmlFor="sm-password" className="mb-1 block text-sm font-semibold text-neutral-ink">Password <span className="text-status-no-answer">*</span></label>
                  <PasswordInput
                    id="sm-password"
                    value={form.password}
                    onChange={e => set('password', e.target.value)}
                    onBlur={() => setErrors(p => ({ ...p, password: validateField('password') }))}
                    invalid={Boolean(errors.password)}
                    autoComplete="new-password"
                  />
                  {errors.password && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.password}</p>}
                </div>
                <div className="min-w-0">
                  <label htmlFor="sm-confirm_password" className="mb-1 block text-sm font-semibold text-neutral-ink">Confirm Password <span className="text-status-no-answer">*</span></label>
                  <PasswordInput
                    id="sm-confirm_password"
                    value={form.confirm_password}
                    onChange={e => set('confirm_password', e.target.value)}
                    onBlur={() => setErrors(p => ({ ...p, confirm_password: validateField('confirm_password') }))}
                    invalid={Boolean(errors.confirm_password)}
                    autoComplete="new-password"
                  />
                  {errors.confirm_password && <p role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors.confirm_password}</p>}
                </div>
              </div>
            </div>
          )}

          <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-brand-green-tint sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3">
              <span className="text-sm font-semibold text-neutral-ink">{SUPPORTING_MEMBERSHIP_PLAN.label}</span>
              <span className="font-display text-xl font-black text-brand-green-dark tabular-nums">₹{SUPPORTING_MEMBERSHIP_PLAN.amountInr}</span>
            </div>

            <label className="flex min-h-tap cursor-pointer items-start gap-2.5 text-sm text-neutral-ink">
              <input
                id="sm-consent"
                type="checkbox"
                checked={form.consent}
                onChange={e => set('consent', e.target.checked)}
                aria-invalid={Boolean(errors.consent)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-brand-green"
              />
              <span>
                I accept the{' '}
                <Link to="/terms-conditions" target="_blank" className="font-semibold text-brand-green underline">Terms &amp; Conditions</Link>
                {' '}and{' '}
                <Link to="/privacy-policy" target="_blank" className="font-semibold text-brand-green underline">Privacy Policy</Link>. <span className="text-status-no-answer">*</span>
              </span>
            </label>
            {errors.consent && <p id="sm-consent-error" role="alert" className="text-xs font-medium text-status-no-answer">{errors.consent}</p>}

            <p className="text-xs text-neutral-600">
              Membership terms and payment acknowledgment details are sent to your registered email.
            </p>
          </div>

          {formError && (
            <p role="alert" className="rounded-xl border border-status-no-answer/40 bg-white p-4 text-sm font-medium text-status-no-answer">
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn min-h-tap w-full rounded-xl bg-[#182B22] px-6 py-4 text-base font-bold text-white shadow-sm hover:bg-[#0F1E17] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading && <Spinner className="mr-2 h-5 w-5" />}
            {loading ? 'Preparing Checkout…' : 'Continue to ₹365 Payment'}
          </button>
        </form>
      </div>
    </section>
  );
}
