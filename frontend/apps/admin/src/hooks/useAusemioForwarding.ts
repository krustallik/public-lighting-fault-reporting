import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '@admin/services/adminApi';
import type { AusemioForwardingSetting } from '@admin/types/admin';

const CHANGED = 'admin:ausemio-forwarding-changed';

/** The AUSEMIO switch as the server sees it. Every user of the hook follows a change made by any other. */
export function useAusemioForwarding() {
  const [setting, setSetting] = useState<AusemioForwardingSetting | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    adminApi
      .getAusemioForwardingSetting()
      .then((next) => {
        if (!cancelled) setSetting(next);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    const follow = (event: Event) => setSetting((event as CustomEvent<AusemioForwardingSetting>).detail);
    window.addEventListener(CHANGED, follow);
    return () => {
      cancelled = true;
      window.removeEventListener(CHANGED, follow);
    };
  }, []);

  const change = useCallback(async (enabled: boolean, confirmation?: string) => {
    const next = await adminApi.setAusemioForwardingSetting(enabled, confirmation);
    window.dispatchEvent(new CustomEvent(CHANGED, { detail: next }));
  }, []);

  return { setting, loadFailed, change };
}
