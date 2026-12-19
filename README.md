# Tamil Nadu Volunteers (TNV) Hub

Official unified platform for Tamil Nadu Volunteers (TNV) volunteer onboarding, civic screening, automated membership sequencing, bilingual interview evaluations, and administrative governance across all 38 districts of Tamil Nadu.

---

## 🏛️ Monorepo Architecture

This repository is organized as a unified monorepo:

- **`client/`**: Modern React + Vite application adhering to the **TNV Civic Design System** (`Design.md`). Built with Plus Jakarta Sans & Anek Tamil typography, Tailwind CSS, Lucide icons, and Zod validation schemas.
- **`server/`**: Robust Node.js REST API providing 30+ endpoints covering volunteer registration, AES-256 Aadhaar encryption, bilingual question rubrics, phone call logging, marks scoring, dynamic PDF generation (Receipts, ID Cards, Appointment Letters), and Supabase PostgreSQL integration with automatic offline in-memory fallback.
- **`scripts/dev.js`**: Cross-platform parallel runner that spins up both the API server on `http://localhost:3000` and the Vite client on `http://localhost:5173` with a single command.

---

## 🚀 Getting Started

### 1. Prerequisites
- **Node.js** (v18 or higher recommended)
- **npm** (v9 or higher)

### 2. Installation
Install dependencies across the monorepo:
```bash
# Install root, client, and server dependencies
npm install
npm install --prefix client
npm install --prefix server
```

### 3. Running in Development
Start both the client and server concurrently:
```bash
npm run dev
```
- **Client (Vite):** [http://localhost:5173](http://localhost:5173)
- **REST API Server:** [http://localhost:3000](http://localhost:3000)

### 4. Running Automated Tests
Run the offline suites after installing client dependencies. Leave local port 3000 free for the HTTP tests. The runner uses temporary copies and separate data directories.
```bash
npm test
```
To run specific verification suites:
```bash
# Verify Question Bank activation/deactivation and Past Field Work dropdown:
node server/test/verify_question_bank_and_past_field_work.test.js

# Verify 5 Core Parity Requirements:
node server/test/verify_five_requirements.test.js
```

### Hosted database update

Apply [the payment and snapshot migration](server/supabase/migrations/20261218000001_review_membership_payment.sql) before deploying this API to an existing Supabase project. See the [audit and staging checklist](reports/tnv-hub-audit.md) for rollout checks and remaining multi-instance limitations.

Apply the [verification queue migration](server/supabase/migrations/20261219000001_verification_queue.sql) after the payment migration and before deploying the API changes. Set `PAYMENT_WEBHOOK_SECRET` on deployments that receive gateway webhooks.

### 5. Production Build
Build the client application for production deployment:
```bash
npm run build:client
```

---

## 📋 Core Modules

1. **Volunteer Enrolment & Past Field Work (`/register`)**
   - 38 Tamil Nadu Native Districts & Assembly Constituencies.
   - Categorized Past Field Work multi-select dropdown fetched from central registry across 7 departments with smart Fresher logic and removable tags.
   - Dual-mode membership payment: instant UPI pay or skip to pay from dashboard.

2. **Volunteer Member Dashboard (`/dashboard`)**
   - Active volunteer membership status and receipt tracking.
   - Dynamic binary PDF generation: Official Volunteer ID Card & Appointment Letter.
   - Community WhatsApp group access.

3. **Admin Screening Suite (`/admin`)**
   - Live applicant queue with district, wing, and status filtering.
   - Telephone screening call logger (Attending, Not Attending, Postponed, No Answer).
   - Master Admin passkey-protected Aadhaar decryption.
   - Candidate marks evaluation & role recommendation.

4. **Bilingual Interview Question Bank**
   - Flexible rubric governance: freely choose, unchoose, activate, or deactivate questions.
   - Standard 10-question rubric enforcement with real-time selection counter.
   - Spacious question creation workbench with live scorecard preview.

---

## 📄 Documentation

- [`Design.md`](./Design.md): Full TNV Civic Forest Green visual design specifications and color tokens.
- [`INTEGRATION_PLAN.md`](./INTEGRATION_PLAN.md): Technical integration and architectural parity record.

### International Phone Validation Fallback Note
`vercel.json` installs dependencies strictly inside `client/` (`npm ci --prefix client`) while `server/` executes with Node built-ins only. Accordingly, international phone parsing, `+91` 10-digit checks (`[6-9]\d{9}`), E.164 total length validation (7–15 digits), dial-code extraction on paste, and 5-digit visual spacing are implemented uniformly in zero-dependency shared modules (`client/src/lib/phone.js` and `server/lib/collabValidation.js`) instead of `libphonenumber-js`.
