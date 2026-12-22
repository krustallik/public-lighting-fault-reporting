import { useEffect, useState } from 'react';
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

/** One marker for each lamp; lamps close to each other are drawn as one circle with their count. */
export function useLampMarkers(
  map: L.Map | null,
  points: LightPoint[],
  { inventory, choose }: LampLabels,
  onSelect: (point: LightPoint) => void,
): void {
  const sizes = useMarkerSizes(map);

  useEffect(() => {
    if (!map || !sizes) return;
    const icon = createLightPointMarkerIcon(sizes);
    const lamps = L.markerClusterGroup({
      showCoverageOnHover: false,
      maxClusterRadius: 50,
      disableClusteringAtZoom: 18,
      iconCreateFunction: (cluster) => clusterIcon(cluster.getChildCount(), sizes),
    });
    lamps.addLayers(
      points.map((point) => {
        const label = `${inventory}: ${point.inventory_number}. ${choose}`;
        return L.marker([point.latitude, point.longitude], { icon, title: label })
          .bindPopup(() => createLightPointPopup(point, { inventory, choose }, () => onSelect(point)))
          .on('add', (event) => {
            const element = (event.target as L.Marker).getElement();
            element?.setAttribute('role', 'button');
            element?.setAttribute('aria-label', label);
          });
      }),
    );
    map.addLayer(lamps);
    return () => {
      map.removeLayer(lamps);
    };
  }, [map, sizes, points, inventory, choose, onSelect]);
}
