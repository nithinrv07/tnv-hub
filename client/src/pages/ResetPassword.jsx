import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';

export default function ResetPassword() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [success, setSuccess] = useState(false);

  const validateField = (name, p = password, cp = confirmPassword) => {
    if (name === 'password') return p.length < 8 ? 'Password must be at least 8 characters long.' : '';
    if (name === 'confirmPassword') return cp !== p ? 'New password and confirm password do not match.' : '';
    return '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!token) {
      setError('Reset link is missing or invalid. Please request a new password reset.');
      return;
    }

    const pErr = validateField('password', password, confirmPassword);
    const cpErr = validateField('confirmPassword', password, confirmPassword);
    setFieldErrors({ password: pErr, confirmPassword: cpErr });
    if (pErr || cpErr) {
      document.getElementById(pErr ? 'reset-password' : 'reset-confirm-password')?.focus();
      return;
    }

    setLoading(true);
    const res = await api('/api/auth/reset-password', {
      method: 'POST',
      body: { token, password }
    });
    setLoading(false);
    if (!res.ok) {
      setError(res.data?.error || 'Failed to update password. Please request a new reset link.');
      return;
    }
    setSuccess(true);
    setTimeout(() => navigate('/login'), 2000);
  };

  return (
    <div className="min-h-screen bg-neutral-light flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <Link to="/" className="inline-block">
          <img src="/tnv-logo.png" alt="TNV Logo" className="h-16 w-16 mx-auto rounded-full bg-white shadow-sm p-1" />
        </Link>
        <h1 className="mt-4 text-2xl sm:text-3xl font-extrabold text-neutral-ink font-display">
          Set New Password
        </h1>
        <p className="mt-2 text-sm text-neutral-600">
          Create a strong password for your Tamil Nadu Volunteers account.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-6 shadow-sm border border-neutral-200 rounded-2xl sm:px-10">
          {success ? (
            <div className="text-center">
              <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <h2 className="text-lg font-bold text-neutral-ink">Password Reset Successfully!</h2>
              <p className="mt-2 text-xs text-neutral-600">
                Redirecting you to the sign in portal...
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {error && (
                <div role="alert" className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl">
                  {error}
                </div>
              )}

              <div>
                <label htmlFor="reset-password" className="block text-xs font-bold text-neutral-700 uppercase tracking-wider mb-1">
                  New Password (min 8 chars)
                </label>
                <input
                  id="reset-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) setFieldErrors(p => ({ ...p, password: '' }));
                  }}
                  onBlur={() => setFieldErrors(p => ({ ...p, password: validateField('password') }))}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'reset-password-error' : undefined}
                  className={`w-full px-3.5 py-2.5 rounded-xl border focus:ring-2 text-sm ${fieldErrors.password ? 'border-status-no-answer focus:ring-status-no-answer/40' : 'border-neutral-300 focus:ring-brand-green'}`}
                />
                {fieldErrors.password && <p id="reset-password-error" role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{fieldErrors.password}</p>}
              </div>

              <div>
                <label htmlFor="reset-confirm-password" className="block text-xs font-bold text-neutral-700 uppercase tracking-wider mb-1">
                  Confirm New Password
                </label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (fieldErrors.confirmPassword) setFieldErrors(p => ({ ...p, confirmPassword: '' }));
                  }}
                  onBlur={() => setFieldErrors(p => ({ ...p, confirmPassword: validateField('confirmPassword') }))}
                  aria-invalid={Boolean(fieldErrors.confirmPassword)}
                  aria-describedby={fieldErrors.confirmPassword ? 'reset-confirm-error' : undefined}
                  className={`w-full px-3.5 py-2.5 rounded-xl border focus:ring-2 text-sm ${fieldErrors.confirmPassword ? 'border-status-no-answer focus:ring-status-no-answer/40' : 'border-neutral-300 focus:ring-brand-green'}`}
                />
                {fieldErrors.confirmPassword && <p id="reset-confirm-error" role="alert" className="mt-1 text-xs font-medium text-status-no-answer">{fieldErrors.confirmPassword}</p>}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full btn bg-brand-green text-white hover:bg-brand-green-dark rounded-xl py-2.5 text-sm font-bold shadow-sm transition-all"
              >
                {loading ? 'Updating Password...' : 'Save New Password'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
