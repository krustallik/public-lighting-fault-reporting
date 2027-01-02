import type { PoolClient } from 'pg';
import { pool } from '../db/pool.js';
import { inTransaction } from '../db/transaction.js';
import { canonicalizeInventoryNumber } from '../domain/inventoryIdentity.js';
import { inventoryNumberProblem, positionProblem } from '../domain/lampRules.js';
import { kosiceServiceAreaClassifier } from '../domain/serviceArea.js';
import type { CreateLightPointInput, LightPointRow, UpdateLightPointInput } from '../types/lightPoint.js';
import { AppError } from '../utils/AppError.js';
import { parseRecordId } from '../utils/requestNumbers.js';
import { forgetLampList } from './lampList.js';

const LIGHT_POINT_COLUMNS = `
  id, inventory_number,
  ST_Y(geom)::text AS latitude, ST_X(geom)::text AS longitude
`;

function normalizeIdentity(value: unknown): string {
  if (typeof value !== 'string') throw new AppError(400, 'Číslo stožiara je povinné');
  const identity = canonicalizeInventoryNumber(value);
  if (!identity) throw new AppError(400, 'Číslo stožiara je povinné');
  const problem = inventoryNumberProblem(identity);
  if (problem) throw new AppError(400, problem.message);
  return identity;
}

function assertPosition(latitude: number, longitude: number): void {
  const problem = positionProblem(latitude, longitude);
  if (problem) throw new AppError(400, problem.message);
}

/** Most often a mistyped coordinate. The form shows the message and asks whether to save the lamp anyway. */
function assertInsideCity(latitude: number, longitude: number): void {
  if (kosiceServiceAreaClassifier({ latitude, longitude }) !== 'outside') return;
  throw new AppError(422, 'Poloha je mimo územia Košíc – k takejto lampe sa nedá odoslať hlásenie.', {
    code: 'LAMP_OUTSIDE_CITY',
  });
}

/** A number that is already taken is the operator's to fix, so it must not surface as a server error. */
function explainTakenNumber(inventoryNumber: string) {
  return (error: unknown): never => {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      throw new AppError(409, `Číslo stožiara ${inventoryNumber} už v evidencii existuje`);
    }
    throw error;
  };
}

function safeChangedFields(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, unknown> {
  const allowed = ['inventory_number', 'longitude', 'latitude'];
  const result: Record<string, unknown> = {};
  for (const field of allowed) {
    const same =
      field === 'latitude' || field === 'longitude'
        ? Number(before[field]) === Number(after[field])
        : before[field] === after[field];
    if (!same) result[field] = { before: before[field], after: after[field] };
  }
  return result;
}

const ACTIVITY_ACTION: Record<'create' | 'update' | 'delete', string> = {
  create: 'light_point_created',
  update: 'light_point_updated',
  delete: 'light_point_deleted',
};

async function insertAudit(
  client: PoolClient,
  actorAdminId: number | null,
  actorUsernameSnapshot: string | null,
  entityId: number,
  inventoryNumber: string,
  action: 'create' | 'update' | 'delete',
  changedFields: Record<string, unknown>,
): Promise<void> {
  await client.query(
    `INSERT INTO inventory_audit_events
       (actor_admin_id, actor_username_snapshot, entity_id_snapshot, inventory_number_snapshot, action, changed_fields)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [actorAdminId, actorUsernameSnapshot, entityId, inventoryNumber, action, JSON.stringify(changedFields)],
  );
  if (actorAdminId !== null) {
    await client.query(
      `INSERT INTO admin_activity_logs (admin_id, actor_username_snapshot, action, entity_type, entity_id, details)
       VALUES ($1, COALESCE($2, (SELECT username FROM admins WHERE id = $1)), $3, 'light_point', $4, $5::jsonb)`,
      [
        actorAdminId,
        actorUsernameSnapshot,
        ACTIVITY_ACTION[action],
        entityId,
        JSON.stringify({ inventory_number: inventoryNumber }),
      ],
    );
  }
}

export async function getLightPointById(id: string | number): Promise<LightPointRow | null> {
  const numericId = parseRecordId(id);
  if (numericId === null) return null;
  const { rows } = await pool.query<LightPointRow>(`SELECT ${LIGHT_POINT_COLUMNS} FROM light_points WHERE id = $1`, [
    numericId,
  ]);
  return rows[0] ?? null;
}

export async function createLightPoint(
  input: CreateLightPointInput,
  actorAdminId: number | null = null,
  actorUsernameSnapshot: string | null = null,
): Promise<LightPointRow> {
  const inventoryNumber = normalizeIdentity(input.inventory_number);
  assertPosition(input.latitude, input.longitude);
  if (!input.allow_outside) assertInsideCity(input.latitude, input.longitude);
  const point = await inTransaction(pool, async (client) => {
    const { rows } = await client.query<{ id: number }>(
      `INSERT INTO light_points (inventory_number, geom)
       VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326))
       RETURNING id`,
      [inventoryNumber, input.longitude, input.latitude],
    );
    const id = rows[0].id;
    await insertAudit(client, actorAdminId, actorUsernameSnapshot, id, inventoryNumber, 'create', {
      inventory_number: { before: null, after: inventoryNumber },
      longitude: { before: null, after: input.longitude },
      latitude: { before: null, after: input.latitude },
    });
    const { rows: result } = await client.query<LightPointRow>(
      `SELECT ${LIGHT_POINT_COLUMNS} FROM light_points WHERE id = $1`,
      [id],
    );
    return result[0];
  }).catch(explainTakenNumber(inventoryNumber));
  forgetLampList();
  if (!point) throw new AppError(500, 'Failed to load created light point');
  return point;
}

export async function updateLightPoint(
  id: string | number,
  input: UpdateLightPointInput,
  actorAdminId: number | null = null,
  actorUsernameSnapshot: string | null = null,
): Promise<LightPointRow> {
  const numericId = parseRecordId(id);
  if (numericId === null) throw new AppError(400, 'Neplatné ID svetelného bodu');
  const point = await inTransaction(pool, async (client) => {
    const { rows: found } = await client.query<LightPointRow & { updated_at: Date }>(
      `SELECT ${LIGHT_POINT_COLUMNS}, updated_at FROM light_points WHERE id = $1 FOR UPDATE`,
      [numericId],
    );
    if (!found[0]) throw new AppError(404, 'Svetelný bod sa nenašiel');
    const { updated_at: changedAt, ...existing } = found[0];
    // The form shows the lamp as it was when the page opened; somebody else may have changed it since.
    if (input.updated_at !== undefined && new Date(input.updated_at).getTime() !== changedAt.getTime()) {
      throw new AppError(409, 'Svetelný bod medzitým zmenil niekto iný. Načítajte stránku znova a zmenu zopakujte.', {
        code: 'LAMP_CHANGED',
      });
    }
    const next: LightPointRow = {
      ...existing,
      inventory_number:
        input.inventory_number === undefined ? existing.inventory_number : normalizeIdentity(input.inventory_number),
      latitude: String(input.latitude ?? Number(existing.latitude)),
      longitude: String(input.longitude ?? Number(existing.longitude)),
    };
    if (input.latitude !== undefined || input.longitude !== undefined) {
      assertPosition(Number(next.latitude), Number(next.longitude));
    }
    const changedFields = safeChangedFields(
      existing as unknown as Record<string, unknown>,
      next as unknown as Record<string, unknown>,
    );
    if (Object.keys(changedFields).length === 0) return existing;
    const moved = 'latitude' in changedFields || 'longitude' in changedFields;
    if (moved && !input.allow_outside) assertInsideCity(Number(next.latitude), Number(next.longitude));
    await client.query(
      `UPDATE light_points SET inventory_number = $2,
         geom = ST_SetSRID(ST_MakePoint($3, $4), 4326), updated_at = NOW()
       WHERE id = $1`,
      [numericId, next.inventory_number, Number(next.longitude), Number(next.latitude)],
    );
    await insertAudit(
      client,
      actorAdminId,
      actorUsernameSnapshot,
      numericId,
      next.inventory_number,
      'update',
      changedFields,
    );
    const { rows } = await client.query<LightPointRow>(
      `SELECT ${LIGHT_POINT_COLUMNS} FROM light_points WHERE id = $1`,
      [numericId],
    );
    return rows[0];
  }).catch(explainTakenNumber(String(input.inventory_number)));
  forgetLampList();
  if (!point) throw new AppError(500, 'Failed to load updated light point');
  return point;
}

export async function deleteLightPoint(
  id: string | number,
  actorAdminId: number | null = null,
  actorUsernameSnapshot: string | null = null,
): Promise<{ id: number; deleted: true }> {
  const numericId = parseRecordId(id);
  if (numericId === null) throw new AppError(400, 'Neplatné ID svetelného bodu');
  const deleted = await inTransaction(pool, async (client) => {
    const { rows } = await client.query<{ id: number; inventory_number: string; geom: string }>(
      `SELECT id, inventory_number, ST_AsText(geom) AS geom
         FROM light_points WHERE id = $1 FOR UPDATE`,
      [numericId],
    );
    const existing = rows[0];
    if (!existing) throw new AppError(404, 'Svetelný bod sa nenašiel');
    await insertAudit(client, actorAdminId, actorUsernameSnapshot, numericId, existing.inventory_number, 'delete', {
      inventory_number: { before: existing.inventory_number, after: null },
      geom: { before: existing.geom, after: null },
    });
    await client.query('DELETE FROM light_points WHERE id = $1', [numericId]);
    return { id: numericId, deleted: true as const };
  });
  forgetLampList();
  return deleted;
}
