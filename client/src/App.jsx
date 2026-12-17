import { lazy, Suspense } from 'react';
import { Routes, Route } from 'react-router-dom';
import AppShell from './components/AppShell.jsx';
import Landing from './pages/Landing.jsx';

const Register = lazy(() => import('./pages/Register.jsx'));
const Join = lazy(() => import('./pages/Join.jsx'));
const SupportingMember = lazy(() => import('./pages/SupportingMember.jsx'));
const Payment = lazy(() => import('./pages/Payment.jsx'));
const Login = lazy(() => import('./pages/Login.jsx'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword.jsx'));
const ResetPassword = lazy(() => import('./pages/ResetPassword.jsx'));
const Donate = lazy(() => import('./pages/Donate.jsx'));
const Events = lazy(() => import('./pages/Events.jsx'));
const District = lazy(() => import('./pages/District.jsx'));
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const NgoPortal = lazy(() => import('./pages/NgoPortal.jsx'));
const VolunteerPortfolio = lazy(() => import('./pages/VolunteerPortfolio.jsx'));
const InstitutionPortfolio = lazy(() => import('./pages/InstitutionPortfolio.jsx'));
const Volunteers = lazy(() => import('./pages/Volunteers.jsx'));
const Admin = lazy(() => import('./pages/Admin.jsx'));
const AdminReview = lazy(() => import('./pages/AdminReview.jsx'));
const ManageQuestions = lazy(() => import('./pages/ManageQuestions.jsx'));
const Policy = lazy(() => import('./pages/Policy.jsx'));
const VerifyCertificate = lazy(() => import('./pages/VerifyCertificate.jsx'));
const VerifyMember = lazy(() => import('./pages/VerifyMember.jsx'));
const Campaigns = lazy(() => import('./pages/Campaigns.jsx'));
const Feedback = lazy(() => import('./pages/Feedback.jsx'));
const VerifyDonationReceipt = lazy(() => import('./pages/VerifyDonationReceipt.jsx'));
const ScannerDesk = lazy(() => import('./pages/ScannerDesk.jsx'));
const NotFound = lazy(() => import('./pages/NotFound.jsx'));
const JoinVolunteer = lazy(() => import('./pages/JoinVolunteer.jsx'));
const CollaborateInstitution = lazy(() => import('./pages/CollaborateInstitution.jsx'));

const UiKit = import.meta.env.DEV ? lazy(() => import('./pages/dev/UiKit.jsx')) : null;

const PageFallback = (
  <div className="min-h-[60vh] grid place-items-center text-sm text-neutral-500">
    Loading…
  </div>
);

export default function App() {
  return (
    <Suspense fallback={PageFallback}>
      <Routes>
      {/* Public / Civic Marketing Shell with TopBar, Brand Header & Footer */}
      <Route element={<AppShell />}>
        <Route path="/" element={<Landing />} />
        <Route path="/join" element={<Join />} />
        <Route path="/join-volunteer" element={<JoinVolunteer />} />
        <Route path="/supporting-member" element={<SupportingMember />} />
        <Route path="/collaborate-institution" element={<CollaborateInstitution />} />
        <Route path="/register" element={<Register />} />
        <Route path="/register/payment" element={<Payment />} />
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/donate" element={<Donate />} />
        <Route path="/campaigns" element={<Campaigns />} />
        <Route path="/crowdfunding" element={<Campaigns />} />
        <Route path="/events" element={<Events />} />
        <Route path="/districts/:districtSlug" element={<District />} />
        <Route path="/feedback" element={<Feedback />} />
        <Route path="/volunteers" element={<Volunteers />} />
        <Route path="/volunteer/:slug" element={<VolunteerPortfolio />} />
        <Route path="/institution/:slug" element={<InstitutionPortfolio />} />
        <Route path="/terms-conditions" element={<Policy slug="terms-conditions" />} />
        <Route path="/refund-policy" element={<Policy slug="refund-policy" />} />
        <Route path="/privacy-policy" element={<Policy slug="privacy-policy" />} />
      </Route>

      {/* Autonomous Full-Screen Portals (Self-contained sidebars, top headers & workbenches) */}
      <Route path="/dashboard" element={<Dashboard />} />
      <Route path="/ngo" element={<NgoPortal />} />
      <Route path="/admin" element={<Admin />} />
      <Route path="/admin/queue" element={<Admin />} />
      <Route path="/admin/applicants/:id" element={<AdminReview />} />
      <Route path="/admin/questions" element={<ManageQuestions />} />
      <Route path="/admin/events" element={<Admin />} />
      <Route path="/admin/tasks" element={<Admin />} />
      <Route path="/scanner" element={<ScannerDesk />} />
      <Route path="/events/scan" element={<ScannerDesk />} />
      <Route path="/verify/member/:code" element={<VerifyMember />} />
      <Route path="/verify/certificate/:regId" element={<VerifyCertificate />} />
      <Route path="/verify/donation/:receiptNo" element={<VerifyDonationReceipt />} />
      <Route path="/verify/receipt/:receiptNo" element={<VerifyDonationReceipt />} />
      <Route path="/verify/donation" element={<VerifyDonationReceipt />} />

      {/* Developer Reference: Phase 2 Global Design System UI Kit */}
      {import.meta.env.DEV && (
        <Route
          path="/dev/ui-kit"
          element={
            <Suspense fallback={null}>
              <UiKit />
            </Suspense>
          }
        />
      )}

      {/* Fallback 404 */}
      <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
