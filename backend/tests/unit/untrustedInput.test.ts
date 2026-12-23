import { beforeEach, describe, expect, it, vi } from 'vitest';

const { query, inTransaction } = vi.hoisted(() => ({ query: vi.fn(), inTransaction: vi.fn() }));
vi.mock('../../src/db/pool.js', () => ({
  pool: {
    query,
    connect: vi.fn(async () => {
      throw new Error('the database was asked');
    }),
  },
}));
vi.mock('../../src/db/transaction.js', () => ({ inTransaction }));

import * as controller from '../../src/controllers/adminStreetLights.controller.js';
import * as importController from '../../src/controllers/adminStreetLightsImport.controller.js';
import { getStreetLightDetail, listStreetLights } from '../../src/services/adminStreetLights.service.js';
import { buildStreetLightFilters } from '../../src/services/adminStreetLightsFilters.js';
import {
  createLightPoint,
  deleteLightPoint,
  getLightPointById,
  updateLightPoint,
} from '../../src/services/lightPoints.service.js';
import { confirmImport, getImportPreviewPage } from '../support/streetLightsImport.js';

const TOO_BIG = '99999999999';
const good = { inventory_number: 'L-1', latitude: 48.7, longitude: 21.2 };

beforeEach(() => {
  query.mockReset().mockResolvedValue({ rows: [] });
  inTransaction.mockReset().mockRejectedValue(new Error('the database was asked'));
});

async function send(handler: typeof controller.create, request: object) {
  const next = vi.fn();
  const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  await handler({ params: {}, query: {}, ...request } as never, response as never, next);
  return next.mock.calls[0]?.[0] as { status?: number; message?: string } | undefined;
}

/** The only query that may run is the one that reads the lamp. */
function storedLamp(latitude: string, longitude: string) {
  const client = {
    query: vi.fn().mockResolvedValue({ rows: [{ id: 5, inventory_number: 'L-1', latitude, longitude }] }),
  };
  inTransaction.mockImplementation(async (_pool: unknown, work: (c: unknown) => unknown) => work(client));
  return client;
}

describe('a lamp entered by hand', () => {
  it.each([
    ['nothing', {}],
    ['null', { latitude: null, longitude: null }],
    ['empty text', { latitude: '', longitude: ' ' }],
    ['a boolean', { latitude: true, longitude: true }],
    ['a list', { latitude: [48.7], longitude: [21.2] }],
    ['words', { latitude: 'abc', longitude: 21.2 }],
  ])('is refused when the coordinates are %s', async (_name, coordinates) => {
    expect(await send(controller.create, { body: { inventory_number: 'L-1', ...coordinates } })).toMatchObject({
      status: 400,
      message: 'Zadajte platnú zemepisnú šírku a dĺžku',
    });
    expect(inTransaction).not.toHaveBeenCalled();
  });

  it('accepts coordinates sent as numeric text', async () => {
    expect(
      await send(controller.create, { body: { inventory_number: 'L-1', latitude: '48.7', longitude: '21.2' } }),
    ).toMatchObject({ message: 'the database was asked' });
  });

  it.each([
    ['swapped', { latitude: 21.25, longitude: 48.7 }, 'Zemepisná šírka a dĺžka sú zrejme prehodené'],
    ['zero', { latitude: 0, longitude: 0 }, 'Súradnice sú 0, 0 – poloha chýba'],
    ['off the globe', { latitude: 91, longitude: 21 }, /mimo platného rozsahu/],
  ])('is refused when the position is %s, as in an import', async (_name, coordinates, message) => {
    await expect(createLightPoint({ ...good, ...coordinates })).rejects.toMatchObject({
      status: 400,
      message: expect.stringMatching(message),
    });
  });

  it.each([
    ['a line break', 'L\n1', 'Číslo stožiara obsahuje neplatné znaky'],
    ['a null byte', 'L\u00001', 'Číslo stožiara obsahuje neplatné znaky'],
    ['a spreadsheet formula', '=1+1', 'Číslo stožiara nesmie začínať znakom =, +, - alebo @'],
    ['201 characters', 'x'.repeat(201), 'Číslo stožiara je príliš dlhé (najviac 200 znakov)'],
  ])('is refused when the number has %s', async (_name, inventory_number, message) => {
    await expect(createLightPoint({ ...good, inventory_number })).rejects.toMatchObject({ status: 400, message });
  });

  it('may use the full 200 characters', async () => {
    await expect(createLightPoint({ ...good, inventory_number: 'x'.repeat(200) })).rejects.toThrow(
      'the database was asked',
    );
  });

  it('is checked together with the stored half of the position when only one half is edited', async () => {
    const client = storedLamp('48.7', '48.7');
    await expect(updateLightPoint(5, { latitude: 21.2 })).rejects.toThrow(/prehodené/);
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it('is refused when an edit sends an empty coordinate', async () => {
    const client = storedLamp('48.7', '21.2');
    expect(await send(controller.update, { params: { id: '5' }, body: { latitude: null } })).toMatchObject({
      status: 400,
    });
    expect(client.query).toHaveBeenCalledTimes(1);
  });
});

describe('a lamp outside Košice', () => {
  const paris = { latitude: 48.8566, longitude: 2.3522 };
  const refusal = { status: 422, code: 'LAMP_OUTSIDE_CITY', message: expect.stringContaining('mimo územia Košíc') };

  it('is not added before the operator confirms it', async () => {
    await expect(createLightPoint({ ...good, ...paris })).rejects.toMatchObject(refusal);
    expect(inTransaction).not.toHaveBeenCalled();
    await expect(createLightPoint({ ...good, ...paris, allow_outside: true })).rejects.toThrow(
      'the database was asked',
    );
  });

  it('counts only the literal confirmation of the form', async () => {
    const body = { ...good, ...paris };
    expect(await send(controller.create, { body: { ...body, allow_outside: 'false' } })).toMatchObject(refusal);
    expect(await send(controller.create, { body: { ...body, allow_outside: true } })).toMatchObject({
      message: 'the database was asked',
    });
  });

  it('is asked about when an edit moves the lamp there, not when only its number changes', async () => {
    storedLamp('48.7', '21.2');
    await expect(updateLightPoint(5, paris)).rejects.toMatchObject(refusal);
    const client = storedLamp(String(paris.latitude), String(paris.longitude));
    await expect(updateLightPoint(5, { ...paris, inventory_number: 'L-2' })).resolves.toBeDefined();
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE light_points'), expect.anything());
  });
});

describe('numbers a database column cannot hold', () => {
  it.each([TOO_BIG, '1e2', '0x10', '1.5', '-1', '0', 'abc'])('treats lamp %s as no lamp', async (id) => {
    await expect(getStreetLightDetail(id)).rejects.toMatchObject({ status: 400 });
    await expect(updateLightPoint(id, {})).rejects.toMatchObject({ status: 400 });
    await expect(deleteLightPoint(id)).rejects.toMatchObject({ status: 400 });
    expect(await getLightPointById(id)).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it('refuses such a number of an import', async () => {
    expect(await send(importController.getImportStatus, { params: { id: TOO_BIG } })).toMatchObject({ status: 400 });
    expect(await send(importController.getImportRows, { params: { id: TOO_BIG } })).toMatchObject({ status: 400 });
    query.mockResolvedValue({ rows: [{ id: 1 }] });
    expect(
      await send(importController.getImportRows, { params: { id: '1' }, query: { cursor: TOO_BIG } }),
    ).toMatchObject({ status: 400 });
  });

  it.each([
    [{ page: 1e30 }, 1_000_000, 20],
    [{ limit: 2.5 }, 1, 2],
    [{ page: 1.5 }, 1, 20],
    [{ page: NaN, limit: NaN }, 1, 20],
  ])('lists lamps for %j with whole numbers', async (input, page, limit) => {
    query.mockResolvedValue({ rows: [{ count: '0' }] });
    expect((await listStreetLights(input)).pagination).toMatchObject({ page, limit });
    expect(query.mock.calls[1][1]).toEqual([limit, (page - 1) * limit]);
  });
});

describe('text that means something to the database or to JavaScript', () => {
  it.each(['constructor', '__proto__', 'toString'])('sorts by id when asked for "%s"', async (sortBy) => {
    query.mockResolvedValue({ rows: [{ count: '0' }] });
    await listStreetLights({ sortBy: sortBy as never });
    expect(query.mock.calls[1][0]).toContain('ORDER BY id ASC');
  });

  it('looks for %, _ and \\ as ordinary characters', () => {
    expect(buildStreetLightFilters({ search: '50%_a\\' }).params).toEqual(['%50\\%\\_a\\\\%']);
  });

  it('drops a null byte from the search', () => {
    expect(buildStreetLightFilters({ search: '\u0000' })).toEqual({ where: '', params: [] });
    expect(buildStreetLightFilters({ search: 'a\u0000b' }).params).toEqual(['%ab%']);
  });

  it('answers that a preview was not found when its identifier is not one', async () => {
    await expect(getImportPreviewPage(1, 'abc')).rejects.toMatchObject({ status: 404 });
    await expect(confirmImport(1, 'abc', false)).rejects.toMatchObject({ status: 400 });
    expect(
      await send(importController.importConfirm, {
        admin: { id: 1 },
        body: { previewId: { a: 1 }, allowUpdate: false },
      }),
    ).toMatchObject({ status: 400 });
  });
});
