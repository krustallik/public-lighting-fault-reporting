import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet.markercluster';
import type { LightPoint } from '@/types/lightPoint';
import { createLightPointMarkerIcon } from '@/utils/lightPointMarkerIcon';
import { createLightPointPopup, type LampLabels } from '@/utils/lightPointPopup';
import { getMapMarkerSizesPx, type MapMarkerSizesPx } from '@/utils/mapMarkerSize';

function clusterIcon(count: number, sizes: MapMarkerSizesPx): L.DivIcon {
  const size = count < 10 ? 'small' : count < 50 ? 'medium' : 'large';
  return L.divIcon({
    html: `<div><span>${count}</span></div>`,
    className: `marker-cluster marker-cluster-${size}`,
    iconSize: [sizes.cluster[size], sizes.cluster[size]],
  });
}

/** The sizes come from CSS and may change with the size of the screen. */
function useMarkerSizes(map: L.Map | null): MapMarkerSizesPx | null {
  const [sizes, setSizes] = useState<MapMarkerSizesPx | null>(null);
  useEffect(() => {
    if (!map) return;
    const measure = () => {
      const measured = getMapMarkerSizesPx(map.getContainer());
      setSizes((current) => (JSON.stringify(current) === JSON.stringify(measured) ? current : measured));
    };
    measure();
    map.on('resize', measure);
    return () => {
      map.off('resize', measure);
    };
  }, [map]);
  return sizes;
}

/** The page can answer after each part of a long list. */
const LAMPS_AT_ONCE = 2000;

interface LampActions {
  labels: LampLabels;
  onSelect: (point: LightPoint) => void;
}

/** A marker of one lamp. Its texts are made only when it appears: of 50,000 lamps the map shows a few hundred. */
class LampMarker extends L.Marker {
  constructor(
    private readonly point: LightPoint,
    icon: L.DivIcon,
    private readonly current: Readonly<{ current: LampActions }>,
  ) {
    super([point.latitude, point.longitude], { icon });
  }

  override onAdd(map: L.Map): this {
    super.onAdd(map);
    if (!this.getPopup()) this.bindPopup(() => this.popup());
    this.getElement()?.setAttribute('role', 'button');
    this.rename();
    return this;
  }

  rename(): void {
    const element = this.getElement();
    if (!element) return;
    const { inventory, choose } = this.current.current.labels;
    element.title = `${inventory}: ${this.point.inventory_number}. ${choose}`;
    element.setAttribute('aria-label', element.title);
    if (this.isPopupOpen()) this.getPopup()?.update();
  }

  private popup(): HTMLElement {
    const { labels } = this.current.current;
    return createLightPointPopup(this.point, labels, () => this.current.current.onSelect(this.point));
  }
}

/** One marker for each lamp; lamps close to each other are drawn as one circle with their count. */
export function useLampMarkers(
  map: L.Map | null,
  points: LightPoint[],
  { inventory, choose }: LampLabels,
  onSelect: (point: LightPoint) => void,
): void {
  const sizes = useMarkerSizes(map);
  const drawn = useRef<L.MarkerClusterGroup | null>(null);
  // Another language must not draw all the lamps again, so the markers look here for what is valid now.
  const actions = useRef<LampActions>({ labels: { inventory, choose }, onSelect });

  useEffect(() => {
    actions.current = { labels: { inventory, choose }, onSelect };
    drawn.current?.eachLayer((marker) => (marker as LampMarker).rename());
  }, [inventory, choose, onSelect]);

  useEffect(() => {
    if (!map || !sizes) return;
    const icon = createLightPointMarkerIcon(sizes);
    const lamps = L.markerClusterGroup({
      showCoverageOnHover: false,
      maxClusterRadius: 50,
      disableClusteringAtZoom: 18,
      iconCreateFunction: (cluster) => clusterIcon(cluster.getChildCount(), sizes),
    });
    // First on the map: a group that is not there yet compares every lamp with all the others.
    map.addLayer(lamps);
    drawn.current = lamps;
    // `chunkedLoading` of the plugin does the same, but fails when the map is left before the last part.
    let added = 0;
    let nextPart: number | undefined;
    const addPart = () => {
      const part = points.slice(added, added + LAMPS_AT_ONCE);
      lamps.addLayers(part.map((point) => new LampMarker(point, icon, actions)));
      added += LAMPS_AT_ONCE;
      if (added < points.length) nextPart = window.setTimeout(addPart);
    };
    addPart();
    return () => {
      window.clearTimeout(nextPart);
      drawn.current = null;
      map.removeLayer(lamps);
    };
  }, [map, sizes, points]);
}
