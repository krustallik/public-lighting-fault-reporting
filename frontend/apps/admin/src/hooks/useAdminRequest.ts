import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '@admin/utils/errorMessage';

interface RequestOptions<T> {
  /** Shown when the server gives no reason of its own. */
  failure: string;
  onLoaded?: (data: T) => void;
}

/**
 * Data of a page. The request runs again whenever `request` changes, so the caller wraps it in
 * `useCallback`. Older data stays visible until the new one arrives; a late older answer is dropped.
 */
export function useAdminRequest<T>(request: (signal: AbortSignal) => Promise<T>, options: RequestOptions<T>) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latestOptions = useRef(options);
  latestOptions.current = options;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError(null);
    request(signal)
      .then((loaded) => {
        if (signal.aborted) return;
        setData(loaded);
        latestOptions.current.onLoaded?.(loaded);
      })
      .catch((cause) => {
        if (signal.aborted) return;
        setData(null);
        setError(errorMessage(cause, latestOptions.current.failure));
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [request, attempt]);

  const reload = useCallback(() => setAttempt((count) => count + 1), []);
  return { data, loading, error, reload };
}
