import type { Request, Response } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  getImportBatches,
  getIntegrationLogs,
  getInventoryAuditLogs,
} from '../../src/controllers/adminLogs.controller.js';
import { runMigrations } from '../../src/db/migrate.js';
import { pool } from '../../src/db/pool.js';
import { createPostgresDeliveryLog } from '../../src/integrations/ausemio/deliveryLog.js';
import { listAdminActivityLogs, logAdminActivity } from '../../src/services/adminActivity.service.js';
import { getAdminDashboardOverview } from '../../src/services/adminDashboard.service.js';
import {
  getStreetLightDetail,
  listStreetLights,
  type ListStreetLightsQuery,
} from '../../src/services/adminStreetLights.service.js';
import { PostgresFaultHistoryStore } from '../../src/services/faultHistory/faultHistoryStore.js';
import {
  deleteLightPoint,
  getLightPointById,
  getLightPointsInViewport,
  updateLightPoint,
} from '../../src/services/lightPoints.service.js';
import { databaseTestsEnabled } from '../support/testDatabase.js';

const tag = `READ-${process.pid}-${Date.now()}`;
const lamp: Record<'busy' | 'recent' | 'old' | 'quiet', number> = { busy: 0, recent: 0, old: 0, quiet: 0 };
let adminId = 0;

type Page = { items: Array<Record<string, unknown>>; total: number; totalPages?: number };

/** Calls a controller the way Express does and returns the `data` it answers with. */
async function answer(
  handler: (req: Request, res: Response, next: (error?: unknown) => void) => Promise<void>,
  query = {},
): Promise<unknown> {
  let body: { data: unknown } | undefined;
  let failure: unknown;
  await handler(
    { query } as Request,
    {
      json: (value: { data: unknown }) => {
        body = value;
      },
    } as unknown as Response,
    (error) => {
      failure = error;
    },
  );
  if (failure) throw failure;
  return body!.data;
}

async function report(lightId: number, age: string): Promise<void> {
  await pool.query(
    `INSERT INTO fault_report_history (submitted_at, service_code, fault_type_code, target_kind, light_point_id, target_geom)
     SELECT clock_timestamp() - $2::interval, 2, 'Q10', 'light-point', id, geom FROM light_points WHERE id = $1`,
    [lightId, age],
  );
}

async function removeRows(): Promise<void> {
  await pool.query('DELETE FROM fault_report_history WHERE light_point_id = ANY($1::int[])', [Object.values(lamp)]);
  await pool.query('DELETE FROM inventory_audit_events WHERE inventory_number_snapshot LIKE $1', [`${tag}%`]);
  await pool.query('DELETE FROM import_batches WHERE filename LIKE $1', [`${tag}%`]);
  await pool.query("DELETE FROM integration_logs WHERE reference_code LIKE $1 OR request_payload->>'url' LIKE $1", [
    `${tag}%`,
  ]);
  await pool.query('DELETE FROM admin_activity_logs WHERE action LIKE $1', [`${tag}%`]);
  await pool.query('DELETE FROM light_points WHERE inventory_number LIKE $1', [`${tag}%`]);
  await pool.query('DELETE FROM admins WHERE username LIKE $1', [`${tag}%`]);
}

describe.skipIf(!databaseTestsEnabled)('what the admin panel reads from PostgreSQL', () => {
  beforeAll(async () => {
    await runMigrations(pool);
    const names = Object.keys(lamp) as Array<keyof typeof lamp>;
    for (const [index, name] of names.entries()) {
      const { rows } = await pool.query<{ id: number }>(
        `INSERT INTO light_points (inventory_number, geom)
         VALUES ($1, ST_SetSRID(ST_MakePoint($2, 48.7), 4326)) RETURNING id`,
        [`${tag}-${name}`, 21.2 + index / 100],
      );
      lamp[name] = rows[0].id;
    }
    adminId = (
      await pool.query<{ id: number }>('INSERT INTO admins (username, password_hash) VALUES ($1, $2) RETURNING id', [
        `${tag}-admin`,
        'not-a-hash',
      ])
    ).rows[0].id;
  });
  afterAll(removeRows);

  it('counts reports of the last 24 hours, 7 and 30 days, and lists the newest eight first', async () => {
    await report(lamp.old, '40 days');
    const before = await getAdminDashboardOverview();
    for (const age of ['1 hour', '23 hours 59 minutes']) await report(lamp.busy, age);
    for (const age of ['24 hours 1 minute', '6 days 23 hours']) await report(lamp.busy, age);
    for (const age of ['7 days 1 minute', '29 days 23 hours']) await report(lamp.busy, age);
    for (const age of ['30 days 1 minute', '-1 hour']) await report(lamp.old, age);
    await report(lamp.recent, '2 hours');
    await report(lamp.recent, '3 hours');

    const after = await getAdminDashboardOverview();
    expect(after.reports24h - before.reports24h).toBe(4);
    expect(after.reports7d - before.reports7d).toBe(6);
    expect(after.reports30d - before.reports30d).toBe(8);
    const lamps = await pool.query<{ total: number }>('SELECT COUNT(*)::int AS total FROM light_points');
    expect(after.inventoryTotal).toBe(lamps.rows[0].total);

    expect(after.recent).toHaveLength(8);
    expect(after.recent.slice(0, 4).map((row) => row.light_point_id)).toEqual([
      lamp.old,
      lamp.busy,
      lamp.recent,
      lamp.recent,
    ]);
    expect(after.recent[1]).toMatchObject({
      inventory_number: `${tag}-busy`,
      latitude: 48.7,
      longitude: 21.2,
      fault_type_code: 'Q10',
    });
  });

  it('pages through all reports newest first, also those whose lamp is gone', async () => {
    await pool.query(
      `INSERT INTO fault_report_history (submitted_at, service_code, target_kind, light_point_id, target_geom)
       SELECT '2099-01-01', 2, 'light-point', id, ST_SetSRID(ST_MakePoint(21.5, 48.6), 4326)
         FROM unnest(ARRAY[$1::int, 2147483647]) WITH ORDINALITY AS chosen(id, position) ORDER BY position`,
      [lamp.quiet],
    );
    try {
      const history = new PostgresFaultHistoryStore(pool);
      const first = await history.listHistory({ limit: 1, offset: 0 });
      const second = await history.listHistory({ limit: 1, offset: 1 });
      expect(first.items).toEqual([
        expect.objectContaining({
          light_point_id: 2_147_483_647,
          inventory_number: null,
          latitude: 48.6,
          longitude: 21.5,
        }),
      ]);
      expect(second.items).toEqual([
        expect.objectContaining({ light_point_id: lamp.quiet, inventory_number: `${tag}-quiet` }),
      ]);
      expect((await getAdminDashboardOverview()).recent.slice(0, 2).map((row) => row.light_point_id)).toEqual([
        2_147_483_647,
        lamp.quiet,
      ]);
      const stored = await pool.query<{ total: number }>('SELECT COUNT(*)::int AS total FROM fault_report_history');
      expect(first.total).toBe(stored.rows[0].total);
    } finally {
      await pool.query("DELETE FROM fault_report_history WHERE submitted_at = '2099-01-01'");
    }
  });

  it('ranks lamps by the number of reports in the chosen period', async () => {
    const list = (query: ListStreetLightsQuery) => listStreetLights({ search: tag, ...query });
    const counts = async (period: ListStreetLightsQuery['period']) => {
      const result = await list({ period, reportedOnly: true, sortBy: 'report_count', sortOrder: 'desc' });
      expect(result.pagination.total).toBe(result.items.length);
      return Object.fromEntries(
        result.items.map((row) => [row.inventory_number.slice(tag.length + 1), row.report_count]),
      );
    };
    // A report dated in the future (a wrong clock) counts as recent instead of disappearing.
    expect(await counts('24h')).toEqual({ busy: 2, recent: 2, old: 1 });
    expect(await counts('7d')).toEqual({ busy: 4, recent: 2, old: 1 });
    expect(await counts('30d')).toEqual({ busy: 6, recent: 2, old: 1 });
    expect(await counts('90d')).toEqual({ busy: 6, recent: 2, old: 3 });
    expect(await counts('all')).toEqual({ busy: 6, recent: 2, old: 3 });

    const ranked = await list({ sortBy: 'report_count', sortOrder: 'desc' });
    expect(ranked.items.map((row) => row.id)).toEqual([lamp.busy, lamp.old, lamp.recent, lamp.quiet]);
    expect(ranked.items[3]).toMatchObject({ report_count: 0, last_report: null });
    const newest = await list({ sortBy: 'last_report', sortOrder: 'desc' });
    expect(newest.items.map((row) => row.id)).toEqual([lamp.old, lamp.busy, lamp.recent, lamp.quiet]);
  });

  it('splits lamps into pages without repeating or losing one', async () => {
    const ids: number[] = [];
    for (const page of [1, 2, 3]) {
      const result = await listStreetLights({ search: tag, sortBy: 'inventory_number', page, limit: 2 });
      expect(result.pagination).toEqual({ page, limit: 2, total: 4, totalPages: 2 });
      ids.push(...result.items.map((row) => row.id));
    }
    expect(ids).toEqual([lamp.busy, lamp.old, lamp.quiet, lamp.recent]);
    expect((await getStreetLightDetail(lamp.old)).inventory_number).toBe(`${tag}-old`);
    expect((await getLightPointById(lamp.old))?.inventory_number).toBe(`${tag}-old`);
    await expect(getStreetLightDetail(2_147_483_647)).rejects.toMatchObject({ status: 404 });
  });

  it('finds a lamp by a part of its number in any letter case, or by its exact id', async () => {
    const found = async (search: string) => (await listStreetLights({ search, limit: 100 })).items.map((row) => row.id);
    expect(await found(`${tag.toLowerCase()}-OL`)).toEqual([lamp.old]);
    expect(await found(String(lamp.recent))).toContain(lamp.recent);
    expect(await found(`${tag}-nothing`)).toEqual([]);
  });

  it('returns only the lamps inside the visible part of the map', async () => {
    const visible = await getLightPointsInViewport([21.205, 48.69, 21.225, 48.71]);
    const mine = visible.filter((row) => row.inventory_number.startsWith(tag));
    expect(mine.map((row) => row.id)).toEqual([lamp.old, lamp.recent]);
    expect(mine[0]).toMatchObject({ latitude: '48.7', longitude: '21.22' });
  });

  it('changes and deletes exactly the chosen lamp', async () => {
    expect(await updateLightPoint(lamp.quiet, { latitude: 48.75 }, adminId, `${tag}-admin`)).toMatchObject({
      id: lamp.quiet,
      inventory_number: `${tag}-quiet`,
      latitude: '48.75',
    });
    const positions = async () =>
      Object.fromEntries(
        (
          await pool.query<{ id: number; y: number }>(
            'SELECT id, ST_Y(geom)::float8 AS y FROM light_points WHERE inventory_number LIKE $1',
            [`${tag}%`],
          )
        ).rows.map((row) => [row.id, row.y]),
      );
    expect(await positions()).toEqual({
      [lamp.busy]: 48.7,
      [lamp.recent]: 48.7,
      [lamp.old]: 48.7,
      [lamp.quiet]: 48.75,
    });
    await deleteLightPoint(lamp.quiet, adminId, `${tag}-admin`);
    expect(await positions()).toEqual({ [lamp.busy]: 48.7, [lamp.recent]: 48.7, [lamp.old]: 48.7 });
    const audit = await pool.query(
      'SELECT action, entity_id_snapshot AS id FROM inventory_audit_events WHERE inventory_number_snapshot = $1 ORDER BY id',
      [`${tag}-quiet`],
    );
    expect(audit.rows).toEqual([
      { action: 'update', id: lamp.quiet },
      { action: 'delete', id: lamp.quiet },
    ]);
  });

  it('shows manual inventory changes page by page, without the ones made by an import', async () => {
    const batch = await pool.query<{ id: number }>('INSERT INTO import_batches (filename) VALUES ($1) RETURNING id', [
      `${tag}-first.csv`,
    ]);
    await pool.query(
      `INSERT INTO inventory_audit_events (entity_id_snapshot, inventory_number_snapshot, action, import_batch_id, created_at)
       VALUES (1, $1, 'create', NULL, '2099-01-02'), (2, $2, 'update', NULL, '2099-01-02'),
              (3, $3, 'delete', NULL, '2099-01-01'), (4, $4, 'create', $5, '2099-01-03')`,
      [`${tag}-a`, `${tag}-b`, `${tag}-c`, `${tag}-imported`, batch.rows[0].id],
    );
    const first = (await answer(getInventoryAuditLogs, { limit: '2' })) as Page;
    const second = (await answer(getInventoryAuditLogs, { limit: '2', page: '2' })) as Page;
    expect(first.items.map((row) => row.inventory_number)).toEqual([`${tag}-b`, `${tag}-a`]);
    expect(second.items[0]).toMatchObject({ inventory_number: `${tag}-c`, action: 'delete' });
    const stored = await pool.query<{ total: number }>(
      'SELECT COUNT(*)::int AS total FROM inventory_audit_events WHERE import_batch_id IS NULL',
    );
    expect(first.total).toBe(stored.rows[0].total);
  });

  it('shows import runs newest first, with the total for paging', async () => {
    await pool.query(
      `INSERT INTO import_batches (filename, uploaded_by_admin_id, created_at)
       VALUES ($1, $3, '2099-01-01'), ($2, $3, '2099-01-01')`,
      [`${tag}-second.csv`, `${tag}-third.csv`, adminId],
    );
    const stored = await pool.query<{ total: number }>('SELECT COUNT(*)::int AS total FROM import_batches');
    const first = (await answer(getImportBatches, { limit: '1' })) as Page;
    const second = (await answer(getImportBatches, { limit: '1', page: '2' })) as Page;
    expect(first.items).toEqual([
      expect.objectContaining({ filename: `${tag}-third.csv`, uploaded_by_username: `${tag}-admin` }),
    ]);
    expect(second.items).toEqual([expect.objectContaining({ filename: `${tag}-second.csv` })]);
    expect(first).toMatchObject({ total: stored.rows[0].total, totalPages: stored.rows[0].total });
  });

  it('shows what the AUSEMIO sender wrote down, refused and sent', async () => {
    const write = createPostgresDeliveryLog(pool);
    await write({
      status: 'failed',
      requestPayload: { url: `${tag}-refused` },
      responsePayload: { status: 422, errorFields: ['email'] },
      errorMessage: 'HTTP 422',
    });
    await write({ status: 'sent', requestPayload: { url: `${tag}-sent` }, responsePayload: { status: 201 } });
    const { rows: stored } = await pool.query(
      "SELECT id, request_payload, response_payload FROM integration_logs WHERE request_payload->>'url' LIKE $1 ORDER BY id",
      [`${tag}%`],
    );
    expect(stored.map(({ request_payload, response_payload }) => [request_payload, response_payload])).toEqual([
      [{ url: `${tag}-refused` }, { status: 422, errorFields: ['email'] }],
      [{ url: `${tag}-sent` }, { status: 201 }],
    ]);
    const shown = (await answer(getIntegrationLogs)) as Array<Record<string, unknown>>;
    expect(stored.map(({ id }) => shown.find((row) => row.id === id))).toEqual([
      expect.objectContaining({ integration_type: 'ausemio', status: 'failed', error_message: 'HTTP 422' }),
      expect.objectContaining({ integration_type: 'ausemio', status: 'sent', error_message: null }),
    ]);
  });

  it('shows the last hundred attempts to send a report, newest first', async () => {
    await pool.query(
      `INSERT INTO integration_logs (reference_code, integration_type, status, created_at)
       SELECT $1 || '-' || n, 'ausemio', 'sent', timestamptz '2099-01-01' + n * interval '1 minute'
         FROM generate_series(1, 101) n`,
      [tag],
    );
    const rows = (await answer(getIntegrationLogs)) as Array<{ reference_code: string }>;
    expect(rows).toHaveLength(100);
    expect(rows[0].reference_code).toBe(`${tag}-101`);
    expect(rows[99].reference_code).toBe(`${tag}-2`);
  });

  it('keeps the name of the administrator who did something, even after the account is gone', async () => {
    await logAdminActivity(adminId, `${tag}-did`, 'light_point', lamp.busy, {});
    await logAdminActivity(null, `${tag}-system`, null, null, {});
    await pool.query('DELETE FROM admins WHERE id = $1', [adminId]);
    expect((await listAdminActivityLogs(1)).items).toHaveLength(1);
    const { items, total } = await listAdminActivityLogs(100);
    const names = Object.fromEntries(items.map((row) => [row.action, row.admin_username]));
    expect(names[`${tag}-did`]).toBe(`${tag}-admin`);
    expect(names).toHaveProperty(`${tag}-system`, null);
    const stored = await pool.query<{ total: number }>('SELECT COUNT(*)::int AS total FROM admin_activity_logs');
    expect(total).toBe(stored.rows[0].total);
  });
});
