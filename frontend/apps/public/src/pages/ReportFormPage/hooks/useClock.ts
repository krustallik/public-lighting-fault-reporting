import { useCallback, useEffect, useState } from 'react';

/**
 * Current time that keeps a countdown on the page up to date. It is read again when the page comes
 * back to the front, because timers stop while a phone is asleep. `null` turns the ticking off.
 * `refresh` returns the time it set: a countdown has to start from the same moment.
 */
export function useClock(everyMs: number | null): { now: number; refresh: () => number } {
  const [now, setNow] = useState(() => Date.now());
  const refresh = useCallback(() => {
    const time = Date.now();
    setNow(time);
    return time;
  }, []);

  useEffect(() => {
    if (everyMs === null) return;
    const timer = window.setInterval(refresh, everyMs);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [everyMs, refresh]);

  return { now, refresh };
}

export function secondsUntil(deadline: number, now: number): number {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}
