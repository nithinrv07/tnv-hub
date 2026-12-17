import { useEffect, useRef, useState, useMemo, Fragment } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { registerSchema, EMAIL_RE } from '../lib/registerSchema.js';
import { api } from '../lib/api.js';
import { saveToken } from '../lib/session.js';
import { getCurrentUser, isAdminUser, saveUser } from '../lib/authService.js';
import { compressImage } from '../lib/image.js';
import { ZONES } from '../data/site.js';
import { CHENNAI_ZONES, isChennai, wardsForZone, zoneLabel } from '../data/chennaiZones.js';
import FormField, { inputClass } from '../components/form/FormField.jsx';
import PasswordInput from '../components/form/PasswordInput.jsx';
import PhotoCropModal from '../components/form/PhotoCropModal.jsx';
import AboutTip, { FieldAboutContext } from '../components/form/AboutTip.jsx';
import DistrictSelect from '../components/form/DistrictSelect.jsx';
import OrganisationSearch from '../components/form/OrganisationSearch.jsx';
import DobSelect from '../components/form/DobSelect.jsx';
import SearchableCombobox from '../components/form/SearchableCombobox.jsx';
import DepartmentSelect from '../components/form/DepartmentSelect.jsx';
import ModeOfWorkSelect from '../components/form/ModeOfWorkSelect.jsx';
import PhoneInput from '../components/form/PhoneInput.jsx';
import JoinChoiceSection from '../components/JoinChoiceSection.jsx';
import TreeDedicationFields, {
  EMPTY_TREE_DEDICATION,
  validateTreeDedicationClient
} from '../components/form/TreeDedicationFields.jsx';
import PastFieldWorkSelect from '../components/PastFieldWorkSelect.jsx';
import ExpandableWordTextarea from '../components/form/ExpandableWordTextarea.jsx';
import Spinner from '../components/Spinner.jsx';
import REGISTRATION from '../data/registrationOptions.json';
import { INDIAN_STATES, COUNTRIES, NATIONALITIES } from '../data/places.js';
import { EMPTY_PHONE } from '../lib/phone.js';
import { TREE_PLANTATION_COPY } from '../lib/membershipConfig.js';
import {
  REQUIRE_MOTIVATION_FOR_FRESHER,
  MAX_EXPERIENCE_WORDS,
  MAX_MOTIVATION_WORDS,
  MAX_INITIATIVE_WORDS,
  MAX_SKILLS,
  SKILL_LEVELS,
  SKILL_GROUPS,
  LEADERSHIP_EXPERIENCE_OPTIONS,
  LEADERSHIP_AREAS_OPTIONS,
  LEADERSHIP_TEAM_SIZE_OPTIONS,
  sanitizeSkillTag,
  addUniqueSkill
} from '../lib/volunteeringHelpers.js';
import {
  ORG_TYPES,
  MAX_AUTHORITY_PERSONS,
  MAX_POC_CONTACTS,
  AREA_LOCALITY_HELPER,
  sanitizeSingleLine,
  sanitizeMultiLine,
  normalizeWebsite,
  getPincodeMismatchWarning,
  findDuplicateContactWarnings,
  validateCollabField
} from '../lib/collabValidation.js';

const TN_DISTRICT_NAMES = [...REGISTRATION.districts]
  .map(d => d.name)
  .sort((a, b) => a.localeCompare(b));

const VOLUNTEER_FIELD_ORDER = [
  'photo_path', 'full_name', 'phone', 'email', 'dob', 'gender', 'marital_status',
  'blood_group', 'aadhaarNumber', 'passport_number', 'id_consent',
  'country', 'custom_country', 'nationality', 'state', 'home_district', 'district_id',
  'native_same_as_volunteering', 'native_state', 'native_district',
  'zone', 'ward', 'assembly_constituency', 'panchayat',
  'city', 'address', 'pincode',
  'affiliation', 'occupation', 'organization_name', 'study_standard', 'degree', 'year_of_study', 'subject', 'employer_name', 'qualification',
  'company_area',
  'past_field_work', 'previous_works', 'motivation', 'skills', 'wing_to_join', 'department', 'mode_of_work', 'availability_days', 'availability_hours',
  'willing_to_lead', 'leadership_experience', 'leadership_areas', 'leadership_team_size', 'leadership_initiative', 'participation_type',
  'password', 'confirm_password'
];

const CLUB_FIELD_ORDER = [
  'photo_path', 'full_name', 'phone', 'email', 'dob', 'gender', 'marital_status',
  'blood_group', 'aadhaarNumber', 'passport_number', 'id_consent',
  'affiliation', 'organization_name', 'work_study_status', 'employer_name',
  'company_area', 'occupation',
  'country', 'custom_country', 'nationality', 'state', 'home_district', 'district_id',
  'native_same_as_volunteering', 'native_state', 'native_district',
  'zone', 'ward', 'assembly_constituency', 'panchayat',
  'city', 'address', 'pincode',
  'past_field_work', 'previous_works', 'motivation', 'skills', 'wing_to_join', 'department', 'mode_of_work', 'availability_days', 'availability_hours',
  'willing_to_lead', 'leadership_experience', 'leadership_areas', 'leadership_team_size', 'leadership_initiative',
  'password', 'confirm_password'
];

// The volunteer form is filled in one box at a time. Each step lists the fields
// it holds, so "Next" only checks those and an error can open the right step.
const WHERE_YOU_LIVE_STEP = {
  title: 'Where you live',
  fields: ['country', 'custom_country', 'nationality', 'state', 'home_district', 'district_id', 'native_same_as_volunteering', 'native_state', 'native_district', 'zone', 'ward', 'assembly_constituency', 'panchayat', 'city', 'address', 'pincode']
};
const PERSONAL_STEP = {
  title: 'Personal',
  fields: ['photo_path', 'full_name', 'phone', 'email', 'dob', 'gender', 'marital_status', 'blood_group', 'aadhaarNumber', 'aadhaar', 'passport_number', 'id_consent']
};
const AFFILIATION_STEP = {
  title: 'Affiliation',
  fields: ['affiliation', 'organization_name', 'ngo_id', 'work_study_status', 'occupation', 'study_standard', 'degree', 'year_of_study', 'subject', 'employer_name', 'qualification', 'company_area']
};
const VOLUNTEERING_STEP = {
  title: 'Volunteering',
  fields: [
    'past_field_work', 'previous_works', 'motivation', 'skills', 'wing_to_join', 'department',
    'mode_of_work', 'availability_days', 'availability_hours',
    'willing_to_lead', 'leadership_experience', 'leadership_areas', 'leadership_team_size', 'leadership_initiative',
    'participation_type'
  ]
};
const SECURITY_STEP = {
  title: 'Account security',
  fields: ['password', 'confirm_password']
};

const VOLUNTEER_STEPS = [PERSONAL_STEP, WHERE_YOU_LIVE_STEP, AFFILIATION_STEP, VOLUNTEERING_STEP, SECURITY_STEP];
const LAST_STEP = VOLUNTEER_STEPS.length - 1;

// "About this question" text behind the (i) icon on each question
const FIELD_ABOUT = {
  residency: 'Tells us which address, phone and ID details to ask for. Volunteers abroad verify with a passport instead of Aadhaar.',
  photo_path: 'Printed on your official TNV volunteer ID card. Use a clear, front-facing photo with a plain background.',
  full_name: 'Your name as it should appear on your ID card, certificates and appointment letter.',
  phone: 'Our district team calls this number for your verification interview and adds it to your district WhatsApp group.',
  email: 'This becomes your User ID for signing in. Your receipts and certificates are also sent here.',
  dob: 'Used to work out your age. Some programmes and roles have age limits.',
  blood_group: 'Lets your district reach you quickly when someone nearby needs blood in an emergency.',
  gender: 'Helps us plan teams and facilities for events and camps.',
  marital_status: 'For our volunteer records only. It does not affect your application.',
  affiliation: 'Whether you join on your own or through a college, school, company or organisation already working with TNV.',
  organization_name: 'The college, company or organisation you are joining through, so it can see the volunteers it brings in.',
  work_study_status: 'Helps us suggest activities that fit around your studies or work.',
  employer_name: 'Your college or workplace. Used to group volunteers from the same place.',
  company_area: 'The area you study or work in, so we can suggest activities nearby.',
  occupation: 'Your occupation or field helps us match you to the right opportunities and departments.',
  study_standard: 'Your current school standard / class.',
  degree: 'Your current college degree programme.',
  year_of_study: 'Which year of college you are currently in.',
  subject: 'Your major, branch, or specialisation.',
  qualification: 'Your highest educational or professional qualification.',
  participation_type: 'Choose Volunteer for free event participation, or Supporting Membership for official member benefits including a tree planted in your name or a loved one\'s name.',
  address: 'Your home address for our records and for sending official letters.',
  state: 'The state you live in.',
  country: 'The country you live in.',
  nationality: 'Choose Indian if you are an Indian citizen living abroad.',
  home_district: 'Your home district in Tamil Nadu.',
  city: 'Your city or town.',
  district_id: 'Decides your primary volunteering district unit, coordinator and WhatsApp group.',
  native_district: 'Optional — specify only if your native district differs from your volunteering district.',
  zone: 'Chennai volunteers are organised by Greater Chennai Corporation zone.',
  ward: 'Your ward within the zone, for neighbourhood-level activities.',
  assembly_constituency: 'Helps us organise volunteers constituency-wise for local programmes.',
  panchayat: AREA_LOCALITY_HELPER,
  pincode: 'Your PIN or postal code, used to place you in the right local area.',
  wing_to_join: 'Management works behind the scenes (planning, finance, tech, media). Operations works on the ground (camps, drives, relief).',
  department: 'The team you will work with inside your wing. Read the description below the list to choose.',
  mode_of_work: 'Whether you can volunteer in person, online, or both.',
  availability_hours: 'Active members give at least 36 hours every 3 months (about 3 hours a week).',
  willing_to_lead: 'Volunteers willing to lead may be considered for coordinator roles in their area.',
  past_field_work: 'Any volunteering you have done before. Choose Fresher if this is your first time.',
  previous_works: 'Optional. Tell us more about past volunteering, in your own words.',
  aadhaarNumber: 'Used only to verify your identity. It is stored encrypted and never shown in full to anyone.',
  passport_number: 'Used only to verify your identity. It is stored encrypted and only the last 4 characters are shown to admins.',
  password: 'You will sign in with your User ID (your email) and this password. Use at least 6 characters.',
  confirm_password: 'Type the same password again to make sure there is no typo.'
};

// 1 — 2 — 3 — 4 — 5 progress bar. Finished steps can be clicked to go back.
function StepProgress({ current, steps, onSelect }) {
  return (
    <nav aria-label="Registration progress">
      <ol className="flex items-start">
        {steps.map((s, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li key={s.title} className={`flex items-start ${i < LAST_STEP ? 'flex-1' : ''}`}>
              <div className="flex w-9 flex-col items-center sm:w-20">
                <button
                  type="button"
                  onClick={() => done && onSelect(i)}
                  disabled={!done}
                  aria-current={active ? 'step' : undefined}
                  aria-label={`Step ${i + 1}: ${s.title}${done ? ' (completed)' : active ? ' (current)' : ''}`}
                  className={`grid h-9 w-9 place-items-center rounded-full border-2 text-sm font-extrabold transition-colors sm:h-10 sm:w-10 ${
                    done
                      ? 'cursor-pointer border-brand-green bg-brand-green text-white hover:bg-brand-green-dark'
                      : active
                        ? 'border-brand-yellow bg-brand-yellow text-neutral-ink shadow-sm'
                        : 'cursor-default border-neutral-300 bg-white text-neutral-400'
                  }`}
                >
                  {done ? (
                    <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                      <path fillRule="evenodd" d="M16.7 5.3a1 1 0 010 1.4l-8 8a1 1 0 01-1.4 0l-4-4a1 1 0 111.4-1.4L8 12.6l7.3-7.3a1 1 0 011.4 0z" clipRule="evenodd" />
                    </svg>
                  ) : (
                    i + 1
                  )}
                </button>
                <span
                  className={`mt-1.5 hidden text-center text-[11px] font-semibold leading-tight sm:block ${
                    active ? 'text-brand-green-dark' : done ? 'text-brand-green' : 'text-neutral-400'
                  }`}
                >
                  {s.title}
                </span>
              </div>
              {i < LAST_STEP && (
                <span
                  aria-hidden="true"
                  className={`mt-[17px] h-1 flex-1 rounded-full sm:mt-[19px] ${done ? 'bg-brand-green' : 'bg-neutral-200'}`}
                />
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-center text-sm font-semibold text-brand-green-dark sm:hidden">
        Step {current + 1} of {steps.length}: {steps[current].title}
      </p>
    </nav>
  );
}

const AVAILABILITY_DAYS = ['Weekdays', 'Weekends', 'Weekdays and weekends', 'Evenings only', 'Flexible / when called'];
const VOLUNTEER_AVAILABILITY_DAYS = ['Weekdays', 'Weekends', 'Daily', 'Monthly activities only', 'Evenings only', 'Flexible / when called'];
const AVAILABILITY_HOURS = ['Less than 3 hours', '3 to 6 hours', '6 to 10 hours', 'More than 10 hours'];
const SCHOOL_STANDARDS = [
  '1st Standard', '2nd Standard', '3rd Standard', '4th Standard', '5th Standard', '6th Standard',
  '7th Standard', '8th Standard', '9th Standard', '10th Standard', '11th Standard', '12th Standard'
];
const DEGREE_OPTIONS = [
  'B.E. / B.Tech', 'B.Sc.', 'B.Com.', 'B.A.', 'BBA', 'BCA', 'B.Arch', 'B.Pharm', 'B.Ed.',
  'LL.B.', 'MBBS', 'BDS', 'BPT', 'B.Des', 'M.E. / M.Tech', 'M.Sc.', 'M.Com.', 'M.A.',
  'MBA', 'MCA', 'M.Ed.', 'LL.M.', 'Ph.D.', 'Diploma', 'ITI', 'Other'
];
const YEAR_OF_STUDY_OPTIONS = ['1st Year', '2nd Year', '3rd Year', '4th Year', '5th Year'];

const AVAILABILITY = {
  email: {
    valid: v => EMAIL_RE.test(v),
    url: v => `/api/email-available?e=${encodeURIComponent(v)}`,
    taken: 'An account already uses this email. Log in instead, or use another email.',
    free: null
  }
};
// 2.8 Wing and Department Descriptions
const WING_DESCRIPTIONS = {
  'Management': 'The Management Wing focuses on Governance, Systems, and Organizational Support. Volunteers in this wing build the backbone of TNV by handling administration, finance, technology, partnerships, and media. It is ideal for those who want to contribute through planning, coordination, and professional skills rather than direct field work.',
  'Operations': 'The Operations Wing drives Programs, Public Service, and Social Impact. Volunteers here are the face of TNV on the ground, executing health camps, educational programs, environmental drives, and disaster relief. It is ideal for those who want to be directly involved in community service and on-ground execution.'
};

const DEPARTMENT_DESCRIPTIONS = {
  // Management Wing
  '1. Administration & Human Resources Department': 'Manages volunteer onboarding, training, and member records. Volunteers can help with HR operations, maintaining databases, and ensuring smooth internal communication.',
  '2. Finance & Compliance Department': 'Oversees budgeting, donations, CSR funds, and legal compliance. Volunteers with finance or accounting backgrounds can assist in bookkeeping, audits, and financial transparency.',
  '3. Partnerships, CSR & NGO Relations Department': 'Builds relationships with corporates, colleges, and other NGOs for collaborations. Volunteers can help draft proposals, manage partner communications, and coordinate joint initiatives.',
  '4. Technology & Digital Systems Department': 'Maintains the TNV website, app, and IT infrastructure. Volunteers with coding, design, or data skills can build tools that power the organization.',
  '5. Communication & Media Department': 'Handles social media, press releases, and public campaigns. Volunteers can create content, manage social channels, design posters, and amplify TNV\'s voice.',
  '6. Field Operations Department': 'Coordinates logistics and resources for on-ground activities. Volunteers can help with event planning, supply chain management, and ground-level coordination.',
  '7. Online Volunteer Operations Department': 'Manages remote volunteering and digital campaigns. Volunteers can contribute by coordinating virtual events, managing online communities, and supporting remote tasks.',

  // Operations Wing
  '1. Social Responsibility, Awareness & Advocacy Department': 'Runs civic awareness campaigns and advocacy programs. Volunteers can organize rallies, create awareness content, and engage with local communities on social issues.',
  '2. Health & Wellness Department': 'Organizes medical camps, blood donation drives, and mental health awareness. Volunteers can assist in camp management, donor coordination, and health education.',
  '3. Education & Skill Development Department': 'Runs tuition centers, mentoring programs, and skill workshops. Volunteers can teach, mentor students, and help develop educational resources.',
  '4. Community Development Department': 'Focuses on local community upliftment and rural development. Volunteers can engage in village outreach, infrastructure support, and community building activities.',
  '5. Emergency Crisis & Disaster Management Department': 'Responds to natural disasters and emergencies. Volunteers can assist in relief distribution, rescue coordination, and disaster preparedness training.',
  '6. Environment, Sustainability & Ecological Restoration Department': 'Leads tree plantation drives, clean-ups, and eco-restoration. Volunteers can participate in green initiatives, waste management, and environmental advocacy.'
};

function Section({ title, subtitle, children, active = true }) {
  return (
    // min-w-0 on the fieldset and its children: browsers size a fieldset to its widest
    // content by default, so a long <option> (wing names) pushed the page past phone width.
    // Inactive steps stay mounted (hidden) so their answers are kept.
    <fieldset className={`${active ? 'grid' : 'hidden'} min-w-0 gap-5 border-t border-brand-green-tint pt-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 [&>*]:min-w-0 [&>.sm\:col-span-2]:lg:col-span-3 [&>.sm\:col-span-2]:xl:col-span-4`}>
      <legend className="float-left mb-1 w-full sm:col-span-full">
        <span className="block text-lg font-bold text-brand-green-dark">{title}</span>
        {subtitle && <span className="block text-sm font-medium text-neutral-700 mt-0.5">{subtitle}</span>}
      </legend>
      {children}
    </fieldset>
  );
}

// Institution / NGO / Organisation registration. Saves the application with the
// organisation's details, logo and point of contact, creates its sign-in (email and
// password), and opens the organisation portal. Server: POST /api/collab/register
const COLLAB_INTERESTS = [
  'Campus Volunteer Chapter & Youth Leadership',
  'CSR Sponsorship & Social Development Projects',
  'Mega Tree Plantation (1 Crore Palm Mission)',
  'Disaster Relief Emergency Logistics Network',
  'Free Tuition Centres & Student Mentoring',
  'Anti-Drug & Civic Awareness Campaigns',
  'Medical Camps & Emergency Blood Donation',
  'Women Empowerment, Safety & Self-Help Groups',
  'Rural Development, Lake Restoration & Clean Village Drives',
  'Skill Development, Career Guidance & Youth Employment',
  'Farmers Welfare & Sustainable Agriculture Support',
  'Waste Management, Plastic-Free Drives & Climate Action',
  'Differently Abled Support, Senior Citizen & Orphan Care',
  'Digital Literacy, Tech Support & Research Partnerships',
  'Animal Welfare & Ecological Conservation',
  'Organ Donation & Mental Health Awareness'
];

const EMPTY_CONTACT_ENTRY = () => ({ name: '', designation: '', phone: EMPTY_PHONE(), email: '' });

const COLLAB_BLANK = {
  organisation_name: '',
  category: '',
  is_registered: '',
  reg_number: '',
  starting_year: '',
  website: '',
  org_email: '',
  org_phone: EMPTY_PHONE(),
  country: 'India',
  custom_country: '',
  nationality: '',
  state: 'Tamil Nadu',
  home_district: '',
  district_id: '',
  district_name: '',
  zone: '',
  ward: '',
  assembly_constituency: '',
  panchayat: '',
  city: '',
  pincode: '',
  address: '',
  volunteer_strength: '',
  participation_type: '',
  interests: [],
  proposal: '',
  password: '',
  confirm_password: ''
};

function InstitutionForm({ districts }) {
  const navigate = useNavigate();
  const [form, setForm] = useState(COLLAB_BLANK);
  const [authorityPersons, setAuthorityPersons] = useState([EMPTY_CONTACT_ENTRY()]);
  const [pocs, setPocs] = useState([EMPTY_CONTACT_ENTRY()]);
  const [sameAsAuthority, setSameAsAuthority] = useState(false);
  const [logo, setLogo] = useState('');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);
  const logoInputRef = useRef(null);

  const currentYear = new Date().getFullYear();
  const startingYears = useMemo(() => {
    const arr = [];
    for (let y = currentYear; y >= 1800; y--) arr.push(String(y));
    return arr;
  }, [currentYear]);

  const yearsRunning = useMemo(() => {
    if (!form.starting_year) return null;
    const yr = Number(form.starting_year);
    if (!Number.isFinite(yr) || yr > currentYear || yr < 1800) return null;
    return Math.max(0, currentYear - yr);
  }, [form.starting_year, currentYear]);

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

  // Keep POC #1 synced with Authority Person #1 when "Same as Authority Person" is checked
  useEffect(() => {
    if (!sameAsAuthority) return;
    const primary = authorityPersons[0] || EMPTY_CONTACT_ENTRY();
    setPocs(prev => [{
      name: primary.name,
      designation: primary.designation,
      phone: { ...(primary.phone || EMPTY_PHONE()) },
      email: primary.email
    }, ...prev.slice(1)]);
    setErrors(prev => {
      const next = { ...prev };
      ['poc_0_name', 'poc_0_designation', 'poc_0_phone', 'poc_0_email'].forEach(k => { delete next[k]; });
      return next;
    });
  }, [sameAsAuthority, authorityPersons]);

  const validationCtx = (overrides = {}) => ({
    form: overrides.form || form,
    logo: overrides.logo !== undefined ? overrides.logo : logo,
    authorityPersons: overrides.authorityPersons || authorityPersons,
    pocs: overrides.pocs || pocs,
    inTN,
    abroad,
    inChennai,
    residency,
    currentYear
  });

  const validateSingle = (name, overrides) => {
    const msg = validateCollabField(name, validationCtx(overrides));
    setErrors(prev => {
      if (!msg && !prev[name]) return prev;
      const next = { ...prev };
      if (msg) next[name] = msg;
      else delete next[name];
      return next;
    });
    return msg;
  };

  const set = (field, value) => {
    const clearFields = [field];
    setForm(prev => {
      const next = { ...prev, [field]: value };
      if (field === 'is_registered' && value !== 'yes') {
        next.reg_number = '';
        clearFields.push('reg_number');
      }
      if (field === 'country') {
        next.custom_country = '';
        next.nationality = '';
        next.state = value === 'India' ? 'Tamil Nadu' : '';
        next.home_district = '';
        next.district_id = '';
        next.district_name = '';
        next.zone = '';
        next.ward = '';
        next.assembly_constituency = '';
        next.panchayat = '';
        clearFields.push('custom_country', 'nationality', 'state', 'home_district', 'district_id', 'zone', 'ward', 'assembly_constituency', 'panchayat');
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
        const matched = (districts || []).find(d => String(d.id) === String(value));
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

  const updateAuthority = (idx, key, val) => {
    setAuthorityPersons(prev => prev.map((item, i) => (i === idx ? { ...item, [key]: val } : item)));
    const errKey = `authority_${idx}_${key}`;
    if (errors[errKey]) setErrors(prev => ({ ...prev, [errKey]: undefined }));
  };

  const removeAuthority = idx => {
    setAuthorityPersons(prev => prev.filter((_, i) => i !== idx));
    setErrors(prev => {
      const next = { ...prev };
      Object.keys(next).forEach(k => {
        if (k.startsWith('authority_')) delete next[k];
      });
      return next;
    });
  };

  const updatePoc = (idx, key, val) => {
    setPocs(prev => prev.map((item, i) => (i === idx ? { ...item, [key]: val } : item)));
    const errKey = `poc_${idx}_${key}`;
    if (errors[errKey]) setErrors(prev => ({ ...prev, [errKey]: undefined }));
  };

  const removePoc = idx => {
    setPocs(prev => prev.filter((_, i) => i !== idx));
    setErrors(prev => {
      const next = { ...prev };
      Object.keys(next).forEach(k => {
        if (k.startsWith('poc_')) delete next[k];
      });
      return next;
    });
  };

  const toggleInterest = interest => {
    const nextInterests = form.interests.includes(interest)
      ? form.interests.filter(i => i !== interest)
      : [...form.interests, interest];
    set('interests', nextInterests);
  };

  const handleLogo = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      setErrors(prev => ({ ...prev, logo: 'Upload a PNG, JPG or WEBP image.' }));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrors(prev => ({ ...prev, logo: 'The image must be under 5 MB.' }));
      return;
    }
    try {
      // PNG keeps a transparent logo background
      const type = file.type === 'image/png' ? 'image/png' : (file.type === 'image/webp' ? 'image/webp' : 'image/jpeg');
      setLogo(await compressImage(file, { maxWidth: 320, maxHeight: 320, type }));
      setErrors(prev => ({ ...prev, logo: undefined }));
    } catch (err) {
      setErrors(prev => ({ ...prev, logo: err.message }));
    }
  };

  const orderedValidationFields = () => {
    const fields = [
      'logo', 'organisation_name', 'category', 'starting_year', 'is_registered', 'reg_number',
      'org_email', 'org_phone', 'website', 'volunteer_strength'
    ];
    authorityPersons.forEach((_, i) => {
      fields.push(`authority_${i}_name`, `authority_${i}_designation`, `authority_${i}_phone`, `authority_${i}_email`);
    });
    pocs.forEach((_, i) => {
      fields.push(`poc_${i}_name`, `poc_${i}_designation`, `poc_${i}_phone`, `poc_${i}_email`);
    });
    fields.push(
      'country', 'custom_country', 'nationality', 'state', 'home_district',
      'district_id', 'zone', 'ward', 'panchayat', 'city', 'pincode', 'address',
      'interests', 'proposal', 'participation_type', 'password', 'confirm_password'
    );
    return fields;
  };

  const validateAll = () => {
    const e = {};
    const ctx = validationCtx();
    orderedValidationFields().forEach(name => {
      const msg = validateCollabField(name, ctx);
      if (msg) e[name] = msg;
    });
    return e;
  };

  const focusField = name => {
    const el = document.getElementById(name === 'logo' ? 'collab-logo-button' : `collab-${name}`);
    el?.focus();
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const pincodeWarning = useMemo(
    () => getPincodeMismatchWarning({
      country: form.country,
      state: form.state,
      districtName: form.district_name,
      pincode: form.pincode
    }),
    [form.country, form.state, form.district_name, form.pincode]
  );

  const duplicateWarnings = useMemo(
    () => findDuplicateContactWarnings(authorityPersons, pocs, sameAsAuthority),
    [authorityPersons, pocs, sameAsAuthority]
  );

  const handleSubmit = async e => {
    e.preventDefault();
    setFormError('');
    const found = validateAll();
    setErrors(found);
    const first = orderedValidationFields().find(f => found[f]);
    if (first) {
      focusField(first);
      return;
    }

    setLoading(true);
    const serializeContact = c => ({
      name: sanitizeSingleLine(c.name),
      designation: sanitizeSingleLine(c.designation),
      phone: c.phone?.e164 || '',
      country_code: c.phone?.countryCode || '+91',
      national_number: c.phone?.nationalNumber || '',
      email: sanitizeSingleLine(c.email).toLowerCase()
    });

    const cleanAuthorities = authorityPersons.map(serializeContact);
    const cleanPocs = pocs.map(serializeContact);
    const primaryAuthority = cleanAuthorities[0];
    const primaryPoc = cleanPocs[0];
    const secondaryPoc = cleanPocs[1] || null;

    const { confirm_password: _, custom_country: __, org_phone: ___, ...body } = form;
    const resolvedCountry = form.country === 'Other' ? sanitizeSingleLine(form.custom_country) : form.country;
    const cleanWebsite = normalizeWebsite(form.website).value;
    const cleanCount = String(form.volunteer_strength || '').replace(/,/g, '').trim();

    const res = await api('/api/collab/register', {
      method: 'POST',
      timeoutMs: 30000,
      body: {
        ...body,
        organisation_name: sanitizeSingleLine(form.organisation_name),
        reg_number: form.is_registered === 'yes' ? sanitizeSingleLine(form.reg_number) : '',
        website: cleanWebsite,
        volunteer_strength: cleanCount ? Number(cleanCount) : '',
        residency,
        country: resolvedCountry,
        nationality: abroad ? form.nationality : '',
        state: sanitizeSingleLine(form.state),
        home_district: sanitizeSingleLine(form.home_district),
        district_id: form.district_id ? Number(form.district_id) : null,
        zone: inChennai && form.zone ? Number(form.zone) : null,
        ward: inChennai && form.ward ? Number(form.ward) : null,
        assembly_constituency: inTN ? form.assembly_constituency : '',
        panchayat: inTN ? sanitizeSingleLine(form.panchayat) : '',
        city: sanitizeSingleLine(form.city),
        pincode: sanitizeSingleLine(form.pincode),
        address: sanitizeMultiLine(form.address),
        proposal: sanitizeMultiLine(form.proposal),
        years_running: yearsRunning,
        org_email: sanitizeSingleLine(form.org_email).toLowerCase(),
        email: sanitizeSingleLine(form.org_email).toLowerCase(),
        org_phone: form.org_phone?.e164 || '',
        org_phone_country_code: form.org_phone?.countryCode || '+91',
        org_phone_national: form.org_phone?.nationalNumber || '',
        authority_persons: cleanAuthorities,
        chairperson_name: primaryAuthority.name,
        chairperson_designation: primaryAuthority.designation,
        chairperson_phone: primaryAuthority.phone,
        chairperson_phone_country_code: primaryAuthority.country_code,
        chairperson_phone_national: primaryAuthority.national_number,
        chairperson_email: primaryAuthority.email,
        same_as_authority: sameAsAuthority,
        pocs: cleanPocs,
        poc_name: primaryPoc.name,
        poc_designation: primaryPoc.designation,
        poc_phone: primaryPoc.phone,
        poc_phone_country_code: primaryPoc.country_code,
        poc_phone_national: primaryPoc.national_number,
        poc_email: primaryPoc.email,
        additional_pocs: cleanPocs.slice(1),
        nodal_person: secondaryPoc,
        nodal_name: secondaryPoc ? secondaryPoc.name : '',
        nodal_designation: secondaryPoc ? secondaryPoc.designation : '',
        nodal_phone: secondaryPoc ? secondaryPoc.phone : '',
        nodal_email: secondaryPoc ? secondaryPoc.email : '',
        additional_nodal_persons: cleanPocs.slice(2),
        logo
      }
    });
    setLoading(false);

    if (res.ok && res.data?.session?.access_token) {
      saveToken(res.data.session.access_token, res.data.session.refresh_token);
      saveUser({ username: res.data.profile.email, full_name: res.data.profile.full_name, role: 'ngo', profile: res.data.profile });
      if (form.participation_type === 'volunteer') {
        navigate('/ngo', { replace: true, state: { ngoRegistered: true } });
        return;
      }
      navigate('/register/payment', { replace: true, state: { profile: res.data.profile, account: 'organisation' } });
      return;
    }
    if (res.data?.field && res.data?.error) {
      setErrors({ [res.data.field]: res.data.error });
      focusField(res.data.field);
      return;
    }
    const serverUnavailable = res.status === 0 || res.status === 404 || res.status === 405 || res.status >= 500;
    setFormError(
      serverUnavailable
        ? "We couldn't reach the TNV server, so your application wasn't saved. Your details are still here. Please try again later."
        : res.data?.error || 'Your application could not be submitted. Please check your entries and try again.'
    );
  };

  const errorText = name => errors[name] && (
    <p id={`collab-${name}-error`} role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{errors[name]}</p>
  );

  const label = (name, text, required) => (
    <label htmlFor={`collab-${name}`} className="mb-1 block text-sm font-semibold text-neutral-ink">
      {text}{required && <span className="text-status-no-answer"> *</span>}
    </label>
  );

  const field = (name, text, props = {}, required = false) => (
    <div className={props.wide ? 'sm:col-span-2 min-w-0' : 'min-w-0'}>
      {label(name, text, required)}
      <input
        id={`collab-${name}`}
        value={form[name]}
        onChange={e => {
          const val = props.transform ? props.transform(e.target.value) : e.target.value;
          set(name, val);
        }}
        onBlur={() => {
          if (name === 'website' && form.website.trim()) {
            const norm = normalizeWebsite(form.website);
            if (norm.ok && norm.value && norm.value !== form.website) {
              setForm(prev => ({ ...prev, website: norm.value }));
            }
          }
          validateSingle(name);
        }}
        aria-invalid={Boolean(errors[name])}
        aria-describedby={errors[name] ? `collab-${name}-error` : undefined}
        className={inputClass(errors[name])}
        type={props.type || 'text'}
        inputMode={props.inputMode}
        autoComplete={props.autoComplete}
        maxLength={props.phone ? undefined : props.maxLength}
        placeholder={props.placeholder}
      />
      {props.hint && !errors[name] && <p className="mt-1 text-sm font-medium text-neutral-700">{props.hint}</p>}
      {props.warning && !errors[name] && (
        <p role="status" className="mt-1 text-xs font-medium text-amber-700">{props.warning}</p>
      )}
      {errorText(name)}
    </div>
  );

  const select = (name, text, choices, required = false, props = {}) => (
    <div className={props.wide ? 'sm:col-span-2 min-w-0' : 'min-w-0'}>
      {label(name, text, required)}
      <select
        id={`collab-${name}`}
        value={form[name]}
        onChange={e => set(name, e.target.value)}
        onBlur={() => validateSingle(name)}
        aria-invalid={Boolean(errors[name])}
        aria-describedby={errors[name] ? `collab-${name}-error` : undefined}
        disabled={props.disabled}
        className={inputClass(errors[name])}
      >
        <option value="">{props.placeholder || 'Choose…'}</option>
        {choices.map(c => (typeof c === 'object'
          ? <option key={c.value} value={c.value}>{c.label}</option>
          : <option key={c} value={c}>{c}</option>))}
      </select>
      {props.hint && !errors[name] && <p className="mt-1 text-sm font-medium text-neutral-700">{props.hint}</p>}
      {errorText(name)}
    </div>
  );

  const renderPersonCard = ({
    groupPrefix,
    index,
    entry,
    onUpdate,
    onRemove,
    designationLabel = 'Designation',
    designationPlaceholder = 'e.g. President, Secretary',
    phoneLabel = 'Mobile number',
    emailLabel = 'Email',
    disabled = false,
    title
  }) => (
    <div className={`space-y-4 ${index > 0 ? 'rounded-xl border border-brand-green-tint bg-neutral-bg/50 p-4' : ''}`}>
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wider text-brand-green-dark">{title}</p>
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="text-xs font-semibold text-rose-600 hover:text-rose-800"
            >
              Remove
            </button>
          )}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
        <div>
          {label(`${groupPrefix}_${index}_name`, 'Full Name', true)}
          <input
            id={`collab-${groupPrefix}_${index}_name`}
            type="text"
            disabled={disabled}
            value={entry.name}
            onChange={e => onUpdate('name', e.target.value)}
            onBlur={() => validateSingle(`${groupPrefix}_${index}_name`)}
            aria-invalid={Boolean(errors[`${groupPrefix}_${index}_name`])}
            aria-describedby={errors[`${groupPrefix}_${index}_name`] ? `collab-${groupPrefix}_${index}_name-error` : undefined}
            className={`${inputClass(errors[`${groupPrefix}_${index}_name`])} disabled:bg-neutral-100 disabled:text-neutral-700`}
          />
          {errorText(`${groupPrefix}_${index}_name`)}
        </div>
        <div>
          {label(`${groupPrefix}_${index}_designation`, designationLabel, true)}
          <input
            id={`collab-${groupPrefix}_${index}_designation`}
            type="text"
            disabled={disabled}
            placeholder={designationPlaceholder}
            value={entry.designation}
            onChange={e => onUpdate('designation', e.target.value)}
            onBlur={() => validateSingle(`${groupPrefix}_${index}_designation`)}
            aria-invalid={Boolean(errors[`${groupPrefix}_${index}_designation`])}
            aria-describedby={errors[`${groupPrefix}_${index}_designation`] ? `collab-${groupPrefix}_${index}_designation-error` : undefined}
            className={`${inputClass(errors[`${groupPrefix}_${index}_designation`])} disabled:bg-neutral-100 disabled:text-neutral-700`}
          />
          {errorText(`${groupPrefix}_${index}_designation`)}
        </div>
        <div>
          {label(`${groupPrefix}_${index}_phone`, phoneLabel, true)}
          <PhoneInput
            id={`collab-${groupPrefix}_${index}_phone`}
            disabled={disabled}
            value={entry.phone}
            onChange={nextPhone => onUpdate('phone', nextPhone)}
            onBlur={() => validateSingle(`${groupPrefix}_${index}_phone`)}
            invalid={Boolean(errors[`${groupPrefix}_${index}_phone`])}
            describedBy={errors[`${groupPrefix}_${index}_phone`] ? `collab-${groupPrefix}_${index}_phone-error` : undefined}
          />
          {errorText(`${groupPrefix}_${index}_phone`)}
        </div>
        <div>
          {label(`${groupPrefix}_${index}_email`, emailLabel, true)}
          <input
            id={`collab-${groupPrefix}_${index}_email`}
            type="email"
            disabled={disabled}
            value={entry.email}
            onChange={e => onUpdate('email', e.target.value)}
            onBlur={() => validateSingle(`${groupPrefix}_${index}_email`)}
            aria-invalid={Boolean(errors[`${groupPrefix}_${index}_email`])}
            aria-describedby={errors[`${groupPrefix}_${index}_email`] ? `collab-${groupPrefix}_${index}_email-error` : undefined}
            className={`${inputClass(errors[`${groupPrefix}_${index}_email`])} disabled:bg-neutral-100 disabled:text-neutral-700`}
          />
          {errorText(`${groupPrefix}_${index}_email`)}
        </div>
      </div>
    </div>
  );

  const section = 'rounded-2xl bg-white p-5 sm:p-6 shadow-sm ring-1 ring-brand-green-tint/80 space-y-4 min-w-0';
  const heading = 'font-display text-base font-bold text-brand-green-dark';

  return (
    <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-6">
      <section className={section}>
        <div>
          <h2 className={heading}>Organisation details</h2>
          <p className="text-sm font-medium text-neutral-700 mt-0.5">For institutions, NGOs, trusts, companies and community organisations.</p>
        </div>

        {/* Logo */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-xl border border-brand-green-tint/80 bg-neutral-bg/60 p-4">
          <div className={`relative grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-xl border-2 border-dashed bg-white ${errors.logo ? 'border-status-no-answer' : 'border-emerald-300'}`}>
            {logo ? (
              <img src={logo} alt="Organisation logo preview" className="h-full w-full object-contain p-1" />
            ) : (
              <span className="px-2 text-center text-[0.6875rem] font-medium text-neutral-500">Logo</span>
            )}
          </div>
          <div className="min-w-0 space-y-1.5">
            <p className="text-sm font-bold text-brand-green-dark">Organisation logo<span className="text-status-no-answer"> *</span></p>
            <p className="text-sm font-medium text-neutral-700">A clear square image works best. PNG, JPG or WEBP, under 5 MB.</p>
            <div className="flex items-center gap-3 pt-1">
              <input ref={logoInputRef} id="collab-logo" type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogo} className="hidden" />
              <button
                id="collab-logo-button"
                type="button"
                onClick={() => logoInputRef.current?.click()}
                aria-invalid={Boolean(errors.logo)}
                className="inline-flex min-h-tap items-center rounded-lg border border-brand-green/40 bg-white px-3 text-xs font-bold text-brand-green hover:bg-brand-green-tint"
              >
                {logo ? 'Change logo' : 'Upload logo'}
              </button>
              {logo && (
                <button
                  type="button"
                  onClick={() => {
                    setLogo('');
                    if (logoInputRef.current) logoInputRef.current.value = '';
                  }}
                  className="text-xs font-medium text-rose-600 hover:text-rose-800"
                >
                  Remove
                </button>
              )}
            </div>
            {errorText('logo')}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
          {field('organisation_name', 'Organisation name', { wide: true, maxLength: 150 }, true)}
          {select('category', 'Type of organisation', ORG_TYPES, true)}
          {select('starting_year', 'Starting year', startingYears, true, { placeholder: 'Select starting year…' })}
          {yearsRunning !== null && (
            <div className="sm:col-span-2 rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-2.5">
              <p className="text-sm font-bold text-neutral-950">
                Years Organisation Running: {yearsRunning === 0 ? 'Less than 1 year (Started this year)' : `${yearsRunning} ${yearsRunning === 1 ? 'year' : 'years'}`}
              </p>
            </div>
          )}

          <div className="sm:col-span-2">
            <span className="mb-1.5 block text-sm font-semibold text-neutral-ink">
              Is your organisation registered? <span className="text-status-no-answer">*</span>
            </span>
            <div id="collab-is_registered" className="grid gap-3 sm:grid-cols-2">
              {[['yes', 'Registered'], ['no', 'Not Registered']].map(([val, text]) => (
                <label key={val} className="flex min-h-tap cursor-pointer items-center gap-2.5 rounded-lg border border-neutral-muted/40 px-3.5 py-2 has-[:checked]:border-brand-green has-[:checked]:bg-brand-green-tint/40">
                  <input
                    type="radio"
                    name="collab-is_registered"
                    value={val}
                    checked={form.is_registered === val}
                    onChange={() => set('is_registered', val)}
                    aria-invalid={Boolean(errors.is_registered)}
                    className="h-4 w-4 accent-brand-green"
                  />
                  <span className="text-sm font-semibold text-neutral-ink">{text}</span>
                </label>
              ))}
            </div>
            {errorText('is_registered')}
          </div>

          {form.is_registered === 'yes' && field('reg_number', 'Registration number', { wide: true, maxLength: 50, placeholder: 'e.g. REG/TN/2010/4455' }, true)}

          {field('org_email', 'Organisation email', { type: 'email', autoComplete: 'off', placeholder: 'office@organisation.org', hint: 'This is also your sign-in email. It cannot be changed later.' }, true)}

          <div className="min-w-0">
            {label('org_phone', 'Organisation phone', true)}
            <PhoneInput
              id="collab-org_phone"
              value={form.org_phone}
              onChange={nextPhone => set('org_phone', nextPhone)}
              onBlur={() => validateSingle('org_phone')}
              invalid={Boolean(errors.org_phone)}
              describedBy={errors.org_phone ? 'collab-org_phone-error' : undefined}
            />
            {errorText('org_phone')}
          </div>

          {field('website', 'Website', { type: 'url', placeholder: 'https://organisation.org', wide: true })}
          {field('volunteer_strength', 'People who could take part', {
            type: 'text',
            inputMode: 'numeric',
            wide: true,
            placeholder: 'e.g. 250',
            hint: 'Enter exact headcount (whole number, digits only).',
            transform: v => v.replace(/[^\d]/g, '')
          })}
        </div>
      </section>

      <section className={section}>
        <div>
          <h2 className={heading}>Authority Person Details</h2>
          <p className="text-sm font-medium text-neutral-700 mt-0.5">
            Chairperson, Trustee, President, Secretary, Principal, CSR Head, or any authorised signatory of your organisation.
          </p>
        </div>

        <div className="space-y-4">
          {authorityPersons.map((person, idx) => (
            <div key={`authority-${idx}`}>
              {renderPersonCard({
                groupPrefix: 'authority',
                index: idx,
                entry: person,
                onUpdate: (k, v) => updateAuthority(idx, k, v),
                onRemove: idx > 0 ? () => removeAuthority(idx) : null,
                designationLabel: 'Position / Designation',
                designationPlaceholder: 'e.g. Chairperson, Trustee, Principal, CSR Head',
                phoneLabel: 'Phone Number',
                emailLabel: 'Email ID',
                title: idx > 0 ? `Additional Authority Person / Trustee #${idx + 1}` : null
              })}
            </div>
          ))}
        </div>

        {authorityPersons.length < MAX_AUTHORITY_PERSONS && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setAuthorityPersons(prev => [...prev, EMPTY_CONTACT_ENTRY()])}
              className="inline-flex min-h-tap items-center rounded-lg border border-brand-green/40 bg-white px-3.5 py-2 text-xs font-bold text-brand-green hover:bg-brand-green-tint"
            >
              + Add another Authority Person / Trustee
            </button>
          </div>
        )}
      </section>

      <section className={section}>
        <div>
          <h2 className={heading}>Point of Contact</h2>
          <p className="text-sm font-medium text-neutral-700 mt-0.5">
            Day-to-day coordinator or nodal person for TNV events and verification calls. Can be the same person as the Authority Person if they handle coordination too.
          </p>
        </div>

        <label className="flex min-h-tap cursor-pointer items-center gap-2.5 rounded-xl border border-brand-green/25 bg-brand-green-tint/20 px-3.5 py-2 text-sm font-semibold text-brand-green-dark">
          <input
            type="checkbox"
            checked={sameAsAuthority}
            onChange={e => setSameAsAuthority(e.target.checked)}
            className="h-4 w-4 accent-brand-green"
          />
          <span>Same as Authority Person</span>
        </label>

        <div className="space-y-4">
          {pocs.map((poc, idx) => (
            <div key={`poc-${idx}`}>
              {renderPersonCard({
                groupPrefix: 'poc',
                index: idx,
                entry: poc,
                onUpdate: (k, v) => updatePoc(idx, k, v),
                onRemove: idx > 0 ? () => removePoc(idx) : null,
                designationLabel: 'Designation',
                designationPlaceholder: idx === 0 ? 'e.g. Coordinator, Secretary' : 'e.g. Nodal Officer, Faculty Advisor',
                phoneLabel: 'Mobile Number',
                emailLabel: 'Email',
                disabled: idx === 0 && sameAsAuthority,
                title: idx > 0 ? `Nodal Person / Secondary Contact #${idx + 1}` : null
              })}
            </div>
          ))}
        </div>

        {pocs.length < MAX_POC_CONTACTS && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setPocs(prev => [...prev, EMPTY_CONTACT_ENTRY()])}
              className="inline-flex min-h-tap items-center rounded-lg border border-brand-green/40 bg-white px-3.5 py-2 text-xs font-bold text-brand-green hover:bg-brand-green-tint"
            >
              + Add Nodal Person / Secondary Contact
            </button>
          </div>
        )}

        {duplicateWarnings.length > 0 && (
          <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-medium text-amber-900 space-y-1">
            <p className="font-bold">Duplicate contact details detected:</p>
            {duplicateWarnings.map(w => <p key={w}>{w}</p>)}
          </div>
        )}
      </section>

      <section className={section}>
        <div>
          <h2 className={heading}>Location</h2>
          <p className="text-sm font-medium text-neutral-700 mt-0.5">
            {inTN ? 'Location mapping for taluk and district coordination' : 'Your address, and the Tamil Nadu district you would like to collaborate with'}
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
          {select('country', 'Country', COUNTRIES, true, { placeholder: 'Select country' })}
          {form.country === 'Other' && field('custom_country', 'Specify Country', { placeholder: 'Type your country' }, true)}

          {form.country === 'India' ? (
            <>
              {select('state', 'State / Union Territory', INDIAN_STATES, true, { placeholder: 'Select your state' })}
              {!inTN && field('home_district', 'District', { autoComplete: 'address-level2' }, true)}
            </>
          ) : (
            <>
              {select('nationality', 'Nationality', NATIONALITIES, true, { placeholder: 'Select nationality' })}
              {field('state', 'State / Province / Region', { placeholder: 'Type your state or province' })}
              {field('home_district', 'District / County', { placeholder: 'Type your district or county' })}
            </>
          )}

          <div className="min-w-0">
            {label('district_id', inTN ? 'Volunteering District' : 'Tamil Nadu volunteering district', true)}
            <DistrictSelect
              id="collab-district_id"
              invalid={Boolean(errors.district_id)}
              value={form.district_id}
              onChange={e => set('district_id', e.target.value)}
              onBlur={() => validateSingle('district_id')}
            />
            <p className="mt-1 text-xs text-neutral-500">Where your organisation plans to volunteer or collaborate — determines primary TNV district coordination.</p>
            {errorText('district_id')}
          </div>

          {inChennai && select('zone', 'Chennai Corporation zone', CHENNAI_ZONES.map(z => ({ value: String(z.no), label: zoneLabel(z) })), true)}
          {inChennai && select('ward', 'Ward', wards.map(w => ({ value: String(w), label: `Ward ${w}` })), true, { disabled: !form.zone, placeholder: form.zone ? 'Choose a ward…' : 'Choose a zone first' })}

          {inTN && (
            <>
              {select('assembly_constituency', 'Assembly Constituency', availableConstituencies, false, {
                disabled: !form.district_id || availableConstituencies.length === 0,
                placeholder: form.district_id ? 'Select Constituency' : 'Select a district first'
              })}
              {field('panchayat', 'Area / Village / Locality', { hint: AREA_LOCALITY_HELPER, maxLength: 120 })}
            </>
          )}

          {field('city', 'Town / City', { placeholder: 'Enter your town or city', autoComplete: 'address-level2', maxLength: 80 }, true)}
          {field('pincode', abroad ? 'Postal Code' : 'PIN Code', {
            inputMode: abroad ? 'text' : 'numeric',
            maxLength: abroad ? 10 : 6,
            autoComplete: 'postal-code',
            hint: abroad ? 'As used in your country.' : 'Exactly 6 digits (numbers only).',
            warning: pincodeWarning,
            transform: abroad ? undefined : (v => v.replace(/\D/g, '').slice(0, 6))
          }, true)}
          <div className="sm:col-span-2 min-w-0">
            {label('address', 'Street Address', true)}
            <textarea
              id="collab-address"
              rows={2}
              maxLength={300}
              value={form.address}
              onChange={e => set('address', e.target.value)}
              onBlur={() => validateSingle('address')}
              aria-invalid={Boolean(errors.address)}
              aria-describedby={errors.address ? 'collab-address-error' : undefined}
              autoComplete="street-address"
              placeholder="Door No., Street Name, Landmark"
              className={inputClass(errors.address)}
            />
            {errorText('address')}
          </div>
        </div>
      </section>

      <section className={section}>
        <h2 className={heading}>Collaboration interests<span className="text-status-no-answer"> *</span></h2>
        <div id="collab-interests" tabIndex={-1} className="grid gap-2 sm:grid-cols-2">
          {COLLAB_INTERESTS.map(interest => (
            <label key={interest} className="flex min-h-tap cursor-pointer items-start gap-2.5 rounded-xl border border-neutral-200 p-3 text-sm hover:border-brand-green">
              <input
                type="checkbox"
                checked={form.interests.includes(interest)}
                onChange={() => toggleInterest(interest)}
                className="mt-0.5 h-4 w-4 accent-brand-green"
              />
              <span>{interest}</span>
            </label>
          ))}
        </div>
        {errorText('interests')}

        <div>
          {label('proposal', 'Proposed initiative', true)}
          <textarea
            id="collab-proposal"
            rows={5}
            maxLength={2000}
            value={form.proposal}
            onChange={e => set('proposal', e.target.value)}
            onBlur={() => validateSingle('proposal')}
            aria-invalid={Boolean(errors.proposal)}
            aria-describedby={errors.proposal ? 'collab-proposal-error' : undefined}
            placeholder="What would you like to do with Tamil Nadu Volunteers, where, and with how many people?"
            className={inputClass(errors.proposal)}
          />
          {errorText('proposal')}
        </div>

        {/* Volunteer vs Membership Choice for NGO / Organisation */}
        <div className="space-y-4 pt-2">
          <fieldset className="min-w-0" aria-describedby={errors.participation_type ? 'collab-participation_type-error' : undefined}>
            <legend className="mb-2 block text-sm font-semibold text-neutral-ink">
              Choose How You Want to Join <span className="text-status-no-answer">*</span>
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex min-h-tap cursor-pointer items-center gap-3 rounded-xl border-2 border-neutral-200 bg-white p-4 transition-all hover:border-brand-green/60 has-[:checked]:border-brand-green has-[:checked]:bg-brand-green-tint/40">
                <input
                  type="radio"
                  id="collab-participation_type"
                  name="collab-participation_type"
                  value="volunteer"
                  checked={form.participation_type === 'volunteer'}
                  onChange={() => set('participation_type', 'volunteer')}
                  aria-invalid={Boolean(errors.participation_type)}
                  className="h-4 w-4 shrink-0 accent-brand-green"
                />
                <span className="block text-base font-bold text-brand-green-dark">Volunteer (Free)</span>
              </label>

              <label className="flex min-h-tap cursor-pointer items-center gap-3 rounded-xl border-2 border-neutral-200 bg-white p-4 transition-all hover:border-brand-green/60 has-[:checked]:border-brand-green has-[:checked]:bg-brand-green-tint/40">
                <input
                  type="radio"
                  name="collab-participation_type"
                  value="membership"
                  checked={form.participation_type === 'membership'}
                  onChange={() => set('participation_type', 'membership')}
                  aria-invalid={Boolean(errors.participation_type)}
                  className="h-4 w-4 shrink-0 accent-brand-green"
                />
                <span className="block text-base font-bold text-brand-green-dark">Membership (₹365 / year)</span>
              </label>
            </div>
            {errorText('participation_type')}
          </fieldset>

          <div className="bg-brand-yellow-tint/40 border border-brand-yellow rounded-xl p-4 text-sm text-neutral-800 shadow-sm">
            <h4 className="font-bold mb-3 flex items-center gap-2 text-brand-green-dark font-display text-base">
              <svg className="w-5 h-5 text-brand-green" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              About your selection
            </h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className={`bg-white/75 p-3.5 rounded-lg border transition-all ${form.participation_type === 'volunteer' ? 'border-brand-green ring-1 ring-brand-green/30' : 'border-brand-green/10'}`}>
                <p className="font-bold text-brand-green-dark mb-1">Volunteer — Free Event Participation</p>
                <p className="text-neutral-700 leading-relaxed text-xs sm:text-sm">
                  Collaborate on local TNV events, awareness drives, medical camps, and community service initiatives at no registration cost. You go straight to your organisation portal after registering.
                </p>
              </div>
              <div className={`bg-white/75 p-3.5 rounded-lg border transition-all ${form.participation_type === 'membership' ? 'border-brand-green ring-1 ring-brand-green/30' : 'border-brand-green/10'}`}>
                <p className="font-bold text-brand-green-dark mb-1">Membership — Tree Plantation &amp; Official Partner Benefits</p>
                <p className="text-neutral-700 leading-relaxed text-xs sm:text-sm">
                  As an official TNV Member Organisation (₹365/year), a tree will be planted in your organisation&apos;s name (or anyone&apos;s name—for any occasion, wish, or tribute), and you receive full partner recognition, verified certificates, and priority collaborative programmes.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className={section}>
        <div>
          <h2 className={heading}>Sign-in details</h2>
          <p className="text-xs text-neutral-muted mt-0.5">You'll sign in with the organisation email to follow your application and see the volunteers who join through your organisation.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
          <div className="sm:col-span-2 min-w-0">
            <p className="mb-1.5 block font-semibold text-neutral-ink" id="collab-signin-label">Sign-in email</p>
            <div aria-labelledby="collab-signin-label" className="flex min-h-tap items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-100 px-3 py-2.5 text-neutral-700">
              <svg aria-hidden="true" className="h-4 w-4 shrink-0 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
              <span className="truncate">{sanitizeSingleLine(form.org_email).toLowerCase() || 'Same as the organisation email above'}</span>
            </div>
            <p className="mt-1 text-xs text-neutral-muted">Fixed to the organisation email and cannot be changed.</p>
          </div>
          <div className="min-w-0">
            {label('password', 'Password', true)}
            <PasswordInput id="collab-password" value={form.password} onChange={e => set('password', e.target.value)} onBlur={() => validateSingle('password')} invalid={Boolean(errors.password)} autoComplete="new-password" />
            {errorText('password')}
          </div>
          <div className="min-w-0">
            {label('confirm_password', 'Confirm password', true)}
            <PasswordInput id="collab-confirm_password" value={form.confirm_password} onChange={e => set('confirm_password', e.target.value)} onBlur={() => validateSingle('confirm_password')} invalid={Boolean(errors.confirm_password)} autoComplete="new-password" />
            {errorText('confirm_password')}
          </div>
        </div>
      </section>

      <div className="rounded-xl bg-brand-yellow-tint/60 p-4 text-sm text-neutral-ink">
        Our team reviews every application within 72 hours and will call your point of contact.
      </div>

      {formError && (
        <p role="alert" className="rounded-xl border border-status-no-answer/40 bg-white p-4 text-sm font-medium text-status-no-answer">{formError}</p>
      )}

      <button type="submit" disabled={loading} className="btn-register min-h-tap w-full text-base font-semibold">
        {loading ? <Spinner className="mr-2 h-5 w-5" /> : null}
        Submit Application
      </button>
    </form>
  );
}

export default function Register({ embeddedAdmin = false, onAdminSuccess }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // Admin "Add Member" mode (/register?admin=1): an admin registers a volunteer on their
  // behalf, so the new member's session must not replace the admin's own sign-in.
  const adminMode =
    isAdminUser(getCurrentUser()) &&
    (embeddedAdmin || searchParams.get('admin') === '1');
  const TYPES = ['individual', 'club', 'institution'];
  const qTypeParam = searchParams.get('type');
  const qPlanParam = searchParams.get('plan');
  const showJoinLanding = !adminMode && !TYPES.includes(qTypeParam) && !qPlanParam;
  const initialType = !adminMode && TYPES.includes(qTypeParam) ? qTypeParam : 'individual';
  const [regType, setRegType] = useState(initialType);
  const [treeDedication, setTreeDedication] = useState(EMPTY_TREE_DEDICATION);
  const [treeErrors, setTreeErrors] = useState({});

  useEffect(() => {
    const qType = searchParams.get('type');
    if (!adminMode && TYPES.includes(qType)) {
      setRegType(qType);
    }
  }, [searchParams]);

  const handleSwitchType = type => {
    setRegType(type);
    setStep(0);
    setSearchParams({ type });
  };
  const isClub = regType === 'club';
  const isVolunteer = true;
  const activeSteps = VOLUNTEER_STEPS;
  const activeFieldOrder = VOLUNTEER_FIELD_ORDER;
  const stepOfField = field => activeSteps.findIndex(s => s.fields.includes(field));

  const [formError, setFormError] = useState('');
  const [available, setAvailable] = useState({ email: null });
  const lastChecked = useRef({ email: '' });
  const photoInputRef = useRef(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [cropSource, setCropSource] = useState(null);
  const [photoError, setPhotoError] = useState('');

  const handlePhotoChange = e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setPhotoError('Please upload an image file (JPG, PNG or WEBP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setPhotoError('Image must be under 5MB.');
      return;
    }
    setPhotoError('');
    const reader = new FileReader();
    reader.onload = event => {
      setCropSource(event.target.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handlePhotoRemove = () => {
    setValue('photo_path', '', { shouldValidate: true, shouldDirty: true });
    setPhotoPreview(null);
    setCropSource(null);
    if (photoInputRef.current) photoInputRef.current.value = '';
  };

  // Dropdown options are bundled from server data (scripts/sync-registration-options.js)
  // so every list is ready immediately, including when the API is unreachable.
  const options = REGISTRATION.options;

  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    setFocus,
    getValues,
    setValue,
    watch,
    trigger,
    formState: { errors, isSubmitting }
  } = useForm({
    resolver: zodResolver(registerSchema),
    mode: 'onTouched',
    defaultValues: {
      photo_path: '',
      residency: 'tamil_nadu', registration_type: 'volunteer', country: 'India', custom_country: '', nationality: '', state: 'Tamil Nadu', home_district: '', city: '', passport_number: '', willing_to_lead: '',
      full_name: '', phone: '', email: '', dob: '', gender: '', marital_status: '',
      blood_group: '', affiliation: '', organization_name: '',
      work_study_status: '', employer_name: '', company_area: '', occupation: '',
      study_standard: '', degree: '', year_of_study: '', subject: '', qualification: '',
      address: '', district_id: '', native_same_as_volunteering: true, native_state: '', native_district: '', zone: '', ward: '', assembly_constituency: '', panchayat: '', pincode: '',
      wing_to_join: '', department: '', mode_of_work: '', mode_of_work_list: [], availability_days: '', availability_hours: '', preferred_designation: '',
      leadership_experience: '', leadership_areas: [], leadership_team_size: '', leadership_initiative: '',
      participation_type: qPlanParam === 'free' ? 'volunteer' : (qPlanParam === 'membership' ? 'membership' : ''),
      past_field_work: [], skills: [], skill_levels: {}, previous_works: '', motivation: '', aadhaarNumber: '', aadhaar: '', id_consent: false, ngo_id: '', password: '', confirm_password: ''
    }
  });

  // Pre-fill linked partner organisation when arriving via /register?type=individual&org=TNV-ORG-...
  useEffect(() => {
    const orgRef = (searchParams.get('org') || searchParams.get('ref') || '').trim();
    if (!orgRef || adminMode) return;
    let active = true;
    api(`/api/collab/search?q=${encodeURIComponent(orgRef)}`).then(res => {
      if (!active || !res.ok || !Array.isArray(res.data?.results)) return;
      const match = res.data.results.find(
        x => (x.org_code && x.org_code.toUpperCase() === orgRef.toUpperCase()) || x.id === orgRef
      ) || res.data.results[0];
      if (!match) return;
      const aff = ['College', 'University', 'School'].includes(match.category)
        ? 'Institution / College'
        : ['NGO / Trust', 'Association / Club', 'Community group'].includes(match.category)
        ? 'NGO / Trust'
        : 'Organisation';
      setValue('affiliation', aff);
      setValue('organization_name', match.organisation_name || '');
      setValue('ngo_id', match.id || '');
    });
    return () => { active = false; };
  }, [searchParams, adminMode, setValue]);

  // Watch form fields for dynamic dependencies
  const watchedDistrictId = watch('district_id');
  const watchedNativeSame = watch('native_same_as_volunteering');
  const watchedNativeState = watch('native_state') || '';
  const watchedPincode = watch('pincode') || '';
  const watchedCountry = watch('country') || 'India';
  const watchedState = watch('state') || '';
  const residency = watch('residency') || 'tamil_nadu';
  const inTN = residency === 'tamil_nadu';
  const abroad = residency === 'abroad';
  const watchedWing = watch('wing_to_join');
  const watchedDepartment = watch('department');
  const watchedAffiliation = watch('affiliation');
  const watchedWorkStatus = watch('work_study_status');
  const watchedOccupation = watch('occupation') || '';
  const watchedParticipationType = watch('participation_type') || '';
  const watchedDob = watch('dob');
  const watchedPassword = watch('password');
  const watchedConfirmPassword = watch('confirm_password');
  const watchedEmail = (watch('email') || '').trim().toLowerCase();

  // Step-by-step form
  const [step, setStep] = useState(0);
  const formTopRef = useRef(null);
  const scrollToForm = () => formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const goToStep = i => {
    setStep(i);
    scrollToForm();
  };

  // Open the step that holds a field, then focus it once it is visible
  const showField = field => {
    const i = stepOfField(field);
    if (i >= 0 && i !== step) setStep(i);
    requestAnimationFrame(() => setFocus(field));
  };

  const goNext = async () => {
    const ok = await trigger(activeSteps[step].fields, { shouldFocus: true });
    if (!ok) return;
    if (activeSteps[step].fields.includes('email') && available.email === 'taken') {
      setFocus('email');
      return;
    }
    goToStep(Math.min(step + 1, LAST_STEP));
  };
  const watchedPastFieldWork = watch('past_field_work') || [];
  const isFresherSelected = watchedPastFieldWork.includes('Fresher');
  const watchedSkills = watch('skills') || [];
  const watchedSkillLevels = watch('skill_levels') || {};
  const watchedPrevWorks = watch('previous_works') || '';
  const watchedMotivation = watch('motivation') || '';
  const watchedWillingToLead = watch('willing_to_lead') || '';
  const watchedLeadershipAreas = watch('leadership_areas') || [];
  const watchedLeadershipInitiative = watch('leadership_initiative') || '';
  const watchedZone = watch('zone');
  const watchedOrgName = watch('organization_name') || '';
  const watchedNgoId = watch('ngo_id') || '';
  const inChennai = inTN && isChennai(watchedDistrictId);
  const chennaiWards = useMemo(() => wardsForZone(watchedZone), [watchedZone]);
  const [skillInput, setSkillInput] = useState('');
  const [skillError, setSkillError] = useState('');
  const [showSkillDropdown, setShowSkillDropdown] = useState(false);
  const skillsBoxRef = useRef(null);

  // Prevent Fresher badge + multi-year Previous Experience contradiction
  useEffect(() => {
    if (isFresherSelected) {
      setValue('previous_works', '');
      clearErrors('previous_works');
    }
  }, [isFresherSelected, setValue, clearErrors]);

  // Hide and clear Leadership Readiness fields whenever Willing to lead is not Yes
  useEffect(() => {
    if (watchedWillingToLead !== 'yes') {
      setValue('leadership_experience', '');
      setValue('leadership_areas', []);
      setValue('leadership_team_size', '');
      setValue('leadership_initiative', '');
      clearErrors(['leadership_experience', 'leadership_areas', 'leadership_team_size', 'leadership_initiative']);
    }
  }, [watchedWillingToLead, setValue, clearErrors]);

  useEffect(() => {
    if (!showSkillDropdown) return;
    const handleOutside = e => {
      if (skillsBoxRef.current && !skillsBoxRef.current.contains(e.target)) {
        setShowSkillDropdown(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [showSkillDropdown]);

  // Derive residency progressively from Country -> State
  useEffect(() => {
    const nextResidency = watchedCountry !== 'India'
      ? 'abroad'
      : (watchedState === 'Tamil Nadu' || !watchedState ? 'tamil_nadu' : 'india');
    if (residency !== nextResidency) {
      setValue('residency', nextResidency);
    }
  }, [watchedCountry, watchedState, residency, setValue]);

  // Clear state/home_district/nationality when switching between India and abroad
  const prevCountryRef = useRef(watchedCountry);
  useEffect(() => {
    if (prevCountryRef.current !== watchedCountry) {
      if (watchedCountry === 'India') {
        setValue('state', 'Tamil Nadu');
        setValue('custom_country', '');
        setValue('nationality', '');
      } else {
        setValue('state', '');
        setValue('home_district', '');
      }
      prevCountryRef.current = watchedCountry;
    }
  }, [watchedCountry, setValue]);

  // Sync registration_type when switching between Volunteer and TNV Club
  useEffect(() => {
    setValue('registration_type', isClub ? 'club' : 'volunteer');
  }, [isClub, setValue]);

  // Clear department when wing changes so stale choices are not retained
  const prevWingRef = useRef(watchedWing);
  useEffect(() => {
    if (prevWingRef.current !== watchedWing) {
      setValue('department', '');
      prevWingRef.current = watchedWing;
    }
  }, [watchedWing, setValue]);

  // Occupation categories for Volunteer registration
  const occupationLower = watchedOccupation.trim().toLowerCase();
  const isSchoolStudent = isVolunteer && occupationLower === 'school student';
  const isCollegeStudent = isVolunteer && occupationLower === 'college student';
  const isWorkingOrOther = isVolunteer && Boolean(occupationLower) && !isSchoolStudent && !isCollegeStudent;

  // Clear unrelated sub-fields when switching occupation category
  useEffect(() => {
    if (!isVolunteer) return;
    if (!isSchoolStudent) setValue('study_standard', '');
    if (!isCollegeStudent) {
      setValue('degree', '');
      setValue('year_of_study', '');
      setValue('subject', '');
    }
    if (!isWorkingOrOther) {
      setValue('qualification', '');
    }
  }, [isVolunteer, isSchoolStudent, isCollegeStudent, isWorkingOrOther, setValue]);

  // Hide & clear duplicate College / University Name when Student already picked a non-Individual affiliation (TNV Club)
  const hideStudentEmployerField = isClub && watchedWorkStatus === 'Student' && Boolean(watchedAffiliation) && watchedAffiliation !== 'Individual';
  useEffect(() => {
    if (hideStudentEmployerField) {
      setValue('employer_name', '');
    }
  }, [hideStudentEmployerField, setValue]);

  // Clear dependent location fields when volunteering district changes, plus zone/ward cascading
  const prevDistrictRef = useRef(watchedDistrictId);
  useEffect(() => {
    if (prevDistrictRef.current !== watchedDistrictId) {
      setValue('zone', '');
      setValue('ward', '');
      setValue('assembly_constituency', '');
      prevDistrictRef.current = watchedDistrictId;
    }
  }, [watchedDistrictId, setValue]);

  useEffect(() => {
    if (!inChennai) {
      setValue('zone', '');
      setValue('ward', '');
    }
  }, [inChennai, setValue]);

  useEffect(() => {
    setValue('ward', '');
  }, [watchedZone, setValue]);

  // Clear native district/state when "same as volunteering district" is enabled
  useEffect(() => {
    if (watchedNativeSame !== false) {
      setValue('native_state', '');
      setValue('native_district', '');
    }
  }, [watchedNativeSame, setValue]);

  const prevNativeStateRef = useRef(watchedNativeState);
  useEffect(() => {
    if (prevNativeStateRef.current !== watchedNativeState) {
      setValue('native_district', '');
      prevNativeStateRef.current = watchedNativeState;
    }
  }, [watchedNativeState, setValue]);

  const watchedDistrictName = useMemo(
    () => REGISTRATION.districts.find(d => String(d.id) === String(watchedDistrictId))?.name || '',
    [watchedDistrictId]
  );

  const volunteerPincodeWarning = useMemo(
    () => getPincodeMismatchWarning({
      country: watchedCountry,
      state: watchedState,
      districtName: watchedDistrictName,
      pincode: watchedPincode
    }),
    [watchedCountry, watchedState, watchedDistrictName, watchedPincode]
  );
  // Individuals have no organisation to link
  useEffect(() => {
    if (!watchedAffiliation || watchedAffiliation === 'Individual') {
      setValue('ngo_id', '');
      setValue('organization_name', '');
    }
  }, [watchedAffiliation]);

  // Compute available constituencies for the selected district
  const availableConstituencies = useMemo(() => {
    if (!options || !options.constituencies_by_district || !watchedDistrictId) return [];
    return options.constituencies_by_district[watchedDistrictId] || [];
  }, [options, watchedDistrictId]);

  // Compute departments for the selected wing
  const availableDepartments = useMemo(() => {
    if (!options || !options.departments_by_wing || !watchedWing) return [];
    return options.departments_by_wing[watchedWing] || [];
  }, [options, watchedWing]);

  // Live Age Calculation from DOB
  const calculatedAge = useMemo(() => {
    if (!watchedDob) return null;
    const birthDate = new Date(watchedDob);
    if (isNaN(birthDate.getTime())) return null;
    const diffMs = Date.now() - birthDate.getTime();
    const ageDate = new Date(diffMs);
    const age = Math.abs(ageDate.getUTCFullYear() - 1970);
    return isNaN(age) ? null : age;
  }, [watchedDob]);

  // Filtered service-first skill groups & instant custom option
  const filteredSkillGroups = useMemo(() => {
    const q = skillInput.trim().toLowerCase();
    return SKILL_GROUPS.map(g => ({
      category: g.category,
      items: g.items.filter(item => !q || item.toLowerCase().includes(q))
    })).filter(g => g.items.length > 0);
  }, [skillInput]);

  const typedSkillCandidate = sanitizeSkillTag(skillInput);
  const showCustomAddOption = Boolean(
    typedSkillCandidate &&
    !SKILL_GROUPS.some(g => g.items.some(s => s.toLowerCase() === typedSkillCandidate.toLowerCase())) &&
    !watchedSkills.some(s => s.toLowerCase() === typedSkillCandidate.toLowerCase())
  );

  const handleAddSkill = raw => {
    const res = addUniqueSkill(watchedSkills, raw);
    if (!res.ok) {
      if (res.error) setSkillError(res.error);
      return false;
    }
    setSkillError('');
    setValue('skills', res.skills, { shouldValidate: true, shouldDirty: true });
    setSkillInput('');
    return true;
  };

  const handleRemoveSkill = skill => {
    const nextSkills = watchedSkills.filter(s => s !== skill);
    const nextLevels = { ...watchedSkillLevels };
    delete nextLevels[skill];
    setValue('skills', nextSkills, { shouldValidate: true, shouldDirty: true });
    setValue('skill_levels', nextLevels, { shouldDirty: true });
    setSkillError('');
  };

  const handleCycleSkillLevel = (skill, nextLevel) => {
    const nextLevels = { ...watchedSkillLevels };
    if (!nextLevel || nextLevels[skill] === nextLevel) {
      delete nextLevels[skill];
    } else {
      nextLevels[skill] = nextLevel;
    }
    setValue('skill_levels', nextLevels, { shouldDirty: true });
  };

  // Availability check on blur
  async function checkAvailability(field) {
    const cfg = AVAILABILITY[field];
    const raw = (getValues(field) || '').trim();
    const value = field === 'email' ? raw.toLowerCase() : raw;
    if (!cfg.valid(value) || lastChecked.current[field] === value) return;
    lastChecked.current[field] = value;
    setAvailable(a => ({ ...a, [field]: 'checking' }));

    const res = await api(cfg.url(value), { timeoutMs: 6000 });
    if (!res.ok) {
      setAvailable(a => ({ ...a, [field]: null }));
      lastChecked.current[field] = '';
      return;
    }
    if (res.data.available) {
      setAvailable(a => ({ ...a, [field]: 'free' }));
    } else {
      setAvailable(a => ({ ...a, [field]: 'taken' }));
      setError(field, { type: 'taken', message: cfg.taken });
    }
  }

  function availabilityProps(field) {
    const reg = register(field, {
      onChange: () => {
        if (available[field]) setAvailable(a => ({ ...a, [field]: null }));
        lastChecked.current[field] = '';
      }
    });
    return {
      ...reg,
      onBlur: async e => {
        await reg.onBlur(e);
        checkAvailability(field);
      }
    };
  }

  function statusText(field) {
    if (available[field] === 'checking') return 'Checking availability…';
    if (available[field] === 'free') return AVAILABILITY[field].free;
    return null;
  }

  const onSubmit = async values => {
    setFormError('');

    // Strict Password Confirmation Check
    if (values.password !== values.confirm_password) {
      setError('confirm_password', {
        type: 'manual',
        message: 'Password and Confirm Password do not match. Please verify.'
      });
      setFocus('confirm_password');
      return;
    }

    if (available.email === 'taken') {
      showField('email');
      return;
    }

    if ((values.participation_type || 'volunteer') === 'membership') {
      const nextTreeErrors = validateTreeDedicationClient(treeDedication);
      setTreeErrors(nextTreeErrors);
      const firstTreeKey = ['honoree_name', 'custom_occasion', 'dedication_note'].find(k => nextTreeErrors[k]);
      if (firstTreeKey) {
        setStep(3);
        setTimeout(() => {
          document.getElementById(`reg-tree-${firstTreeKey}`)?.focus();
          document.getElementById(`reg-tree-${firstTreeKey}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }, 0);
        return;
      }
    }

    const { confirm_password: _, custom_country: __, ...payload } = values;

    const pastArr = Array.isArray(payload.past_field_work) ? payload.past_field_work : [];
    const isFresherSubmit = pastArr.includes('Fresher');
    const skillsArr = Array.isArray(payload.skills) ? payload.skills.map(sanitizeSkillTag).filter(Boolean).slice(0, MAX_SKILLS) : [];
    const cleanSkillLevels = {};
    skillsArr.forEach(sk => {
      if (payload.skill_levels && SKILL_LEVELS.includes(payload.skill_levels[sk])) {
        cleanSkillLevels[sk] = payload.skill_levels[sk];
      }
    });
    const derivedPrevExperience = isFresherSubmit
      ? null
      : ((payload.previous_works && payload.previous_works.trim())
          ? sanitizeMultiLine(payload.previous_works)
          : (pastArr.length ? pastArr.join(', ') : null));
    const cleanMotivation = sanitizeMultiLine(payload.motivation || '') || null;

    const resolvedCountry = payload.country === 'Other' ? (values.custom_country || '').trim() : payload.country;
    const occLower = (payload.occupation || '').trim().toLowerCase();
    const derivedWorkStatus = (occLower.includes('student') || occLower.includes('school') || occLower.includes('college'))
      ? 'Student'
      : occLower.includes('homemaker')
        ? 'Homemaker'
        : occLower.includes('retired')
          ? 'Retired'
          : occLower.includes('unemployed')
            ? 'Unemployed'
            : 'Working';

    const res = await api('/api/register', {
      method: 'POST',
      body: {
        ...payload,
        work_study_status: derivedWorkStatus,
        country: resolvedCountry,
        skills: skillsArr,
        skill_levels: Object.keys(cleanSkillLevels).length ? cleanSkillLevels : undefined,
        motivation: cleanMotivation,
        leadership_experience: payload.willing_to_lead === 'yes' ? (payload.leadership_experience || null) : undefined,
        leadership_areas: payload.willing_to_lead === 'yes' ? (payload.leadership_areas || []) : undefined,
        leadership_team_size: payload.willing_to_lead === 'yes' ? (payload.leadership_team_size || null) : undefined,
        leadership_initiative: payload.willing_to_lead === 'yes' ? (sanitizeMultiLine(payload.leadership_initiative || '') || null) : undefined,
        registration_type: isClub ? 'club' : 'volunteer',
        participation_type: payload.participation_type || 'volunteer',
        aadhaarNumber: abroad ? undefined : (payload.aadhaarNumber || payload.aadhaar),
        aadhaar: abroad ? undefined : (payload.aadhaarNumber || payload.aadhaar),
        passport_number: abroad ? (payload.passport_number || '').replace(/\s/g, '').toUpperCase() : undefined,
        assembly_constituency: inTN ? payload.assembly_constituency : null,
        panchayat: inTN ? sanitizeSingleLine(payload.panchayat || '') || null : null,
        city: sanitizeSingleLine(payload.city || ''),
        address: sanitizeMultiLine(payload.address || ''),
        pincode: sanitizeSingleLine(payload.pincode || ''),
        native_same_as_volunteering: payload.native_same_as_volunteering !== false,
        native_state: payload.native_same_as_volunteering === false ? sanitizeSingleLine(payload.native_state || '') || null : null,
        native_district: payload.native_same_as_volunteering === false ? sanitizeSingleLine(payload.native_district || '') || null : null,
        preferred_designation: payload.willing_to_lead === 'yes' ? 'Willing to lead' : null,
        district_id: Number(payload.district_id),
        zone: payload.zone ? Number(payload.zone) : null,
        ward: payload.ward ? Number(payload.ward) : null,
        ngo_id: payload.ngo_id || null,
        past_field_work: pastArr,
        previous_experience: derivedPrevExperience,
        previous_works: derivedPrevExperience,
        tree_dedication: (payload.participation_type || 'volunteer') === 'membership'
          ? {
              dedicate_for: treeDedication.dedicate_for,
              honoree_name: sanitizeSingleLine(treeDedication.honoree_name),
              occasion: treeDedication.occasion,
              custom_occasion: sanitizeSingleLine(treeDedication.custom_occasion),
              note: sanitizeMultiLine(treeDedication.note)
            }
          : undefined
      }
    });

    if (res.ok && adminMode) {
      const memberName = res.data.profile?.full_name || values.full_name;

      if (onAdminSuccess) {
        onAdminSuccess(memberName);
      } else {
        navigate('/admin', {
          replace: true,
          state: { memberAdded: memberName },
        });
      }

      return;
    }

    if (res.ok && res.data.session?.access_token) {
      saveToken(res.data.session.access_token, res.data.session.refresh_token);
      if (isVolunteer && values.participation_type === 'volunteer') {
        saveUser({
          username: res.data.profile?.email || values.email,
          full_name: res.data.profile?.full_name || values.full_name,
          role: res.data.profile?.role || 'volunteer',
          profile: res.data.profile
        });
        navigate('/dashboard', { replace: true, state: { volunteerRegistered: true } });
        return;
      }
      navigate('/register/payment', { replace: true, state: { profile: res.data.profile } });
      return;
    }

    const field = res.data?.field === 'previous_experience' ? 'previous_works' : res.data?.field;
    if (field && activeFieldOrder.includes(field) && res.data?.error) {
      setError(field, { type: 'server', message: res.data.error });
      showField(field);
      return;
    }

    // No response, no API at this address (404/405), or a server/proxy failure (5xx):
    // the entries aren't the problem, so don't tell the volunteer to check them
    const serverUnavailable = res.status === 0 || res.status === 404 || res.status === 405 || res.status >= 500;
    setFormError(
      serverUnavailable
        ? "We couldn't reach the TNV server, so your registration wasn't saved. Your details are still here. Please try again in a few minutes."
        : res.data?.error || 'Registration could not be completed. Please check your entries and try again.'
    );
  };

  const onInvalid = errs => {
    const first = activeFieldOrder.find(f => errs[f]);
    if (first) showField(first);
  };

  // Enter on an earlier step moves to the next step instead of submitting
  const handleFormSubmit = e => {
    if (step < LAST_STEP) {
      e.preventDefault();
      goNext();
      return;
    }
    handleSubmit(onSubmit, onInvalid)(e);
  };

  if (showJoinLanding) {
    return (
      <div className="bg-neutral-bg min-h-[75vh]">
        <JoinChoiceSection showSecondaryLinks />
      </div>
    );
  }

  return (
    <section className="bg-neutral-bg pt-8 pb-24 sm:pt-12 sm:pb-28 antialiased">
      <div className="container-page max-w-[1440px]">
        <div className="text-center sm:text-left mb-6">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-brand-green/10 text-brand-green-dark mb-2">
            <svg className="w-3.5 h-3.5 text-brand-green shrink-0" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
            </svg>
            <span>Official Tamil Nadu Volunteers Portal</span>
          </span>
          <h1 className="text-2xl font-extrabold text-brand-green-dark sm:text-3xl lg:text-4xl font-display">
            {adminMode ? 'Add Member' : regType === 'institution' ? 'Institution / NGO / Organization Registration' : isClub ? 'Register with a TNV Club' : 'Register as Volunteer'}
          </h1>
          <p className="mt-2 text-sm sm:text-base text-neutral-muted max-w-prose">
            {adminMode ? (
              <>
                Register a volunteer on their behalf. They will appear under Pending Approval, and you stay signed in as admin.{' '}
                <Link to="/admin" className="font-semibold text-brand-green underline">Back to admin</Link>
              </>
            ) : regType === 'institution'
              ? 'Partner with Tamil Nadu Volunteers for campus chapters, CSR initiatives, disaster response and environmental programmes across all 38 districts.'
              : isClub
                ? 'Join a TNV Club in your school, college, workplace or neighbourhood. After registering, our team will call you to verify your details.'
                : 'Join the statewide network of civic leaders across all 38 districts. After registering, our team will conduct a telephone interview to verify your details.'}
          </p>
        </div>

        {/* Pathway Switcher Tabs */}
        <div className={adminMode ? 'hidden' : undefined}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 rounded-2xl bg-neutral-200/70 p-1.5 border border-neutral-300/80 shadow-xs mb-6">
            <button
              type="button"
              onClick={() => handleSwitchType('individual')}
              className={`min-h-tap py-2.5 px-3 rounded-xl font-display text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 ${regType === 'individual'
                ? 'bg-brand-green-dark text-white shadow-sm'
                : 'text-neutral-700 hover:text-neutral-900'
                }`}
            >
              <span className="text-base">👤</span>
              <span>Volunteer</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchType('institution')}
              className={`min-h-tap py-2.5 px-3 rounded-xl font-display text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 ${regType === 'institution'
                ? 'bg-brand-green-dark text-white shadow-sm'
                : 'text-neutral-700 hover:text-neutral-900'
                }`}
            >
              <span className="text-base">🏛️</span>
              <span>Institution / NGO / Organization</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchType('club')}
              className={`min-h-tap py-2.5 px-3 rounded-xl font-display text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 ${regType === 'club'
                ? 'bg-brand-green-dark text-white shadow-sm'
                : 'text-neutral-700 hover:text-neutral-900'
                }`}
            >
              <span className="text-base">🤝</span>
              <span>TNV Clubs</span>
            </button>
          </div>
        </div>

        {regType === 'institution' ? (
          <InstitutionForm districts={REGISTRATION.districts} />
        ) : (
          <FieldAboutContext.Provider value={FIELD_ABOUT}>
          <form
            ref={formTopRef}
            noValidate
            onSubmit={handleFormSubmit}
            className="mt-6 scroll-mt-28 space-y-8 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-brand-green-tint/80 sm:p-8"
            onChange={() => formError && setFormError('')}
          >
            <StepProgress current={step} steps={activeSteps} onSelect={goToStep} />

            {/* 1. PERSONAL INFORMATION */}
            <Section
              active={step === 0}
              title="1. Personal Information"
              subtitle="Basic details for volunteer verification and identity records"
            >
              {/* Volunteer ID Portrait Photo Upload */}
              <div className="sm:col-span-2 flex flex-col sm:flex-row items-start sm:items-center gap-5 p-4 rounded-xl border border-brand-green-tint/80 bg-neutral-bg/60">
                <div className="relative shrink-0 w-24 h-28 rounded-xl border-2 border-dashed border-emerald-300 bg-white flex items-center justify-center overflow-hidden shadow-sm">
                  {photoPreview ? (
                    <img src={photoPreview} alt="Portrait Preview" className="w-full h-full object-cover" />
                  ) : (
                    <div className="text-center p-2 text-neutral-400">
                      <svg className="w-7 h-7 mx-auto mb-1 text-emerald-500/70" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                      </svg>
                      <span className="text-[0.625rem] block leading-tight font-medium text-neutral-500">Portrait Photo</span>
                    </div>
                  )}
                </div>
                <div className="space-y-1.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-sm font-bold text-brand-green-dark">Volunteer ID Portrait Photo</label>
                    <span className="text-[0.6875rem] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">For Official ID Card</span>
                    <AboutTip text={FIELD_ABOUT.photo_path} label="the portrait photo" />
                  </div>
                  <p className="text-sm font-medium text-neutral-700">
                    Upload a front-facing passport style portrait. This will be printed on your official Tamil Nadu Volunteers ID Card.
                  </p>
                  <div className="flex items-center gap-3 pt-1">
                    <input
                      ref={photoInputRef}
                      type="file"
                      id="volunteer_photo_input"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handlePhotoChange}
                      className="hidden"
                    />
                    <label
                      htmlFor="volunteer_photo_input"
                      className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-brand-green bg-white border border-brand-green/40 shadow-xs hover:bg-brand-green-tint transition-colors"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                      </svg>
                      {photoPreview ? 'Change Photo' : 'Upload Portrait Photo'}
                    </label>
                    {photoPreview && (
                      <>
                        <button
                          type="button"
                          onClick={() => setCropSource(photoPreview)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-neutral-700 bg-white border border-neutral-300 hover:bg-neutral-50 transition-colors"
                        >
                          Edit / Crop
                        </button>
                        <button
                          type="button"
                          onClick={handlePhotoRemove}
                          className="text-xs text-rose-600 hover:text-rose-800 font-medium"
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                  {photoError && <p className="text-xs text-rose-600 font-semibold">{photoError}</p>}
                </div>
              </div>

              <PhotoCropModal
                src={cropSource}
                onCancel={() => setCropSource(null)}
                onSave={cropped => {
                  setValue('photo_path', cropped, { shouldValidate: true, shouldDirty: true });
                  setPhotoPreview(cropped);
                  setCropSource(null);
                }}
              />

              <FormField id="full_name" label="Full Name *" error={errors.full_name?.message} className="sm:col-span-2">
                {a => (
                  <input
                    {...a}
                    type="text"
                    autoComplete="name"
                    className={inputClass(errors.full_name)}
                    {...register('full_name')}
                  />
                )}
              </FormField>

              <FormField
                id="phone"
                label={abroad ? 'Mobile Number with country code *' : 'Mobile Number *'}
                hint={abroad ? 'Start with + and the country code, for example +971501234567. We will call or WhatsApp this number.' : '10 digits starting with 6, 7, 8 or 9. We will call this number for screening.'}
                error={errors.phone?.message}
              >
                {a => {
                  const phoneField = register('phone');
                  return (
                    <input
                      {...a}
                      type="tel"
                      inputMode={abroad ? 'tel' : 'numeric'}
                      // In India the number is cleaned as it is typed, so "+91 …" is not cut short.
                      maxLength={abroad ? 16 : undefined}
                      placeholder={abroad ? '+971 50 123 4567' : '10-digit mobile number'}
                      autoComplete={abroad ? 'tel' : 'tel-national'}
                      className={inputClass(errors.phone)}
                      {...phoneField}
                      onChange={e => {
                        if (!abroad) e.target.value = cleanIndianPhone(e.target.value);
                        return phoneField.onChange(e);
                      }}
                    />
                  );
                }}
              </FormField>

              <FormField
                id="email"
                label="Email Address *"
                hint="You'll sign in with this email. Your membership ID and receipts are sent here too."
                error={errors.email?.message}
                status={statusText('email')}
              >
                {a => (
                  <input
                    {...a}
                    type="email"
                    autoComplete="email"
                    className={inputClass(errors.email)}
                    {...availabilityProps('email')}
                  />
                )}
              </FormField>

              {/* Date of Birth with live age */}
              <FormField
                id="dob"
                label="Date of Birth"
                hint={
                  isVolunteer
                    ? (calculatedAge === null ? 'Volunteers must be 18 years or older.' : undefined)
                    : (calculatedAge !== null
                        ? `Calculated Age: ${calculatedAge} years ${calculatedAge >= 18 ? '(Eligible)' : '(Must be at least 18 years)'}`
                        : 'Volunteers must be 18 years or older.')
                }
                error={errors.dob?.message}
                className={isVolunteer ? 'sm:col-span-2' : undefined}
              >
                {a => isVolunteer ? (
                  <>
                    <input type="hidden" {...register('dob')} />
                    <DobSelect
                      id={a.id}
                      describedBy={a['aria-describedby']}
                      value={watchedDob}
                      invalid={!!errors.dob}
                      onChange={val => setValue('dob', val, { shouldValidate: true, shouldDirty: true })}
                    />
                  </>
                ) : (
                  <input
                    {...a}
                    type="date"
                    max={new Date().toISOString().split('T')[0]}
                    className={inputClass(errors.dob)}
                    {...register('dob')}
                  />
                )}
              </FormField>

              {/* Blood Group - MANDATORY */}
              <FormField id="blood_group" label="Blood Group *" hint="Used for district emergency blood donor network." error={errors.blood_group?.message}>
                {a => (
                  <select {...a} className={inputClass(errors.blood_group)} {...register('blood_group')}>
                    <option value="">Select Blood Group</option>
                    {options.blood_groups.map(bg => (
                      <option key={bg} value={bg}>{bg}</option>
                    ))}
                  </select>
                )}
              </FormField>

              {/* Gender */}
              <FormField id="gender" label="Gender" error={errors.gender?.message}>
                {a => (
                  <select {...a} className={inputClass(errors.gender)} {...register('gender')}>
                    <option value="">Select gender</option>
                    {options.genders.map(g => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                )}
              </FormField>

              {/* Marital Status */}
              <FormField id="marital_status" label="Marital Status" error={errors.marital_status?.message}>
                {a => (
                  <select {...a} className={inputClass(errors.marital_status)} {...register('marital_status')}>
                    <option value="">Select marital status</option>
                    {options.marital_statuses.map(m => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                )}
              </FormField>

              {/* Aadhaar / Passport moved to Personal Information */}
              {abroad ? (
                <FormField
                  id="passport_number"
                  label="Passport Number *"
                  hint="Stored encrypted. Only the last 4 characters are shown to the admin team."
                  error={errors.passport_number?.message}
                  className="sm:col-span-2"
                >
                  {a => (
                    <PasswordInput
                      {...a}
                      invalid={!!errors.passport_number}
                      autoComplete="off"
                      maxLength={12}
                      placeholder="Passport number"
                      {...register('passport_number', {
                        onChange: e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12); }
                      })}
                    />
                  )}
                </FormField>
              ) : (
                <FormField
                  id="aadhaarNumber"
                  label="Aadhaar Card Number *"
                  hint="Stored strictly encrypted under AES-256. Masked from all public views."
                  error={errors.aadhaarNumber?.message}
                  className="sm:col-span-2"
                >
                  {a => (
                    <PasswordInput
                      {...a}
                      invalid={!!errors.aadhaarNumber}
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={12}
                      placeholder="12-digit Aadhaar card number"
                      {...register('aadhaarNumber', {
                        onChange: e => {
                          const clean = e.target.value.replace(/\D/g, '').slice(0, 12);
                          e.target.value = clean;
                        }
                      })}
                    />
                  )}
                </FormField>
              )}

              {/* Consent for the ID number (Aadhaar Act s.8, DPDP Act 2023) */}
              <div className="sm:col-span-2">
                <label
                  className={isVolunteer
                    ? 'flex items-start gap-3.5 rounded-xl border border-neutral-300 bg-neutral-50/90 p-4 text-base font-bold text-neutral-950 leading-relaxed cursor-pointer'
                    : 'flex items-start gap-2.5 text-sm text-neutral-800'}
                >
                  <input
                    type="checkbox"
                    id="id_consent"
                    className={isVolunteer
                      ? 'mt-1 h-5 w-5 sm:h-6 sm:w-6 shrink-0 accent-brand-green cursor-pointer'
                      : 'mt-0.5 h-4 w-4 shrink-0 accent-brand-green'}
                    aria-invalid={!!errors.id_consent}
                    aria-describedby={errors.id_consent ? 'id_consent-error' : undefined}
                    {...register('id_consent')}
                  />
                  <span>I agree that Tamil Nadu Volunteers may store my ID number, encrypted, only to verify my identity as a volunteer. It is not shared with anyone, only the last 4 characters are shown to admins, and I can ask for it to be deleted.</span>
                </label>
                {errors.id_consent && <p id="id_consent-error" role="alert" className="mt-1.5 text-sm font-medium text-status-no-answer">{errors.id_consent.message}</p>}
              </div>

            </Section>

            {/* 3. AFFILIATION & OCCUPATION */}
            <Section
              active={step === 2}
              title="3. Affiliation & Occupation"
              subtitle="Your institutional background and professional status"
            >
              {/* Affiliation Dropdown (Trust excluded for Volunteer registration) */}
              <FormField id="affiliation" label="Affiliation / Category *" error={errors.affiliation?.message}>
                {a => (
                  <select {...a} className={inputClass(errors.affiliation)} {...register('affiliation')}>
                    <option value="">Select affiliation</option>
                    {(isVolunteer ? options.affiliations.filter(aff => aff !== 'Trust') : options.affiliations).map(aff => (
                      <option key={aff} value={aff}>{aff}</option>
                    ))}
                  </select>
                )}
              </FormField>

              {isVolunteer ? (
                <>
                  {/* Occupation / Field in place of Work / Study Status (searchable + custom typing) */}
                  <FormField id="occupation" label="Occupation / Field *" error={errors.occupation?.message}>
                    {a => (
                      <>
                        <input type="hidden" {...register('occupation')} />
                        <SearchableCombobox
                          id={a.id}
                          describedBy={a['aria-describedby']}
                          options={options.occupations.filter(occ => occ !== 'Student')}
                          value={watchedOccupation}
                          placeholder="Select or type occupation / field"
                          invalid={Boolean(errors.occupation)}
                          onChange={val => setValue('occupation', val, { shouldValidate: Boolean(errors.occupation), shouldDirty: true })}
                        />
                      </>
                    )}
                  </FormField>

                  {/* Conditional Organization / Institution Name */}
                  {watchedAffiliation && watchedAffiliation !== 'Individual' && (
                    <FormField
                      id="organization_name"
                      label="Organization / College Name *"
                      hint={watchedNgoId
                        ? 'Linked: your profile will show under this organisation and locality area was filled automatically.'
                        : 'Pick your organisation from the list if it is registered with TNV, or type its name.'}
                      error={errors.organization_name?.message}
                    >
                      {a => (
                        <>
                          <input type="hidden" {...register('organization_name')} />
                          <input type="hidden" {...register('ngo_id')} />
                          <OrganisationSearch
                            id={a.id}
                            describedBy={a['aria-describedby']}
                            name={watchedOrgName}
                            ngoId={watchedNgoId}
                            invalid={Boolean(errors.organization_name)}
                            onChange={({ name, ngo_id, area }) => {
                              setValue('organization_name', name, { shouldValidate: Boolean(errors.organization_name), shouldDirty: true });
                              setValue('ngo_id', ngo_id || '');
                              if (ngo_id && area) {
                                setValue('company_area', area, { shouldValidate: Boolean(errors.company_area), shouldDirty: true });
                              }
                            }}
                          />
                        </>
                      )}
                    </FormField>
                  )}

                  {/* Category 1: School Student */}
                  {isSchoolStudent && (
                    <FormField id="study_standard" label="Standard Studying *" error={errors.study_standard?.message}>
                      {a => (
                        <>
                          <input type="hidden" {...register('study_standard')} />
                          <SearchableCombobox
                            id={a.id}
                            describedBy={a['aria-describedby']}
                            options={SCHOOL_STANDARDS}
                            value={watch('study_standard') || ''}
                            placeholder="Select or type standard (e.g. 10th Standard)"
                            invalid={Boolean(errors.study_standard)}
                            onChange={val => setValue('study_standard', val, { shouldValidate: Boolean(errors.study_standard), shouldDirty: true })}
                          />
                        </>
                      )}
                    </FormField>
                  )}

                  {/* Category 2: College Student */}
                  {isCollegeStudent && (
                    <>
                      <FormField id="degree" label="Degree *" error={errors.degree?.message}>
                        {a => (
                          <>
                            <input type="hidden" {...register('degree')} />
                            <SearchableCombobox
                              id={a.id}
                              describedBy={a['aria-describedby']}
                              options={DEGREE_OPTIONS}
                              value={watch('degree') || ''}
                              placeholder="Select or type degree (e.g. B.E., B.Sc.)"
                              invalid={Boolean(errors.degree)}
                              onChange={val => setValue('degree', val, { shouldValidate: Boolean(errors.degree), shouldDirty: true })}
                            />
                          </>
                        )}
                      </FormField>

                      <FormField id="year_of_study" label="Year of Study *" error={errors.year_of_study?.message}>
                        {a => (
                          <select {...a} className={inputClass(errors.year_of_study)} {...register('year_of_study')}>
                            <option value="">Select year of study</option>
                            {YEAR_OF_STUDY_OPTIONS.map(yr => (
                              <option key={yr} value={yr}>{yr}</option>
                            ))}
                          </select>
                        )}
                      </FormField>

                      <FormField id="subject" label="Subject *" error={errors.subject?.message}>
                        {a => (
                          <input
                            {...a}
                            type="text"
                            placeholder="Type your subject / major"
                            className={inputClass(errors.subject)}
                            {...register('subject')}
                          />
                        )}
                      </FormField>
                    </>
                  )}

                  {/* Category 3: Working / Other options */}
                  {isWorkingOrOther && (
                    <>
                      <FormField id="employer_name" label="Company / Workplace Name" error={errors.employer_name?.message}>
                        {a => (
                          <input
                            {...a}
                            type="text"
                            placeholder="Enter company or workplace name"
                            className={inputClass(errors.employer_name)}
                            {...register('employer_name')}
                          />
                        )}
                      </FormField>

                      <FormField id="qualification" label="Qualification *" error={errors.qualification?.message}>
                        {a => (
                          <input
                            {...a}
                            type="text"
                            placeholder="e.g. B.E., MBA, Diploma, 12th"
                            className={inputClass(errors.qualification)}
                            {...register('qualification')}
                          />
                        )}
                      </FormField>
                    </>
                  )}

                  {/* Work / College / Locality Area */}
                  <FormField
                    id="company_area"
                    label="Work / College / Locality Area *"
                    hint="Neighbourhood or area of your workplace, college or home (auto-filled with full organisation location when you pick a registered organisation)."
                    error={errors.company_area?.message}
                    className="sm:col-span-2"
                  >
                    {a => (
                      <textarea
                        {...a}
                        rows={2}
                        className={inputClass(errors.company_area)}
                        {...register('company_area')}
                      />
                    )}
                  </FormField>
                </>
              ) : (
                <>
                  {/* TNV Club: original Work / Study Status flow */}
                  <FormField id="work_study_status" label="Work / Study Status *" error={errors.work_study_status?.message}>
                    {a => (
                      <select {...a} className={inputClass(errors.work_study_status)} {...register('work_study_status')}>
                        <option value="">Select work / study status</option>
                        {options.work_study_statuses.map(wss => (
                          <option key={wss} value={wss}>{wss}</option>
                        ))}
                      </select>
                    )}
                  </FormField>

                  {watchedAffiliation && watchedAffiliation !== 'Individual' && (
                    <FormField
                      id="organization_name"
                      label="Organization / Trust / College Name *"
                      hint={watchedNgoId
                        ? 'Linked: your profile will show under this organisation.'
                        : 'Pick your organisation from the list if it is registered with TNV, or type its name.'}
                      error={errors.organization_name?.message}
                    >
                      {a => (
                        <>
                          <input type="hidden" {...register('organization_name')} />
                          <input type="hidden" {...register('ngo_id')} />
                          <OrganisationSearch
                            id={a.id}
                            describedBy={a['aria-describedby']}
                            name={watchedOrgName}
                            ngoId={watchedNgoId}
                            invalid={Boolean(errors.organization_name)}
                            onChange={({ name, ngo_id }) => {
                              setValue('organization_name', name, { shouldValidate: Boolean(errors.organization_name), shouldDirty: true });
                              setValue('ngo_id', ngo_id || '');
                            }}
                          />
                        </>
                      )}
                    </FormField>
                  )}

                  {!hideStudentEmployerField && (
                    <FormField
                      id="employer_name"
                      label={watchedWorkStatus === 'Student' ? 'College / University Name' : 'Company / Workplace Name'}
                      error={errors.employer_name?.message}
                    >
                      {a => (
                        <input
                          {...a}
                          type="text"
                          className={inputClass(errors.employer_name)}
                          {...register('employer_name')}
                        />
                      )}
                    </FormField>
                  )}

                  <FormField
                    id="company_area"
                    label="Work / College / Locality Area *"
                    hint="Neighbourhood or area of your workplace, college or home."
                    error={errors.company_area?.message}
                  >
                    {a => (
                      <input
                        {...a}
                        type="text"
                        className={inputClass(errors.company_area)}
                        {...register('company_area')}
                      />
                    )}
                  </FormField>

                  <FormField id="occupation" label="Occupation / Field" error={errors.occupation?.message}>
                    {a => (
                      <select {...a} className={inputClass(errors.occupation)} {...register('occupation')}>
                        <option value="">Select occupation</option>
                        {options.occupations.map(occ => (
                          <option key={occ} value={occ}>{occ}</option>
                        ))}
                      </select>
                    )}
                  </FormField>
                </>
              )}
            </Section>

            {/* 2. WHERE YOU LIVE */}
            <Section
              active={step === 1}
              title="2. Where You Live"
              subtitle={inTN ? 'Location mapping for taluk and district coordination' : 'Your address, and the Tamil Nadu district you would like to volunteer with'}
            >
              {/* Progressive: Country first */}
              <FormField id="country" label="Country *" error={errors.country?.message}>
                {a => (
                  <select {...a} className={inputClass(errors.country)} {...register('country')}>
                    <option value="">Select country</option>
                    {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                )}
              </FormField>

              {watchedCountry === 'Other' && (
                <FormField id="custom_country" label="Specify Country *" error={errors.custom_country?.message}>
                  {a => (
                    <input
                      {...a}
                      type="text"
                      placeholder="Type your country"
                      className={inputClass(errors.custom_country)}
                      {...register('custom_country')}
                    />
                  )}
                </FormField>
              )}

              {watchedCountry === 'India' ? (
                <>
                  <FormField id="state" label="State / Union Territory *" error={errors.state?.message}>
                    {a => (
                      <select {...a} className={inputClass(errors.state)} {...register('state')}>
                        <option value="">Select your state</option>
                        {INDIAN_STATES.map(st => <option key={st} value={st}>{st}</option>)}
                      </select>
                    )}
                  </FormField>

                  {!inTN && (
                    <FormField id="home_district" label="District *" error={errors.home_district?.message}>
                      {a => <input {...a} type="text" autoComplete="address-level2" className={inputClass(errors.home_district)} {...register('home_district')} />}
                    </FormField>
                  )}
                </>
              ) : (
                <>
                  <FormField id="nationality" label="Nationality *" hint="Choose Indian if you are an Indian citizen living abroad." error={errors.nationality?.message}>
                    {a => (
                      <select {...a} className={inputClass(errors.nationality)} {...register('nationality')}>
                        <option value="">Select nationality</option>
                        {NATIONALITIES.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    )}
                  </FormField>
                  <FormField id="state" label="State / Province / Region" error={errors.state?.message}>
                    {a => <input {...a} type="text" autoComplete="address-level1" placeholder="Type your state or province" className={inputClass(errors.state)} {...register('state')} />}
                  </FormField>
                  <FormField id="home_district" label="District / County" error={errors.home_district?.message}>
                    {a => <input {...a} type="text" autoComplete="address-level2" placeholder="Type your district or county" className={inputClass(errors.home_district)} {...register('home_district')} />}
                  </FormField>
                </>
              )}

              {/* Primary district: where the volunteer plans to participate */}
              <FormField
                id="district_id"
                label="Volunteering District *"
                hint="Where you plan to volunteer — determines your profile district and district volunteer WhatsApp chapter."
                error={errors.district_id?.message}
              >
                {a => <DistrictSelect {...a} invalid={!!errors.district_id} {...register('district_id')} />}
              </FormField>

              <div className="sm:col-span-2 rounded-xl border border-neutral-200 bg-neutral-bg/60 p-3.5 space-y-3">
                <label className="flex min-h-tap cursor-pointer items-center gap-2.5 text-sm font-medium text-neutral-ink">
                  <input
                    id="native_same_as_volunteering"
                    type="checkbox"
                    className="h-4 w-4 shrink-0 accent-brand-green"
                    {...register('native_same_as_volunteering')}
                  />
                  <span>My native district is the same as my volunteering district</span>
                </label>

                {watchedNativeSame === false && (
                  <div className="grid gap-4 sm:grid-cols-2 pt-1 [&>*]:min-w-0">
                    <FormField id="native_state" label="Native State / UT" error={errors.native_state?.message}>
                      {a => (
                        <select {...a} className={inputClass(errors.native_state)} {...register('native_state')}>
                          <option value="">Same state / Select state (optional)</option>
                          {INDIAN_STATES.map(st => <option key={st} value={st}>{st}</option>)}
                        </select>
                      )}
                    </FormField>

                    <FormField id="native_district" label="Native District" hint="Optional — select or enter your home district." error={errors.native_district?.message}>
                      {a => (!watchedNativeState || watchedNativeState === 'Tamil Nadu') ? (
                        <select {...a} className={inputClass(errors.native_district)} {...register('native_district')}>
                          <option value="">Select native district (optional)</option>
                          {TN_DISTRICT_NAMES.map(name => (
                            <option key={name} value={name}>{name}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          {...a}
                          type="text"
                          maxLength={120}
                          placeholder="Enter your native district"
                          className={inputClass(errors.native_district)}
                          {...register('native_district')}
                        />
                      )}
                    </FormField>
                  </div>
                )}
              </div>

              {/* Chennai only: Greater Chennai Corporation zone and ward */}
              {inChennai && (
                <>
                  <FormField id="zone" label="Chennai Corporation Zone *" error={errors.zone?.message}>
                    {a => (
                      <select {...a} className={inputClass(errors.zone)} {...register('zone')}>
                        <option value="">Select zone</option>
                        {CHENNAI_ZONES.map(z => (
                          <option key={z.no} value={String(z.no)}>{zoneLabel(z)}</option>
                        ))}
                      </select>
                    )}
                  </FormField>

                  <FormField
                    id="ward"
                    label="Ward *"
                    hint={watchedZone ? `${chennaiWards.length} wards in this zone` : 'Select a zone first'}
                    error={errors.ward?.message}
                  >
                    {a => (
                      <select {...a} className={inputClass(errors.ward)} disabled={!watchedZone} {...register('ward')}>
                        <option value="">Select ward</option>
                        {chennaiWards.map(w => (
                          <option key={w} value={String(w)}>Ward {w}</option>
                        ))}
                      </select>
                    )}
                  </FormField>
                </>
              )}

              {/* Assembly Constituency (Dynamic based on selected district) */}
              {inTN && (<>
                <FormField
                  id="assembly_constituency"
                  label="Assembly Constituency"
                  hint={watchedDistrictId ? `${availableConstituencies.length} constituencies in this district` : 'Select a district first'}
                  error={errors.assembly_constituency?.message}
                >
                  {a => (
                    <select
                      {...a}
                      className={inputClass(errors.assembly_constituency)}
                      disabled={!watchedDistrictId || availableConstituencies.length === 0}
                      {...register('assembly_constituency')}
                    >
                      <option value="">Select Constituency</option>
                      {availableConstituencies.map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  )}
                </FormField>

                {/* Area / Village / Locality (optional) */}
                <FormField id="panchayat" label="Area / Village / Locality" hint={AREA_LOCALITY_HELPER} error={errors.panchayat?.message}>
                  {a => (
                    <input
                      {...a}
                      type="text"
                      maxLength={120}
                      placeholder="e.g. Adyar, Velachery, Pollachi"
                      className={inputClass(errors.panchayat)}
                      {...register('panchayat')}
                    />
                  )}
                </FormField>

              </>)}

              {/* Town / City - Mandatory for all */}
              <FormField id="city" label="Town / City *" error={errors.city?.message}>
                {a => (
                  <input
                    {...a}
                    type="text"
                    maxLength={80}
                    autoComplete="address-level2"
                    placeholder="Enter your town or city"
                    className={inputClass(errors.city)}
                    {...register('city')}
                  />
                )}
              </FormField>

              {/* PIN code in India, postal code abroad - Mandatory for all */}
              <FormField
                id="pincode"
                label={abroad ? 'Postal Code *' : 'PIN Code *'}
                hint={abroad ? 'As used in your country.' : 'Exactly 6 digits (numbers only).'}
                error={errors.pincode?.message}
              >
                {a => (
                  <div>
                    <input
                      {...a}
                      type="text"
                      inputMode={abroad ? 'text' : 'numeric'}
                      maxLength={abroad ? 10 : 6}
                      autoComplete="postal-code"
                      className={inputClass(errors.pincode)}
                      {...register('pincode', {
                        onChange: e => {
                          e.target.value = abroad ? e.target.value.replace(/[^A-Za-z0-9 -]/g, '').slice(0, 10) : e.target.value.replace(/\D/g, '').slice(0, 6);
                        }
                      })}
                    />
                    {volunteerPincodeWarning && !errors.pincode && (
                      <p role="status" className="mt-1 text-xs font-medium text-amber-700">
                        {volunteerPincodeWarning}
                      </p>
                    )}
                  </div>
                )}
              </FormField>

              {/* Street Address - Mandatory for all */}
              <FormField id="address" label="Street Address *" error={errors.address?.message} className="sm:col-span-2">
                {a => (
                  <textarea
                    {...a}
                    rows={2}
                    maxLength={300}
                    autoComplete="street-address"
                    placeholder="Door No., Street Name, Landmark"
                    className={inputClass(errors.address)}
                    {...register('address')}
                  />
                )}
              </FormField>
            </Section>

            {/* 4. VOLUNTEERING PREFERENCES & WINGS */}
            <Section
              active={step === 3}
              title="4. Volunteering Preferences & Wings"
              subtitle="Share your past experience, skills, and preferred organizational wing and department"
            >
              {/* 1. Past Field Work Experience FIRST */}
              <div className="col-span-full min-w-0">
                <label htmlFor="past_field_work" className="mb-1.5 block text-sm font-semibold text-neutral-ink">
                  Past Field Work Experience * <span className="font-normal text-neutral-600">(select all that apply)</span>
                </label>
                <PastFieldWorkSelect
                  departments={options.past_field_work_departments}
                  value={watchedPastFieldWork}
                  onChange={(next) => {
                    // Enforce mutual exclusivity: Fresher clears other items and previous_works
                    if (next.includes('Fresher')) {
                      setValue('past_field_work', ['Fresher'], { shouldValidate: true, shouldDirty: true });
                      setValue('previous_works', '');
                      clearErrors('previous_works');
                    } else {
                      setValue('past_field_work', next, { shouldValidate: true, shouldDirty: true });
                    }
                  }}
                  error={errors.past_field_work?.message}
                />
                <p className="mt-1.5 text-sm font-medium text-neutral-700">
                  Choose &ldquo;Fresher&rdquo; if you are new to volunteering, or select the specific initiatives and focus areas you have worked on.
                </p>
              </div>

              {/* Previous Experience (Hidden & cleared for Fresher to avoid bio contradiction) */}
              {!isFresherSelected && (
                <FormField
                  id="previous_works"
                  label={isVolunteer ? 'Previous Experience' : 'Additional Field Work Details (Optional)'}
                  error={errors.previous_works?.message}
                  className="col-span-full"
                >
                  {a => (
                    <ExpandableWordTextarea
                      id={a.id}
                      name="previous_works"
                      label={isVolunteer ? 'Previous Experience' : 'Additional Field Work Details'}
                      value={watchedPrevWorks}
                      maxWords={MAX_EXPERIENCE_WORDS}
                      placeholder={isVolunteer ? 'e.g., volunteered at campus eco-club, flood relief camp' : 'Optional: mention past organizations, NSS units, or specific campaigns.'}
                      error={errors.previous_works?.message}
                      helperText="Optional: click to expand editor (max 150 words)"
                      describedBy={a['aria-describedby']}
                      onChange={val => setValue('previous_works', val, { shouldValidate: true, shouldDirty: true })}
                      onBlur={() => trigger('previous_works')}
                    />
                  )}
                </FormField>
              )}

              {/* Motivation: Required for Fresher, optional for experienced volunteers */}
              <FormField
                id="motivation"
                label={isFresherSelected && REQUIRE_MOTIVATION_FOR_FRESHER ? 'Why do you want to volunteer? *' : 'Why do you want to volunteer?'}
                error={errors.motivation?.message}
                className="col-span-full"
              >
                {a => (
                  <ExpandableWordTextarea
                    id={a.id}
                    name="motivation"
                    label="Why do you want to volunteer?"
                    value={watchedMotivation}
                    maxWords={MAX_MOTIVATION_WORDS}
                    placeholder="What inspired you, or what impact would you like to create?"
                    error={errors.motivation?.message}
                    helperText="What inspired you, or what impact would you like to create? (max 150 words)"
                    describedBy={a['aria-describedby']}
                    onChange={val => setValue('motivation', val, { shouldValidate: true, shouldDirty: true })}
                    onBlur={() => trigger('motivation')}
                  />
                )}
              </FormField>

              {/* Skills Tag Input (Service-First Ordered Suggestions, Custom Typing & Optional Level) */}
              <div className="col-span-full min-w-0">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="skills-input" className="block text-sm font-semibold text-neutral-ink">
                    Skills <span className="font-medium text-sm text-neutral-700">(Type any skill and press Enter, or pick from suggestions)</span>
                  </label>
                  <span className="text-xs font-semibold text-neutral-500 tabular-nums">
                    {watchedSkills.length} / {MAX_SKILLS} selected
                  </span>
                </div>
                {watchedSkills.length > 0 && (
                  <div className="mb-2.5 flex flex-wrap gap-2">
                    {watchedSkills.map(skill => {
                      const activeLevel = watchedSkillLevels[skill] || '';
                      return (
                        <div
                          key={skill}
                          className="inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-brand-green-tint/80 px-2.5 py-1.5 text-xs font-semibold text-brand-green-dark border border-brand-green/25"
                        >
                          <span className="font-bold">{skill}</span>
                          <select
                            aria-label={`Strength level for ${skill}`}
                            value={activeLevel}
                            onChange={e => handleCycleSkillLevel(skill, e.target.value)}
                            className="rounded-md border border-brand-green/30 bg-white px-1.5 py-0.5 text-[0.6875rem] font-semibold text-brand-green-dark focus:outline-none focus:ring-1 focus:ring-brand-green"
                          >
                            <option value="">Level (optional)</option>
                            {SKILL_LEVELS.map(lvl => (
                              <option key={lvl} value={lvl}>{lvl}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => handleRemoveSkill(skill)}
                            aria-label={`Remove ${skill}`}
                            className="ml-0.5 rounded-full px-1 text-brand-green-dark/70 hover:text-rose-600 font-bold"
                          >
                            &times;
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div ref={skillsBoxRef} className="relative flex gap-2">
                  <input
                    id="skills-input"
                    type="text"
                    maxLength={40}
                    value={skillInput}
                    aria-invalid={Boolean(skillError || errors.skills)}
                    aria-describedby={skillError || errors.skills ? 'skills-error' : 'skills-hint'}
                    onFocus={() => setShowSkillDropdown(true)}
                    onChange={e => {
                      setSkillInput(e.target.value);
                      setSkillError('');
                      setShowSkillDropdown(true);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        handleAddSkill(skillInput.replace(/,$/, ''));
                      } else if (e.key === 'Escape') {
                        setShowSkillDropdown(false);
                      }
                    }}
                    placeholder="Type any skill (e.g. Community Outreach, First Aid, Teaching, Coding)..."
                    className={inputClass(Boolean(skillError || errors.skills))}
                  />
                  <button
                    type="button"
                    onClick={() => handleAddSkill(skillInput)}
                    className="shrink-0 rounded-lg border border-brand-green/40 bg-white px-4 text-xs font-bold text-brand-green hover:bg-brand-green-tint min-h-tap"
                  >
                    Add
                  </button>
                  {showSkillDropdown && (
                    <div className="absolute left-0 right-16 top-full z-20 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-neutral-200 bg-white p-2 shadow-xl space-y-2">
                      {showCustomAddOption && (
                        <button
                          type="button"
                          onClick={() => handleAddSkill(typedSkillCandidate)}
                          className="flex w-full items-center gap-2 rounded-lg border border-brand-green/30 bg-brand-green-tint/50 px-3.5 py-2.5 text-left text-sm font-bold text-brand-green-dark hover:bg-brand-green-tint"
                        >
                          <span className="text-brand-green">+</span>
                          <span>Add &ldquo;{typedSkillCandidate}&rdquo;</span>
                        </button>
                      )}
                      {filteredSkillGroups.map(group => (
                        <div key={group.category} className="space-y-1">
                          <div className="px-3 pt-1.5 text-[0.6875rem] font-extrabold uppercase tracking-wider text-brand-green">
                            {group.category}
                          </div>
                          {group.items.map(s => {
                            const selected = watchedSkills.some(existing => existing.toLowerCase() === s.toLowerCase());
                            return (
                              <button
                                key={s}
                                type="button"
                                onClick={() => {
                                  if (selected) {
                                    handleRemoveSkill(watchedSkills.find(ex => ex.toLowerCase() === s.toLowerCase()) || s);
                                  } else {
                                    handleAddSkill(s);
                                  }
                                }}
                                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2 text-left text-sm transition-colors ${
                                  selected
                                    ? 'bg-brand-green-tint font-bold text-brand-green-dark'
                                    : 'font-medium text-neutral-800 hover:bg-brand-green-tint/50 hover:text-brand-green-dark'
                                }`}
                              >
                                <span
                                  className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border-2 ${
                                    selected ? 'border-brand-green' : 'border-neutral-400'
                                  }`}
                                >
                                  {selected && <span className="h-2 w-2 rounded-full bg-brand-green" />}
                                </span>
                                <span>{s}</span>
                              </button>
                            );
                          })}
                        </div>
                      ))}
                      {!showCustomAddOption && filteredSkillGroups.length === 0 && (
                        <p className="px-4 py-3 text-sm text-neutral-600">Type a skill (2–40 chars) and press Enter or click Add.</p>
                      )}
                    </div>
                  )}
                </div>
                {(skillError || errors.skills) ? (
                  <p id="skills-error" role="alert" className="mt-1.5 text-sm font-medium text-status-no-answer">
                    {skillError || errors.skills?.message}
                  </p>
                ) : (
                  <p id="skills-hint" className="mt-1.5 text-sm font-medium text-neutral-700">
                    Service, leadership, mentoring, sports, creative, and tech skills welcome. Optionally rate your strength per skill.
                  </p>
                )}
              </div>

              {/* 2. Wing Selection */}
              <FormField
                id="wing_to_join"
                label="Wing to Join *"
                hint="Select either Management or Operations wing"
                error={errors.wing_to_join?.message}
                className="col-span-full"
              >
                {a => (
                  <select {...a} className={inputClass(errors.wing_to_join)} {...register('wing_to_join')}>
                    <option value="">Select Wing</option>
                    {options.wings.map(w => (
                      <option key={w} value={w}>{w}</option>
                    ))}
                  </select>
                )}
              </FormField>

              {/* 3. Department Selection */}
              <FormField
                id="department"
                label="Department *"
                hint="Select a department. Sub-departments are listed below each department for reference."
                error={errors.department?.message}
                className="col-span-full"
              >
                {a => isVolunteer ? (
                  <>
                    <input type="hidden" {...register('department')} />
                    <DepartmentSelect
                      id={a.id}
                      describedBy={a['aria-describedby']}
                      departments={availableDepartments}
                      value={watchedDepartment}
                      disabled={!watchedWing || availableDepartments.length === 0}
                      invalid={Boolean(errors.department)}
                      onChange={val => setValue('department', val, { shouldValidate: true, shouldDirty: true })}
                    />
                  </>
                ) : (
                  <select
                    {...a}
                    className={inputClass(errors.department)}
                    disabled={!watchedWing || availableDepartments.length === 0}
                    {...register('department')}
                  >
                    <option value="">Select Department</option>
                    {availableDepartments.map(dept => (
                      <Fragment key={dept.name}>
                        <option value={dept.name} className="font-semibold text-neutral-900">
                          {dept.name.replace(/^\d+\.\s*/, '')}
                        </option>
                        {(dept.items || []).map(sub => (
                          <option key={`${dept.name}-${sub}`} value="" disabled className="text-neutral-500">
                            &nbsp;&nbsp;&nbsp;↳ {sub}
                          </option>
                        ))}
                      </Fragment>
                    ))}
                  </select>
                )}
              </FormField>

              {/* Wing and Department Descriptions */}
              {(watchedWing || watchedDepartment) && (
                <div className="col-span-full bg-brand-yellow-tint/40 border border-brand-yellow rounded-xl p-4 text-sm text-neutral-800 shadow-sm mb-2">
                  <h4 className="font-bold mb-3 flex items-center gap-2 text-brand-green-dark font-display text-base">
                    <svg className="w-5 h-5 text-brand-green" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    About your selection
                  </h4>

                  <div className="space-y-3">
                    {watchedWing && (
                      <div className="bg-white/60 p-3 rounded-lg border border-brand-green/10">
                        <p className="font-bold text-brand-green-dark mb-1">Wing: {watchedWing}</p>
                        <p className="text-neutral-700 leading-relaxed">
                          {WING_DESCRIPTIONS[watchedWing] || `The ${watchedWing} wing handles core organizational functions.`}
                        </p>
                      </div>
                    )}

                    {watchedDepartment && (
                      <div className="bg-white/60 p-3 rounded-lg border border-brand-green/10">
                        <p className="font-bold text-brand-green-dark mb-1">Department: {watchedDepartment.replace(/^\d+\.\s*/, '')}</p>
                        <p className="text-neutral-700 leading-relaxed">
                          {DEPARTMENT_DESCRIPTIONS[watchedDepartment] || `This department focuses on specific tasks and initiatives related to ${watchedDepartment.replace(/^\d+\.\s*/, '')}.`}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Mode of Work */}
              <FormField id="mode_of_work" label="Preferred Mode of Work *" error={errors.mode_of_work?.message}>
                {a => isVolunteer ? (
                  <>
                    <input type="hidden" {...register('mode_of_work')} />
                    <ModeOfWorkSelect
                      id={a.id}
                      describedBy={a['aria-describedby']}
                      value={watch('mode_of_work') || ''}
                      invalid={Boolean(errors.mode_of_work)}
                      onChange={(displayStr, list) => {
                        setValue('mode_of_work', displayStr, { shouldValidate: true, shouldDirty: true });
                        setValue('mode_of_work_list', list, { shouldDirty: true });
                      }}
                    />
                  </>
                ) : (
                  <select {...a} className={inputClass(errors.mode_of_work)} {...register('mode_of_work')}>
                    <option value="">Select mode of work</option>
                    {options.modes_of_work.map(m => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                )}
              </FormField>

              {/* Availability */}
              <FormField id="availability_days" label="When are you available? *" error={errors.availability_days?.message}>
                {a => (
                  <select {...a} className={inputClass(errors.availability_days)} {...register('availability_days')}>
                    <option value="">Select your availability</option>
                    {(isVolunteer ? VOLUNTEER_AVAILABILITY_DAYS : AVAILABILITY_DAYS).map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                )}
              </FormField>
              <FormField id="availability_hours" label="Hours you can give per week *" error={errors.availability_hours?.message}>
                {a => (
                  <select {...a} className={inputClass(errors.availability_hours)} {...register('availability_hours')}>
                    <option value="">Select hours per week</option>
                    {AVAILABILITY_HOURS.map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                )}
              </FormField>

              {/* Willing to lead a team */}
              <fieldset className="min-w-0 col-span-full" aria-describedby={errors.willing_to_lead ? 'willing_to_lead-error' : 'willing_to_lead-hint'}>
                <legend className="mb-1.5 block font-semibold text-neutral-ink">Willing to lead? *</legend>
                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:max-w-md">
                  {[['yes', 'Yes'], ['no', 'No']].map(([v, label]) => (
                    <label key={v} className="flex min-h-tap flex-1 cursor-pointer items-center gap-2 rounded-lg border border-neutral-muted/40 px-3 focus-within:ring-2 focus-within:ring-brand-green/30 has-[:checked]:border-brand-green has-[:checked]:bg-brand-green-tint/40">
                      <input type="radio" value={v} id={v === 'yes' ? 'willing_to_lead' : undefined} className="h-4 w-4 accent-brand-green" {...register('willing_to_lead')} />
                      <span className="font-medium">{label}</span>
                    </label>
                  ))}
                </div>
                {errors.willing_to_lead
                  ? <p id="willing_to_lead-error" role="alert" className="mt-1.5 text-sm font-medium text-status-no-answer">{errors.willing_to_lead.message}</p>
                  : <p id="willing_to_lead-hint" className="mt-1.5 text-sm font-medium text-neutral-700">Would you take charge of a team or an activity in your area?</p>}
              </fieldset>

              {/* Conditional Leadership Readiness Follow-up */}
              {watchedWillingToLead === 'yes' && (
                <div className="col-span-full rounded-2xl border border-brand-green/30 bg-brand-green-tint/25 p-5 space-y-4">
                  <div>
                    <h3 className="font-display text-base font-bold text-brand-green-dark">Leadership Readiness</h3>
                    <p className="text-xs text-neutral-600 mt-0.5">Help coordinators match you with the right local team responsibilities.</p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
                    <FormField id="leadership_experience" label="Prior leadership experience *" error={errors.leadership_experience?.message}>
                      {a => (
                        <select {...a} className={inputClass(errors.leadership_experience)} {...register('leadership_experience')}>
                          <option value="">Select experience level</option>
                          {LEADERSHIP_EXPERIENCE_OPTIONS.map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      )}
                    </FormField>

                    <FormField id="leadership_team_size" label="Comfortable team size *" error={errors.leadership_team_size?.message}>
                      {a => (
                        <select {...a} className={inputClass(errors.leadership_team_size)} {...register('leadership_team_size')}>
                          <option value="">Select team size</option>
                          {LEADERSHIP_TEAM_SIZE_OPTIONS.map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      )}
                    </FormField>
                  </div>

                  <fieldset className="min-w-0" aria-describedby={errors.leadership_areas ? 'leadership_areas-error' : undefined}>
                    <legend className="mb-2 block text-sm font-semibold text-neutral-ink">Areas comfortable leading *</legend>
                    <div id="leadership_areas" className="flex flex-wrap gap-2">
                      {LEADERSHIP_AREAS_OPTIONS.map(area => {
                        const checked = watchedLeadershipAreas.includes(area);
                        return (
                          <button
                            key={area}
                            type="button"
                            onClick={() => {
                              const next = checked
                                ? watchedLeadershipAreas.filter(a => a !== area)
                                : [...watchedLeadershipAreas, area];
                              setValue('leadership_areas', next, { shouldValidate: true, shouldDirty: true });
                            }}
                            aria-pressed={checked}
                            className={`min-h-tap rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                              checked
                                ? 'border-brand-green bg-brand-green text-white shadow-xs'
                                : 'border-neutral-300 bg-white text-neutral-800 hover:border-brand-green/60'
                            }`}
                          >
                            {area}
                          </button>
                        );
                      })}
                    </div>
                    {errors.leadership_areas && (
                      <p id="leadership_areas-error" role="alert" className="mt-1.5 text-sm font-medium text-status-no-answer">
                        {errors.leadership_areas.message}
                      </p>
                    )}
                  </fieldset>

                  <FormField
                    id="leadership_initiative"
                    label="One example of taking initiative"
                    error={errors.leadership_initiative?.message}
                  >
                    {a => (
                      <ExpandableWordTextarea
                        id={a.id}
                        name="leadership_initiative"
                        label="One example of taking initiative"
                        value={watchedLeadershipInitiative}
                        maxWords={MAX_INITIATIVE_WORDS}
                        placeholder="Optional: briefly describe a time you organized people or solved a community need"
                        error={errors.leadership_initiative?.message}
                        helperText="Optional: click to expand editor (max 100 words)"
                        describedBy={a['aria-describedby']}
                        onChange={val => setValue('leadership_initiative', val, { shouldValidate: true, shouldDirty: true })}
                        onBlur={() => trigger('leadership_initiative')}
                      />
                    )}
                  </FormField>
                </div>
              )}

              {/* Volunteer vs Membership Choice (Volunteer Registration only) */}
              {isVolunteer && (
                <div className="col-span-full space-y-4">
                  <fieldset className="min-w-0" aria-describedby={errors.participation_type ? 'participation_type-error' : undefined}>
                    <legend className="mb-2 block text-sm font-semibold text-neutral-ink">
                      Choose How You Want to Join *
                    </legend>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="flex min-h-tap cursor-pointer items-center gap-3 rounded-xl border-2 border-neutral-200 bg-white p-4 transition-all hover:border-brand-green/60 has-[:checked]:border-brand-green has-[:checked]:bg-brand-green-tint/40">
                        <input
                          type="radio"
                          id="participation_type"
                          value="volunteer"
                          className="h-4 w-4 shrink-0 accent-brand-green"
                          {...register('participation_type')}
                        />
                        <span className="block text-base font-bold text-brand-green-dark">Volunteer (Free)</span>
                      </label>

                      <label className="flex min-h-tap cursor-pointer items-center gap-3 rounded-xl border-2 border-neutral-200 bg-white p-4 transition-all hover:border-brand-green/60 has-[:checked]:border-brand-green has-[:checked]:bg-brand-green-tint/40">
                        <input
                          type="radio"
                          value="membership"
                          className="h-4 w-4 shrink-0 accent-brand-green"
                          {...register('participation_type')}
                        />
                        <span className="block text-base font-bold text-brand-green-dark">Membership (₹365 / year)</span>
                      </label>
                    </div>
                    {errors.participation_type && (
                      <p id="participation_type-error" role="alert" className="mt-1.5 text-sm font-medium text-status-no-answer">
                        {errors.participation_type.message}
                      </p>
                    )}
                  </fieldset>

                  {/* Yellow Info Box modeled on Screenshot 2 */}
                  <div className="bg-brand-yellow-tint/40 border border-brand-yellow rounded-xl p-4 text-sm text-neutral-800 shadow-sm">
                    <h4 className="font-bold mb-3 flex items-center gap-2 text-brand-green-dark font-display text-base">
                      <svg className="w-5 h-5 text-brand-green" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      About your selection
                    </h4>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className={`bg-white/75 p-3.5 rounded-lg border transition-all ${watchedParticipationType === 'volunteer' ? 'border-brand-green ring-1 ring-brand-green/30' : 'border-brand-green/10'}`}>
                        <p className="font-bold text-brand-green-dark mb-1">Volunteer — Free Event Participation</p>
                        <p className="text-neutral-700 leading-relaxed text-xs sm:text-sm">
                          Take part in local TNV events, awareness drives, blood donation camps, and community service projects across your district. No membership payment needed — you go straight to your volunteer portal after registering.
                        </p>
                      </div>

                      <div className={`bg-white/75 p-3.5 rounded-lg border transition-all ${watchedParticipationType === 'membership' ? 'border-brand-green ring-1 ring-brand-green/30' : 'border-brand-green/10'}`}>
                        <p className="font-bold text-brand-green-dark mb-1">Membership — Tree Plantation &amp; Official ID</p>
                        <p className="text-neutral-700 leading-relaxed text-xs sm:text-sm">
                          As an official TNV Supporting Member (₹365/year), {TREE_PLANTATION_COPY.en} {TREE_PLANTATION_COPY.subtext} You also receive your verified Volunteer ID Card, official Appointment Letter, priority leadership opportunities, and full member portal benefits.
                        </p>
                      </div>
                    </div>
                  </div>

                  {watchedParticipationType === 'membership' && (
                    <TreeDedicationFields
                      idPrefix="reg-tree"
                      value={treeDedication}
                      onChange={next => {
                        setTreeDedication(next);
                        setTreeErrors({});
                      }}
                      errors={treeErrors}
                      onBlurField={key => {
                        const nextErrs = validateTreeDedicationClient(treeDedication);
                        setTreeErrors(prev => ({ ...prev, [key]: nextErrs[key] || undefined }));
                      }}
                    />
                  )}
                </div>
              )}
            </Section>

            {/* 5. ACCOUNT SECURITY */}
            <Section active={step === 4} title="5. Account Security" subtitle="Set your login password for the TNV Volunteer Portal">

              {/* User ID shown above the password: it is the email from Personal Information */}
              <div className="sm:col-span-2">
                <div className="mb-1.5 flex flex-wrap items-center gap-x-1.5">
                  <p id="user-id-label" className="font-semibold text-neutral-ink">Your User ID</p>
                  <AboutTip text="Your User ID is the email address you gave in Personal Information. Use it with your password to sign in." label="your User ID" />
                </div>
                <div
                  aria-labelledby="user-id-label"
                  className="flex min-h-tap items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-100 px-3 py-2.5 text-neutral-800"
                >
                  <svg aria-hidden="true" className="h-4 w-4 shrink-0 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                  <span className="truncate font-medium">{watchedEmail || 'Your email address from Personal Information'}</span>
                </div>
                <p className="mt-1.5 text-sm font-medium text-neutral-700">
                  You'll sign in with this User ID and the password below.{' '}
                  <button type="button" onClick={() => showField('email')} className="font-semibold text-brand-green hover:underline">
                    Change email
                  </button>
                </p>
              </div>

              <FormField
                id="password"
                label="Password *"
                hint="At least 6 characters."
                error={errors.password?.message}
              >
                {a => (
                  <PasswordInput
                    {...a}
                    invalid={!!errors.password}
                    autoComplete="new-password"
                    placeholder="••••••••"
                    {...register('password', {
                      onChange: () => getValues('confirm_password') && clearErrors('confirm_password')
                    })}
                  />
                )}
              </FormField>

              <FormField
                id="confirm_password"
                label="Confirm Password *"
                hint={
                  watchedPassword && watchedConfirmPassword
                    ? watchedPassword === watchedConfirmPassword
                      ? 'Passwords match'
                      : 'Passwords do not match'
                    : 'Re-enter your password'
                }
                error={errors.confirm_password?.message}
              >
                {a => (
                  <PasswordInput
                    {...a}
                    invalid={!!errors.confirm_password}
                    autoComplete="new-password"
                    placeholder="••••••••"
                    {...register('confirm_password')}
                  />
                )}
              </FormField>
            </Section>

            {/* Form Error Banner */}
            {formError && (
              <div role="alert" className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-semibold flex items-center gap-2">
                <svg className="w-5 h-5 text-rose-600 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                </svg>
                <span>{formError}</span>
              </div>
            )}

            {/* Footer: Back / Next, then Submit on the last step */}
            <div className="flex flex-col gap-4 border-t border-brand-green-tint pt-6 sm:flex-row sm:items-center sm:justify-between">
              <p className="order-last text-sm text-neutral-muted sm:order-first">
                Already registered?{' '}
                <Link to="/login" className="font-semibold text-brand-green hover:underline">
                  Sign in here
                </Link>
              </p>
              <div className="flex flex-col-reverse gap-3 sm:flex-row">
                {step > 0 && (
                  <button
                    type="button"
                    onClick={() => goToStep(step - 1)}
                    className="min-h-tap flex-1 rounded-xl border-2 border-brand-green px-5 py-3 text-base font-bold text-brand-green-dark hover:bg-brand-green-tint sm:flex-none"
                  >
                    Back
                  </button>
                )}
                {step < LAST_STEP ? (
                  <button
                    type="button"
                    onClick={goNext}
                    className="btn-register flex-1 gap-2 px-8 py-3 text-base font-bold shadow-md sm:flex-none"
                  >
                    Next: {activeSteps[step + 1].title}
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="btn-register flex-1 gap-2 px-8 py-3.5 text-base font-bold shadow-md hover:shadow-lg transition-all sm:flex-none"
                    disabled={isSubmitting}
                  >
                    {isSubmitting && <Spinner />}
                    {isSubmitting ? 'Verifying & Registering…' : 'Complete Registration'}
                  </button>
                )}
              </div>
            </div>
          </form>
          </FieldAboutContext.Provider>
        )}
      </div>
    </section>
  );
}
