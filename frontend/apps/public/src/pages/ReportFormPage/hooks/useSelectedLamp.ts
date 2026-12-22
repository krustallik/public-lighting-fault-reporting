import { useEffect, useState } from 'react';
import { getLightPoint } from '@/services/lightPointsApi';

export interface SelectedLampState {
  inventoryNumber: string | null;
  lookupFailed: boolean;
}

/**
 * The city's number of the lamp, only so that the resident sees what they are reporting.
 * The server finds the lamp by its id again when the report arrives.
 */
export function useSelectedLamp(lightPointId: number): SelectedLampState {
  const [lamp, setLamp] = useState<SelectedLampState>({ inventoryNumber: null, lookupFailed: false });

  useEffect(() => {
    let cancelled = false;
    getLightPoint(lightPointId)
      .then((point) => {
        if (!cancelled) setLamp({ inventoryNumber: point.inventory_number, lookupFailed: false });
      })
      .catch(() => {
        if (!cancelled) setLamp({ inventoryNumber: null, lookupFailed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [lightPointId]);

  return lamp;
}
