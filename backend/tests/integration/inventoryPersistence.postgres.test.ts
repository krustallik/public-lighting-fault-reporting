import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { pool } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';
import { canonicalizeInventoryNumber } from '../../src/domain/inventoryIdentity.js';
import { createLightPoint, deleteLightPoint, updateLightPoint } from '../../src/services/lightPoints.service.js';
import {
  buildImportPreview,
  confirmImport,
  getImportBatch,
  getImportPreviewPage,
  listImportBatchRows,
  parseImportSource,
} from '../support/streetLightsImport.js';
import {
  startImportQueueWorker,
  stopImportQueueWorker,
} from '../../src/services/streetLightsImport/importQueueWorker.js';
import { readLampList } from '../../src/services/lampList.js';
import { getStreetLightDetail } from '../../src/services/adminStreetLights.service.js';
import { databaseTestsEnabled } from '../support/testDatabase.js';

const prefix = `persistence-${process.pid}-${Date.now()}-`;
let adminId = 0;
let workerStarted = false;

async function insertFixture(
  inventoryNumber: string,
  values: { longitude?: number; latitude?: number } = {},
): Promise<number> {
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO light_points(inventory_number, geom)
     VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326)) RETURNING id`,
    [inventoryNumber, values.longitude ?? 21.25, values.latitude ?? 48.75],
  );
  return rows[0].id;
}

async function coordinatesOf(id: number): Promise<{ longitude: number; latitude: number; updated_at: Date }> {
  const { rows } = await pool.query<{ longitude: number; latitude: number; updated_at: Date }>(
    'SELECT ST_X(geom) AS longitude, ST_Y(geom) AS latitude, updated_at FROM light_points WHERE id = $1',
    [id],
  );
  return rows[0];
}

async function waitForBatch(batchId: number): Promise<Record<string, unknown>> {
  // A restarted worker must wait for the 30-second processing lease to expire before reclaiming a crashed batch.
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    const batch = (await getImportBatch(batchId)) as Record<string, unknown> | null;
    if (batch && ['completed', 'completed_with_errors', 'failed', 'system_failed'].includes(String(batch.status)))
      return batch;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  const [requested, processing] = await Promise.all([
    pool.query<{ status: string; attempt_count: number; lease_until: Date | null }>(
      'SELECT status, attempt_count, lease_until FROM import_batches WHERE id = $1',
      [batchId],
    ),
    pool.query<{ id: number; attempt_count: number; lease_until: Date | null }>(
      "SELECT id, attempt_count, lease_until FROM import_batches WHERE status = 'processing' ORDER BY id",
    ),
  ]);
  throw new Error(
    `Import batch ${batchId} did not reach a terminal state; requested=${JSON.stringify(requested.rows[0] ?? null)}; ` +
      `processing=${JSON.stringify(processing.rows)}`,
  );
}

async function createPreview(filename: string, value: unknown[], pageLimit = 100) {
  const rows = parseImportSource(Buffer.from(JSON.stringify(value)), 'application/json', `${filename}.json`);
  return buildImportPreview(adminId, `${prefix}${filename}.json`, rows, 'integration admin', 1, pageLimit);
}

async function stopTestWorker(): Promise<void> {
  if (!workerStarted) return;
  await stopImportQueueWorker();
  workerStarted = false;
}

describe.skipIf(!databaseTestsEnabled)('inventory persistence and import jobs', () => {
  beforeAll(async () => {
    await runMigrations(pool);
    const { rows } = await pool.query<{ id: number }>(
      `INSERT INTO admins(username, password_hash) VALUES ($1, 'synthetic-test-hash') RETURNING id`,
      [`${prefix}admin`],
    );
    adminId = rows[0].id;
  });

  afterAll(async () => {
    if (workerStarted) await stopImportQueueWorker();
    await pool.query('DELETE FROM inventory_audit_events WHERE inventory_number_snapshot LIKE $1', [`${prefix}%`]);
    await pool.query('DELETE FROM import_batches WHERE filename LIKE $1', [`${prefix}%`]);
    await pool.query('DELETE FROM light_points WHERE inventory_number LIKE $1', [`${prefix}%`]);
    if (adminId) await pool.query('DELETE FROM admins WHERE id = $1', [adminId]);
  });

  it('does not overwrite what somebody else changed since the form was opened', async () => {
    const number = `${prefix}opened-twice`;
    const { id } = await createLightPoint({ inventory_number: number, latitude: 48.7, longitude: 21.2 });
    const seen = (await getStreetLightDetail(id)).updated_at.toISOString();
    await updateLightPoint(id, { longitude: 21.21, updated_at: seen });
    await expect(updateLightPoint(id, { inventory_number: `${number}-late`, updated_at: seen })).rejects.toMatchObject({
      status: 409,
      code: 'LAMP_CHANGED',
      message: expect.stringContaining('niekto iný'),
    });
    expect(await getStreetLightDetail(id)).toMatchObject({ inventory_number: number, longitude: '21.21' });
  });

  it('uses geometry for viewport reads and commits CRUD mutations with exactly-one atomic audit', async () => {
    const identity = `${prefix}crud`;
    const created = await createLightPoint(
      {
        inventory_number: identity,
        longitude: 21.2,
        latitude: 48.7,
      },
      adminId,
      'integration admin',
    );
    expect(Number(created.longitude)).toBeCloseTo(21.2, 6);
    expect(Number(created.latitude)).toBeCloseTo(48.7, 6);

    await updateLightPoint(created.id, { latitude: 48.7 }, adminId, 'integration admin');
    let audit = await pool.query<{ action: string; changed_fields: Record<string, unknown> }>(
      'SELECT action, changed_fields FROM inventory_audit_events WHERE entity_id_snapshot = $1 ORDER BY id',
      [created.id],
    );
    expect(audit.rows.map((row) => row.action)).toEqual(['create']);

    const renamedIdentity = `${identity}-renamed`;
    await updateLightPoint(
      created.id,
      { latitude: 48.701, inventory_number: renamedIdentity },
      adminId,
      'integration admin',
    );
    audit = await pool.query<{ action: string; changed_fields: Record<string, unknown> }>(
      'SELECT action, changed_fields FROM inventory_audit_events WHERE entity_id_snapshot = $1 ORDER BY id',
      [created.id],
    );
    expect(audit.rows).toHaveLength(2);
    expect(audit.rows[1].changed_fields).toHaveProperty('latitude');
    expect(audit.rows[1].changed_fields).toHaveProperty('inventory_number');

    const identityLiteral = identity.replace(/'/g, "''");
    await pool.query(
      `ALTER TABLE inventory_audit_events ADD CONSTRAINT test_force_audit_failure CHECK (inventory_number_snapshot <> '${identityLiteral}-audit-fail')`,
    );
    await expect(
      createLightPoint(
        {
          inventory_number: `${identity}-audit-fail`,
          longitude: 21.2,
          latitude: 48.7,
        },
        adminId,
        'integration admin',
      ),
    ).rejects.toMatchObject({ constraint: 'test_force_audit_failure' });
    await pool.query('ALTER TABLE inventory_audit_events DROP CONSTRAINT test_force_audit_failure');
    const rollback = await pool.query('SELECT id FROM light_points WHERE inventory_number = $1', [
      `${identity}-audit-fail`,
    ]);
    expect(rollback.rows).toHaveLength(0);

    await deleteLightPoint(created.id, adminId, 'integration admin');
    const deleted = await pool.query<{
      action: string;
      inventory_number_snapshot: string;
      changed_fields: Record<string, unknown>;
    }>(
      'SELECT action, inventory_number_snapshot, changed_fields FROM inventory_audit_events WHERE entity_id_snapshot = $1 ORDER BY id',
      [created.id],
    );
    expect(deleted.rows.map((row) => row.action)).toEqual(['create', 'update', 'delete']);
    expect(deleted.rows[2].inventory_number_snapshot).toBe(renamedIdentity);
    expect(deleted.rows[2].changed_fields).toHaveProperty('geom');
    expect((await pool.query('SELECT 1 FROM light_points WHERE id = $1', [created.id])).rows).toHaveLength(0);
  });

  it('persists a malformed hash-prefixed CSV record as a failed source row', async () => {
    const parsedRows = parseImportSource(
      Buffer.from(
        'inventory_number,latitude,longitude\n#something\n"#ordinary-value",48.2,17.2\nLP-AFTER-HASH,48.3,17.3',
      ),
      'text/csv',
      `${prefix}hash-records.csv`,
    );
    expect(parsedRows.map((row) => row.rowIndex)).toEqual([1, 2, 3]);
    expect(parsedRows[0].errorCode).toBe('malformed_record');
    expect(parsedRows[1].payload?.inventory_number).toBe('#ordinary-value');

    const preview = await buildImportPreview(adminId, `${prefix}hash-records.csv`, parsedRows, 'integration admin');
    expect(preview.totalRows).toBe(3);
    expect(preview.summary).toMatchObject({ toCreate: 2, errors: 1 });
    expect(preview.results.map((row) => [row.rowIndex, row.action, row.code])).toEqual([
      [1, 'error', 'malformed_record'],
      [2, 'create', undefined],
      [3, 'create', undefined],
    ]);
    const { rows } = await pool.query<{ source_row_number: number; outcome: string; reason_code: string | null }>(
      `SELECT r.source_row_number, r.outcome, r.reason_code
         FROM import_batch_rows r JOIN import_batches b ON b.id = r.batch_id
        WHERE b.confirmation_key = $1 ORDER BY r.source_row_number`,
      [preview.previewId],
    );
    expect(rows).toEqual([
      { source_row_number: 1, outcome: 'failed', reason_code: 'malformed_record' },
      { source_row_number: 2, outcome: 'pending', reason_code: null },
      { source_row_number: 3, outcome: 'pending', reason_code: null },
    ]);
  });

  it('keeps a text pole id with a comma and spaces intact through create, rename and audit', async () => {
    const identity = `${prefix}SOL 001, Aténska`;
    const created = await createLightPoint(
      { inventory_number: `  ${identity}  `, longitude: 21.262478, latitude: 48.758672 },
      adminId,
      'integration admin',
    );
    expect(created.inventory_number).toBe(identity);
    const read = await pool.query<{ inventory_number: string }>(
      'SELECT inventory_number FROM light_points WHERE id = $1',
      [created.id],
    );
    expect(read.rows[0].inventory_number).toBe(identity);
    const audit = await pool.query<{ inventory_number_snapshot: string }>(
      'SELECT inventory_number_snapshot FROM inventory_audit_events WHERE entity_id_snapshot = $1',
      [created.id],
    );
    expect(audit.rows).toEqual([{ inventory_number_snapshot: identity }]);
  });

  it('never leaves a lamp row or audit behind when the audit insert fails during an update', async () => {
    const id = await insertFixture(`${prefix}update-audit-fail`);
    const before = await coordinatesOf(id);
    await pool.query(`ALTER TABLE inventory_audit_events ADD CONSTRAINT test_update_audit_failure
      CHECK (inventory_number_snapshot <> '${prefix}update-audit-fail')`);
    try {
      await expect(updateLightPoint(id, { latitude: 48.76 }, adminId, 'integration admin')).rejects.toMatchObject({
        constraint: 'test_update_audit_failure',
      });
      const after = await coordinatesOf(id);
      expect(after.latitude).toBe(before.latitude);
      expect(after.updated_at.toISOString()).toBe(before.updated_at.toISOString());
    } finally {
      await pool.query('ALTER TABLE inventory_audit_events DROP CONSTRAINT IF EXISTS test_update_audit_failure');
    }
  });

  it('persists previews and confirmation across requests; accounts partial outcomes, OFF/ON semantics, and retries', async () => {
    const existingOff = `${prefix}existing-off`;
    const existingOffId = await insertFixture(existingOff);
    const offUpdatedAt = await pool.query<{ updated_at: Date }>('SELECT updated_at FROM light_points WHERE id = $1', [
      existingOffId,
    ]);

    const preview = await createPreview('partial', [
      { inventory_number: ` ${prefix}new `, longitude: 21.1, latitude: 48.1 },
      { inventory_number: `${prefix}new`, longitude: 21.1, latitude: 48.1 },
      { inventory_number: existingOff, longitude: 21.2, latitude: 48.2 },
      { inventory_number: `${prefix}invalid`, longitude: 'not-a-number', latitude: 48.2 },
      { inventory_number: `${prefix}conflict`, longitude: 21.3, latitude: 48.3 },
      { inventory_number: `${prefix}conflict`, longitude: 21.4, latitude: 48.3 },
      { inventory_number: `${prefix}other`, longitude: 0, latitude: 48 },
      { inventory_number: `${prefix}import-audit-fail`, longitude: 21.5, latitude: 48.5 },
    ]);
    expect(preview.totalRows).toBe(8);
    expect(preview.summary).toMatchObject({ toCreate: 3, toUpdate: 1, skipped: 1, errors: 3 });

    const persistedBeforeConfirm = await pool.query<{ status: string; confirmation_key: string }>(
      'SELECT status, confirmation_key FROM import_batches WHERE confirmation_key = $1',
      [preview.previewId],
    );
    expect(persistedBeforeConfirm.rows).toMatchObject([{ status: 'preview', confirmation_key: preview.previewId }]);
    const recoveredPreview = await getImportPreviewPage(adminId, preview.previewId, 1, 3);
    expect(recoveredPreview.results).toEqual(preview.results.slice(0, 3));
    expect(recoveredPreview.totalRows).toBe(8);
    expect((await getImportPreviewPage(adminId, preview.previewId, 2, 3)).results).toEqual(preview.results.slice(3, 6));

    const [confirmed1, confirmed2] = await Promise.all([
      confirmImport(adminId, preview.previewId, false),
      confirmImport(adminId, preview.previewId, false),
    ]);
    expect(confirmed1.batchId).toBe(confirmed2.batchId);
    const duplicateHeaders = await pool.query('SELECT id FROM import_batches WHERE confirmation_key = $1', [
      preview.previewId,
    ]);
    expect(duplicateHeaders.rows).toHaveLength(1);

    const failIdentityLiteral = `${prefix}import-audit-fail`.replace(/'/g, "''");
    await pool.query(
      `ALTER TABLE inventory_audit_events ADD CONSTRAINT test_force_import_audit_failure CHECK (inventory_number_snapshot <> '${failIdentityLiteral}')`,
    );
    let batch: Record<string, unknown>;
    try {
      await startImportQueueWorker();
      workerStarted = true;
      const competing = await pool.connect();
      try {
        const { rows: lockState } = await competing.query<{ locked: boolean }>(
          'SELECT pg_try_advisory_lock($1) AS locked',
          [812_771_039],
        );
        expect(lockState[0].locked).toBe(false);
      } finally {
        competing.release();
      }
      batch = await waitForBatch(confirmed1.batchId);
    } finally {
      await pool.query('ALTER TABLE inventory_audit_events DROP CONSTRAINT test_force_import_audit_failure');
    }
    expect(batch).toMatchObject({
      status: 'completed_with_errors',
      total_rows: 8,
      successful_rows: 2,
      created_rows: 2,
      updated_rows: 0,
      unchanged_rows: 0,
      skipped_rows: 2,
      failed_rows: 4,
    });
    expect(Number(batch.successful_rows) + Number(batch.skipped_rows) + Number(batch.failed_rows)).toBe(
      Number(batch.total_rows),
    );
    const offAfter = await coordinatesOf(existingOffId);
    expect([offAfter.longitude, offAfter.latitude]).toEqual([21.25, 48.75]);
    expect(offAfter.updated_at.toISOString()).toBe(offUpdatedAt.rows[0].updated_at.toISOString());
    const offAudit = await pool.query('SELECT id FROM inventory_audit_events WHERE inventory_number_snapshot = $1', [
      existingOff,
    ]);
    expect(offAudit.rows).toHaveLength(0);
    const importedAudit = await pool.query('SELECT id FROM inventory_audit_events WHERE import_batch_id = $1', [
      confirmed1.batchId,
    ]);
    expect(importedAudit.rows).toHaveLength(2);
    const zeroCoordinateAudit = await pool.query<{ changed_fields: Record<string, unknown> }>(
      'SELECT changed_fields FROM inventory_audit_events WHERE import_batch_id = $1 AND inventory_number_snapshot = $2',
      [confirmed1.batchId, `${prefix}other`],
    );
    expect(zeroCoordinateAudit.rows[0].changed_fields).toHaveProperty('longitude');
    expect(zeroCoordinateAudit.rows[0].changed_fields).toHaveProperty('latitude');
    const rows = await listImportBatchRows(confirmed1.batchId, undefined, 100, 0);
    expect(rows.items).toHaveLength(8);
    expect(rows.items.filter((row) => row.outcome === 'created')).toHaveLength(2);
    expect(rows.items.filter((row) => row.outcome === 'skipped')).toHaveLength(2);
    expect(rows.items.filter((row) => row.outcome === 'failed')).toHaveLength(4);
    expect(
      (await pool.query('SELECT id FROM light_points WHERE inventory_number = $1', [`${prefix}import-audit-fail`]))
        .rows,
    ).toHaveLength(0);
    expect(
      (
        await pool.query('SELECT id FROM inventory_audit_events WHERE inventory_number_snapshot = $1', [
          `${prefix}import-audit-fail`,
        ])
      ).rows,
    ).toHaveLength(0);
    const terminalPayloads = await pool.query(
      'SELECT id FROM import_batch_rows WHERE batch_id = $1 AND payload IS NOT NULL',
      [confirmed1.batchId],
    );
    expect(terminalPayloads.rows).toHaveLength(0);

    const updateIdentity = `${prefix}update-on`;
    const unchangedIdentity = `${prefix}unchanged-on`;
    const updateId = await insertFixture(updateIdentity, { longitude: 21.0, latitude: 48.0 });
    const unchangedId = await insertFixture(unchangedIdentity);
    const unchangedBefore = await pool.query<{ updated_at: Date }>(
      'SELECT updated_at FROM light_points WHERE id = $1',
      [unchangedId],
    );
    const onPreview = await createPreview('update-on', [
      { inventory_number: updateIdentity, longitude: 21.25, latitude: 48.75 },
      { inventory_number: unchangedIdentity, longitude: 21.25, latitude: 48.75 },
      { inventory_number: `${prefix}created-on`, longitude: 21.26, latitude: 48.76 },
    ]);
    expect((await readLampList()).plain.toString()).not.toContain(`${prefix}created-on`);
    const on = await confirmImport(adminId, onPreview.previewId, true);
    const onBatch = await waitForBatch(on.batchId);
    await vi.waitFor(async () => expect((await readLampList()).plain.toString()).toContain(`${prefix}created-on`));
    expect(onBatch).toMatchObject({
      status: 'completed',
      total_rows: 3,
      successful_rows: 3,
      created_rows: 1,
      updated_rows: 1,
      unchanged_rows: 1,
      skipped_rows: 0,
      failed_rows: 0,
    });
    const updated = await coordinatesOf(updateId);
    expect([updated.longitude, updated.latitude]).toEqual([21.25, 48.75]);
    const unchangedAfter = await pool.query<{ updated_at: Date }>('SELECT updated_at FROM light_points WHERE id = $1', [
      unchangedId,
    ]);
    const unchangedAudit = await pool.query(
      'SELECT id FROM inventory_audit_events WHERE inventory_number_snapshot = $1',
      [unchangedIdentity],
    );
    expect(unchangedAudit.rows).toHaveLength(0);
    expect(unchangedAfter.rows).toHaveLength(1);
    expect(unchangedAfter.rows[0].updated_at.toISOString()).toBe(unchangedBefore.rows[0].updated_at.toISOString());
    const onAudit = await pool.query<{ action: string; changed_fields: Record<string, unknown> }>(
      'SELECT action, changed_fields FROM inventory_audit_events WHERE import_batch_id = $1 ORDER BY id',
      [on.batchId],
    );
    expect(onAudit.rows.map((row) => row.action).sort()).toEqual(['create', 'update']);
    expect(onAudit.rows.find((row) => row.action === 'update')?.changed_fields).toMatchObject({
      latitude: { before: 48, after: 48.75 },
      longitude: { before: 21, after: 21.25 },
    });
    expect(canonicalizeInventoryNumber(`${prefix}new`)).toBe(`${prefix}new`);

    const mixedExisting = `${prefix}mixed-existing`;
    const mixedExistingId = await insertFixture(mixedExisting);
    const mixedPreview = await createPreview('mixed-existing-and-new', [
      { inventory_number: mixedExisting, longitude: 21.3, latitude: 48.7 },
      { inventory_number: `${prefix}mixed-new`, longitude: 21.31, latitude: 48.71 },
    ]);
    const mixedConfirmed = await confirmImport(adminId, mixedPreview.previewId, false);
    const mixedBatch = await waitForBatch(mixedConfirmed.batchId);
    expect(mixedBatch).toMatchObject({
      status: 'completed',
      total_rows: 2,
      successful_rows: 1,
      created_rows: 1,
      skipped_rows: 1,
      failed_rows: 0,
    });
    const mixedOutcomes = await listImportBatchRows(mixedConfirmed.batchId, undefined, 10, 0);
    expect(mixedOutcomes.items.map((row) => row.outcome).sort()).toEqual(['created', 'skipped']);
    const linesOnPage = async (page: number, outcome?: string) =>
      (await listImportBatchRows(mixedConfirmed.batchId, outcome, 1, 0, page)).items.map(
        (row) => row.source_row_number,
      );
    const lines = mixedOutcomes.items.map((row) => row.source_row_number);
    expect([await linesOnPage(1), await linesOnPage(2), await linesOnPage(3)]).toEqual([[lines[0]], [lines[1]], []]);
    const createdLine = mixedOutcomes.items.find((row) => row.outcome === 'created')!.source_row_number;
    expect([await linesOnPage(1, 'created'), await linesOnPage(2, 'created')]).toEqual([[createdLine], []]);
    const mixedKept = await coordinatesOf(mixedExistingId);
    expect([mixedKept.longitude, mixedKept.latitude]).toEqual([21.25, 48.75]);
    const mixedCreated = await pool.query<{ longitude: number; latitude: number }>(
      'SELECT ST_X(geom) AS longitude, ST_Y(geom) AS latitude FROM light_points WHERE inventory_number = $1',
      [`${prefix}mixed-new`],
    );
    expect(mixedCreated.rows).toEqual([{ longitude: 21.31, latitude: 48.71 }]);
    const mixedAudits = await pool.query<{ inventory_number_snapshot: string; action: string }>(
      'SELECT inventory_number_snapshot, action FROM inventory_audit_events WHERE import_batch_id = $1',
      [mixedConfirmed.batchId],
    );
    expect(mixedAudits.rows).toEqual([{ inventory_number_snapshot: `${prefix}mixed-new`, action: 'create' }]);
    await stopTestWorker();
  });

  it('removes expired unconfirmed preview staging without retaining a raw file or stale job', async () => {
    const preview = await createPreview('expires', [
      {
        inventory_number: `${prefix}preview-expired`,
        longitude: 21.4,
        latitude: 48.4,
      },
    ]);
    await pool.query(
      "UPDATE import_batches SET preview_expires_at = NOW() - INTERVAL '1 second' WHERE confirmation_key = $1",
      [preview.previewId],
    );
    await expect(getImportPreviewPage(adminId, preview.previewId)).rejects.toThrow(/vypršal alebo sa nenašiel/i);
    const staged = await pool.query('SELECT id FROM import_batch_rows WHERE inventory_number = $1', [
      `${prefix}preview-expired`,
    ]);
    expect(staged.rows).toHaveLength(0);
    const batch = await pool.query('SELECT id FROM import_batches WHERE confirmation_key = $1', [preview.previewId]);
    expect(batch.rows).toHaveLength(0);
  });

  it('waits for an unexpired processing lease before claiming the next import batch', async () => {
    const activePreview = await createPreview('active-lease', [
      {
        inventory_number: `${prefix}active-lease`,
        longitude: 21.25,
        latitude: 48.75,
      },
    ]);
    const activeBatch = await confirmImport(adminId, activePreview.previewId, false);
    const queuedPreview = await createPreview('waiting-lease', [
      {
        inventory_number: `${prefix}waiting-lease`,
        longitude: 21.26,
        latitude: 48.76,
      },
    ]);
    const queuedBatch = await confirmImport(adminId, queuedPreview.previewId, false);
    await pool.query(
      `UPDATE import_batches
          SET status = 'processing', worker_token = '00000000-0000-4000-8000-000000000001',
              lease_until = NOW() + INTERVAL '1 minute', started_at = NOW()
        WHERE id = $1`,
      [activeBatch.batchId],
    );

    const workerWarnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      await startImportQueueWorker();
      workerStarted = true;
      await new Promise((resolve) => setTimeout(resolve, 250));

      const statuses = await pool.query<{ id: number; status: string }>(
        'SELECT id, status FROM import_batches WHERE id = ANY($1::integer[]) ORDER BY id',
        [[activeBatch.batchId, queuedBatch.batchId]],
      );
      expect(statuses.rows).toEqual([
        { id: activeBatch.batchId, status: 'processing' },
        { id: queuedBatch.batchId, status: 'queued' },
      ]);
      expect(workerWarnings).not.toHaveBeenCalled();

      await pool.query("UPDATE import_batches SET lease_until = NOW() - INTERVAL '1 second' WHERE id = $1", [
        activeBatch.batchId,
      ]);
      const [recovered, queued] = await Promise.all([
        waitForBatch(activeBatch.batchId),
        waitForBatch(queuedBatch.batchId),
      ]);
      expect(recovered).toMatchObject({ status: 'completed', created_rows: 1 });
      expect(queued).toMatchObject({ status: 'completed', created_rows: 1 });
    } finally {
      if (workerStarted) await stopTestWorker();
      workerWarnings.mockRestore();
    }
  });

  it('recovers an interrupted atomic import batch without duplicate rows or audits, then drains FIFO jobs', async () => {
    const identities = [`${prefix}restart-first`, `${prefix}restart-second`];
    const preview = await createPreview(
      'restart',
      identities.map((inventory_number, index) => ({
        inventory_number,
        longitude: 21.1 + index / 100,
        latitude: 48.1 + index / 100,
      })),
    );
    const { batchId } = await confirmImport(adminId, preview.previewId, false);
    const secondPreview = await createPreview('fifo-second', [
      {
        inventory_number: `${prefix}restart-third`,
        longitude: 21.3,
        latitude: 48.3,
      },
    ]);
    const secondBatch = await confirmImport(adminId, secondPreview.previewId, false);
    const sqlPrefix = prefix.replace(/'/g, "''");
    await pool.query(`CREATE FUNCTION test_pause_import_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.inventory_number LIKE '${sqlPrefix}restart-%' THEN PERFORM pg_sleep(2); END IF;
        RETURN NEW;
      END
    $$`);
    await pool.query(
      'CREATE TRIGGER test_pause_import_insert BEFORE INSERT ON light_points FOR EACH ROW EXECUTE FUNCTION test_pause_import_insert()',
    );
    let child: ReturnType<typeof spawn> | undefined;
    let childOutput = '';
    try {
      const childScript = `import { startImportQueueWorker } from './src/services/streetLightsImport/importQueueWorker.ts'; await startImportQueueWorker(); console.log('WORKER_CHILD_READY'); setInterval(() => {}, 1000);`;
      child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', childScript], {
        cwd: process.cwd(),
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child.stdout?.on('data', (chunk: Buffer) => {
        childOutput += chunk.toString();
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        childOutput += chunk.toString();
      });
      const deadline = Date.now() + 20_000;
      let uncommittedBatchObserved = false;
      while (Date.now() < deadline) {
        const { rows } = await pool.query<{
          outcomes: string[];
          created_points: string;
          worker_in_transaction: boolean;
        }>(
          `SELECT ARRAY(SELECT outcome FROM import_batch_rows WHERE batch_id = $1 ORDER BY source_row_number) AS outcomes,
                  (SELECT COUNT(*)::text FROM light_points WHERE inventory_number LIKE $2) AS created_points,
                  EXISTS (SELECT 1 FROM pg_stat_activity
                           WHERE datname = current_database() AND pid <> pg_backend_pid()
                             AND application_name = 'lighting-app' AND state = 'active'
                             AND POSITION('selected AS MATERIALIZED' IN query) > 0) AS worker_in_transaction`,
          [batchId, `${prefix}restart-%`],
        );
        if (
          rows[0]?.outcomes.join(',') === 'pending,pending' &&
          rows[0].created_points === '0' &&
          rows[0].worker_in_transaction
        ) {
          uncommittedBatchObserved = true;
          break;
        }
        if (child.exitCode !== null) throw new Error(`Worker child exited early: ${childOutput}`);
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(childOutput).toContain('WORKER_CHILD_READY');
      expect(uncommittedBatchObserved, `worker output: ${childOutput}`).toBe(true);

      const competing = await pool.connect();
      try {
        const { rows } = await competing.query<{ locked: boolean }>(
          'SELECT pg_try_advisory_lock($1) AS locked',
          [812_771_039],
        );
        expect(rows[0].locked).toBe(false);
      } finally {
        competing.release();
      }

      const childExit = new Promise<void>((resolve) => child!.once('exit', () => resolve()));
      child.kill();
      await childExit;
      const afterCrash = await pool.query<{ pending_rows: string; created_points: string; audit_events: string }>(
        `SELECT (SELECT COUNT(*)::text FROM import_batch_rows WHERE batch_id = $1 AND outcome = 'pending') AS pending_rows,
                (SELECT COUNT(*)::text FROM light_points WHERE inventory_number = ANY($2::text[])) AS created_points,
                (SELECT COUNT(*)::text FROM inventory_audit_events WHERE import_batch_id = $1) AS audit_events`,
        [batchId, identities],
      );
      expect(afterCrash.rows[0]).toEqual({ pending_rows: '2', created_points: '0', audit_events: '0' });
      await pool.query("UPDATE import_batches SET lease_until = NOW() - INTERVAL '1 second' WHERE id = $1", [batchId]);
      // Remove the deliberate slow trigger before the replacement worker resumes the batch.
      await pool.query('DROP TRIGGER test_pause_import_insert ON light_points');
      await pool.query('DROP FUNCTION test_pause_import_insert()');

      await startImportQueueWorker();
      workerStarted = true;
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) {
        const childExit = new Promise<void>((resolve) => child!.once('exit', () => resolve()));
        child.kill();
        await childExit;
      }
      if (!workerStarted) {
        await pool.query('DROP TRIGGER IF EXISTS test_pause_import_insert ON light_points');
        await pool.query('DROP FUNCTION IF EXISTS test_pause_import_insert()');
      }
    }

    const batch = await waitForBatch(batchId);
    const laterBatch = await waitForBatch(secondBatch.batchId);
    expect(batch).toMatchObject({ status: 'completed', total_rows: 2, successful_rows: 2, created_rows: 2 });
    expect(laterBatch).toMatchObject({ status: 'completed', total_rows: 1, successful_rows: 1, created_rows: 1 });
    expect(new Date(String(batch.started_at)).getTime()).toBeLessThanOrEqual(
      new Date(String(laterBatch.started_at)).getTime(),
    );
    const attempts = await pool.query<{ attempt_count: number }>(
      'SELECT attempt_count FROM import_batches WHERE id = $1',
      [batchId],
    );
    expect(attempts.rows[0].attempt_count).toBe(2);
    const firstAudit = await pool.query(
      'SELECT id FROM inventory_audit_events WHERE import_batch_id = $1 AND inventory_number_snapshot = $2',
      [batchId, identities[0]],
    );
    expect(firstAudit.rows).toHaveLength(1);
    const inventory = await pool.query('SELECT id FROM light_points WHERE inventory_number = ANY($1::text[])', [
      identities,
    ]);
    expect(inventory.rows).toHaveLength(2);
    const owner = await pool.query<{ worker_token: string | null; lease_until: Date | null }>(
      'SELECT worker_token, lease_until FROM import_batches WHERE id = $1',
      [batchId],
    );
    expect(owner.rows[0]).toMatchObject({ worker_token: null, lease_until: null });
    await stopTestWorker();
  }, 90_000);

  it('importing the same file twice is idempotent: the second run reports everything unchanged and writes no audit', async () => {
    const file = [
      { inventory_number: `${prefix}idem-numeric`, longitude: 21.31, latitude: 48.81 },
      { inventory_number: `${prefix}idem-SOL 001, Aténska`, longitude: 21.262478, latitude: 48.758672 },
    ];
    try {
      await startImportQueueWorker();
      workerStarted = true;
      const first = await confirmImport(adminId, (await createPreview('idem-1', file)).previewId, true);
      expect(await waitForBatch(first.batchId)).toMatchObject({
        status: 'completed',
        created_rows: 2,
        unchanged_rows: 0,
        failed_rows: 0,
      });
      const second = await confirmImport(adminId, (await createPreview('idem-2', file)).previewId, true);
      expect(await waitForBatch(second.batchId)).toMatchObject({
        status: 'completed',
        created_rows: 0,
        updated_rows: 0,
        unchanged_rows: 2,
        failed_rows: 0,
      });
      const audits = await pool.query('SELECT id FROM inventory_audit_events WHERE import_batch_id = $1', [
        second.batchId,
      ]);
      expect(audits.rows).toHaveLength(0);
      const rows = await pool.query('SELECT id FROM light_points WHERE inventory_number LIKE $1', [`${prefix}idem-%`]);
      expect(rows.rows).toHaveLength(2);
      const textRows = await pool.query('SELECT id FROM light_points WHERE inventory_number = $1', [
        `${prefix}idem-SOL 001, Aténska`,
      ]);
      expect(textRows.rows).toHaveLength(1);
    } finally {
      await stopTestWorker();
    }
  }, 60_000);
});
