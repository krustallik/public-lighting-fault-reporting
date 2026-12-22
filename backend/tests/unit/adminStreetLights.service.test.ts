import { beforeEach, describe, expect, it, vi } from 'vitest';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../../src/db/pool.js', () => ({ pool: { query } }));

import { listStreetLights } from '../../src/services/adminStreetLights.service.js';

beforeEach(() => {
  query.mockReset();
  query.mockResolvedValueOnce({ rows: [{ count: '2' }] }).mockResolvedValueOnce({ rows: [] });
});

// What the queries return is checked against PostgreSQL in adminReadModels.postgres.test.ts.
describe('admin inventory list and untrusted input', () => {
  it('passes the search text as a parameter, never as SQL', async () => {
    await listStreetLights({ search: "x%' OR TRUE --", page: 2, limit: 50 });
    for (const [sql] of query.mock.calls) expect(sql).not.toContain('OR TRUE');
    expect(query.mock.calls[0][1]).toEqual(["%x\\%' OR TRUE --%"]);
    expect(query.mock.calls[1][1]).toEqual(["%x\\%' OR TRUE --%", 50, 50]);
  });

  it('cuts an overlong search to 100 characters', async () => {
    await listStreetLights({ search: 'x'.repeat(5000) });
    expect(query.mock.calls[0][1]).toEqual([`%${'x'.repeat(100)}%`]);
  });

  it('orders by id when the sort key is not one of the allowed columns', async () => {
    await listStreetLights({ sortBy: 'id); DROP TABLE light_points;--' as never, sortOrder: 'desc' });
    expect(query.mock.calls[1][0]).toContain('ORDER BY id DESC NULLS LAST, id ASC');
    expect(query.mock.calls[1][0]).not.toContain('DROP TABLE');
  });

  it('rejects an unknown period before touching the database', async () => {
    await expect(listStreetLights({ period: '1y' as never })).rejects.toMatchObject({
      status: 400,
      message: 'Neplatné obdobie',
    });
    expect(query).not.toHaveBeenCalled();
  });
});
