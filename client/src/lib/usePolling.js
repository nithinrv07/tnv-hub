import { useEffect, useRef } from 'react';

// Refreshes data on a timer, but only while this tab is visible, and once right
// away when the person comes back to the tab or window. Each refresh makes the
// server read from Supabase, so polling hidden tabs every few seconds was a large
// share of the project's database egress.
//
//   usePolling(() => loadEvents(false), 30000, { enabled: !isModalOpen });
export default function usePolling(fn, intervalMs, { enabled = true } = {}) {
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!enabled) return undefined;
    let running = false;
    const run = async () => {
      if (running || document.visibilityState !== 'visible') return;
      running = true;
      try {
        await fnRef.current();
      } finally {
        running = false;
      }
    };
    const timer = setInterval(run, intervalMs);
    document.addEventListener('visibilitychange', run);
    window.addEventListener('focus', run);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('focus', run);
    };
  }, [intervalMs, enabled]);
}
