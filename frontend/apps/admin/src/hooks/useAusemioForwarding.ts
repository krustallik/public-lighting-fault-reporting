import { useEffect, useState } from 'react';
import { adminApi } from '@admin/services/adminApi';
import type { AusemioForwardingSetting } from '@admin/types/admin';

/** Read-only view of whether the backend currently forwards reports to the city system. */
export function useAusemioForwarding() {
  const [setting, setSetting] = useState<AusemioForwardingSetting | null>(null);

  useEffect(() => {
    let cancelled = false;
    adminApi
      .getAusemioForwardingSetting()
      .then((next) => {
        if (!cancelled) setSetting(next);
      })
      .catch(() => {
        /* Banner simply stays hidden if the status check fails. */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { setting };
}
