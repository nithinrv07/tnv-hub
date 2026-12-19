/**
 * TNV Hub Portal - Live Supabase Bridge
 * 
 * Automatically activates when SUPABASE_URL and SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY
 * are provided in the environment or .env file.
 * 
 * Directly interacts with:
 * - Supabase Auth (GoTrue API)
 * - Supabase PostgREST (Tables & Views)
 * - Supabase Database RPCs (username_available, email_available, my_links, generate_receipt_no, etc.)
 * - Supabase Storage (receipts private bucket)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Auto-load .env if present
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  envContent.split(/\r?\n/).forEach(line => {
    line = line.trim();
    if (!line || line.startsWith('#')) return;
    const eqIdx = line.indexOf('=');
    if (eqIdx !== -1) {
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  });
}

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
// Real ID numbers (a Supabase project) must use a secret key; the built-in one is only for local demo data
if (!process.env.AADHAAR_ENCRYPTION_KEY && process.env.SUPABASE_URL) {
  throw new Error('AADHAAR_ENCRYPTION_KEY must be set when SUPABASE_URL is configured.');
}
const SECRET_KEY = process.env.AADHAAR_ENCRYPTION_KEY || 'tnv_phase1_super_secret_encryption_key_2026';
// Older keys, comma-separated, that can still unlock Aadhaar numbers saved before a key
// change (AADHAAR_ENCRYPTION_KEY_PREVIOUS). New numbers are always locked with SECRET_KEY.
const PREVIOUS_SECRET_KEYS = String(process.env.AADHAAR_ENCRYPTION_KEY_PREVIOUS || '')
  .split(',').map(k => k.trim()).filter(k => k && k !== SECRET_KEY);

function isConfigured() {
  return Boolean(SUPABASE_URL && (SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY));
}

function getServiceHeaders() {
  return {
    'apikey': SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY,
    'Authorization': `Bearer ${SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY}`,
    'Content-Type': 'application/json'
  };
}

function getAnonHeaders() {
  return {
    'apikey': SUPABASE_ANON_KEY || SUPABASE_SERVICE_ROLE_KEY,
    'Authorization': `Bearer ${SUPABASE_ANON_KEY || SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json'
  };
}

function getUserHeaders(jwt) {
  return {
    'apikey': SUPABASE_ANON_KEY || SUPABASE_SERVICE_ROLE_KEY,
    'Authorization': `Bearer ${jwt}`,
    'Content-Type': 'application/json'
  };
}

// AES-256-GCM Aadhaar Encryption (Same algorithm as Edge Functions & SQL)
function encryptAadhaar(aadhaarPlain) {
  const clean = aadhaarPlain.replace(/[\s-]/g, '');
  const keyBytes = crypto.createHash('sha256').update(SECRET_KEY).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes, iv);

  let encrypted = cipher.update(clean, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');

  return {
    aadhaar_enc: `${iv.toString('hex')}:${encrypted}${authTag}`,
    aadhaar_last4: clean.slice(-4)
  };
}

// AES-256-GCM Aadhaar Decryption (Matches Edge Function & testDecrypt)
function decryptAadhaar(aadhaarEnc) {
  if (!aadhaarEnc || typeof aadhaarEnc !== 'string') return '';
  const parts = aadhaarEnc.split(':');
  if (parts.length !== 2) return '';
  const iv = Buffer.from(parts[0], 'hex');
  const raw = Buffer.from(parts[1], 'hex');
  if (raw.length < 16) return '';
  const tag = raw.subarray(raw.length - 16);
  const ciphertext = raw.subarray(0, raw.length - 16);
  // Try the current key, then any previous ones. A number none of them can unlock
  // comes back empty (the last 4 digits are still stored separately).
  for (const key of [SECRET_KEY, ...PREVIOUS_SECRET_KEYS]) {
    try {
      const keyBytes = crypto.createHash('sha256').update(key).digest();
      const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes, iv);
      decipher.setAuthTag(tag);
      let dec = decipher.update(ciphertext, null, 'utf8');
      dec += decipher.final('utf8');
      return dec;
    } catch (_e) { /* wrong key: try the next one */ }
  }
  return '';
}


/**
 * 1. Ping Supabase
 */
async function pingSupabase() {
  if (!isConfigured()) return { ok: false, error: 'Supabase credentials not configured in environment' };
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/districts?select=id&limit=1`, {
      headers: getAnonHeaders()
    });
    return { ok: res.ok, status: res.status, statusText: res.statusText };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * 2. Fetch 38 Districts from Supabase table
 */
async function getDistricts() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/districts?select=*&order=id.asc`, {
    headers: getAnonHeaders()
  });
  if (!res.ok) {
    throw new Error(`Supabase districts error: ${res.statusText}`);
  }
  return await res.json();
}

/**
 * 3. Live Username Availability RPC
 */
async function checkUsernameAvailable(username) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/username_available`, {
    method: 'POST',
    headers: getAnonHeaders(),
    body: JSON.stringify({ u: username })
  });
  if (!res.ok) {
    throw new Error(`Supabase username_available RPC error: ${res.statusText}`);
  }
  return await res.json();
}

/**
 * 4. Live Email Availability RPC
 */
async function checkEmailAvailable(email) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/email_available`, {
    method: 'POST',
    headers: getAnonHeaders(),
    body: JSON.stringify({ e: email })
  });
  if (!res.ok) {
    throw new Error(`Supabase email_available RPC error: ${res.statusText}`);
  }
  return await res.json();
}

/**
 * 5. Register Volunteer in Supabase Auth & Profiles table
 */
async function registerUser(payload) {
  const email = payload.email.trim().toLowerCase();
  const username = payload.username.trim();
  const password = payload.password;

  // 1. Check duplicate username
  const uAvail = await checkUsernameAvailable(username);
  if (!uAvail) {
    return { error: 'Username is already taken. Please choose another username.', field: 'username', status: 409 };
  }

  // 2. Check duplicate email
  const eAvail = await checkEmailAvailable(email);
  if (!eAvail) {
    return { error: 'This email address is already registered. Only one account can be created per email ID.', field: 'email', status: 409 };
  }

  // 3. Create user in Supabase Auth (admin API)
  const authRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: getServiceHeaders(),
    body: JSON.stringify({
      email: email,
      password: password,
      email_confirm: true,
      user_metadata: {
        username: username,
        full_name: payload.full_name.trim()
      }
    })
  });

  const authData = await authRes.json();
  if (!authRes.ok || !authData?.id) {
    return { error: authData?.message || 'Authentication user creation failed', status: 400 };
  }

  const userId = authData.id;

  try {
    // 4. Encrypt Aadhaar
    const { aadhaar_enc, aadhaar_last4 } = payload.aadhaar
      ? encryptAadhaar(payload.aadhaar) : { aadhaar_enc: null, aadhaar_last4: null };

    // 5. Insert profile record
    const profileRow = {
      id: userId,
      username: username,
      full_name: payload.full_name.trim(),
      email: email,
      phone: payload.phone.replace(/[\s-]/g, ''),
      address: payload.address.trim(),
      district_id: payload.district_id,
      aadhaar_enc: aadhaar_enc,
      aadhaar_last4: aadhaar_last4,
      status: 'pending',
      role: null,
      membership_paid: false,
      dob: payload.dob || null,
      gender: payload.gender || null,
      marital_status: payload.marital_status || null,
      father_or_husband_name: payload.father_or_husband_name || null,
      category: payload.category || payload.affiliation || null,
      affiliation: payload.affiliation || payload.category || null,
      organization_name: payload.organization_name || null,
      work_study_status: payload.work_study_status || null,
      employer_name: payload.employer_name || null,
      company_area: payload.company_area || null,
      blood_group: payload.blood_group || null,
      occupation: payload.occupation || null,
      assembly_constituency: payload.assembly_constituency || null,
      panchayat: payload.panchayat || null,
      previous_experience: payload.previous_experience || null,
      past_field_work: Array.isArray(payload.past_field_work) ? payload.past_field_work : (payload.past_field_work ? [payload.past_field_work] : []),
      wing_to_join: payload.wing_to_join || null,
      department: payload.department || null,
      mode_of_work: payload.mode_of_work || null,
      pincode: payload.pincode || null,
      preferred_designation: payload.preferred_designation || null,
      photo_path: payload.photo_path || null,
      participation_type: payload.participation_type || null,
      tree_dedication: payload.tree_dedication || null,
      volunteering_district: payload.volunteering_district || null,
      native_same_as_volunteering: payload.native_same_as_volunteering !== false,
      native_state: payload.native_state || null,
      native_district: payload.native_district || null,
      motivation: payload.motivation || null,
      willing_to_lead: typeof payload.willing_to_lead === 'boolean' ? payload.willing_to_lead : null,
      leadership_experience: payload.leadership_experience || null,
      leadership_areas: Array.isArray(payload.leadership_areas) ? payload.leadership_areas : [],
      leadership_team_size: payload.leadership_team_size || null,
      leadership_initiative: payload.leadership_initiative || null,
      skills: Array.isArray(payload.skills) ? payload.skills : [],
      skill_levels: payload.skill_levels && typeof payload.skill_levels === 'object' ? payload.skill_levels : {}
    };

    const profileRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles`, {
      method: 'POST',
      headers: {
        ...getServiceHeaders(),
        'Prefer': 'return=representation'
      },
      body: JSON.stringify(profileRow)
    });

    if (!profileRes.ok) {
      const errBody = await profileRes.text();
      throw new Error(`Profile insert failed: ${errBody}`);
    }

    const createdProfiles = await profileRes.json();
    const publicProfile = createdProfiles[0];

    // 6. Insert notification for admin queue
    await fetch(`${SUPABASE_URL}/rest/v1/notifications`, {
      method: 'POST',
      headers: getServiceHeaders(),
      body: JSON.stringify({
        kind: 'new_registration',
        profile_id: userId,
        read: false
      })
    }).catch(e => console.error('Notification log error:', e));

    // 7. Sign in via GoTrue to get active user JWT session
    const tokenRes = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: getAnonHeaders(),
      body: JSON.stringify({ email: email, password: password })
    });
    const sessionData = await tokenRes.json();

    const { aadhaar_enc: _, ...safeProfile } = publicProfile || profileRow;

    return {
      success: true,
      status: 201,
      message: 'Registration successful. Application is under review.',
      user: { id: userId, email: email, username: username },
      session: sessionData?.access_token ? {
        access_token: sessionData.access_token,
        refresh_token: sessionData.refresh_token,
        token_type: 'bearer',
        expires_in: sessionData.expires_in || 3600
      } : null,
      profile: safeProfile
    };

  } catch (err) {
    // Rollback: delete Auth user if profile insertion failed
    await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
      method: 'DELETE',
      headers: getServiceHeaders()
    }).catch(delErr => console.error('Rollback error:', delErr));

    return { error: err.message, status: 500 };
  }
}

/**
 * 6. Login via Supabase Auth (Username -> email -> GoTrue sign in)
 */
async function loginUser(username, password) {
  // 1. Members sign in with their email; older accounts may still use a username,
  //    which login_email_for resolves to the email
  const identifier = username.trim();
  let email = null;
  if (identifier.includes('@')) {
    email = identifier.toLowerCase();
  } else {
    const emailRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/login_email_for`, {
      method: 'POST',
      headers: getAnonHeaders(),
      body: JSON.stringify({ username: identifier })
    });
    email = await emailRes.json();
  }
  if (!email) {
    return { error: 'Invalid email or password.', status: 401 };
  }

  // 2. Authenticate with Supabase Auth
  const tokenRes = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: getAnonHeaders(),
    body: JSON.stringify({ email: email, password: password })
  });

  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData?.access_token) {
    return { error: 'Invalid email or password.', status: 401 };
  }

  // 3. Load user's profile
  const profileRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles_public?id=eq.${tokenData.user.id}&limit=1`, {
    headers: getUserHeaders(tokenData.access_token)
  });

  const profiles = await profileRes.json();
  const profile = profiles && profiles[0];
  if (profile) profile.blocked = await isProfileBlocked(profile.id);

  return {
    success: true,
    status: 200,
    message: 'Sign in successful',
    session: {
      access_token: tokenData.access_token,
      refresh_token: tokenData.refresh_token,
      token_type: 'bearer',
      expires_in: tokenData.expires_in || 3600
    },
    profile: profile || { id: tokenData.user.id, email: email, username: username }
  };
}

/**
 * 6b. Refresh user session via Supabase refresh token
 */
async function refreshSession(refreshToken) {
  if (!isConfigured() || !refreshToken) return null;
  try {
    const tokenRes = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: getAnonHeaders(),
      body: JSON.stringify({ refresh_token: refreshToken })
    });
    if (!tokenRes.ok) return [400, 401, 403].includes(tokenRes.status) ? null : { unavailable: true };
    const tokenData = await tokenRes.json();
    if (!tokenData || !tokenData.access_token) return { unavailable: true };

    let profile = null;
    if (tokenData.user && tokenData.user.id) {
      const profileRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles_public?id=eq.${tokenData.user.id}&limit=1`, {
        headers: getUserHeaders(tokenData.access_token)
      });
      if (profileRes.ok) {
        const profiles = await profileRes.json();
        profile = profiles && profiles[0];
        if (profile) profile.blocked = await isProfileBlocked(profile.id);
      }
    }

    return {
      success: true,
      session: {
        access_token: tokenData.access_token,
        refresh_token: tokenData.refresh_token,
        token_type: 'bearer',
        expires_in: tokenData.expires_in || 3600
      },
      profile: profile || (tokenData.user ? { id: tokenData.user.id, email: tokenData.user.email } : null)
    };
  } catch (_e) {
    return { unavailable: true };
  }
}

/**
 * 7. Get user profile from JWT
 */
async function getProfileFromToken(token) {
  // 1. Verify user with Supabase Auth
  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: getUserHeaders(token)
  });

  if (!userRes.ok) return null;
  const user = await userRes.json();
  if (!user || !user.id) return null;

  // 2. Fetch profile from public view, without the base64 photo (see authProfileColumns)
  const columns = authProfileColumns ? `&select=${authProfileColumns}` : '';
  let profileRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles_public?id=eq.${user.id}${columns}&limit=1`, {
    headers: getUserHeaders(token)
  });
  if (!profileRes.ok && columns) {
    // The view changed since we learned its columns: learn them again
    authProfileColumns = null;
    profileRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles_public?id=eq.${user.id}&limit=1`, {
      headers: getUserHeaders(token)
    });
  }

  if (!profileRes.ok) return null;
  const profiles = await profileRes.json();
  const profile = profiles && profiles[0] ? profiles[0] : null;
  if (profile && !authProfileColumns) {
    authProfileColumns = Object.keys(profile).filter(k => k !== 'photo_path' && k !== 'photo_url').join(',');
    delete profile.photo_path; // same shape on every call
  }
  if (profile) profile.blocked = await isProfileBlocked(profile.id);
  return profile;
}

// The signed-in user's profile is looked up on most API requests, and photo_path
// holds the profile photo as base64 (tens of KB). The first lookup on each server
// instance learns the view's columns; later lookups request all of them except the
// photo. Features that show the photo call getProfilePhoto().
let authProfileColumns = null;

async function getProfilePhoto(profileId) {
  if (!isConfigured() || !profileId) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(profileId)}&select=photo_path&limit=1`, {
      headers: getServiceHeaders()
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return rows && rows[0] ? rows[0].photo_path || null : null;
  } catch (_e) {
    return null;
  }
}

/**
 * Member blocking. profiles_public doesn't carry the flag, so it is read and
 * written on profiles with the service key.
 */
/**
 * Fetch profile by ID or username using the service key
 */
async function getProfileById(idOrUsername) {
  if (!isConfigured() || !idOrUsername) return null;
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrUsername);
    const filter = isUuid
      ? `id=eq.${encodeURIComponent(idOrUsername)}`
      : `or=(id.eq.${encodeURIComponent(idOrUsername)},username.eq.${encodeURIComponent(idOrUsername)})`;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?${filter}&select=*`, {
      headers: getServiceHeaders()
    });
    if (!res.ok) return null;
    const rows = await res.json();
    const profile = (rows && rows[0]) || null;
    if (profile) {
      profile.blocked = await isProfileBlocked(profile.id);
      if (!profile.district_name && profile.district_id) {
        const ALL_DISTRICTS = [
          "Ariyalur", "Chengalpattu", "Chennai", "Coimbatore", "Cuddalore", "Dharmapuri",
          "Dindigul", "Erode", "Kallakurichi", "Kanchipuram", "Kanyakumari", "Karur",
          "Krishnagiri", "Madurai", "Mayiladuthurai", "Nagapattinam", "Namakkal", "Nilgiris",
          "Perambalur", "Pudukkottai", "Ramanathapuram", "Ranipet", "Salem", "Sivaganga",
          "Tenkasi", "Thanjavur", "Theni", "Thoothukudi", "Tiruchirappalli", "Tirunelveli",
          "Tirupathur", "Tiruppur", "Tiruvallur", "Tiruvannamalai", "Tiruvarur", "Vellore",
          "Viluppuram", "Virudhunagar"
        ];
        profile.district_name = ALL_DISTRICTS[profile.district_id - 1] || 'Tamil Nadu';
      }
    }
    return profile;
  } catch (err) {
    console.error('getProfileById error:', err.message);
    return null;
  }
}

async function listVerificationProfiles() {
  if (!isConfigured()) return null;
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const columns = 'id,role,username,full_name,email,phone,district_id,assembly_constituency,wing_to_join,status,tnv_id,membership_paid,participation_type,tree_dedication,gateway_payment_status,blocked,created_at,approved_at,volunteering_district,verification_status,verification_note,rejection_reason,verified_at,verified_by,verified_by_name,sla_due_at,payment_confirmed_at,version,updated_at';
    const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?select=${columns},payments(paid_at,gateway_ref,receipt_no)&payments.status=eq.paid&payments.order=paid_at.desc.nullslast&payments.limit=1&order=created_at.asc,id.asc&limit=1000&offset=${offset}`, {
      headers: getServiceHeaders()
    });
    if (!res.ok) throw new Error(`Supabase verification queue failed: ${res.status} ${await res.text()}`);
    const page = await res.json();
    for (const { payments, ...profile } of page) {
      const latestPayment = payments?.[0];
      rows.push(latestPayment ? {
        ...profile, membership_paid_at: latestPayment.paid_at,
        gateway_ref: latestPayment.gateway_ref, receipt_no: latestPayment.receipt_no
      } : profile);
    }
    if (page.length < 1000) return rows;
  }
}

async function updateVerificationProfile(profileId, expectedVersion, fields, auditEntry) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/transition_member_verification`, {
    method: 'POST',
    headers: getServiceHeaders(),
    body: JSON.stringify({ p_profile_id: profileId, p_expected_version: Number(expectedVersion), p_fields: fields, p_audit: auditEntry })
  });
  if (!res.ok) throw new Error(`Supabase verification update failed: ${res.status} ${await res.text()}`);
  clearAuthProfileCache();
  return res.json();
}

async function updateVerificationProfiles(updates, idempotencyKey) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/transition_members_verification`, {
    method: 'POST',
    headers: getServiceHeaders(),
    body: JSON.stringify({ p_updates: updates, p_idempotency_key: idempotencyKey || null })
  });
  if (!res.ok) throw Object.assign(new Error(`Supabase bulk verification update failed: ${res.status} ${await res.text()}`), { status: res.status });
  clearAuthProfileCache();
  return res.json();
}

async function getVerificationBulkResult(idempotencyKey) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/verification_bulk_requests?idempotency_key=eq.${encodeURIComponent(idempotencyKey)}&select=result&limit=1`, {
    headers: getServiceHeaders()
  });
  if (!res.ok) throw new Error(`Supabase bulk verification lookup failed: ${res.status} ${await res.text()}`);
  const rows = await res.json();
  return rows[0]?.result || null;
}

async function linkSupportingMembership(profileId, dedication) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(profileId)}`, {
    method: 'PATCH',
    headers: { ...getServiceHeaders(), Prefer: 'return=representation' },
    body: JSON.stringify({ participation_type: 'membership', tree_dedication: dedication })
  });
  if (!res.ok) throw new Error('Unable to save supporting membership.');
  const [profile] = await res.json();
  if (!profile) throw new Error('Member profile not found.');
  const { aadhaar_enc: _id, ...safeProfile } = profile;
  return safeProfile;
}

async function getVerificationAuditLogs(targetId = '', limit = 50) {
  const target = targetId ? `&target_user_id=eq.${encodeURIComponent(targetId)}` : '';
  const res = await fetch(`${SUPABASE_URL}/rest/v1/verification_audit_logs?select=*&order=timestamp.desc&limit=${Number(limit)}${target}`, {
    headers: getServiceHeaders()
  });
  if (!res.ok) throw new Error(`Supabase verification audit read failed: ${res.status} ${await res.text()}`);
  return res.json();
}

async function isProfileBlocked(profileId) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(profileId)}&select=blocked`, {
    headers: getServiceHeaders()
  });
  if (!res.ok) return false; // column not added yet: nobody is blocked
  const rows = await res.json();
  return Boolean(rows && rows[0] && rows[0].blocked);
}

async function setProfileBlocked(profileId, blocked, reason) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(profileId)}&or=(role.is.null,role.neq.master_admin)`, {
    method: 'PATCH',
    headers: { ...getServiceHeaders(), Prefer: 'return=representation' },
    body: JSON.stringify({
      blocked: Boolean(blocked),
      blocked_at: blocked ? new Date().toISOString() : null,
      blocked_reason: blocked ? (reason || null) : null
    })
  });
  if (!res.ok) throw new Error(`Supabase block update failed: ${res.status} ${await res.text()}`);
  const rows = await res.json();
  return rows && rows[0] ? rows[0] : null;
}

async function deleteMemberAccount(profileId) {
  const id = encodeURIComponent(profileId);
  const check = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${id}&select=id,role&limit=1`, { headers: getServiceHeaders() });
  if (!check.ok) throw new Error(`Supabase lookup failed: ${check.status}`);
  const rows = await check.json();
  const target = rows && rows[0];
  if (!target) return { notFound: true };
  if (target.role === 'master_admin') return { forbidden: true };

  // Delete dependent rows first, then profile and Supabase Auth user
  await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/payments?profile_id=eq.${id}`, { method: 'DELETE', headers: getServiceHeaders() }),
    fetch(`${SUPABASE_URL}/rest/v1/call_logs?profile_id=eq.${id}`, { method: 'DELETE', headers: getServiceHeaders() }),
    fetch(`${SUPABASE_URL}/rest/v1/interview_scores?profile_id=eq.${id}`, { method: 'DELETE', headers: getServiceHeaders() }),
    fetch(`${SUPABASE_URL}/rest/v1/admin_access?profile_id=eq.${id}`, { method: 'DELETE', headers: getServiceHeaders() })
  ]);
  const delProf = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${id}`, { method: 'DELETE', headers: getServiceHeaders() });
  if (!delProf.ok) throw new Error(`Supabase profile delete failed: ${delProf.status} ${await delProf.text()}`);
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: getServiceHeaders() });
  clearAuthProfileCache(profileId);
  return { deleted: true };
}

// Public portfolios: the approved member with this TNV ID, and other approved
// members of a district. Callers pick the fields that may be shown publicly.
async function getProfileByTnvId(tnvId) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?tnv_id=ilike.${encodeURIComponent(tnvId)}&select=*&limit=1`, {
    headers: getServiceHeaders()
  });
  if (!res.ok) return null;
  const rows = await res.json();
  return (rows && rows[0]) || null;
}

// Date of the member's latest verified membership payment (joining or renewal)
async function getLatestPaidAt(profileId) {
  const payment = await getLatestMembershipPayment(profileId);
  return payment?.paid_at || null;
}

async function getLatestMembershipPayment(profileId) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/payments?profile_id=eq.${encodeURIComponent(profileId)}&status=eq.paid&select=paid_at,receipt_no,gateway_ref&order=paid_at.desc.nullslast&limit=1`, {
    headers: getServiceHeaders()
  });
  if (!res.ok) return null;
  const rows = await res.json();
  return rows[0] || null;
}

async function recordSupportingGatewayPayment(member_id, reference, outcome) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/record_supporting_gateway_payment`, {
    method: 'POST', headers: getServiceHeaders(),
    body: JSON.stringify({ member_id, reference, outcome })
  });
  if (!res.ok) throw new Error('Gateway payment could not be saved.');
  clearAuthProfileCache();
  return res.json();
}

async function getTreePlantations(profileId) {
  const target = profileId ? `&target=eq.${encodeURIComponent(profileId)}` : '';
  const res = await fetch(`${SUPABASE_URL}/rest/v1/audit_log?action=eq.supporting_tree_plantation&select=detail&order=at.desc${target}`, {
    headers: getServiceHeaders()
  });
  if (!res.ok) throw new Error('Tree dedications could not be loaded.');
  return (await res.json()).map(row => row.detail);
}

// Membership payment that issued this receipt number (for re-rendering its PDF)
async function getPaymentByReceiptNo(receiptNo) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/payments?status=eq.paid&receipt_no=eq.${encodeURIComponent(receiptNo)}&select=*&limit=1`, {
    headers: getServiceHeaders()
  });
  if (!res.ok) return null;
  const rows = await res.json();
  return (rows && rows[0]) || null;
}

async function listApprovedProfiles({ districtId, limit = 12 } = {}) {
  const filters = ['status=eq.approved', 'tnv_id=not.is.null'];
  if (districtId) filters.push(`district_id=eq.${Number(districtId)}`);
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?${filters.join('&')}&select=*&order=approved_at.desc.nullslast&limit=${Number(limit)}`, {
    headers: getServiceHeaders()
  });
  if (!res.ok) return [];
  return await res.json();
}

// Admin access: the Master Admin makes a member a district admin, or takes it back.
// Never touches the Master Admin row.
async function setProfileRole(profileId, role) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(profileId)}&or=(role.is.null,role.neq.master_admin)`, {
    method: 'PATCH',
    headers: { ...getServiceHeaders(), Prefer: 'return=representation' },
    body: JSON.stringify({ role })
  });
  if (!res.ok) throw new Error(`Supabase role update failed: ${res.status} ${await res.text()}`);
  const rows = await res.json();
  return Boolean(rows && rows[0]);
}

/**
 * 8. Call my_links() RPC with user's JWT
 */
async function getMyLinks(token) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/my_links`, {
    method: 'POST',
    headers: getUserHeaders(token),
    body: JSON.stringify({})
  });

  if (!res.ok) {
    return { links: [], status: 'error' };
  }

  const links = await res.json();
  return { links: Array.isArray(links) ? links : [] };
}

async function reviewMembershipPayment(member_id, decision, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/review_membership_payment`, {
    method: 'POST', headers: getServiceHeaders(),
    body: JSON.stringify({ member_id, decision, ...options })
  });
  if (!res.ok) throw new Error('Payment could not be saved. Check the payment migration.');
  const result = await res.json();
  if (result.success) {
    pendingSnapshots.delete('payment_proofs');
    snapshotMemoryCache.delete('payment_proofs');
    clearAuthProfileCache();
  }
  return result;
}

async function recordPayment(token, gatewayRef, screenshot = null) {
  const profile = await getProfileFromToken(token);
  if (!profile) return { error: 'Unauthorized: invalid session', status: 401 };
  const result = await reviewMembershipPayment(profile.id, 'submit', { reference: gatewayRef, proof_image: screenshot });
  if (result.error) return result;
  return {
    ...result, payment_status: result.status,
    message: 'Payment proof submitted successfully. Our team will verify and issue your official receipt.'
  };
}

/**
 * 10. Fetch Live Public Admin Queue from Supabase view
 */
// `light` leaves out photo_path: profile photos are stored as base64 text, so 50
// profiles with photos are several MB. Pickers and lists that show no photo use it.
const LIGHT_PROFILE_COLUMNS = 'id,username,full_name,email,phone,district_name,wing_name,wing_to_join,department,organization_name,preferred_designation,status,role,tnv_id,membership_paid,created_at';

async function getPublicProfiles({ light = false } = {}) {
  if (light) {
    const lightRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles_public?select=${LIGHT_PROFILE_COLUMNS}&order=created_at.desc&limit=50`, {
      headers: getAnonHeaders()
    });
    if (lightRes.ok) return await lightRes.json();
    // A column missing from this database's view: fall back to the full row
  }
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles_public?select=*&order=created_at.desc&limit=50`, {
    headers: getAnonHeaders()
  });
  if (!res.ok) return [];
  return await res.json();
}

/**
 * 10b. Search registered/approved member profiles for task & event assignment
 */
async function searchMemberProfiles(searchQ = '', limit = 30) {
  if (!isConfigured()) return [];
  const q = String(searchQ || '').trim().replace(/[*(),]/g, ' ').trim();
  const baseSelect = 'id,full_name,username,email,phone,tnv_id,district_id,wing_to_join,department,preferred_designation,role,status';
  let url = `${SUPABASE_URL}/rest/v1/profiles?select=${baseSelect}&order=created_at.desc&limit=${Number(limit)}`;
  if (q) {
    const pat = `*${q}*`;
    url += `&or=(full_name.ilike.${encodeURIComponent(pat)},username.ilike.${encodeURIComponent(pat)},email.ilike.${encodeURIComponent(pat)},tnv_id.ilike.${encodeURIComponent(pat)},phone.ilike.${encodeURIComponent(pat)},department.ilike.${encodeURIComponent(pat)})`;
  }
  const res = await fetch(url, { headers: getServiceHeaders() });
  if (!res.ok) return await getPublicProfiles({ light: true });
  return await res.json();
}


/**
 * 11. Fetch Admin Queue with RLS and Augmented Payment Proofs
 */
async function getAdminQueue(jwt) {
  const headers = jwt ? getUserHeaders(jwt) : getServiceHeaders();
  let queue = [];
  const res = await fetch(`${SUPABASE_URL}/rest/v1/admin_queue?select=*&order=created_at.desc`, { headers });
  if (!res.ok) {
    const fallback = await fetch(`${SUPABASE_URL}/rest/v1/admin_queue?select=*&order=created_at.desc`, { headers: getServiceHeaders() });
    if (fallback.ok) {
      queue = await fallback.json();
    }
  } else {
    queue = await res.json();
  }

  // Augment queue with payment proofs so Admin Payment Tracking displays proofs & pending status accurately
  try {
    const proofs = await getSupabaseSnapshot('payment_proofs');
    if (Array.isArray(proofs) && Array.isArray(queue)) {
      const proofMap = new Map();
      proofs.forEach(p => {
        if (p && p.profile_id) proofMap.set(p.profile_id, p);
      });
      queue = queue.map(applicant => {
        const proof = proofMap.get(applicant.id);
        if (proof) {
          return {
            ...applicant,
            payment_status: applicant.membership_paid ? 'paid' : (proof.status || 'pending_verification'),
            payment_screenshot: proof.screenshot || applicant.payment_screenshot || null,
            gateway_ref: proof.gateway_ref || applicant.gateway_ref || null
          };
        }
        return {
          ...applicant,
          payment_status: applicant.membership_paid ? 'paid' : (applicant.payment_status || 'unpaid')
        };
      });
    }
  } catch (_e) {}

  return queue;
}


/**
 * 12. Fetch Admin Followups
 */
async function getAdminFollowups(jwt) {
  const headers = jwt ? getUserHeaders(jwt) : getServiceHeaders();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/admin_followups?select=*&order=latest_call_at.desc`, { headers });
  if (!res.ok) return [];
  return await res.json();
}

/**
 * 13. Master Admin Reveal Aadhaar RPC + Decryption
 */
async function revealAadhaar(jwt, profileId) {
  try {
    const headers = jwt ? getUserHeaders(jwt) : getServiceHeaders();
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/reveal_aadhaar`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ id: profileId })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { error: err.message || 'Access Denied: Master Admin role required to reveal Aadhaar', status: res.status };
    }
    const data = await res.json();
    const decrypted = decryptAadhaar(data.aadhaar_enc);
    return {
      success: true,
      profile_id: data.profile_id,
      full_name: data.full_name,
      aadhaar: decrypted,
      aadhaar_last4: data.aadhaar_last4,
      audited: true
    };
  } catch (err) {
    return { error: err.message, status: 503 };
  }
}

/**
 * 14. Log Call Attempt RPC
 */
async function logCall(jwt, { profile_id, status, notes, outcome, callback_at, note }) {
  try {
    const headers = jwt ? getUserHeaders(jwt) : getServiceHeaders();
    let pStatus = status;
    if (!pStatus && outcome) {
      if (outcome === 'attended') pStatus = 'Attending';
      else if (outcome === 'no_answer') pStatus = 'No Answer';
      else if (outcome === 'scheduled') pStatus = 'Postponed';
    }
    const pNotes = notes !== undefined ? notes : (note || null);

    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/log_call`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        p_profile_id: profile_id,
        p_status: pStatus,
        p_notes: pNotes,
        p_callback_at: callback_at || null
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { error: err.message || 'Failed to log call', status: res.status };
    }
    return await res.json();
  } catch (err) {
    return { error: err.message, status: 503 };
  }
}

/**
 * 15. Fetch Call Logs for an applicant
 */
async function getCallLogs(jwt, profileId) {
  const headers = jwt ? getUserHeaders(jwt) : getServiceHeaders();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/call_logs?profile_id=eq.${profileId}&order=created_at.desc&select=*`, { headers });
  if (!res.ok) return [];
  return await res.json();
}

/**
 * 16. Fetch Interview Questions (all or active only)
 */
async function getInterviewQuestions(onlyActive = false) {
  const filter = onlyActive ? 'active=eq.true&' : '';
  const res = await fetch(`${SUPABASE_URL}/rest/v1/interview_questions?${filter}order=position.asc,id.asc&select=*`, {
    headers: getServiceHeaders()
  });
  if (!res.ok) return [];
  return await res.json();
}

/**
 * Save / Update an interview question
 */
async function saveInterviewQuestion(question) {
  if (question.id) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/interview_questions?id=eq.${question.id}`, {
      method: 'PATCH',
      headers: getServiceHeaders(),
      body: JSON.stringify({
        question_en: question.question_en,
        question_ta: question.question_ta || '',
        hint: question.hint || '',
        updated_at: new Date().toISOString()
      })
    });
    return res.ok;
  } else {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/interview_questions`, {
      method: 'POST',
      headers: getServiceHeaders(),
      body: JSON.stringify({
        position: question.position || 99,
        question_en: question.question_en,
        question_ta: question.question_ta || '',
        hint: question.hint || '',
        active: false
      })
    });
    return res.ok;
  }
}

/**
 * Set active interview questions (exactly 10 IDs)
 */
async function setActiveInterviewQuestions(activeIds) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/set_active_interview_questions`, {
    method: 'POST',
    headers: getServiceHeaders(),
    body: JSON.stringify({ p_active_ids: activeIds })
  });
  return res.ok;
}

/**
 * 17. Fetch Existing Scores for an applicant
 */
async function getInterviewScores(jwt, profileId) {
  const headers = jwt ? getUserHeaders(jwt) : getServiceHeaders();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/interview_scores?profile_id=eq.${profileId}&select=*`, { headers });
  if (!res.ok) return [];
  return await res.json();
}

/**
 * 18. Save Interview Scores RPC
 */
async function saveScores(jwt, profileId, scores) {
  try {
    const headers = jwt ? getUserHeaders(jwt) : getServiceHeaders();
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/save_scores`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        p_profile_id: profileId,
        scores
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return { error: err.message || 'Failed to save scores', status: res.status };
    }
    return await res.json();
  } catch (err) {
    return { error: err.message, status: 503 };
  }
}

/**
 * 19. Approve Applicant (Edge Function with RPC fallback)
 */
async function approveApplicant(jwt, { profile_id, role, wing_id }) {
  try {
    const headers = jwt ? getUserHeaders(jwt) : getServiceHeaders();

    // Normalize UI role string to valid PostgreSQL app_role enum
    let dbRole = 'volunteer';
    if (role) {
      const r = String(role).toLowerCase().replace(/[\s-]+/g, '_');
      if (['volunteer', 'district_coordinator', 'wing_lead', 'dept_admin', 'master_admin'].includes(r)) {
        dbRole = r;
      } else if (r.includes('coordinator')) {
        dbRole = 'district_coordinator';
      } else if (r.includes('lead') || r.includes('secretary') || r.includes('executive')) {
        dbRole = 'wing_lead';
      } else if (r.includes('admin')) {
        dbRole = 'dept_admin';
      }
    }

    // Ensure wing_id is an integer or null for PostgreSQL
    let cleanWingId = parseInt(wing_id, 10);
    if (isNaN(cleanWingId)) cleanWingId = null;

    try {
      const efRes = await fetch(`${SUPABASE_URL}/functions/v1/approve_applicant`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ profile_id, role: dbRole, wing_id: cleanWingId })
      });
      if (efRes.ok) return await efRes.json();
      if (efRes.status === 400) {
        const err = await efRes.json().catch(() => ({}));
        return { error: err.error || 'All interview questions must be scored', missing_question_ids: err.missing_question_ids, status: 400 };
      }
    } catch (_e) {}

    const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/approve_applicant_tx`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        p_profile_id: profile_id,
        p_role: dbRole,
        p_wing_id: cleanWingId
      })
    });
    if (!rpcRes.ok) {
      const err = await rpcRes.json().catch(() => ({}));
      return { error: err.message || 'Approval failed', status: rpcRes.status };
    }
    return await rpcRes.json();
  } catch (err) {
    return { error: err.message, status: 503 };
  }
}

/**
 * 20. Ensure Demo Master Admin exists
 */
async function ensureDemoAdmin() {
  if (!isConfigured()) return null;
  try {
    const checkRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles?username=eq.masteradmin&select=id,role`, {
      headers: getServiceHeaders()
    });
    // No profiles table yet (database not set up): don't create a half-finished admin
    if (!checkRes.ok) return null;
    const existing = await checkRes.json();
    if (existing && existing.length > 0) return existing[0];
    const authRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
      method: 'POST',
      headers: getServiceHeaders(),
      body: JSON.stringify({
        email: 'masteradmin@tnv.org',
        // Set ADMIN_PASSWORD in the environment; the fallback is the local demo password
        // (server.js refuses to run on Vercel without ADMIN_PASSWORD)
        password: process.env.ADMIN_PASSWORD || 'AdminPassword2026!',
        email_confirm: true,
        user_metadata: { username: 'masteradmin', full_name: 'Master Administrator' }
      })
    });
    let authUser = await authRes.json();
    if (!authUser || !authUser.id) {
      // The sign-in account can already exist without a profile (e.g. it was created
      // before the tables were set up): find it and add the missing profile
      const listRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?page=1&per_page=1000`, {
        headers: getServiceHeaders()
      });
      const list = listRes.ok ? await listRes.json() : null;
      authUser = (list?.users || []).find(u => (u.email || '').toLowerCase() === 'masteradmin@tnv.org');
      if (!authUser) return null;
    }
    const enc = encryptAadhaar('999988887777');
    const profileRes = await fetch(`${SUPABASE_URL}/rest/v1/profiles`, {
      method: 'POST',
      headers: getServiceHeaders(),
      body: JSON.stringify({
        id: authUser.id,
        username: 'masteradmin',
        full_name: 'Master Administrator',
        email: 'masteradmin@tnv.org',
        phone: '9840199999',
        district_id: 3,
        aadhaar_enc: enc.aadhaar_enc,
        aadhaar_last4: enc.aadhaar_last4,
        status: 'approved',
        role: 'master_admin',
        membership_paid: true
      })
    });
    if (!profileRes.ok) {
      console.error('ensureDemoAdmin profile insert failed:', profileRes.status, await profileRes.text());
      return null;
    }
    return { id: authUser.id, username: 'masteradmin', role: 'master_admin' };
  } catch (err) {
    console.error('ensureDemoAdmin error:', err.message);
    return null;
  }
}


const authProfileCache = new Map();
const snapshotMemoryCache = new Map();

function getCachedAuthProfile(token) {
  if (!token) return null;
  const key = crypto.createHash('sha256').update(token).digest('hex');
  const entry = authProfileCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    authProfileCache.delete(key);
    return null;
  }
  return entry.profile;
}

function setCachedAuthProfile(token, profile, ttlMs = 60000) {
  if (!token || !profile) return;
  const key = crypto.createHash('sha256').update(token).digest('hex');
  authProfileCache.set(key, {
    profile,
    expiresAt: Date.now() + ttlMs
  });
  if (authProfileCache.size > 1000) {
    const firstKey = authProfileCache.keys().next().value;
    authProfileCache.delete(firstKey);
  }
}

function clearAuthProfileCache() {
  authProfileCache.clear();
}

function getLocalTmpSnapshotPath(actionKind) {
  try {
    const os = require('os');
    const path = require('path');
    return path.join(os.tmpdir(), `tnv_${actionKind}.json`);
  } catch (_e) {
    return null;
  }
}

// Snapshots (events, tasks, certificates, email log, projects, ...) are whole JSON
// documents kept as rows in audit_log, and each can be megabytes because it carries
// base64 images. Downloading one on every API request was the main cause of the
// project's database egress. Now each server instance keeps the last copy it saw,
// with the row id it came from, and asks Supabase only for the id of the newest
// row (about 100 bytes). The full document is downloaded only when that id has
// changed, i.e. when someone actually saved a new version.
//
// `bypassCache` (used where fresh data matters, e.g. event check-in) still checks
// Supabase on every call; it just no longer re-downloads an unchanged document.
const SNAPSHOT_FRESH_MS = 15000; // within this window even the id check is skipped

function parseSnapshotDetail(d) {
  return (d && Array.isArray(d.items) && !d.deleted && !d.deletedEvents && !d.linked) ? d.items : d;
}

const pendingSnapshots = new Map();

function rememberSnapshot(actionKind, json, rowId) {
  if (snapshotMemoryCache.size >= 100 && !snapshotMemoryCache.has(actionKind)) {
    snapshotMemoryCache.delete(snapshotMemoryCache.keys().next().value);
  }
  snapshotMemoryCache.set(actionKind, { json, rowId, checkedAt: Date.now() });
}

async function latestSnapshotId(actionKind) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/audit_log?action=eq.${encodeURIComponent(actionKind)}&select=id&order=at.desc&limit=1`, {
    headers: getServiceHeaders()
  });
  if (!res.ok) throw new Error(`snapshot id ${res.status}`);
  const rows = await res.json();
  return rows && rows[0] ? rows[0].id : null;
}

async function readSnapshot(actionKind, cached) {
  if (!isConfigured()) {
    if (cached) return cached;
    const file = getLocalTmpSnapshotPath(actionKind);
    if (!file || !fs.existsSync(file)) return null;
    const json = await fs.promises.readFile(file, 'utf8');
    return { json, rowId: null };
  }
  const rowId = await latestSnapshotId(actionKind);
  if (!rowId) return null;
  if (cached?.rowId === rowId) return cached;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/audit_log?id=eq.${encodeURIComponent(rowId)}&select=detail`, {
    headers: getServiceHeaders()
  });
  if (!res.ok) throw new Error('Snapshot download failed');
  const [row] = await res.json();
  if (row?.detail == null) throw new Error('Missing snapshot data');
  return { json: JSON.stringify(parseSnapshotDetail(row.detail)), rowId };
}

async function getSupabaseSnapshot(actionKind, { bypassCache = false, strict = false, versions } = {}) {
  const cached = snapshotMemoryCache.get(actionKind);
  if (cached && !bypassCache && Date.now() - cached.checkedAt <= SNAPSHOT_FRESH_MS) {
    versions?.set(actionKind, cached.rowId);
    return JSON.parse(cached.json);
  }
  let pending = pendingSnapshots.get(actionKind);
  if (!pending) {
    pending = readSnapshot(actionKind, cached).then(entry => {
      if (pendingSnapshots.get(actionKind) !== pending) return snapshotMemoryCache.get(actionKind);
      if (entry) rememberSnapshot(actionKind, entry.json, entry.rowId);
      else snapshotMemoryCache.delete(actionKind);
      return entry;
    }).finally(() => {
      if (pendingSnapshots.get(actionKind) === pending) pendingSnapshots.delete(actionKind);
    });
    pendingSnapshots.set(actionKind, pending);
  }
  try {
    const entry = await pending;
    versions?.set(actionKind, entry?.rowId ?? null);
    return entry ? JSON.parse(entry.json) : null;
  } catch (err) {
    if (strict) throw err;
    return cached ? JSON.parse(cached.json) : null;
  }
}

async function saveSupabaseSnapshot(actionKind, detailData, versions) {
  try {
    const json = JSON.stringify(detailData);
    let rowId = null;
    const detail = Array.isArray(detailData) ? { items: detailData } : detailData;
    if (isConfigured() && versions?.has(actionKind)) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/save_snapshot_if_current`, {
        method: 'POST', headers: getServiceHeaders(),
        body: JSON.stringify({ snapshot_key: actionKind, expected_id: versions.get(actionKind), payload: detail })
      });
      if (!res.ok) return false;
      rowId = await res.json();
      if (!rowId) return false;
    } else if (isConfigured()) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/audit_log?select=id`, {
        method: 'POST',
        headers: { ...getServiceHeaders(), Prefer: 'return=representation' },
        body: JSON.stringify({ action: actionKind, detail })
      });
      if (!res.ok) return false;
      const [row] = await res.json();
      rowId = row.id;
    } else {
      const file = getLocalTmpSnapshotPath(actionKind);
      if (versions?.has(actionKind) && versions.get(actionKind) !== (snapshotMemoryCache.get(actionKind)?.rowId ?? null)) return false;
      rowId = crypto.randomUUID();
      const temp = file + '.' + crypto.randomUUID();
      fs.writeFileSync(temp, json);
      fs.renameSync(temp, file);
    }
    versions?.set(actionKind, rowId);
    pendingSnapshots.delete(actionKind);
    rememberSnapshot(actionKind, json, rowId);
    return true;
  } catch (_e) {
    return false;
  }
}

async function resolveUserForReset(identifier) {
  const id = String(identifier || '').trim();
  if (!id) return null;
  let email = id.includes('@') ? id.toLowerCase() : null;
  if (!email) {
    const emailRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/login_email_for`, {
      method: 'POST',
      headers: getAnonHeaders(),
      body: JSON.stringify({ username: id })
    });
    if (emailRes.ok) email = await emailRes.json();
  }
  if (!email) return null;
  const profRes = await fetch(
    `${SUPABASE_URL}/rest/v1/profiles?email=eq.${encodeURIComponent(email)}&select=id,email,full_name,blocked&limit=1`,
    { headers: getServiceHeaders() }
  );
  if (!profRes.ok) return null;
  const rows = await profRes.json();
  const row = Array.isArray(rows) ? rows[0] : null;
  return row && !row.blocked ? row : null;
}

async function updateUserPassword(userId, newPassword) {
  if (!userId || !newPassword) return false;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    headers: getServiceHeaders(),
    body: JSON.stringify({ password: newPassword })
  });
  return res.ok;
}

module.exports = {
  getProfilePhoto,
  SECRET_KEY,
  getSupabaseSnapshot,
  saveSupabaseSnapshot,
  getCachedAuthProfile,
  setCachedAuthProfile,
  clearAuthProfileCache,
  decryptAadhaar,
  getAdminQueue,
  getAdminFollowups,
  revealAadhaar,
  logCall,
  getCallLogs,
  getInterviewQuestions,
  saveInterviewQuestion,
  setActiveInterviewQuestions,
  getInterviewScores,
  saveScores,
  approveApplicant,
  ensureDemoAdmin,
  isConfigured,
  pingSupabase,
  getDistricts,
  checkUsernameAvailable,
  checkEmailAvailable,
  registerUser,
  loginUser,
  refreshSession,
  resolveUserForReset,
  updateUserPassword,
  getProfileFromToken,
  getProfileById,
  listVerificationProfiles,
  updateVerificationProfile,
  updateVerificationProfiles,
  getVerificationBulkResult,
  linkSupportingMembership,
  getVerificationAuditLogs,
  isProfileBlocked,
  setProfileBlocked,
  deleteMemberAccount,
  setProfileRole,
  getProfileByTnvId,
  getLatestPaidAt,
  getLatestMembershipPayment,
  recordSupportingGatewayPayment,
  getTreePlantations,
  getPaymentByReceiptNo,
  listApprovedProfiles,
  getMyLinks,
  recordPayment,
  reviewMembershipPayment,
  getPublicProfiles,
  searchMemberProfiles,
  encryptAadhaar,
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY
};
