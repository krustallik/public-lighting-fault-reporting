import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { KOSICE_MAP_BOUNDS } from '@/config/kosiceMapBounds';
import type { MapTiles } from '@/config/mapTiles';
import type { MapEntryPosition } from '@/hooks/useMapEntryGeolocation';
import type { LightPoint } from '@/types/lightPoint';
import type { LampLabels } from '@/utils/lightPointPopup';
import { useLampMarkers } from './useLampMarkers';
import styles from './LeafletMap.module.css';

const KOSICE_CENTER: L.LatLngTuple = [48.7164, 21.2611];
const CITY_ZOOM = 12;
const DEVICE_COLOR = '#1a73e8';
/** A circle is drawn only for an accuracy that says something, in metres. */
const SHOWN_ACCURACY = { min: 15, max: 2000 };

interface LeafletMapProps {
  tiles: MapTiles;
  points: LightPoint[];
  labels: LampLabels & { zoomIn: string; zoomOut: string };
  devicePosition: MapEntryPosition | null;
  onReady: (map: L.Map | null) => void;
  /** Called after each batch of tiles: did at least one of them arrive? */
  onTiles: (arrived: boolean) => void;
  onSelect: (point: LightPoint) => void;
}

/** The map itself: the only component that talks to Leaflet. */
export function LeafletMap({ tiles, points, labels, devicePosition, onReady, onTiles, onSelect }: LeafletMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const { url, attribution, maxZoom } = tiles;
  const { zoomIn, zoomOut } = labels;

  useEffect(() => {
    const created = L.map(container.current!, {
      center: KOSICE_CENTER,
      zoom: CITY_ZOOM,
      maxZoom,
      maxBounds: KOSICE_MAP_BOUNDS,
      maxBoundsViscosity: 1,
      zoomControl: false,
    });
    const keepInsideCity = () => {
      // Reset first: a phone turned upright may zoom out less far than before.
      created.setMinZoom(0);
      created.setMinZoom(created.getBoundsZoom(KOSICE_MAP_BOUNDS, true));
    };
    keepInsideCity();
    created.on('resize', keepInsideCity);
    const observer = new ResizeObserver(() => created.invalidateSize());
    observer.observe(container.current!);
    setMap(created);
    onReady(created);
    return () => {
      observer.disconnect();
      onReady(null);
      setMap(null);
      created.remove();
    };
  }, [maxZoom, onReady]);

  useEffect(() => {
    if (!map) return;
    let arrived = false;
    const layer = L.tileLayer(url, { attribution, maxZoom })
      .on('loading', () => {
        arrived = false;
      })
      .on('tileload', () => {
        arrived = true;
      })
      .on('load', () => onTiles(arrived))
      .addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, url, attribution, maxZoom, onTiles]);

  useEffect(() => {
    if (!map) return;
    const control = L.control
      .zoom({
        position: 'topleft',
        zoomInText: '+',
        zoomOutText: '−',
        zoomInTitle: zoomIn,
        zoomOutTitle: zoomOut,
      })
      .addTo(map);
    return () => {
      control.remove();
    };
  }, [map, zoomIn, zoomOut]);

  // Where the device is. Only a hint: it is never what gets reported.
  useEffect(() => {
    if (!map || !devicePosition) return;
    const { latitude, longitude, accuracy } = devicePosition;
    const drawn = L.layerGroup().addTo(map);
    if (accuracy !== null && accuracy >= SHOWN_ACCURACY.min && accuracy <= SHOWN_ACCURACY.max) {
      L.circle([latitude, longitude], {
        radius: accuracy,
        interactive: false,
        className: 'device-accuracy',
        color: DEVICE_COLOR,
        weight: 1,
        opacity: 0.4,
        fillOpacity: 0.1,
      }).addTo(drawn);
    }
    L.circleMarker([latitude, longitude], {
      radius: 8,
      interactive: false,
      className: 'device-location-marker',
      color: '#ffffff',
      weight: 3,
      fillColor: DEVICE_COLOR,
      fillOpacity: 1,
    }).addTo(drawn);
    return () => {
      drawn.remove();
    };
  }, [map, devicePosition]);

  useLampMarkers(map, points, labels, onSelect);

  return <div ref={container} className={styles.map} />;
}
