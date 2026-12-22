import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { pool } from '../../src/db/pool.js';
import { postgresLightPointRepository, resolveReportLamp } from '../../src/domain/reportTarget.js';
import { databaseTestsEnabled } from '../support/testDatabase.js';

const insertedIds = new Set<number>();

describe.skipIf(!databaseTestsEnabled)('PostgreSQL 16 report target integration', () => {
  afterEach(async () => {
    if (insertedIds.size === 0) return;
    await pool.query('DELETE FROM light_points WHERE id = ANY($1::integer[])', [[...insertedIds]]);
    insertedIds.clear();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('reads the lamp number and canonical coordinates from PostgreSQL, including a text ID with a comma', async () => {
    // Another lamp stands first in the table, so picking just any row would show.
    const other = await pool.query<{ id: number }>(
      `INSERT INTO light_points (inventory_number, geom)
       VALUES ($1, ST_SetSRID(ST_MakePoint(21.25, 48.72), 4326)) RETURNING id`,
      [`OTHER-${randomUUID()}`],
    );
    insertedIds.add(other.rows[0].id);
    const inventoryNumber = `SOL ${randomUUID().slice(0, 8)}, Aténska`;
    const inserted = await pool.query<{ id: number }>(
      `INSERT INTO light_points (inventory_number, geom)
       VALUES ($1, ST_SetSRID(ST_MakePoint(21.2611, 48.7164), 4326)) RETURNING id`,
      [inventoryNumber],
    );
    const id = inserted.rows[0].id;
    insertedIds.add(id);
    const resolved = await resolveReportLamp(id, postgresLightPointRepository);
    expect(resolved).toEqual({ lightPointId: id, inventoryNumber, latitude: 48.7164, longitude: 21.2611 });
  });

  it('rejects an inventory point whose canonical PostgreSQL location is outside Košice', async () => {
    const inserted = await pool.query<{ id: number }>(
      `INSERT INTO light_points (inventory_number, geom)
       VALUES ($1, ST_SetSRID(ST_MakePoint(22, 48.7164), 4326)) RETURNING id`,
      [`TEST-${randomUUID()}`],
    );
    const id = inserted.rows[0].id;
    insertedIds.add(id);

    await expect(resolveReportLamp(id, postgresLightPointRepository)).rejects.toMatchObject({
      status: 422,
      code: 'outside_service_area',
    });
  });

  it('returns not-found when the selected inventory point no longer exists', async () => {
    const inserted = await pool.query<{ id: number }>(
      `INSERT INTO light_points (inventory_number, geom)
       VALUES ($1, ST_SetSRID(ST_MakePoint(21.2611, 48.7164), 4326)) RETURNING id`,
      [`TEST-${randomUUID()}`],
    );
    const id = inserted.rows[0].id;
    await pool.query('DELETE FROM light_points WHERE id = $1', [id]);

    await expect(resolveReportLamp(id, postgresLightPointRepository)).rejects.toMatchObject({
      status: 404,
      code: 'light_point_not_found',
    });
  });
});
