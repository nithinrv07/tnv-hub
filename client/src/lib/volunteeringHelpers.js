export const REQUIRE_MOTIVATION_FOR_FRESHER = true;
export const MAX_EXPERIENCE_WORDS = 150;
export const MAX_MOTIVATION_WORDS = 150;
export const MAX_INITIATIVE_WORDS = 100;
export const MAX_SKILLS = 20;
export const SKILL_MIN_LEN = 2;
export const SKILL_MAX_LEN = 40;

export const SKILL_LEVELS = ['Familiar', 'Confident', 'Strong'];

export const LEADERSHIP_EXPERIENCE_OPTIONS = [
  'Led formal team/club/event',
  'Coordinated informal groups',
  'First time — eager to learn'
];

export const LEADERSHIP_AREAS_OPTIONS = [
  'Event Coordination',
  'District / Community Outreach',
  'Youth & Student Teams',
  'Disaster Relief / Field Ops',
  'Media & Documentation',
  'Partnerships / Mobilization'
];

export const LEADERSHIP_TEAM_SIZE_OPTIONS = [
  '2–5 members',
  '6–15 members',
  '15+ members'
];

// Categorized suggestions: non-technical & service strengths lead first
export const SKILL_GROUPS = [
  {
    category: 'Community & Service',
    items: [
      'Community Outreach',
      'Tree Plantation & Ecology',
      'Waste Management',
      'Blood Camp Coordination',
      'Animal Welfare',
      'Fundraising'
    ]
  },
  {
    category: 'Leadership & Operations',
    items: [
      'Event Management',
      'Project Management',
      'Crowd & Logistics Management',
      'Public Speaking',
      'Accounting & Finance',
      'Legal Aid & Compliance'
    ]
  },
  {
    category: 'Education & Mentoring',
    items: [
      'Teaching & Mentoring',
      'Youth Mobilization',
      'Counseling & Mental Health'
    ]
  },
  {
    category: 'Health, Relief & Safety',
    items: [
      'First Aid & CPR',
      'Disaster Relief & Rescue',
      'Medical Camp Support'
    ]
  },
  {
    category: 'Sports & Youth',
    items: [
      'Sports Coaching & Fitness',
      'NCC / NSS Leadership',
      'Team Building & Games'
    ]
  },
  {
    category: 'Creative & Communication',
    items: [
      'Communication & PR',
      'Translation & Tamil Typing',
      'Documentation & Reporting',
      'Content Writing',
      'Photography',
      'Video Editing',
      'Graphic Design',
      'Social Media Management'
    ]
  },
  {
    category: 'Technology & Digital',
    items: [
      'Web Development',
      'Mobile App Development',
      'UI/UX Design',
      'Data Analysis',
      'Python / Coding',
      'Database Management',
      'IT & Tech Support',
      'GIS Mapping',
      'Automation & AI Tools',
      'Cybersecurity'
    ]
  }
];

export const SKILL_SUGGESTIONS = SKILL_GROUPS.flatMap(g => g.items);

const WORD_TOKEN_HAS_ALNUM = /[a-zA-Z0-9\u0B80-\u0BFF]/;

/**
 * Splits text on whitespace and keeps only tokens containing alphanumeric or Tamil letters
 * so standalone pipes (`|`), hyphens (`---`), or extra spaces do not inflate word counts.
 */
export function tokenizeWords(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return [];
  return trimmed.split(/\s+/).filter(token => WORD_TOKEN_HAS_ALNUM.test(token));
}

export function countWords(text) {
  return tokenizeWords(text).length;
}

export function formatWordCount(count) {
  const n = Number.isFinite(Number(count)) ? Number(count) : 0;
  return `${n} ${n === 1 ? 'word' : 'words'}`;
}

/**
 * Clamps typed or pasted text cleanly at `maxWords` valid word tokens.
 */
export function clampToMaxWords(text, maxWords = MAX_EXPERIENCE_WORDS) {
  const raw = String(text || '');
  const tokenRegex = /\S+/g;
  let count = 0;
  let cutIndex = raw.length;
  let match;
  while ((match = tokenRegex.exec(raw)) !== null) {
    if (WORD_TOKEN_HAS_ALNUM.test(match[0])) {
      count += 1;
      if (count === maxWords) {
        cutIndex = match.index + match[0].length;
      } else if (count > maxWords) {
        return {
          value: raw.slice(0, cutIndex),
          wordCount: maxWords,
          truncated: true
        };
      }
    }
  }
  return {
    value: raw,
    wordCount: count,
    truncated: false
  };
}

export function sanitizeSkillTag(raw) {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '')
    .replace(/,+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function addUniqueSkill(currentSkills = [], rawSkill = '') {
  const tag = sanitizeSkillTag(rawSkill);
  if (!tag) return { ok: false, error: '' };
  if (tag.length < SKILL_MIN_LEN || tag.length > SKILL_MAX_LEN) {
    return { ok: false, error: `Each skill must be ${SKILL_MIN_LEN}–${SKILL_MAX_LEN} characters.` };
  }
  if (!WORD_TOKEN_HAS_ALNUM.test(tag)) {
    return { ok: false, error: 'Skill must include letters or numbers.' };
  }
  if (currentSkills.some(s => String(s).toLowerCase() === tag.toLowerCase())) {
    return { ok: false, error: 'Skill already added.' };
  }
  if (currentSkills.length >= MAX_SKILLS) {
    return { ok: false, error: `You can add up to ${MAX_SKILLS} skills.` };
  }
  return { ok: true, skills: [...currentSkills, tag], tag };
}
