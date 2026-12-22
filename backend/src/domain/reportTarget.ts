import type { QueryResultRow } from 'pg';
import { pool } from '../db/pool.js';
import { kosiceServiceAreaClassifier, type ServiceAreaClassification } from './serviceArea.js';

/** The only thing a report points at: an inventory lamp. Its data always comes from PostgreSQL. */
export interface ResolvedReportLamp {
  lightPointId: number;
  inventoryNumber: string;
  latitude: number;
  longitude: number;
}

export interface LightPointRepository {
  findLamp(id: number): Promise<{ inventoryNumber: string; latitude: number; longitude: number } | null>;
}

export class ReportTargetError extends Error {
  constructor(
    readonly status: 400 | 404 | 422 | 503,
    readonly code: string,
  ) {
    super(code);
    this.name = 'ReportTargetError';
  }
}

export const postgresLightPointRepository: LightPointRepository = {
  async findLamp(id) {
    const { rows } = await pool.query<
      QueryResultRow & { inventory_number: string; latitude: string; longitude: string }
    >(
      `SELECT inventory_number, ST_Y(geom)::text AS latitude, ST_X(geom)::text AS longitude
         FROM light_points WHERE id = $1`,
      [id],
    );
    const row = rows[0];
    return row
      ? { inventoryNumber: row.inventory_number, latitude: Number(row.latitude), longitude: Number(row.longitude) }
      : null;
  },
};

function validCoordinates(latitude: number, longitude: number): boolean {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

/**
 * Resolves the lamp a resident selected. Client-supplied coordinates do not exist in the
 * contract; the lamp row is canonical. An unknown (for example just deleted) lamp is a 404.
 */
export async function resolveReportLamp(
  lightPointId: unknown,
  repository: LightPointRepository = postgresLightPointRepository,
  classifyArea: (point: unknown) => ServiceAreaClassification = kosiceServiceAreaClassifier,
): Promise<ResolvedReportLamp> {
  if (typeof lightPointId !== 'number' || !Number.isSafeInteger(lightPointId) || lightPointId <= 0) {
    throw new ReportTargetError(400, 'invalid_light_point');
  }
  const lamp = await repository.findLamp(lightPointId);
  if (!lamp) throw new ReportTargetError(404, 'light_point_not_found');
  if (!validCoordinates(lamp.latitude, lamp.longitude)) throw new ReportTargetError(400, 'invalid_coordinates');

  const classification = classifyArea({ latitude: lamp.latitude, longitude: lamp.longitude });
  if (classification === 'unavailable') throw new ReportTargetError(503, 'service_area_unavailable');
  if (classification !== 'inside') {
    throw new ReportTargetError(
      classification === 'invalid-coordinate' ? 400 : 422,
      classification === 'invalid-coordinate' ? 'invalid_coordinates' : 'outside_service_area',
    );
  }
  return { lightPointId, ...lamp };
}
