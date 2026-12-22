import { EventEmitter } from 'node:events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db/pool.js';
import { startImportQueueWorker, stopImportQueueWorker } from '../../src/services/importQueueWorker.service.js';
import { streamStreetLightsExport } from '../../src/services/streetLightsExport.service.js';
import {
  buildImportPreview, confirmImport, getImportBatch, listImportBatchRows, parseImportSource,
} from '../../src/services/streetLightsImport.service.js';

const enabled = process.env.P3_POSTGRES_INTEGRATION === 'true';
const prefix = `TRUTH-${Date.now()}-`;
let adminId = 0;

async function insertLamp(name: string, latitude: number, longitude: number): Promise<void> {
  await pool.query(
    'INSERT INTO light_points (inventory_number, geom) VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326))',
    [`${prefix}${name}`, longitude, latitude]
  );
}

const previewCsv = (...lines: string[]) => buildImportPreview(
  adminId, `${prefix}file.csv`,
  parseImportSource(Buffer.from(['cislo;lat;lon', ...lines].join('\n')), 'text/csv', 'file.csv'),
  'truth admin', 1, 100
);
const line = (name: string, latitude: number, longitude: number) => `${prefix}${name};${latitude};${longitude}`;

async function run(previewId: string, allowUpdate: boolean) {
  const { batchId } = await confirmImport(adminId, previewId, allowUpdate);
  const deadline = Date.now() + 15_000;
  for (;;) {
    const batch = await getImportBatch(batchId) as Record<string, unknown>;
    if (String(batch.status).startsWith('completed')) {
      const { items } = await listImportBatchRows(batchId, undefined, 100, 0);
      return { batch, rows: items as Array<{ outcome: string; safe_reason: string | null }> };
    }
    if (Date.now() > deadline) throw new Error(`batch ${batchId} is still ${batch.status}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function exportText(format: 'csv' | 'json' | 'geojson'): Promise<string> {
  let body = '';
  const response = Object.assign(new EventEmitter(), {
    statusCode: 0, destroyed: false, writableEnded: false, socket: null,
    setHeader: () => undefined, end: () => undefined, destroy: () => undefined,
    write: (chunk: string) => { body += chunk; return true; },
  });
  await streamStreetLightsExport(format, { search: prefix }, response as never);
  return body;
}

describe.skipIf(!enabled)('import results match what happened', () => {
  beforeAll(async () => {
    const { rows } = await pool.query<{ id: number }>(
      "INSERT INTO admins (username, password_hash) VALUES ($1, 'x') RETURNING id", [`${prefix}admin`]
    );
    adminId = rows[0].id;
    await insertLamp('same', 48.72, 21.25);
    await insertLamp('moved', 48.73, 21.26);
    await startImportQueueWorker();
  });

  afterAll(async () => {
    await stopImportQueueWorker();
    await pool.query("DELETE FROM import_batches WHERE filename LIKE $1 || '%'", [prefix]);
    await pool.query("DELETE FROM light_points WHERE inventory_number LIKE $1 || '%'", [prefix]);
    await pool.query('DELETE FROM admins WHERE id = $1', [adminId]);
    await pool.end();
  });

  const file = () => [
    line('same', 48.72, 21.25), line('moved', 48.7302, 21.26), line('new', 48.74, 21.27), 'ID;48,7;21,2',
  ];

  it('with updating off, leaves equal lamps "unchanged" and only differing ones "skipped"', async () => {
    const preview = await previewCsv(...file());
    expect(preview.summary).toEqual({ toCreate: 1, toUpdate: 1, unchanged: 1, skipped: 1, errors: 0 });
    expect(preview.results[1].message).toBe('Poloha sa líši o 22 m; prepíše sa iba pri zapnutej aktualizácii');

    const { batch, rows } = await run(preview.previewId, false);
    expect(batch).toMatchObject({
      status: 'completed', created_rows: 1, updated_rows: 0, unchanged_rows: 1, skipped_rows: 2, failed_rows: 0,
    });
    expect(rows.map((row) => row.outcome)).toEqual(['unchanged', 'skipped', 'created', 'skipped']);
    expect(rows[1].safe_reason).toBe('Poloha sa líši, ale aktualizácia existujúcich bodov bola vypnutá');
    expect(rows[3].safe_reason).toBe('Zástupné číslo „ID“ namiesto čísla stožiara');
  });

  it('with updating on, moves only the lamp that differs', async () => {
    const preview = await previewCsv(...file());
    expect(preview.summary).toEqual({ toCreate: 0, toUpdate: 1, unchanged: 2, skipped: 1, errors: 0 });
    const { batch, rows } = await run(preview.previewId, true);
    expect(batch).toMatchObject({ updated_rows: 1, unchanged_rows: 2, created_rows: 0, skipped_rows: 1 });
    expect(rows.map((row) => row.outcome)).toEqual(['unchanged', 'updated', 'unchanged', 'skipped']);
  });

  it('treats a difference below a centimetre as the same position, in preview and result', async () => {
    const preview = await previewCsv(line('same', 48.720000001, 21.250000001));
    expect(preview.summary).toMatchObject({ unchanged: 1, toUpdate: 0 });
    expect((await run(preview.previewId, true)).rows[0].outcome).toBe('unchanged');
  });

  it('explains duplicates and lets a valid row through when its twin is broken', async () => {
    const preview = await previewCsv(
      line('twice', 48.71, 21.21), line('twice', 48.71, 21.21),
      line('clash', 48.71, 21.22), line('clash', 48.71, 21.23),
      line('half', 48.71, 21.24), `${prefix}half;abc;21,24`,
    );
    expect(preview.results.map((row) => [row.action, row.message ?? ''])).toEqual([
      ['create', ''],
      ['skip', 'Duplicita riadku 1'],
      ['error', 'Číslo stožiara sa v súbore opakuje s rozdielnymi súradnicami (riadky 3, 4)'],
      ['error', 'Číslo stožiara sa v súbore opakuje s rozdielnymi súradnicami (riadky 3, 4)'],
      ['create', ''],
      ['error', 'Neplatná zemepisná šírka „abc“'],
    ]);
  });

  it('shows the outside-Košice warning next to the row that will be imported', async () => {
    const preview = await previewCsv(line('far', 48.1486, 17.1077));
    expect(preview.results[0]).toMatchObject({
      action: 'create', message: 'Poloha je mimo územia Košíc – k takejto lampe sa nedá odoslať hlásenie',
    });
  });

  it('refuses an expired preview and confirms a repeated request only once', async () => {
    const preview = await previewCsv(line('once', 48.75, 21.24));
    const first = await confirmImport(adminId, preview.previewId, false);
    expect((await confirmImport(adminId, preview.previewId, true)).batchId).toBe(first.batchId);

    const stale = await previewCsv(line('stale', 48.75, 21.24));
    await pool.query(
      "UPDATE import_batches SET preview_expires_at = NOW() - INTERVAL '1 second' WHERE confirmation_key = $1",
      [stale.previewId]
    );
    await expect(confirmImport(adminId, stale.previewId, false)).rejects.toThrow('Náhľad importu vypršal');
  });

  it.each(['csv', 'json', 'geojson'] as const)('imports its own %s export back as all unchanged', async (format) => {
    await insertLamp(`round ${format} "quoted", text`, 48.7312345678901, 21.2398765432109);
    const text = await exportText(format);
    const rows = parseImportSource(Buffer.from(text), 'application/octet-stream', `export.${format}`);
    const preview = await buildImportPreview(adminId, `${prefix}export.${format}`, rows, 'truth admin', 1, 100);
    expect(preview.summary).toEqual({
      toCreate: 0, toUpdate: 0, unchanged: rows.length, skipped: 0, errors: 0,
    });
    expect(rows.length).toBeGreaterThan(2);
  });
});
