import { beforeEach, describe, expect, it, vi } from 'vitest';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../../src/db/pool.js', () => ({ pool: { query } }));
vi.mock('../../src/services/lightPoints.service.js', () => ({
  createLightPoint: vi.fn(), deleteLightPoint: vi.fn(), getLightPointById: vi.fn(), updateLightPoint: vi.fn(),
}));

import * as adminStreetLights from '../../src/services/adminStreetLights.service.js';

const { listStreetLights } = adminStreetLights;

beforeEach(() => {
  query.mockReset();
  query.mockResolvedValueOnce({ rows: [{ count: '2' }] }).mockResolvedValueOnce({ rows: [] });
});

describe('admin inventory search and sort SQL', () => {
  it('searches only the pole id with a parameter value and orders by id by default', async () => {
    await listStreetLights({ search: 'SOL 001' });
    const [countSql, countParams] = query.mock.calls[0];
    const [rowsSql, rowsParams] = query.mock.calls[1];
    expect(countSql).toContain('inventory_number ILIKE $1');
    expect(countSql).not.toMatch(/external_id|address|district|lamp_type|status/);
    expect(countParams).toEqual(['%SOL 001%']);
    expect(rowsSql).toContain('ORDER BY id ASC NULLS LAST, id ASC');
    expect(rowsParams).toEqual(['%SOL 001%', 20, 0]);
  });

  it('selects only id, inventory number, coordinates and timestamps', async () => {
    await listStreetLights({});
    const rowsSql = query.mock.calls[1][0] as string;
    expect(rowsSql).toContain('inventory_number');
    expect(rowsSql).not.toMatch(/external_id|address|district|lamp_type|status/);
  });

  it('ignores removed status, district and lamp-type filters instead of building SQL from them', async () => {
    await listStreetLights({ search: 'x', status: 'active', district: 'Staré Mesto', districtMissing: true, lampType: 'LED', lampTypeMissing: true } as never);
    const [sql, params] = query.mock.calls[0];
    expect(sql).not.toMatch(/status|district|lamp_type/);
    expect(params).toEqual(['%x%']);
  });

  it('keeps the search value out of the SQL text and bounds it', async () => {
    await listStreetLights({ search: "x%' OR TRUE --", page: 2, limit: 50 });
    const [sql, params] = query.mock.calls[0];
    expect(sql).not.toContain("x%' OR TRUE");
    expect(params).toEqual(["%x%' OR TRUE --%"]);
    expect(query.mock.calls[1][1]).toEqual(["%x%' OR TRUE --%", 50, 50]);
  });

  it('uses the exact primary-key lookup branch for numeric internal IDs', async () => {
    await listStreetLights({ search: '12345' });
    expect(query.mock.calls[0][0]).toContain('id = $2::integer');
    expect(query.mock.calls[0][1]).toEqual(['%12345%', 12345]);
  });

  it('sorts by inventory_number with the C collation and a deterministic tie-break', async () => {
    await listStreetLights({ sortBy: 'inventory_number', sortOrder: 'desc', page: 3, limit: 10 });
    expect(query.mock.calls[1][0]).toContain('ORDER BY inventory_number COLLATE "C" DESC NULLS LAST, id ASC');
    expect(query.mock.calls[1][1]).toEqual([10, 20]);
  });

  it.each(['district', 'lamp_type', 'status', 'external_id', 'address'])('falls back to id order for the removed sort key %s', async (sortBy) => {
    await listStreetLights({ sortBy: sortBy as never, sortOrder: 'desc' });
    expect(query.mock.calls[1][0]).toContain('ORDER BY id DESC NULLS LAST, id ASC');
  });

  it('falls back to the safe ID order for an unrecognized sort key', async () => {
    await listStreetLights({ sortBy: 'id); DROP TABLE light_points;--' as never, sortOrder: 'desc' });
    expect(query.mock.calls[1][0]).toContain('ORDER BY id DESC NULLS LAST, id ASC');
  });

  it('no longer offers filter options', () => {
    expect('getStreetLightFilterOptions' in adminStreetLights).toBe(false);
  });
});

describe('admin inventory report counts', () => {
  it('joins the anonymous report history without a time bound when no period is given', async () => {
    await listStreetLights({});
    const rowsSql = query.mock.calls[1][0] as string;
    expect(rowsSql).toContain('FROM fault_report_history');
    expect(rowsSql).toContain("target_kind = 'light-point'");
    expect(rowsSql).not.toContain('submitted_at >=');
    expect(rowsSql).toMatch(/AS report_count/);
    expect(rowsSql).toMatch(/AS last_report/);
    expect(query.mock.calls[1][1]).toEqual([20, 0]);
  });

  it.each([['24h', 86_400], ['7d', 604_800], ['30d', 2_592_000], ['90d', 7_776_000]])(
    'bounds the counts to the %s period with a bound parameter', async (period, seconds) => {
      await listStreetLights({ period: period as never, search: 'x' });
      const [sql, params] = query.mock.calls[1];
      expect(sql).toContain("submitted_at >= NOW() - ($2::integer * INTERVAL '1 second')");
      expect(params).toEqual(['%x%', seconds, 20, 0]);
      expect(query.mock.calls[0][1]).toEqual(['%x%']);
    });

  it('treats the period "all" like no period', async () => {
    await listStreetLights({ period: 'all' });
    expect(query.mock.calls[1][0]).not.toContain('submitted_at >=');
  });

  it('rejects an unknown period before touching the database', async () => {
    query.mockReset();
    await expect(listStreetLights({ period: '1y' as never })).rejects.toMatchObject({ status: 400, message: 'Neplatné obdobie' });
    expect(query).not.toHaveBeenCalled();
  });

  it.each([
    ['report_count', 'ORDER BY report_count DESC NULLS LAST, id ASC'],
    ['last_report', 'ORDER BY last_report DESC NULLS LAST, id ASC'],
  ])('can sort by %s using the aggregated columns', async (sortBy, orderBy) => {
    await listStreetLights({ sortBy: sortBy as never, sortOrder: 'desc' });
    expect(query.mock.calls[1][0]).toContain(orderBy);
  });
});
