import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Circle, CircleMarker, MapContainer, TileLayer, ZoomControl, useMap } from 'react-leaflet';
import type L from 'leaflet';
import { useLocation, useNavigate } from 'react-router-dom';
import { resolveMapTileConfig, canRecenterMapToDeviceLocation } from '@/config/mapTiles';
import { KOSICE_MAP_BOUNDS } from '@/config/kosiceMapBounds';
import { usePrefersColorScheme } from '@/hooks/usePrefersColorScheme';
import { useMapEntryGeolocation } from '@/hooks/useMapEntryGeolocation';
import { useReportFormLocale } from '@/context/ReportFormLocaleContext';
import { ReportFormLocaleSwitch } from '@/components/ReportFormLocaleSwitch/ReportFormLocaleSwitch';
import { getLightPoints } from '@/services/lightPointsApi';
import type { LightPoint } from '@/types/lightPoint';
import { isValidLightPointCoords } from '@/types/lightPoint';
import { createReportNavigationState } from '@/utils/reportNavigationTarget';
import { FallbackKnownPointChooser } from './FallbackKnownPointChooser';
import { MarkerClusterLayer } from './MarkerClusterLayer';
import styles from './LightPointsMap.module.css';

const KOSICE_CENTER: [number, number] = [48.7164, 21.2611];
const CITY_ZOOM = 12;
const DEVICE_ZOOM = 16;

class MapRenderBoundary extends Component<{
  children: ReactNode;
  onFailure: () => void;
}, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onFailure();
  }

  render() {
    if (this.state.failed) {
      return <div className={styles.mapFailure} aria-hidden="true" />;
    }
    return this.props.children;
  }
}

function MapViewportController({ onMapReady }: { onMapReady: (map: L.Map | null) => void }) {
  const map = useMap();

  useEffect(() => {
    onMapReady(map);
    return () => onMapReady(null);
  }, [map, onMapReady]);

  useEffect(() => {
    const keepViewportInsideCity = () => {
      // Reset first so a narrower viewport can lower a min zoom computed for
      // a wider previous viewport (for example, after rotating a phone).
      map.setMinZoom(0);
      map.setMinZoom(map.getBoundsZoom(KOSICE_MAP_BOUNDS, true));
    };

    keepViewportInsideCity();
    map.on('resize', keepViewportInsideCity);
    return () => {
      map.off('resize', keepViewportInsideCity);
    };
  }, [map]);

  return null;
}

/** Shows where the device is. It is only a position hint: it is never a report target. */
function DeviceLocationMarker({ latitude, longitude, accuracy }: {
  latitude: number;
  longitude: number;
  accuracy: number | null;
}) {
  const center: [number, number] = [latitude, longitude];
  return (
    <>
      {accuracy !== null && accuracy >= 15 && accuracy <= 2000 && (
        <Circle
          center={center}
          radius={accuracy}
          interactive={false}
          pathOptions={{ color: '#1a73e8', weight: 1, opacity: 0.4, fillColor: '#1a73e8', fillOpacity: 0.1 }}
        />
      )}
      <CircleMarker
        center={center}
        radius={8}
        interactive={false}
        className="device-location-marker"
        pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 }}
      />
    </>
  );
}

export function LightPointsMap() {
  const [colorScheme, setColorScheme] = usePrefersColorScheme();
  const { locale, messages } = useReportFormLocale();
  const navigate = useNavigate();
  const location = useLocation();
  const geolocation = useMapEntryGeolocation();
  const mapRef = useRef<L.Map | null>(null);
  const recenterAfterLocationRequest = useRef(false);
  const [mapReady, setMapReady] = useState(false);
  const [points, setPoints] = useState<LightPoint[]>([]);
  const [dataError, setDataError] = useState(false);
  const [mapRenderFailed, setMapRenderFailed] = useState(false);
  const [tileBatchComplete, setTileBatchComplete] = useState(false);
  const [hasLoadedTileInCurrentBatch, setHasLoadedTileInCurrentBatch] = useState(false);
  const [locationStatus, setLocationStatus] = useState('');

  const navigationNotice =
    location.state && typeof location.state === 'object' && 'notice' in location.state
      ? location.state.notice
      : null;

  useEffect(() => {
    let active = true;
    getLightPoints()
      .then((data) => {
        if (active) setPoints(data.filter(isValidLightPointCoords));
      })
      .catch(() => {
        if (active) {
          setPoints([]);
          setDataError(true);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (geolocation.status === 'idle') {
      setLocationStatus('');
    } else if (geolocation.status === 'requesting') {
      setLocationStatus(messages.map.locationMessages.requesting);
    } else if (geolocation.status === 'denied' || geolocation.status === 'timeout' || geolocation.status === 'unsupported') {
      setLocationStatus(messages.map.locationMessages[geolocation.status]);
    } else if (geolocation.status === 'available') {
      setLocationStatus('');
    } else {
      setLocationStatus(messages.map.locationMessages.unavailable);
    }
  }, [geolocation.status, messages]);

  useEffect(() => {
    if (geolocation.status === 'denied' || geolocation.status === 'timeout' ||
      geolocation.status === 'unsupported' || geolocation.status === 'unavailable') {
      recenterAfterLocationRequest.current = false;
      return;
    }

    if (geolocation.status !== 'available' || !geolocation.position || !mapReady ||
      !recenterAfterLocationRequest.current || !mapRef.current) return;

    recenterAfterLocationRequest.current = false;
    mapRef.current.setView(
      [geolocation.position.latitude, geolocation.position.longitude],
      DEVICE_ZOOM,
      { animate: false }
    );
    setLocationStatus(messages.map.recenterStatus);
  }, [geolocation.position, geolocation.status, mapReady, messages.map.recenterStatus]);

  const setMapInstance = useCallback((map: L.Map | null) => {
    mapRef.current = map;
    setMapReady(map !== null);
  }, []);

  // The only thing a resident can do on the map: pick a lamp and report it.
  const handleSelectPoint = useCallback((point: LightPoint) => {
    navigate('/report', {
      state: createReportNavigationState({ kind: 'light-point', lightPointId: point.id }),
    });
  }, [navigate]);

  const tileConfig = resolveMapTileConfig(colorScheme);
  const mapTilesEnabled = tileConfig.enabled;
  const recenterAllowed = mapTilesEnabled && canRecenterMapToDeviceLocation();
  const locationFailed = geolocation.status === 'denied' ||
    geolocation.status === 'timeout' ||
    geolocation.status === 'unsupported' ||
    geolocation.status === 'unavailable';
  const locationRetryable = geolocation.status === 'idle' ||
    geolocation.status === 'denied' ||
    geolocation.status === 'timeout' ||
    geolocation.status === 'unavailable';
  const handleRecenter = () => {
    if (!recenterAllowed) return;
    if (!geolocation.position) {
      if (locationRetryable) {
        recenterAfterLocationRequest.current = true;
        geolocation.requestPosition();
      }
      return;
    }
    if (!mapRef.current) return;
    mapRef.current.setView(
      [geolocation.position.latitude, geolocation.position.longitude],
      DEVICE_ZOOM,
      { animate: false }
    );
    setLocationStatus(messages.map.recenterStatus);
  };

  // A few failed raster tiles are normal on a large map. Offer the lamp list
  // only when the latest completed visible tile batch rendered no tiles at all.
  const mapUnavailable = mapRenderFailed || !mapTilesEnabled || (tileBatchComplete && !hasLoadedTileInCurrentBatch);

  return (
    <main className={styles.wrapper} data-theme={colorScheme} data-tile-provider={tileConfig.provider}>
      <h1 className={styles.srOnly}>{messages.map.regionLabel}</h1>
      <div
        className={styles.mapRegion}
        role="region"
        aria-label={messages.map.regionLabel}
        tabIndex={-1}
      >
        <MapRenderBoundary
          onFailure={() => setMapRenderFailed(true)}
        >
          <MapContainer
            center={KOSICE_CENTER}
            zoom={CITY_ZOOM}
            maxZoom={tileConfig.maxZoom}
            maxBounds={KOSICE_MAP_BOUNDS}
            maxBoundsViscosity={1}
            className={styles.map}
            scrollWheelZoom
            zoomControl={false}
          >
            {mapTilesEnabled && (
              <TileLayer
                attribution={tileConfig.attribution}
                url={tileConfig.url}
                maxZoom={tileConfig.maxZoom}
                eventHandlers={{
                  loading: () => {
                    setHasLoadedTileInCurrentBatch(false);
                    setTileBatchComplete(false);
                  },
                  tileload: () => setHasLoadedTileInCurrentBatch(true),
                  load: () => setTileBatchComplete(true),
                }}
              />
            )}
            <ZoomControl
              position="topleft"
              zoomInText="+"
              zoomOutText="−"
              zoomInTitle={messages.map.zoomIn}
              zoomOutTitle={messages.map.zoomOut}
            />
            <MapViewportController onMapReady={setMapInstance} />
            {geolocation.position && (
              <DeviceLocationMarker
                latitude={geolocation.position.latitude}
                longitude={geolocation.position.longitude}
                accuracy={geolocation.position.accuracy}
              />
            )}
            {points.length > 0 && (
              <MarkerClusterLayer
                points={points}
                locale={locale}
                labels={{ inventory: messages.form.inventoryPrefix, choose: messages.map.choosePoint }}
                onSelectPoint={handleSelectPoint}
              />
            )}
          </MapContainer>
        </MapRenderBoundary>
      </div>

      <div className={styles.topControls} data-testid="map-controls-top">
        <ReportFormLocaleSwitch compact mapControl />
        <button
          className={styles.iconButton}
          type="button"
          aria-label={`${messages.map.toggleThemeLabel}: ${colorScheme === 'light' ? messages.map.darkThemeLabel : messages.map.lightThemeLabel}`}
          title={`${messages.map.toggleThemeLabel}: ${colorScheme === 'light' ? messages.map.darkThemeLabel : messages.map.lightThemeLabel}`}
          onClick={() => setColorScheme(colorScheme === 'light' ? 'dark' : 'light')}
        >
          <span aria-hidden="true">{colorScheme === 'light' ? '☾' : '☀'}</span>
        </button>
        <button
          className={`${styles.iconButton} ${styles.recenterButton}`}
          type="button"
          aria-label={messages.map.recenterLabel}
          aria-describedby={!recenterAllowed ? 'map-recenter-disabled-hint' : undefined}
          title={!recenterAllowed ? messages.map.recenterBlocked : !geolocation.position && locationFailed ? messages.map.recenterRetryLabel : messages.map.recenterLabel}
          onClick={handleRecenter}
          disabled={!recenterAllowed || (!geolocation.position && !locationRetryable)}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
            <circle cx="12" cy="12" r="7.25" />
            <circle cx="12" cy="12" r="2.25" />
            <path d="M12 1.75v3M12 19.25v3M1.75 12h3M19.25 12h3" />
          </svg>
          <span>{messages.map.recenterShortLabel}</span>
        </button>
      </div>
      {!recenterAllowed && (
        <p id="map-recenter-disabled-hint" className={styles.srOnly}>
          {messages.map.recenterBlocked}
        </p>
      )}

      {!mapUnavailable && (
        <div className={styles.bottomControls} data-testid="map-controls-bottom">
          <p className={styles.mapHint}>{messages.map.hint}</p>
        </div>
      )}

      {dataError && (
        <p className={styles.warningNotice} role="status" aria-live="polite">
          {messages.map.pointsFailure}
        </p>
      )}
      {locationFailed && (
        <p className={styles.locationNotice} role="status">{locationStatus}</p>
      )}
      {!locationFailed && (
        <p className={styles.srOnly} role="status" aria-live="polite" aria-label={messages.map.geolocationStatus}>
          {locationStatus}
        </p>
      )}
      {navigationNotice === 'target-required' && (
        <p className={styles.failureNotice} role="status">{messages.map.targetRequiredNotice}</p>
      )}

      {mapUnavailable && (
        <section className={styles.mapUnavailableNotice} role="alert" aria-labelledby="map-unavailable-title">
          <h2 id="map-unavailable-title">{messages.map.mapUnavailableTitle}</h2>
          <p>{messages.map.mapUnavailableDescription}</p>
          {points.length > 0 && (
            <FallbackKnownPointChooser
              points={points}
              locale={locale}
              messages={messages.map}
              onSelect={(point) => handleSelectPoint(point)}
            />
          )}
        </section>
      )}
    </main>
  );
}
