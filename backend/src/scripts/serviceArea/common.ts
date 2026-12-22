import { createHash } from 'node:crypto';

export interface GeometryJson {
  type: 'Polygon' | 'MultiPolygon';
  coordinates: number[][][] | number[][][][];
}

export function sha256(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function fail(message: string): never {
  throw new Error(message);
}
