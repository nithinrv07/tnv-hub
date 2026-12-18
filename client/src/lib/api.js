import { getToken, getRefreshToken, saveToken, clearToken } from './session.js';

let refreshPromise = null;

async function performRefresh() {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch('/api/auth/refresh', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken })
    });
    if (res.status === 401 || res.status === 403) return null;
    if (!res.ok) throw new Error('Refresh unavailable');
    const data = await res.json().catch(() => ({}));
    if (refreshToken !== getRefreshToken()) throw new Error('Session changed');
    if (data.ok && data.session?.access_token) {
      saveToken(data.session.access_token, data.session.refresh_token);
      return data.session.access_token;
    }
    throw new Error('Invalid refresh response');
  } finally {
    clearTimeout(timer);
  }
}

// Small fetch wrapper. Never throws: returns { ok, status, data } and turns
// network failures and timeouts into status 0 so screens can show a retry.
export async function api(path, { method = 'GET', body, token, timeoutMs = 15000, signal, _isRetry = false } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);

  try {
    if (signal?.aborted) return { ok: false, status: 0, data: {} };
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    const data = await res.json().catch(err => {
      if (res.ok && res.status !== 204) throw err;
      return {};
    });

    // Intercept 401 Unauthorized for authenticated endpoints
    if (res.status === 401 && token && !_isRetry && path !== '/api/auth/refresh') {
      if (token !== getToken()) return { ok: false, status: 401, data };
      if (!refreshPromise) {
        refreshPromise = performRefresh().finally(() => {
          refreshPromise = null;
        });
      }
      const newToken = await refreshPromise;
      if (controller.signal.aborted) return { ok: false, status: 0, data: {} };
      if (newToken && newToken === getToken()) {
        return api(path, { method, body, token: newToken, timeoutMs, signal, _isRetry: true });
      } else {
        if (token !== getToken()) return { ok: false, status: 401, data };
        clearToken();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('tnv:session-expired'));
        }
        return { ok: false, status: 401, data, sessionExpired: true };
      }
    }

    return { ok: res.ok, status: res.status, data };
  } catch (_err) {
    return { ok: false, status: 0, data: {} };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
