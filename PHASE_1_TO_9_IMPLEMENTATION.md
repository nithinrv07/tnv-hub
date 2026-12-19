# Tamil Nadu Volunteers (`tnv-hub`) — Phases 1–9 Implementation Report

This document summarizes all UI, UX, security, validation, backend API, and QA changes implemented across **Phases 1 through 9**, traced directly to the repository commits on `main`:

- **`e426b25`** — Phases 1–5 (`feat(tnv-hub): implement registration validation, TNV 365, Partner Portal, SupportInquiryBox, and Phase 5 verification queues`)
- **`c88a671`** — Phase 6 (`chore(qa): Phase 6 internal admin form validation sweep, legacy POC compatibility, and docs`)
- **`d49ca0f`** — Phases 7–9 (`Implement Phases 7-9: simplified location & volunteering district, Step 4 experience/skills/leadership overhaul, and dashboard/certificate polish`)

---

## Phase 1 — Registration Forms, Unified Phone Input & Global Validation Hardening

**Commit:** `e426b25`  
**Core Files:**
- Client: `client/src/pages/Register.jsx`, `client/src/components/form/PhoneInput.jsx`, `client/src/lib/phone.js`, `client/src/lib/collabValidation.js`, `client/src/lib/registerSchema.js`, `client/src/components/Header.jsx`, `client/src/pages/Login.jsx`, `client/src/pages/ForgotPassword.jsx`, `client/src/pages/ResetPassword.jsx`, `client/src/pages/Feedback.jsx`
- Server: `server/lib/collabValidation.js`, `server/routes/phase1.js`, `server/server.js`

### What Was Built
1. **Location Section & Cascading Resets (`Register.jsx`, `DistrictSelect.jsx`)**
   - Removed the duplicate `Ward` input when Chennai (or any corporation with a dedicated Ward dropdown) is selected.
   - Enforced cascading dropdown resets (`Country -> State/UT -> Volunteering/District -> Chennai Corporation Zone -> Ward -> Assembly Constituency`) so changing a parent clears dependent child values cleanly.
   - Validated 6-digit Indian PIN codes (`^\d{6}$`) alongside non-blocking district prefix mismatch warnings (`getPincodeMismatchWarning`).
2. **Authority Person & Dynamic Contact Cards (`Register.jsx`, `collabValidation.js`)**
   - Renamed `"Chairperson details"` to **`Authority Person Details`** with side-by-side Row 1 (`Full Name *`, `Position / Designation *`) and Row 2 (`Phone Number *`, `Email ID *`).
   - Replaced the forced second entry with dynamic **`+ Add another Authority Person / Trustee`** and **`+ Add another Point of Contact`** buttons placed below Entry #1, capped via `MAX_AUTHORITY_PERSONS = 2` and `MAX_POC_CONTACTS = 2`, validating extra entries only when opened.
   - Added a `"Same as Authority Person"` checkbox between Authority Person and POC, plus duplicate phone/email detection warnings (`findDuplicateContactWarnings`).
3. **Numeric Strength Count Field**
   - Replaced the preset range dropdown with a direct non-negative whole-integer numeric input (`volunteer_strength`).
4. **Unified `PhoneInput` (`PhoneInput.jsx`, `phone.js`)**
   - Applied across Organisation, Authority Person, POC/Nodal, Volunteer, Supporting Member, and support callback forms.
   - Added a searchable country dial-code dropdown defaulting to India (`+91`).
   - Supported pasting or typing with or without dial code (`+919087293339`, `919087293339`, `9087293339`) without duplicating `+91`.
   - Enforced 5-digit visual grouping in the local input display (`+91 90872 93339`) and normalized E.164 storage (`country_code`, `national_number`, and canonical `e164`).
   - Validated India (`+91`) strictly as 10 digits starting with `6–9` and international numbers as 7–15 E.164 digits (`lib/phone.js` + `server/lib/collabValidation.js`).
5. **Client + Server Validation Sweep & Responsive Clipping Fixes**
   - Enforced inline `onBlur`/submit errors, `aria-invalid="true"`, scroll/focus to the first invalid field, logo MIME (`PNG`/`JPG`/`WEBP`) and 5 MB checks, 4-digit Starting Year (`1800`–current year), conditional `Registration number *`, strict email syntax (`^[^\s@]+@[^\s@]+\.[^\s@]{2,}$`), URL normalization (`normalizeWebsite`), whitespace trimming/collapsing, and HTML/script sanitization.
   - Fixed horizontal wrapping/clipping in `Header.jsx` and form grids at `<= 1280px`.

**Tests:** `server/test/verify_collab_registration_validation.test.js`

---

## Phase 2 — "Join Tamil Nadu Volunteers" (`TNV 365`), Tree Dedication & `80G` Compliance Gate

**Commit:** `e426b25`  
**Core Files:**
- Client: `client/src/components/JoinChoiceSection.jsx`, `client/src/pages/Join.jsx`, `client/src/pages/JoinVolunteer.jsx`, `client/src/pages/SupportingMember.jsx`, `client/src/components/form/TreeDedicationFields.jsx`, `client/src/lib/membershipConfig.js`, `client/src/pages/Payment.jsx`, `client/src/pages/Donate.jsx`, `client/src/pages/VerifyDonationReceipt.jsx`, `client/src/pages/Campaigns.jsx`, `client/public/tnv-365-banner.jpg`
- Server: `server/lib/membershipConfig.js`, `server/data/org.js`, `server/mail/templates.js`, `server/routes/donations.js`, `server/server.js`

### What Was Built
1. **Two-Card Join Landing View (`JoinChoiceSection.jsx`, `Join.jsx`)**
   - Implemented the `"Join Tamil Nadu Volunteers"` (`"தமிழ்நாடு தன்னார்வலர்களுடன் இணையுங்கள்"`) landing layout with a toggleable `TNV 365` banner (`ENABLE_TNV_365_BANNER`), using an original TNV banner asset (`client/public/tnv-365-banner.jpg`).
   - Built two equal-height comparison cards on `>= 768px` (`Free Volunteer` vs. `Annual Supporting Membership — ₹365 / Year`) with bullet lists, CTA routes, and the inclusive community footnote while preserving existing `/register` and collaboration links.
2. **Occasion-Agnostic Tree Plantation & Dedication (`TreeDedicationFields.jsx`)**
   - Replaced birthday/anniversary-only wording across UI, mail templates, and receipts with occasion-agnostic messaging (`"A tree will be planted in their name."` / `"அவர்கள் பெயரில் ஒரு மரம் நடப்படும்."`).
   - Added the `"In my own name"` (default) vs. `"In someone else's name"` toggle revealing conditional `Honoree / Dedicatee Full Name *`, `Occasion` whitelist dropdown, conditional `Specify Occasion *` when `"Other"` is chosen, and a 300-char `Dedication Note` with live counter.
3. **`ENABLE_80G_TAX_BENEFIT = false` Compliance Gate (`membershipConfig.js`, `org.js`)**
   - Added shared client + server feature flag defaulting to `false`.
   - Suppressed `"80G Tax Benefit"`, `"Tax Exempt"`, and `"80G Donation Receipt"` wording from checkout, receipts/PDFs, donation views, and email templates while `false`, labeling the ₹365 charge neutrally as `"Annual Supporting Membership Contribution"` with `"Payment Acknowledgment Receipt"`.
4. **Server-Derived ₹365 Checkout Integrity (`SupportingMember.jsx`, `server.js`)**
   - Enforced server-derived `365 INR` pricing (`SUPPORTING_MEMBERSHIP_PLAN`), idempotency keys (`Idempotency-Key`), signed webhook/payment verification before setting paid state, and volunteer account upgrade linking without duplicate profile creation.

**Tests:** `server/test/verify_phase2_membership_and_compliance.test.js`

---

## Phase 3 — Partner & Institution Portal Upgrade

**Commit:** `e426b25`  
**Core Files:**
- Client: `client/src/pages/NgoPortal.jsx`, `client/src/pages/InstitutionPortfolio.jsx`, `client/src/components/partner/CollaborationLetter.jsx`, `client/src/components/partner/OrgActivitiesTab.jsx`, `client/src/components/partner/OrgRequestsTab.jsx`, `client/src/components/admin/AdminCollabOps.jsx`, `client/src/lib/partnerValidation.js`
- Server: `server/lib/partnerValidation.js`, `server/routes/phase1.js`, `server/server.js`

### What Was Built
1. **Sidebar, Responsive Header Chip & API PII Privacy (`NgoPortal.jsx`, `routes/phase1.js`)**
   - Reorganized `WORKSPACE` navigation (`Overview`, `Our Volunteers (N)`, `Tasks & Events`, `Requests to TNV`, `Organisation Profile`, `Sign Out`) with mobile drawer support on `< 1024px`.
   - Fixed header org chip clipping (`min-w-0`, `truncate`, tooltips) at `<= 1280px`, added distinct empty states for 0 linked volunteers vs. 0 filtered matches, and made the post-registration welcome banner dismissible once.
   - Enforced **server-side stripping** of volunteer `phone`, `email`, and payment references from Partner Portal serializers unless explicitly granted approved contact access.
2. **Immutable Org ID & Collaboration Letter (`CollaborationLetter.jsx`)**
   - Generated unique server-side Organisation IDs (`TNV-ORG-YYYY-XXXX`) and backfilled legacy records safely.
   - Built HTML/print-clean `"Partner of Tamil Nadu Volunteers"` Collaboration Letter views gated behind admin verification (`Pending Verification` vs. verified partner wording, respecting `ENABLE_80G_TAX_BENEFIT = false`).
3. **Org-Scoped Tasks & Events + Requests to TNV (`OrgActivitiesTab.jsx`, `OrgRequestsTab.jsx`, `AdminCollabOps.jsx`)**
   - Allowed partners to create/manage org-scoped `Task`, `Event`, `Campaign`, and `Workshop` records with mode-dependent Venue/PIN/Meeting URL validation, optional target counts, and roster membership validation (`org_id` scoped to prevent IDOR).
   - Added partner-to-TNV coordination requests (`Elevated Access`, `Volunteer Contact Access`, `Event Support / Approval`, `Organisation Detail Update`, `Other`) with status tracking, attachment checks (`PNG`/`JPG`/`PDF`, <= 5 MB), and an Admin review desk (`AdminCollabOps.jsx`).

**Tests:** `server/test/verify_phase3_partner_portal.test.js`

---

## Phase 4 — Shared `<SupportInquiryBox />` & Admin Ticket Desk

**Commit:** `e426b25`  
**Core Files:**
- Client: `client/src/components/SupportInquiryBox.jsx`, `client/src/components/admin/AdminSupportDesk.jsx`, `client/src/lib/supportService.js`, `client/src/lib/supportValidation.js`, rendered across `NgoPortal.jsx`, `Dashboard.jsx`, and `Admin.jsx`
- Server: `server/lib/supportValidation.js`, `server/routes/support.js`

### What Was Built
1. **Persistent Cross-Role `<SupportInquiryBox />`**
   - Built a reusable ticket submission + ticket history component (plus compact floating drawer launcher where needed) rendered across Partner Portal (`NgoPortal.jsx`), Volunteer / Supporting Member Dashboard (`Dashboard.jsx`), and Admin Dashboard (`Admin.jsx`).
   - Generated server-side Ticket IDs (`TNV-SUP-YYYY-XXXX`) and displayed status tracking (`Open`, `In Progress`, `Resolved`, `Closed`) and latest admin reply.
2. **Validation, Attachments, IDOR Protection & Admin Desk**
   - Enforced `Type *` (`Query`, `Complaint`, `Enquiry`), `Subject *` (5–120 chars), `Message *` (10–2,000 chars + live counter + XSS sanitization), callback email/`PhoneInput`, optional ownership-checked record reference, and strict attachment validation (`PNG`/`JPG`/`WEBP`/`PDF`, <= 5 MB) served via authenticated download checks.
   - Added per-user/IP submission rate limiting, strict cross-user/cross-org `403` isolation, and mandatory reply notes (`5–1,000` chars) when resolving or closing tickets in `AdminSupportDesk.jsx`.

**Tests:** `server/test/verify_phase4_support_inquiry_box.test.js`

---

## Phase 5 — Separated Volunteer vs. Supporting Member Verification Queues & SLA Priority

**Commit:** `e426b25`  
**Core Files:**
- Client: `client/src/components/admin/AdminVerificationQueues.jsx`, `client/src/lib/verificationValidation.js`, `client/src/lib/adminService.js`, `client/src/pages/Admin.jsx`, `client/src/pages/Dashboard.jsx`, `client/src/pages/NgoPortal.jsx`
- Server: `server/lib/verificationQueue.js`, `server/server.js`, `server/routes/phase1.js`

### What Was Built
1. **Separated Server State Model (`verificationQueue.js`)**
   - Decoupled `membership_tier` (`volunteer_free` vs. `supporting_member`), `payment_status` (`not_applicable`, `pending`, `paid`, `failed`, `refunded`), and `verification_status` (`unverified`, `verified`, `needs_info`, `rejected`).
   - Added server-managed SLA deadlines (`PAID_VERIFICATION_SLA_HOURS` same-day priority vs. `FREE_VERIFICATION_SLA_HOURS` 48-hour SLA), `version` optimistic concurrency checks (`409 Conflict` on stale updates), and immutable `verification_audit_logs`.
2. **Admin Queues UI (`AdminVerificationQueues.jsx`)**
   - Added KPI summary cards (`Paid Unverified`, `Free Volunteers Unverified`, `Verified Today`, `Overdue Past SLA`).
   - Split queues into **`Paid Supporting Members (TNV 365)`** (confirmed `paid` only, with incomplete/failed payment issues isolated) and **`Free Volunteers`**, each with `Unverified`, `Verified`, `Needs Info`, `Rejected`, and `All` sub-tabs.
   - Enforced FIFO ordering (oldest first) for `Unverified`, newest first for `Verified`/`All`, live SLA countdown/overdue pills, mandatory `Reason / Note *` (`10–500` chars) for `Needs Info`/`Reject`, confirmation modals, capped idempotent bulk verify, and RBAC `403` enforcement.
3. **Member & Partner Tie-Ins**
   - Added `"Verification progress"` status tracking and paid-acknowledgment SLA notices on `Dashboard.jsx`, plus non-sensitive `Verified` / `Pending Verification` badges on `NgoPortal.jsx` without leaking PII.

**Tests:** `server/test/verify_phase5_verification_queues.test.js`

---

## Phase 6 — Internal Admin Form Validation Sweep & Full QA

**Commit:** `c88a671`  
**Core Files:**
- `client/src/pages/Admin.jsx`, `client/src/components/admin/EventManager.jsx`, `client/src/components/admin/TaskManager.jsx`, `client/src/components/admin/AdminCollabOps.jsx`, `client/src/components/admin/AdminSupportDesk.jsx`, `client/src/components/admin/PaymentReview.jsx`, `client/src/components/admin/AdminVerificationQueues.jsx`
- `client/src/lib/eventValidation.js`, `client/src/lib/phone.js`, `server/lib/collabValidation.js`, `server/lib/eventValidation.js`, `server/server.js`, `README.md`

### What Was Built
1. Audited remaining internal admin drawers/modals (`Admin.jsx`, `EventManager.jsx`, `TaskManager.jsx`, `AdminCollabOps.jsx`, `AdminSupportDesk.jsx`, `PaymentReview.jsx`, `AdminVerificationQueues.jsx`) to enforce inline errors (`onBlur`/submit), `aria-invalid="true"`, scroll/focus first invalid field, whitespace/XSS sanitization, and mirrored server rules.
2. Preserved backward compatibility in `server/lib/collabValidation.js` for legacy flat `poc_name` / `poc_phone` / `poc_email` keys when `pocs[]` is omitted.
3. Documented the zero-dependency built-in international E.164 fallback (`phone.js`, `collabValidation.js`, `README.md`) alongside Vercel client-only install behavior.

---

## Phase 7 — Simplified Step 2 Location & Primary `Volunteering District`

**Commit:** `d49ca0f`  
**Core Files:**
- Client: `client/src/pages/Register.jsx`, `client/src/pages/SupportingMember.jsx`, `client/src/pages/Dashboard.jsx`, `client/src/pages/Admin.jsx`, `client/src/pages/InstitutionPortfolio.jsx`, `client/src/pages/NgoPortal.jsx`, `client/src/lib/registerSchema.js`, `client/src/lib/collabValidation.js`
- Server: `server/server.js`, `server/routes/phase1.js`, `server/lib/collabValidation.js`

### What Was Built
1. **Replaced `Panchayat / Ward` -> `Area / Village / Locality`**
   - Standardized the optional field label to **`Area / Village / Locality`** (`max 120` chars, rejecting symbol-only input) with helper `"Village, panchayat, or neighbourhood name (optional)"` (`AREA_LOCALITY_HELPER`), never repeating `"Ward"` alongside Chennai's Ward dropdown.
   - Kept `Town / City *` (`2–80` chars), `PIN Code *` (`^\d{6}$` with non-blocking district mismatch warning), and `Street Address *` (`"Door No., Street Name, Landmark"`, `5–300` chars) clearly separated, and left Step 1 Aadhaar number input untouched (no Aadhaar file upload).
2. **`Volunteering District *` (Primary) & Conditional `Native District`**
   - Renamed `Native District *` to **`Volunteering District *`** (`district_id` / `district_name`) with helper copy explaining its role in WhatsApp chapter and profile routing.
   - Added a default-checked checkbox (`"My native district is the same as my volunteering district"`): unchecking reveals optional `Native State / UT` and cascading `Native District` controls (TN district dropdown or free-text input for other states), clearing dependent values on parent changes.
3. **Floating `Feedback / Enquiry` Pill Clearance & Serialization**
   - Added bottom padding (`pb-24 sm:pb-28`) on registration routes (`Register.jsx`, `SupportingMember.jsx`) so bottom navigation buttons clear the floating pill across desktop and mobile viewports.
   - Mirrored location validation and persisted `volunteering_district`, `native_same_as_volunteering`, `native_state`, and `native_district` across `/api/register`, `/api/my-profile`, `/api/admin/queue`, and Volunteer Profile (`—` for blank optional values).

**Tests:** `server/test/verify_phase7_location_and_volunteering_district.test.js`

---

## Phase 8 — Step 4 (`Volunteering Preferences & Wings`) Overhaul

**Commit:** `d49ca0f`  
**Core Files:**
- Client: `client/src/pages/Register.jsx`, `client/src/lib/volunteeringHelpers.js`, `client/src/components/form/ExpandableWordTextarea.jsx`, `client/src/lib/registerSchema.js`, `client/src/components/FieldWorkList.jsx`, `client/src/pages/Dashboard.jsx`, `client/src/pages/Admin.jsx`
- Server: `server/server.js`, `server/routes/phase1.js`

### What Was Built
1. **Stray Clipped `TN` Fix & `Fresher` Mutual Exclusivity**
   - Removed the right-aligned `"TNV Central Registry Options"` text on the `Past Field Work Experience *` label row (`min-w-0 col-span-full`), eliminating right-edge clipping.
   - Enforced mutual exclusivity so picking `Fresher` clears other initiatives (and vice versa), clears `previous_works`, and rejects mixed `Fresher` payloads on both client and server so `Fresher` profiles never carry a contradictory multi-year bio.
2. **Cleaned Word Count, 150-Word Hard Stop & Click-to-Expand Editor (`volunteeringHelpers.js`, `ExpandableWordTextarea.jsx`)**
   - Counted words using alphanumeric/Tamil token filtering (`/[a-zA-Z0-9\u0B80-\u0BFF]/`) so standalone pipes (`|`), hyphens (`---`), and excess spaces are never counted as words, with singular/plural grammar (`1 word` vs. `0 words` / `2 words`).
   - Enforced hard truncation on typing/pasting at 150 words (`"Limit reached: 150 words maximum"`) and added a floating click/focus expanded editor (`role="dialog"`) that collapses on `Escape`, `"Done"`, outside click, or blur while preserving cursor/text.
3. **`Why do you want to volunteer?` (`motivation`)**
   - Hid and cleared `Previous Experience` when `Fresher` is selected and rendered required **`Why do you want to volunteer? *`** (`REQUIRE_MOTIVATION_FOR_FRESHER = true`, max 150 words); rendered both optional `Previous Experience` and optional `Why do you want to volunteer?` for experienced applicants.
4. **Conditional `Willing to lead? *` (`Leadership Readiness`)**
   - Revealed conditional `Leadership Readiness` when `Yes` is chosen (`Prior leadership experience *`, `Areas comfortable leading *`, `Comfortable team size *`, and optional 100-word `One example of taking initiative`), and hid/cleared all 4 fields from state, validation, and payload when `No` is selected.
5. **Service-First `Skills`, Custom Typing & Strength Levels**
   - Reordered `SKILL_GROUPS` with `Community & Service`, `Leadership & Operations`, `Education & Mentoring`, `Health, Relief & Safety`, `Sports & Youth`, and `Creative & Communication` before `Technology & Digital`.
   - Enabled instant `+ Add "<typed text>"` on typing (`Enter`, `,`, or `Add`), capped at `MAX_SKILLS = 20` case-insensitive unique tags (`2–40` chars, XSS-sanitized), with optional per-skill strength assessment (`Familiar`, `Confident`, `Strong` in `skill_levels`).

**Tests:** `server/test/verify_phase8_step4_volunteering.test.js`

---

## Phase 9 — Volunteer Profile Symmetry, Unpaid vs. Renewal Copy, Concise IDs & Award Certificate Linking

**Commit:** `d49ca0f`  
**Core Files:**
- Client: `client/src/pages/Dashboard.jsx`, `client/src/lib/dashboardHelpers.js`, `client/src/components/FieldWorkList.jsx`
- Server: `server/lib/certificateLinking.js`, `server/server.js`

### What Was Built
1. **Equal-Height 3-Column Profile Cards & `"More"` Expansion**
   - Styled `Personal Information`, `Location & Jurisdiction`, and `Volunteering Details` in an `items-stretch` equal-height grid (`h-full flex-col justify-between`), standardized blank optional values to `—`, clamped long text (`line-clamp-3` / `line-clamp-2`), capped previewed skill pills at 4 (`+N more`), and added a **`More · View full details →`** modal displaying unclipped 150-word experience/motivation text, native district, skill levels, and leadership readiness.
   - Added `hasFresherExperienceMismatch` handling in `FieldWorkList.jsx` so legacy conflicted records display `"Experience details"` without showing a contradicting `Fresher` chip alongside a multi-year bio.
2. **First-Time Unpaid vs. Renewal Labels & Short Display IDs (`dashboardHelpers.js`)**
   - Separated unpaid CTA copy (**`"Pay Membership Fee (₹365)"`**) and status (**`"Membership fee unpaid"`**) from renewal copy (`"Renew Membership"` / `"Valid until ..."`) used when prior payment records exist.
   - Shortened raw fallback UUIDs in header/profile chips (`formatDisplayMemberId` -> `TNV-XXXXXX` when `tnv_id` is not yet assigned), preserving canonical IDs in tooltips (`title`) and adding a one-click `Copy` button.
3. **Normalized-Phone Event Certificate Linking (`certificateLinking.js`, `server.js`)**
   - Preserved phone-based certificate linking and added `CERTIFICATE_EVENT_CATEGORIES` (`Medical Camp`, `Award Function`, `Workshop`, `Relief Drive`, `Campaign`), `normalizePhoneKey` / `phonesMatchNormalized` (`+91` / spacing normalization), and `buildCertificateDedupKey` (`normalized_phone::event_id::certificate_type`).
   - Added admin `POST /api/certificates/link` and updated `isUserMatchRegistration`, `GET /api/events/:id/certificates/lookup`, `POST /api/certificates/templates`, and `GET /api/certificates/my-certificates` to merge, dedupe, and surface event category tags cleanly (e.g., `3rd Medical Camp – Kunnathur` and upcoming `Sevai Chemmal Award function`).

**Tests:** `server/test/verify_phase9_dashboard_and_certificates.test.js`

---

## Key Automated Test Suites Added Across Phases 1–9

- `server/test/verify_collab_registration_validation.test.js` (Phase 1)
- `server/test/verify_phase2_membership_and_compliance.test.js` (Phase 2)
- `server/test/verify_phase3_partner_portal.test.js` (Phase 3)
- `server/test/verify_phase4_support_inquiry_box.test.js` (Phase 4)
- `server/test/verify_phase5_verification_queues.test.js` (Phase 5)
- `server/test/verify_phase7_location_and_volunteering_district.test.js` (Phase 7)
- `server/test/verify_phase8_step4_volunteering.test.js` (Phase 8)
- `server/test/verify_phase9_dashboard_and_certificates.test.js` (Phase 9)
