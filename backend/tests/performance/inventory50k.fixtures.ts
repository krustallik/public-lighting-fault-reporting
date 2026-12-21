export interface SyntheticInventoryRecord {
  inventory_number: string;
  latitude: number;
  longitude: number;
}

function randomFor(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = state;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4_294_967_296;
  };
}

/** Deterministic, synthetic Košice inventory: a pole id plus coordinates. */
export function generateSyntheticInventory(count = 50_000, seed = 20261030, prefix = 'BENCH50K'): SyntheticInventoryRecord[] {
  const random = randomFor(seed);
  return Array.from({ length: count }, (_, index) => ({
    inventory_number: `${prefix}-${String(index + 1).padStart(5, '0')}`,
    latitude: Number((48.62 + random() * 0.17).toFixed(7)),
    longitude: Number((21.13 + random() * 0.19).toFixed(7)),
  }));
}

function csvField(value: unknown): string {
  if (value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export type InventoryImportFormat = 'csv' | 'json' | 'geojson';

export function serializeSyntheticInventory(records: SyntheticInventoryRecord[], format: InventoryImportFormat): Buffer {
  if (format === 'csv') {
    const headers = ['inventory_number', 'latitude', 'longitude'];
    return Buffer.from([headers.join(','), ...records.map((record) => headers.map((header) => csvField(record[header as keyof SyntheticInventoryRecord])).join(','))].join('\r\n'), 'utf8');
  }
  if (format === 'json') return Buffer.from(JSON.stringify(records), 'utf8');
  return Buffer.from(JSON.stringify({
    type: 'FeatureCollection',
    features: records.map(({ latitude, longitude, ...properties }) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
      properties,
    })),
  }), 'utf8');
}

export function importMimeType(format: InventoryImportFormat): string {
  return format === 'csv' ? 'text/csv' : format === 'geojson' ? 'application/geo+json' : 'application/json';
}
