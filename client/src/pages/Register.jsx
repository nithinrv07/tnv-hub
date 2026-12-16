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
import PastFieldWorkSelect from '../components/PastFieldWorkSelect.jsx';
import Spinner from '../components/Spinner.jsx';
import REGISTRATION from '../data/registrationOptions.json';
import { INDIAN_STATES, COUNTRIES, NATIONALITIES } from '../data/places.js';

const VOLUNTEER_FIELD_ORDER = [
  'photo_path', 'full_name', 'phone', 'email', 'dob', 'gender', 'marital_status',
  'blood_group', 'aadhaarNumber', 'passport_number', 'id_consent',
  'country', 'custom_country', 'nationality', 'state', 'home_district', 'district_id', 'zone', 'ward', 'assembly_constituency', 'panchayat',
  'city', 'address', 'pincode',
  'affiliation', 'occupation', 'organization_name', 'study_standard', 'degree', 'year_of_study', 'subject', 'employer_name', 'qualification',
  'company_area',
  'past_field_work', 'previous_works', 'skills', 'wing_to_join', 'department', 'mode_of_work', 'availability_days', 'availability_hours', 'willing_to_lead', 'participation_type',
  'password', 'confirm_password'
];

const CLUB_FIELD_ORDER = [
  'photo_path', 'full_name', 'phone', 'email', 'dob', 'gender', 'marital_status',
  'blood_group', 'aadhaarNumber', 'passport_number', 'id_consent',
  'affiliation', 'organization_name', 'work_study_status', 'employer_name',
  'company_area', 'occupation',
  'country', 'custom_country', 'nationality', 'state', 'home_district', 'district_id', 'zone', 'ward', 'assembly_constituency', 'panchayat',
  'city', 'address', 'pincode',
  'past_field_work', 'previous_works', 'skills', 'wing_to_join', 'department', 'mode_of_work', 'availability_days', 'availability_hours', 'willing_to_lead',
  'password', 'confirm_password'
];

const SKILL_SUGGESTIONS = [
  // Technical
  'Web Development', 'Mobile App Development', 'UI/UX Design', 'Data Analysis', 'Python / Coding',
  'Database Management', 'IT & Tech Support', 'Cybersecurity', 'GIS Mapping', 'Automation & AI Tools',
  // Non-Technical & Creative
  'Graphic Design', 'Video Editing', 'Photography', 'Content Writing', 'Social Media Management',
  'Public Speaking', 'Communication & PR', 'Event Management', 'Project Management', 'Fundraising',
  'Accounting & Finance', 'Legal Aid & Compliance', 'Translation & Tamil Typing', 'Documentation & Reporting',
  // Volunteer & Field-Based
  'First Aid & CPR', 'Disaster Relief & Rescue', 'Blood Camp Coordination', 'Medical Camp Support',
  'Teaching & Mentoring', 'Youth Mobilization', 'Community Outreach', 'Counseling & Mental Health',
  'Tree Plantation & Ecology', 'Waste Management', 'Animal Welfare', 'Crowd & Logistics Management'
];

// The volunteer form is filled in one box at a time. Each step lists the fields
// it holds, so "Next" only checks those and an error can open the right step.
const WHERE_YOU_LIVE_STEP = {
  title: 'Where you live',
  fields: ['country', 'custom_country', 'nationality', 'state', 'home_district', 'district_id', 'zone', 'ward', 'assembly_constituency', 'panchayat', 'city', 'address', 'pincode']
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
  fields: ['past_field_work', 'previous_works', 'skills', 'wing_to_join', 'department', 'mode_of_work', 'availability_days', 'availability_hours', 'willing_to_lead', 'participation_type']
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
  participation_type: 'Choose Volunteer for free event participation, or Membership for official member benefits including a birthday tree planted in your name.',
  address: 'Your home address for our records and for sending official letters.',
  state: 'The state you live in.',
  country: 'The country you live in.',
  nationality: 'Choose Indian if you are an Indian citizen living abroad.',
  home_district: 'Your home district in Tamil Nadu.',
  city: 'Your city or town.',
  district_id: 'Decides your district volunteer unit, coordinator and WhatsApp group.',
  zone: 'Chennai volunteers are organised by Greater Chennai Corporation zone.',
  ward: 'Your ward within the zone, for neighbourhood-level activities.',
  assembly_constituency: 'Helps us organise volunteers constituency-wise for local programmes.',
  panchayat: 'Your panchayat, town or ward, for village and neighbourhood activities.',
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

const ORG_TYPES = ['NGO / Trust', 'College', 'University', 'School', 'Company / CSR', 'Government body', 'Community group', 'Association / Club', 'Other'];
const VOLUNTEER_STRENGTH_OPTIONS = [
  'Under 50',
  '50 - 100',
  '100 - 500',
  '500 - 1,000',
  '1,000 - 1,500',
  '1,500 - 2,000',
  '2,000 - 2,500',
  '2,500 - 3,000',
  '3,000 - 3,500',
  '3,500 - 4,000',
  '4,000 - 4,500',
  '4,500 - 5,000',
  '5,000 - 5,500',
  '5,500 - 6,000',
  '6,000 - 6,500',
  '6,500 - 7,000',
  '7,000 - 7,500',
  '7,500 - 8,000',
  '8,000 - 8,500',
  '8,500 - 9,000',
  '9,000 - 9,500',
  '9,500 - 10,000',
  'Over 10,000'
];

// Keeps the 10-digit Indian number from whatever was typed or pasted:
// "+91 98765 43210", "098765-43210" and "9876543210" all become 9876543210.
// A plain maxLength cut pasted "+91 …" numbers short, so the limit lives here.
const cleanIndianPhone = value => {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length > 10 && digits.startsWith('0')) digits = digits.slice(1);
  return digits.slice(0, 10);
};

const EMPTY_CONTACT = () => ({ name: '', designation: '', phone: '', email: '' });

const COLLAB_BLANK = {
  organisation_name: '',
  category: '',
  is_registered: '',
  reg_number: '',
  starting_year: '',
  website: '',
  org_email: '',
  org_phone: '',
  chairperson_name: '',
  chairperson_phone: '',
  chairperson_email: '',
  poc_name: '',
  poc_designation: '',
  poc_phone: '',
  poc_email: '',
  nodal_name: '',
  nodal_designation: '',
  nodal_phone: '',
  nodal_email: '',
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
  email: '',
  password: '',
  confirm_password: ''
};

// Order used to focus the first invalid field
const COLLAB_FIELDS = Object.keys(COLLAB_BLANK).concat('logo');

function InstitutionForm({ districts }) {
  const navigate = useNavigate();
  const [form, setForm] = useState(COLLAB_BLANK);
  const [extraPoc, setExtraPoc] = useState(null);
  const [extraNodal, setExtraNodal] = useState(null);
  const [logo, setLogo] = useState('');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);
  const logoInputRef = useRef(null);

  const currentYear = new Date().getFullYear();
  const startingYears = useMemo(() => {
    const arr = [];
    for (let y = currentYear; y >= 1900; y--) arr.push(String(y));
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

  const set = (field, value) => {
    setForm(prev => {
      const next = { ...prev, [field]: value };
      if (field === 'is_registered' && value !== 'yes') next.reg_number = '';
      if (field === 'country') {
        if (value === 'India') {
          next.state = 'Tamil Nadu';
          next.custom_country = '';
          next.nationality = '';
        } else {
          next.state = '';
          next.home_district = '';
          next.zone = '';
          next.ward = '';
        }
      }
      if (field === 'state' && value !== 'Tamil Nadu') {
        next.zone = '';
        next.ward = '';
      }
      if (field === 'district_id') {
        const matched = (districts || []).find(d => String(d.id) === String(value));
        next.district_name = matched ? matched.name : '';
        next.zone = '';
        next.ward = '';
        next.assembly_constituency = '';
      }
      if (field === 'zone') next.ward = '';
      return next;
    });
    if (errors[field]) setErrors(prev => ({ ...prev, [field]: undefined }));
  };

  const toggleInterest = interest =>
    set('interests', form.interests.includes(interest) ? form.interests.filter(i => i !== interest) : [...form.interests, interest]);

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
      const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      setLogo(await compressImage(file, { maxWidth: 320, maxHeight: 320, type }));
      setErrors(prev => ({ ...prev, logo: undefined }));
    } catch (err) {
      setErrors(prev => ({ ...prev, logo: err.message }));
    }
  };

  const validate = () => {
    const e = {};
    const phoneOk = v => /^[6-9]\d{9}$/.test((v || '').replace(/[\s-()]/g, ''));
    const intlPhoneOk = v => /^\+[1-9]\d{6,14}$/.test((v || '').replace(/[\s-()]/g, ''));

    if (!form.organisation_name.trim()) e.organisation_name = 'Enter the organisation name.';
    if (!logo) e.logo = 'Upload your organisation logo.';
    if (!form.is_registered) e.is_registered = 'Select whether your organisation is registered.';
    if (form.is_registered === 'yes' && !form.reg_number.trim()) e.reg_number = 'Enter the registration number.';
    if (!form.starting_year) e.starting_year = 'Select the starting year.';
    if (!EMAIL_RE.test(form.org_email.trim())) e.org_email = 'Enter the organisation email address.';
    if (!phoneOk(form.org_phone)) e.org_phone = 'Enter a 10-digit phone number.';
    if (!form.chairperson_name.trim()) e.chairperson_name = 'Enter the chairperson name.';
    if (!phoneOk(form.chairperson_phone)) e.chairperson_phone = 'Enter a 10-digit mobile number.';
    if (!EMAIL_RE.test(form.chairperson_email.trim())) e.chairperson_email = 'Enter a valid email address.';

    if (!form.poc_name.trim()) e.poc_name = 'Enter the name of the person we should contact.';
    if (!form.poc_designation.trim()) e.poc_designation = 'Enter their designation, e.g. President or Secretary.';
    if (!phoneOk(form.poc_phone)) e.poc_phone = 'Enter a 10-digit mobile number.';
    if (form.poc_email.trim() && !EMAIL_RE.test(form.poc_email.trim())) e.poc_email = 'Enter a valid email address.';

    if (extraPoc) {
      if (!extraPoc.name.trim()) e.extra_poc_name = 'Enter the additional contact name.';
      if (!extraPoc.designation.trim()) e.extra_poc_designation = 'Enter their designation.';
      if (!phoneOk(extraPoc.phone)) e.extra_poc_phone = 'Enter a 10-digit mobile number.';
      if (extraPoc.email.trim() && !EMAIL_RE.test(extraPoc.email.trim())) e.extra_poc_email = 'Enter a valid email address.';
    }

    if (!form.nodal_name.trim()) e.nodal_name = 'Enter the nodal person name.';
    if (!form.nodal_designation.trim()) e.nodal_designation = 'Enter the nodal person designation.';
    if (!phoneOk(form.nodal_phone)) e.nodal_phone = 'Enter a 10-digit mobile number.';
    if (form.nodal_email.trim() && !EMAIL_RE.test(form.nodal_email.trim())) e.nodal_email = 'Enter a valid email address.';

    if (extraNodal) {
      if (!extraNodal.name.trim()) e.extra_nodal_name = 'Enter the additional nodal person name.';
      if (!extraNodal.designation.trim()) e.extra_nodal_designation = 'Enter their designation.';
      if (!phoneOk(extraNodal.phone)) e.extra_nodal_phone = 'Enter a 10-digit mobile number.';
      if (extraNodal.email.trim() && !EMAIL_RE.test(extraNodal.email.trim())) e.extra_nodal_email = 'Enter a valid email address.';
    }

    if (!form.country) e.country = 'Select your country.';
    if (form.country === 'Other' && !form.custom_country.trim()) e.custom_country = 'Enter the country.';
    if (abroad && !form.nationality) e.nationality = 'Select nationality.';
    if (form.country === 'India' && !form.state) e.state = 'Select your state.';
    if (residency === 'india' && !form.home_district.trim()) e.home_district = 'Enter your district.';
    if (!form.district_id) e.district_id = 'Choose a district.';
    if (inChennai && !form.zone) e.zone = 'Choose the Chennai Corporation zone.';
    if (inChennai && !form.ward) e.ward = 'Choose the ward.';
    if (form.city.trim().length < 2) e.city = 'Enter your town or city.';
    if (abroad) {
      if (!/^[A-Za-z0-9 -]{3,10}$/.test(form.pincode.trim())) e.pincode = 'Enter your postal code.';
    } else if (!/^\d{6}$/.test(form.pincode.trim())) {
      e.pincode = 'PIN code must contain exactly 6 digits.';
    }
    if (form.address.trim().length < 5) e.address = 'Enter your street address.';

    if (form.interests.length === 0) e.interests = 'Choose at least one area of collaboration.';
    if (form.proposal.trim().length < 20) e.proposal = 'Describe your proposed initiative in a few sentences.';
    if (!['volunteer', 'membership'].includes(form.participation_type)) e.participation_type = 'Choose Volunteer or Membership.';
    if (form.password.length < 6) e.password = 'Password must be at least 6 characters.';
    if (form.confirm_password !== form.password) e.confirm_password = 'Passwords do not match.';

    // Keep unused helper reference silence-free if needed
    void intlPhoneOk;
    return e;
  };

  const focusField = name => {
    const el = document.getElementById(name === 'logo' ? 'collab-logo-button' : `collab-${name}`);
    el?.focus();
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const handleSubmit = async e => {
    e.preventDefault();
    setFormError('');
    const found = validate();
    setErrors(found);
    const orderedKeys = COLLAB_FIELDS.concat([
      'extra_poc_name', 'extra_poc_designation', 'extra_poc_phone', 'extra_poc_email',
      'extra_nodal_name', 'extra_nodal_designation', 'extra_nodal_phone', 'extra_nodal_email'
    ]);
    const first = orderedKeys.find(f => found[f]);
    if (first) {
      focusField(first);
      return;
    }

    setLoading(true);
    const { confirm_password: _, custom_country: __, ...body } = form;
    const resolvedCountry = form.country === 'Other' ? form.custom_country.trim() : form.country;
    const res = await api('/api/collab/register', {
      method: 'POST',
      timeoutMs: 30000,
      body: {
        ...body,
        residency,
        country: resolvedCountry,
        district_id: form.district_id ? Number(form.district_id) : null,
        zone: inChennai && form.zone ? Number(form.zone) : null,
        ward: inChennai && form.ward ? Number(form.ward) : null,
        assembly_constituency: inTN ? form.assembly_constituency : '',
        panchayat: inTN ? form.panchayat : '',
        years_running: yearsRunning,
        additional_pocs: extraPoc ? [extraPoc] : [],
        nodal_person: {
          name: form.nodal_name.trim(),
          designation: form.nodal_designation.trim(),
          phone: form.nodal_phone.trim(),
          email: form.nodal_email.trim().toLowerCase()
        },
        additional_nodal_persons: extraNodal ? [extraNodal] : [],
        logo,
        // The organisation email is the sign-in email
        email: body.org_email.trim().toLowerCase(),
        org_email: body.org_email.trim().toLowerCase(),
        chairperson_email: body.chairperson_email.trim().toLowerCase(),
        poc_email: body.poc_email.trim().toLowerCase(),
        nodal_email: body.nodal_email.trim().toLowerCase()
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
      // Organisations choosing Membership pay the ₹365 registration fee before reaching their portal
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
    <p id={`collab-${name}-error`} className="mt-1 text-xs font-medium text-status-no-answer">{errors[name]}</p>
  );

  const label = (name, text, required) => (
    <label htmlFor={`collab-${name}`} className="mb-1 block text-sm font-semibold text-neutral-ink">
      {text}{required && <span className="text-status-no-answer"> *</span>}
    </label>
  );

  const field = (name, text, props = {}, required = false) => (
    <div className={props.wide ? 'sm:col-span-2' : undefined}>
      {label(name, text, required)}
      <input
        id={`collab-${name}`}
        value={form[name]}
        onChange={e => set(name, props.phone ? cleanIndianPhone(e.target.value) : e.target.value)}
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
      {errorText(name)}
    </div>
  );

  const select = (name, text, choices, required = false, props = {}) => (
    <div className={props.wide ? 'sm:col-span-2' : undefined}>
      {label(name, text, required)}
      <select
        id={`collab-${name}`}
        value={form[name]}
        onChange={e => set(name, e.target.value)}
        aria-invalid={Boolean(errors[name])}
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

  const renderContactFields = (prefix, contact, onUpdate, requiredEmail = false) => (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        {label(`${prefix}_name`, 'Full name', true)}
        <input
          id={`collab-${prefix}_name`}
          type="text"
          value={contact.name}
          onChange={e => {
            onUpdate('name', e.target.value);
            if (errors[`${prefix}_name`]) setErrors(p => ({ ...p, [`${prefix}_name`]: undefined }));
          }}
          className={inputClass(errors[`${prefix}_name`])}
        />
        {errorText(`${prefix}_name`)}
      </div>
      <div>
        {label(`${prefix}_designation`, 'Designation', true)}
        <input
          id={`collab-${prefix}_designation`}
          type="text"
          placeholder="e.g. President, Secretary, Coordinator"
          value={contact.designation}
          onChange={e => {
            onUpdate('designation', e.target.value);
            if (errors[`${prefix}_designation`]) setErrors(p => ({ ...p, [`${prefix}_designation`]: undefined }));
          }}
          className={inputClass(errors[`${prefix}_designation`])}
        />
        {errorText(`${prefix}_designation`)}
      </div>
      <div>
        {label(`${prefix}_phone`, 'Mobile number', true)}
        <input
          id={`collab-${prefix}_phone`}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          placeholder="10-digit mobile number"
          value={contact.phone}
          onChange={e => {
            onUpdate('phone', cleanIndianPhone(e.target.value));
            if (errors[`${prefix}_phone`]) setErrors(p => ({ ...p, [`${prefix}_phone`]: undefined }));
          }}
          className={inputClass(errors[`${prefix}_phone`])}
        />
        {errorText(`${prefix}_phone`)}
      </div>
      <div>
        {label(`${prefix}_email`, 'Email', requiredEmail)}
        <input
          id={`collab-${prefix}_email`}
          type="email"
          value={contact.email}
          onChange={e => {
            onUpdate('email', e.target.value);
            if (errors[`${prefix}_email`]) setErrors(p => ({ ...p, [`${prefix}_email`]: undefined }));
          }}
          className={inputClass(errors[`${prefix}_email`])}
        />
        {errorText(`${prefix}_email`)}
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

        <div className="grid gap-4 sm:grid-cols-2">
          {field('organisation_name', 'Organisation name', { wide: true }, true)}
          {select('category', 'Type of organisation', ORG_TYPES)}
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
                    className="h-4 w-4 accent-brand-green"
                  />
                  <span className="text-sm font-semibold text-neutral-ink">{text}</span>
                </label>
              ))}
            </div>
            {errorText('is_registered')}
          </div>

          {form.is_registered === 'yes' && field('reg_number', 'Registration number', { wide: true }, true)}

          {field('org_email', 'Organisation email', { type: 'email', autoComplete: 'off', placeholder: 'office@organisation.org', hint: 'This is also your sign-in email. It cannot be changed later.' }, true)}
          {field('org_phone', 'Organisation phone', { type: 'tel', inputMode: 'numeric', phone: true, autoComplete: 'tel-national', placeholder: '10-digit number' }, true)}
          {field('website', 'Website', { type: 'url', placeholder: 'https://', wide: true })}
          {select('volunteer_strength', 'People who could take part', VOLUNTEER_STRENGTH_OPTIONS, false, { wide: true })}

          <div className="sm:col-span-2 border-t border-brand-green-tint pt-4 mt-1">
            <h3 className="text-sm font-bold text-brand-green-dark">Chairperson details</h3>
          </div>
          {field('chairperson_name', 'Chairperson name', { wide: true }, true)}
          {field('chairperson_phone', 'Chairperson phone number', { type: 'tel', inputMode: 'numeric', phone: true, autoComplete: 'tel-national', placeholder: '10-digit number' }, true)}
          {field('chairperson_email', 'Chairperson email', { type: 'email' }, true)}
        </div>
      </section>

      <section className={section}>
        <div>
          <h2 className={heading}>Point of Contact &amp; Nodal Person</h2>
          <p className="text-sm font-medium text-neutral-700 mt-0.5">A person with authority in the organisation, such as the President, Secretary, Principal or CSR Head, along with your nodal coordinator.</p>
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-brand-green-dark">Point of Contact</h3>
            {!extraPoc ? (
              <button
                type="button"
                onClick={() => setExtraPoc(EMPTY_CONTACT())}
                className="inline-flex min-h-tap items-center rounded-lg border border-brand-green/40 bg-white px-3 py-1.5 text-xs font-bold text-brand-green hover:bg-brand-green-tint"
              >
                + Add another Point of Contact
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setExtraPoc(null)}
                className="text-xs font-semibold text-rose-600 hover:text-rose-800"
              >
                Remove extra Point of Contact
              </button>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {field('poc_name', 'Full name', { autoComplete: 'name' }, true)}
            {field('poc_designation', 'Designation', { placeholder: 'e.g. President, Secretary' }, true)}
            {field('poc_phone', 'Mobile number', { type: 'tel', inputMode: 'numeric', phone: true, autoComplete: 'tel-national', placeholder: '10-digit number' }, true)}
            {field('poc_email', 'Email', { type: 'email', autoComplete: 'email' })}
          </div>

          {extraPoc && (
            <div className="rounded-xl border border-brand-green-tint bg-neutral-bg/50 p-4 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-brand-green-dark">Additional Point of Contact</p>
              {renderContactFields(
                'extra_poc',
                extraPoc,
                (k, v) => setExtraPoc(prev => ({ ...prev, [k]: v }))
              )}
            </div>
          )}
        </div>

        <div className="space-y-4 border-t border-brand-green-tint pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-brand-green-dark">Nodal Person</h3>
            {!extraNodal ? (
              <button
                type="button"
                onClick={() => setExtraNodal(EMPTY_CONTACT())}
                className="inline-flex min-h-tap items-center rounded-lg border border-brand-green/40 bg-white px-3 py-1.5 text-xs font-bold text-brand-green hover:bg-brand-green-tint"
              >
                + Add another Nodal Person
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setExtraNodal(null)}
                className="text-xs font-semibold text-rose-600 hover:text-rose-800"
              >
                Remove extra Nodal Person
              </button>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {field('nodal_name', 'Full name', {}, true)}
            {field('nodal_designation', 'Designation', { placeholder: 'e.g. Coordinator, Faculty Advisor' }, true)}
            {field('nodal_phone', 'Mobile number', { type: 'tel', inputMode: 'numeric', phone: true, autoComplete: 'tel-national', placeholder: '10-digit number' }, true)}
            {field('nodal_email', 'Email', { type: 'email' })}
          </div>

          {extraNodal && (
            <div className="rounded-xl border border-brand-green-tint bg-neutral-bg/50 p-4 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-brand-green-dark">Additional Nodal Person</p>
              {renderContactFields(
                'extra_nodal',
                extraNodal,
                (k, v) => setExtraNodal(prev => ({ ...prev, [k]: v }))
              )}
            </div>
          )}
        </div>
      </section>

      <section className={section}>
        <div>
          <h2 className={heading}>Location</h2>
          <p className="text-sm font-medium text-neutral-700 mt-0.5">
            {inTN ? 'Location mapping for taluk and district coordination' : 'Your address, and the Tamil Nadu district you would like to collaborate with'}
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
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

          <div>
            {label('district_id', inTN ? 'Native District' : 'Tamil Nadu district to collaborate with', true)}
            <DistrictSelect
              id="collab-district_id"
              invalid={Boolean(errors.district_id)}
              value={form.district_id}
              onChange={e => set('district_id', e.target.value)}
            />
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
              {field('panchayat', 'Panchayat / Ward')}
            </>
          )}

          {field('city', 'Town / City', { placeholder: 'Enter your town or city', autoComplete: 'address-level2' }, true)}
          {field('pincode', abroad ? 'Postal Code' : 'PIN Code', {
            inputMode: abroad ? 'text' : 'numeric',
            maxLength: abroad ? 10 : 6,
            autoComplete: 'postal-code',
            hint: abroad ? 'As used in your country.' : 'Exactly 6 digits (numbers only).'
          }, true)}
          <div className="sm:col-span-2">
            {label('address', 'Street Address', true)}
            <textarea
              id="collab-address"
              rows={2}
              value={form.address}
              onChange={e => set('address', e.target.value)}
              aria-invalid={Boolean(errors.address)}
              autoComplete="street-address"
              placeholder="Door No, Street Name, Locality"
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
            value={form.proposal}
            onChange={e => set('proposal', e.target.value)}
            aria-invalid={Boolean(errors.proposal)}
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
                <p className="font-bold text-brand-green-dark mb-1">Membership — Birthday Tree Plantation &amp; Official Partner Benefits</p>
                <p className="text-neutral-700 leading-relaxed text-xs sm:text-sm">
                  As an official TNV Member Organisation (₹365/year), a sapling is planted in honour of your birthday/anniversary, and you receive full partner recognition, verified certificates, and priority collaborative programmes.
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
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <p className="mb-1.5 block font-semibold text-neutral-ink" id="collab-signin-label">Sign-in email</p>
            <div aria-labelledby="collab-signin-label" className="flex min-h-tap items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-100 px-3 py-2.5 text-neutral-700">
              <svg aria-hidden="true" className="h-4 w-4 shrink-0 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
              <span className="truncate">{form.org_email.trim().toLowerCase() || 'Same as the organisation email above'}</span>
            </div>
            <p className="mt-1 text-xs text-neutral-muted">Fixed to the organisation email and cannot be changed.</p>
          </div>
          <div>
            {label('password', 'Password', true)}
            <PasswordInput id="collab-password" value={form.password} onChange={e => set('password', e.target.value)} invalid={Boolean(errors.password)} autoComplete="new-password" />
            {errorText('password')}
          </div>
          <div>
            {label('confirm_password', 'Confirm password', true)}
            <PasswordInput id="collab-confirm_password" value={form.confirm_password} onChange={e => set('confirm_password', e.target.value)} invalid={Boolean(errors.confirm_password)} autoComplete="new-password" />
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
  const initialType = !adminMode && TYPES.includes(searchParams.get('type')) ? searchParams.get('type') : 'individual';
  const [regType, setRegType] = useState(initialType);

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
      address: '', district_id: '', zone: '', ward: '', assembly_constituency: '', panchayat: '', pincode: '',
      wing_to_join: '', department: '', mode_of_work: '', mode_of_work_list: [], availability_days: '', availability_hours: '', preferred_designation: '',
      participation_type: '',
      past_field_work: [], skills: [], previous_works: '', aadhaarNumber: '', aadhaar: '', id_consent: false, ngo_id: '', password: '', confirm_password: ''
    }
  });

  // Watch form fields for dynamic dependencies
  const watchedDistrictId = watch('district_id');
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
  const watchedSkills = watch('skills') || [];
  const watchedPrevWorks = watch('previous_works') || '';
  const watchedZone = watch('zone');
  const watchedOrgName = watch('organization_name') || '';
  const watchedNgoId = watch('ngo_id') || '';
  const inChennai = inTN && isChennai(watchedDistrictId);
  const chennaiWards = useMemo(() => wardsForZone(watchedZone), [watchedZone]);
  const [skillInput, setSkillInput] = useState('');
  const [showSkillDropdown, setShowSkillDropdown] = useState(false);
  const skillsBoxRef = useRef(null);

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

  // Zone and ward only apply to Chennai; a new zone needs a new ward
  useEffect(() => {
    if (!inChennai) {
      setValue('zone', '');
      setValue('ward', '');
    }
  }, [inChennai]);
  useEffect(() => {
    setValue('ward', '');
  }, [watchedZone]);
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

  // Word count for previous works
  const previousWorksWordCount = useMemo(() => {
    const trimmed = watchedPrevWorks.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).filter(Boolean).length;
  }, [watchedPrevWorks]);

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

    const { confirm_password: _, custom_country: __, ...payload } = values;

    const pastArr = Array.isArray(payload.past_field_work) ? payload.past_field_work : [];
    const skillsArr = Array.isArray(payload.skills) ? payload.skills : [];
    const derivedPrevExperience = (payload.previous_works && payload.previous_works.trim())
      ? payload.previous_works.trim()
      : (pastArr.length ? (pastArr.includes('Fresher') ? 'Fresher' : pastArr.join(', ')) : 'Fresher');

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
        registration_type: isClub ? 'club' : 'volunteer',
        participation_type: payload.participation_type || 'volunteer',
        aadhaarNumber: abroad ? undefined : (payload.aadhaarNumber || payload.aadhaar),
        aadhaar: abroad ? undefined : (payload.aadhaarNumber || payload.aadhaar),
        passport_number: abroad ? (payload.passport_number || '').replace(/\s/g, '').toUpperCase() : undefined,
        assembly_constituency: inTN ? payload.assembly_constituency : null,
        panchayat: inTN ? payload.panchayat : null,
        preferred_designation: payload.willing_to_lead === 'yes' ? 'Willing to lead' : null,
        district_id: Number(payload.district_id),
        zone: payload.zone ? Number(payload.zone) : null,
        ward: payload.ward ? Number(payload.ward) : null,
        ngo_id: payload.ngo_id || null,
        past_field_work: pastArr,
        previous_experience: derivedPrevExperience,
        previous_works: derivedPrevExperience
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

  return (
    <section className="bg-neutral-bg py-8 sm:py-12 antialiased">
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

              {/* Tamil Nadu district: home district, or the one they will volunteer with */}
              <FormField
                id="district_id"
                label={inTN ? 'Native District *' : 'Tamil Nadu district to volunteer with *'}
                hint={inTN ? 'Determines your district volunteer WhatsApp chapter.' : 'Your TNV ID and district WhatsApp group come from this district. Choose your native district if you have one.'}
                error={errors.district_id?.message}
              >
                {a => <DistrictSelect {...a} invalid={!!errors.district_id} {...register('district_id')} />}
              </FormField>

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

                {/* Panchayat / Ward */}
                <FormField id="panchayat" label="Panchayat / Ward" error={errors.panchayat?.message}>
                  {a => (
                    <input
                      {...a}
                      type="text"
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
                )}
              </FormField>

              {/* Street Address - Mandatory for all */}
              <FormField id="address" label="Street Address *" error={errors.address?.message} className="sm:col-span-2">
                {a => (
                  <textarea
                    {...a}
                    rows={2}
                    autoComplete="street-address"
                    placeholder="Door No, Street Name, Locality"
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
              <div className="col-span-full">
                <label htmlFor="past_field_work" className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-neutral-ink">
                  <span>Past Field Work Experience * <span className="font-normal text-neutral-600">(select all that apply)</span></span>
                  <span className="text-xs font-semibold text-brand-green">TNV Central Registry Options</span>
                </label>
                <PastFieldWorkSelect
                  departments={options.past_field_work_departments}
                  value={watchedPastFieldWork}
                  onChange={(next) => setValue('past_field_work', next, { shouldValidate: true, shouldDirty: true })}
                  error={errors.past_field_work?.message}
                />
                <p className="mt-1.5 text-sm font-medium text-neutral-700">
                  Choose &ldquo;Fresher&rdquo; if you are new to volunteering, or select the specific initiatives and focus areas you have worked on.
                </p>
              </div>

              {/* Previous Experience (Optional) */}
              <FormField
                id="previous_works"
                label={isVolunteer ? 'Previous Experience' : 'Additional Field Work Details (Optional)'}
                hint={previousWorksWordCount > 0 ? `Word count: ${previousWorksWordCount} words (max 150 words)` : (isVolunteer ? 'e.g., any volunteer work done by you' : 'Optional: mention past organizations, NSS units, or specific campaigns.')}
                error={errors.previous_works?.message}
                className="col-span-full"
              >
                {a => (
                  <textarea
                    {...a}
                    rows={2}
                    placeholder={isVolunteer ? 'e.g., any volunteer work done by you' : undefined}
                    className={inputClass(errors.previous_works)}
                    {...register('previous_works')}
                  />
                )}
              </FormField>

              {/* Skills Tag Input (Technical, Non-Technical & Volunteer-Based) */}
              <div className="col-span-full">
                <label htmlFor="skills-input" className="mb-1.5 block text-sm font-semibold text-neutral-ink">
                  Skills <span className="font-medium text-sm text-neutral-700">(Type a skill and press Enter, or pick from suggestions)</span>
                </label>
                {watchedSkills.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {watchedSkills.map(skill => (
                      <span
                        key={skill}
                        className="inline-flex items-center gap-1 rounded-full bg-brand-green-tint px-3 py-1 text-xs font-semibold text-brand-green-dark border border-brand-green/25"
                      >
                        {skill}
                        <button
                          type="button"
                          onClick={() => setValue('skills', watchedSkills.filter(s => s !== skill), { shouldDirty: true })}
                          aria-label={`Remove ${skill}`}
                          className="ml-0.5 text-brand-green-dark/70 hover:text-rose-600 font-bold"
                        >
                          &times;
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div ref={skillsBoxRef} className="relative flex gap-2">
                  <input
                    id="skills-input"
                    type="text"
                    value={skillInput}
                    onFocus={() => setShowSkillDropdown(true)}
                    onChange={e => {
                      setSkillInput(e.target.value);
                      setShowSkillDropdown(true);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        const val = skillInput.replace(/,$/, '').trim();
                        if (val && !watchedSkills.some(s => s.toLowerCase() === val.toLowerCase())) {
                          setValue('skills', [...watchedSkills, val], { shouldDirty: true });
                        }
                        setSkillInput('');
                      } else if (e.key === 'Escape') {
                        setShowSkillDropdown(false);
                      }
                    }}
                    placeholder="e.g. Web Development, First Aid, Public Speaking, Video Editing..."
                    className={inputClass(errors.skills)}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = skillInput.trim();
                      if (val && !watchedSkills.some(s => s.toLowerCase() === val.toLowerCase())) {
                        setValue('skills', [...watchedSkills, val], { shouldDirty: true });
                      }
                      setSkillInput('');
                    }}
                    className="shrink-0 rounded-lg border border-brand-green/40 bg-white px-4 text-xs font-bold text-brand-green hover:bg-brand-green-tint min-h-tap"
                  >
                    Add
                  </button>
                  {showSkillDropdown && (
                    <div className="absolute left-0 right-16 top-full z-20 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-neutral-200 bg-white p-2 shadow-xl space-y-1">
                      {SKILL_SUGGESTIONS.filter(s =>
                        isVolunteer
                          ? (!skillInput.trim() || s.toLowerCase().includes(skillInput.trim().toLowerCase()))
                          : (!watchedSkills.some(existing => existing.toLowerCase() === s.toLowerCase()) &&
                             (!skillInput.trim() || s.toLowerCase().includes(skillInput.trim().toLowerCase())))
                      ).map(s => {
                        const selected = watchedSkills.some(existing => existing.toLowerCase() === s.toLowerCase());
                        return (
                          <button
                            key={s}
                            type="button"
                            onClick={() => {
                              if (isVolunteer) {
                                const next = selected
                                  ? watchedSkills.filter(existing => existing.toLowerCase() !== s.toLowerCase())
                                  : [...watchedSkills, s];
                                setValue('skills', next, { shouldDirty: true });
                              } else {
                                setValue('skills', [...watchedSkills, s], { shouldDirty: true });
                                setSkillInput('');
                              }
                            }}
                            className={`flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-base transition-colors ${
                              selected
                                ? 'bg-brand-green-tint font-bold text-brand-green-dark'
                                : 'font-medium text-neutral-800 hover:bg-brand-green-tint/50 hover:text-brand-green-dark'
                            }`}
                          >
                            {isVolunteer ? (
                              <span
                                className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${
                                  selected ? 'border-brand-green' : 'border-neutral-400'
                                }`}
                              >
                                {selected && <span className="h-2.5 w-2.5 rounded-full bg-brand-green" />}
                              </span>
                            ) : null}
                            <span>{isVolunteer ? s : `+ ${s}`}</span>
                          </button>
                        );
                      })}
                      {SKILL_SUGGESTIONS.filter(s =>
                        isVolunteer
                          ? (!skillInput.trim() || s.toLowerCase().includes(skillInput.trim().toLowerCase()))
                          : (!watchedSkills.some(existing => existing.toLowerCase() === s.toLowerCase()) &&
                             (!skillInput.trim() || s.toLowerCase().includes(skillInput.trim().toLowerCase())))
                      ).length === 0 && (
                        <p className="px-4 py-3 text-sm text-neutral-600">Press Enter or click Add to add &ldquo;{skillInput.trim()}&rdquo;</p>
                      )}
                    </div>
                  )}
                </div>
                <p className="mt-1.5 text-sm font-medium text-neutral-700">
                  Includes technical, creative/non-technical, and field volunteering skills.
                </p>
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
              <fieldset className="min-w-0" aria-describedby={errors.willing_to_lead ? 'willing_to_lead-error' : 'willing_to_lead-hint'}>
                <legend className="mb-1.5 block font-semibold text-neutral-ink">Willing to lead? *</legend>
                <div className="flex flex-col-reverse gap-3 sm:flex-row">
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
                        <p className="font-bold text-brand-green-dark mb-1">Membership — Birthday Tree Plantation &amp; Official ID</p>
                        <p className="text-neutral-700 leading-relaxed text-xs sm:text-sm">
                          As an official TNV Member (₹365/year), a sapling is planted in your name to celebrate your birthday, and you receive your verified Volunteer ID Card, official Appointment Letter, priority leadership opportunities, and full member portal benefits.
                        </p>
                      </div>
                    </div>
                  </div>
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
