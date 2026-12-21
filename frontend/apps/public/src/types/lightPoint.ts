/** Raw row shape returned by GET /api/light-points (extra columns from older backends are ignored). */
export interface LightPointApiRow {
  id: number;
  inventory_number: string;
  latitude: number | string;
  longitude: number | string;
}

/** A lamp as the public app knows it: the city's ID and where it stands. */
export interface LightPoint {
  id: number;
  inventory_number: string;
  latitude: number;
  longitude: number;
}

export function mapLightPointFromApi(row: LightPointApiRow): LightPoint {
  return {
    id: row.id,
    inventory_number: row.inventory_number,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
  };
}

export function isValidLightPointCoords(point: Pick<LightPoint, 'latitude' | 'longitude'>): boolean {
  const { latitude, longitude } = point;
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180 &&
    !(latitude === 0 && longitude === 0)
  );
}
