import { useCallback, useEffect, useState } from 'react';
import type L from 'leaflet';
import { useLocation, useNavigate } from 'react-router-dom';
import { mapTiles } from '@/config/mapTiles';
import { usePrefersColorScheme } from '@/hooks/usePrefersColorScheme';
import { useReportFormLocale } from '@/context/ReportFormLocaleContext';
import { getLightPoints } from '@/services/lightPointsApi';
import { isValidLightPointCoords, type LightPoint } from '@/types/lightPoint';
import { createReportNavigationState } from '@/utils/reportNavigationTarget';
import { FallbackKnownPointChooser } from './FallbackKnownPointChooser';
import { LeafletMap } from './LeafletMap';
import { MapControls } from './MapControls';
import { MapRenderBoundary } from './MapRenderBoundary';
import { useDeviceRecenter } from './useDeviceRecenter';
import styles from './LightPointsMap.module.css';

function useLightPoints() {
  const [points, setPoints] = useState<LightPoint[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    getLightPoints()
      .then((all) => {
        if (active) setPoints(all.filter(isValidLightPointCoords));
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);
  return { points, failed };
}

export function LightPointsMap() {
  const [theme, setTheme] = usePrefersColorScheme();
  const {
    locale,
    messages: { page, map: messages, form },
  } = useReportFormLocale();
  const navigate = useNavigate();
  const { state: navigationState } = useLocation();
  const { points, failed: pointsFailed } = useLightPoints();
  const [map, setMap] = useState<L.Map | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  // A few missing tiles are normal. The list of lamps is offered only when none of the last batch arrived.
  const [tilesArrive, setTilesArrive] = useState(true);
  const device = useDeviceRecenter(map);

  // The only thing a resident can do on the map: pick a lamp and report it.
  const selectPoint = useCallback(
    (point: LightPoint) => {
      void navigate('/report', { state: createReportNavigationState({ kind: 'light-point', lightPointId: point.id }) });
    },
    [navigate],
  );

  const tiles = mapTiles(theme);
  const mapUnavailable = mapFailed || !tilesArrive;
  const locationFailed = ['denied', 'timeout', 'unsupported', 'unavailable'].includes(device.status);
  const locationMessage =
    device.status === 'idle'
      ? ''
      : device.status === 'available'
        ? device.recentered
          ? messages.recenterStatus
          : ''
        : messages.locationMessages[device.status];

  return (
    <main className={styles.wrapper} data-theme={theme} data-darken-tiles={tiles.darkened}>
      <h1 className={styles.srOnly}>{page.title}</h1>
      <div className={styles.mapRegion} role="region" aria-label={messages.regionLabel} tabIndex={-1}>
        <MapRenderBoundary onFailure={() => setMapFailed(true)}>
          <LeafletMap
            tiles={tiles}
            points={points}
            labels={{
              inventory: form.inventoryPrefix,
              choose: messages.choosePoint,
              zoomIn: messages.zoomIn,
              zoomOut: messages.zoomOut,
            }}
            devicePosition={device.position}
            onReady={setMap}
            onTiles={setTilesArrive}
            onSelect={selectPoint}
          />
        </MapRenderBoundary>
      </div>

      <MapControls
        messages={messages}
        theme={theme}
        onThemeChange={setTheme}
        recenterTitle={locationFailed ? messages.recenterRetryLabel : messages.recenterLabel}
        canRecenter={device.canRecenter}
        onRecenter={device.recenter}
      />

      {!mapUnavailable && (
        <div className={styles.bottomControls} data-testid="map-controls-bottom">
          <p className={styles.mapHint}>
            {messages.hint} <a href={messages.guideAddress}>{messages.guideLink}</a>
          </p>
        </div>
      )}

      {pointsFailed && (
        <p className={styles.warningNotice} role="status" aria-live="polite">
          {messages.pointsFailure}
        </p>
      )}
      {locationFailed ? (
        <p className={styles.locationNotice} role="status">
          {locationMessage}
        </p>
      ) : (
        <p className={styles.srOnly} role="status" aria-live="polite" aria-label={messages.geolocationStatus}>
          {locationMessage}
        </p>
      )}
      {navigationState?.notice === 'target-required' && (
        <p className={styles.failureNotice} role="status">
          {messages.targetRequiredNotice}
        </p>
      )}

      {mapUnavailable && (
        <section className={styles.mapUnavailableNotice} role="alert" aria-labelledby="map-unavailable-title">
          <h2 id="map-unavailable-title">{messages.mapUnavailableTitle}</h2>
          <p>{messages.mapUnavailableDescription}</p>
          {points.length > 0 && (
            <FallbackKnownPointChooser points={points} locale={locale} messages={messages} onSelect={selectPoint} />
          )}
        </section>
      )}
    </main>
  );
}
