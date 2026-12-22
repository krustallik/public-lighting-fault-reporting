export type MapTheme = 'light' | 'dark';

export interface MapTiles {
  url: string;
  /** HTML shown in the corner of the map, as the owner of the tiles requires. */
  attribution: string;
  maxZoom: number;
  /** The tiles have no dark variant, so the map darkens them itself. */
  darkened: boolean;
}

const OPENSTREETMAP = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
  maxZoom: 19,
};

/** The map in the background: any service with {z}/{x}/{y} tiles, OpenStreetMap when none is set. */
export function mapTiles(theme: MapTheme): MapTiles {
  const { VITE_MAP_TILE_URL, VITE_MAP_TILE_URL_DARK, VITE_MAP_ATTRIBUTION, VITE_MAP_MAX_ZOOM } = import.meta.env;
  const darkUrl = theme === 'dark' ? VITE_MAP_TILE_URL_DARK : undefined;
  return {
    url: darkUrl || VITE_MAP_TILE_URL || OPENSTREETMAP.url,
    attribution: VITE_MAP_ATTRIBUTION || OPENSTREETMAP.attribution,
    maxZoom: Number(VITE_MAP_MAX_ZOOM) || OPENSTREETMAP.maxZoom,
    darkened: theme === 'dark' && !darkUrl,
  };
}
