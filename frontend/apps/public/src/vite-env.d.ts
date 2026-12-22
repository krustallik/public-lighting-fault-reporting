/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ALLOW_DEVICE_MAP_RECENTER?: string;
  readonly VITE_MAP_TILE_PROVIDER?: string;
  readonly VITE_CARTO_TILES_APPROVED?: string;
  readonly VITE_CARTO_PUBLIC_KEY?: string;
}
