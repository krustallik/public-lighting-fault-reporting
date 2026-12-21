import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { importGisplanLamps, type GisplanLamp } from '../../src/services/gisplanImport.js';

interface Call { sql: string; params: unknown[] }

/** Records every statement and answers the one SELECT the importer issues. */
function fakeClient(existing: Array<{ id: number; inventory_number: string; latitude: string; longitude: string }>) {
  const calls: Call[] = [];
  let nextId = 1000;
  const client = {
    async query(sql: string, params: unknown[] = []) {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (/^SELECT id, inventory_number/.test(sql.trim())) return { rows: existing };
      if (/RETURNING id/.test(sql)) return { rows: [{ id: nextId++ }] };
      return { rows: [] };
    },
  };
  const writes = () => calls.filter((call) => /^(INSERT|UPDATE|DELETE)/.test(call.sql));
  return { client: client as never, calls, writes };
}

const lamps: GisplanLamp[] = [
  { inventoryNumber: '20557', latitude: 48.7431758, longitude: 21.2678899 },
  { inventoryNumber: 'SOL 001, Aténska', latitude: 48.7586724, longitude: 21.2624784 },
];

describe('importGisplanLamps', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gisplan-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('creates every new lamp with one audit event each and commits once', async () => {
    const { client, calls, writes } = fakeClient([]);
    const report = await importGisplanLamps(client, lamps, { apply: true, replace: false });

    expect(report).toEqual({ created: 2, unchanged: 0, updated: 0, removed: 0 });
    expect(calls[0].sql).toBe('BEGIN');
    expect(calls.at(-1)?.sql).toBe('COMMIT');
    expect(writes().filter((call) => call.sql.startsWith('INSERT INTO light_points'))).toHaveLength(2);
    const audits = writes().filter((call) => call.sql.startsWith('INSERT INTO inventory_audit_events'));
    expect(audits).toHaveLength(2);
    expect(audits[1].params.slice(0, 3)).toEqual(['system:gisplan-import', 1001, 'SOL 001, Aténska']);
  });

  it('is idempotent: importing the same lamps again reports everything unchanged and writes nothing', async () => {
    const existing = [
      { id: 1, inventory_number: '20557', latitude: '48.7431758', longitude: '21.2678899' },
      { id: 2, inventory_number: 'SOL 001, Aténska', latitude: '48.7586724', longitude: '21.2624784' },
    ];
    const { client, writes } = fakeClient(existing);
    const report = await importGisplanLamps(client, lamps, { apply: true, replace: false });

    expect(report).toEqual({ created: 0, unchanged: 2, updated: 0, removed: 0 });
    expect(writes()).toEqual([]);
  });

  it('updates the coordinates of a lamp that moved and audits the change', async () => {
    const { client, writes } = fakeClient([
      { id: 7, inventory_number: '20557', latitude: '48.0', longitude: '21.0' },
    ]);
    const report = await importGisplanLamps(client, [lamps[0]], { apply: true, replace: false });

    expect(report).toEqual({ created: 0, unchanged: 0, updated: 1, removed: 0 });
    expect(writes().map((call) => call.sql.split(' ').slice(0, 3).join(' '))).toEqual([
      'UPDATE light_points SET',
      'INSERT INTO inventory_audit_events',
    ]);
  });

  it('dry run computes the report but issues no write and no transaction', async () => {
    const { client, calls, writes } = fakeClient([
      { id: 9, inventory_number: 'OLD-1', latitude: '48.1', longitude: '21.1' },
    ]);
    const report = await importGisplanLamps(client, lamps, { apply: false, replace: true });

    expect(report).toEqual({ created: 2, unchanged: 0, updated: 0, removed: 1 });
    expect(writes()).toEqual([]);
    expect(calls.map((call) => call.sql)).not.toContain('BEGIN');
  });

  it('refuses to replace the inventory without an existing backup file and touches nothing', async () => {
    const { client, calls } = fakeClient([{ id: 9, inventory_number: 'OLD-1', latitude: '48.1', longitude: '21.1' }]);
    await expect(importGisplanLamps(client, lamps, { apply: true, replace: true }))
      .rejects.toThrow(/backup/i);
    await expect(importGisplanLamps(client, lamps, { apply: true, replace: true, backupPath: path.join(dir, 'missing.json') }))
      .rejects.toThrow(/backup/i);
    expect(calls).toEqual([]);
  });

  it('with a backup file, replace deletes lamps that are not in the input after auditing them', async () => {
    const backupPath = path.join(dir, 'legacy-lights-2026-12-21.json');
    fs.writeFileSync(backupPath, '{}');
    const { client, writes } = fakeClient([
      { id: 9, inventory_number: 'OLD-1', latitude: '48.1', longitude: '21.1' },
      { id: 1, inventory_number: '20557', latitude: '48.7431758', longitude: '21.2678899' },
    ]);
    const report = await importGisplanLamps(client, lamps, { apply: true, replace: true, backupPath });

    expect(report).toEqual({ created: 1, unchanged: 1, updated: 0, removed: 1 });
    const removal = writes().filter((call) => call.sql.startsWith('DELETE FROM light_points'));
    expect(removal).toHaveLength(1);
    expect(removal[0].params).toEqual([9]);
  });

  it('rolls back and rethrows when a write fails', async () => {
    const calls: string[] = [];
    const client = {
      async query(sql: string) {
        calls.push(sql.replace(/\s+/g, ' ').trim());
        if (/^SELECT id, inventory_number/.test(sql.trim())) return { rows: [] };
        if (/^INSERT INTO light_points/.test(sql.trim())) throw new Error('boom');
        return { rows: [] };
      },
    };
    await expect(importGisplanLamps(client as never, lamps, { apply: true, replace: false })).rejects.toThrow('boom');
    expect(calls.at(-1)).toBe('ROLLBACK');
  });
});
