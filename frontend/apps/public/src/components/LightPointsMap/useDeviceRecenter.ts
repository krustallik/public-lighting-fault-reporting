import { useCallback, useEffect, useRef, useState } from 'react';
import type L from 'leaflet';
import { useMapEntryGeolocation, type MapEntryPosition } from '@/hooks/useMapEntryGeolocation';

const DEVICE_ZOOM = 16;

/** The "My location" button: finds the device if needed and moves the map there. It never chooses a lamp. */
export function useDeviceRecenter(map: L.Map | null) {
  const { status, position, requestPosition } = useMapEntryGeolocation();
  const [recentered, setRecentered] = useState(false);
  const wanted = useRef(false);

  const moveTo = useCallback((target: L.Map, { latitude, longitude }: MapEntryPosition) => {
    target.setView([latitude, longitude], DEVICE_ZOOM, { animate: false });
    setRecentered(true);
  }, []);

  useEffect(() => {
    if (!wanted.current || status === 'requesting' || status === 'idle') return;
    if (position && !map) return;
    wanted.current = false;
    if (position && map) moveTo(map, position);
  }, [map, moveTo, position, status]);

  const recenter = () => {
    if (position) {
      if (map) moveTo(map, position);
      return;
    }
    wanted.current = true;
    setRecentered(false);
    requestPosition();
  };

  return { status, position, recentered, recenter, canRecenter: status !== 'requesting' && status !== 'unsupported' };
}
