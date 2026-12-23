import type { PoolClient } from 'pg';
import { pool } from '../../db/pool.js';
import { forgetLampList } from '../lampList.js';
import { applyRows, claimBatch, completeBatch, failNextPendingRow, type ClaimedBatch } from './batchQueue.js';

const WORKER_LOCK = 812_771_039;
const ROWS_PER_QUERY = 100;
const IDLE_DELAY_MS = 1_000;
const ERROR_DELAY_MS = 2_000;
let running = false;
let stopped = false;
let lockClient: PoolClient | undefined;
let loopPromise: Promise<void> | undefined;

/** What the administrator reads about a row the database refused. Any other error is not the row's fault. */
function safeFailure(error: unknown): { code: string; reason: string } {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === '23505')
    return { code: 'inventory_identity_conflict', reason: 'Toto číslo stožiara už v evidencii existuje' };
  if (code === '23502' || code === '23514' || code === '22003' || code === '22P02') {
    return { code: 'invalid_row', reason: 'Riadok nespĺňa pravidlá evidencie' };
  }
  throw error;
}

/** One bad row undoes its whole group, so the group is repeated row by row and only the bad one fails. */
async function applyRowsOneByOne(batch: ClaimedBatch): Promise<void> {
  for (let index = 0; index < ROWS_PER_QUERY; index += 1) {
    try {
      if (!(await applyRows(batch, 1))) return;
    } catch (error) {
      await failNextPendingRow(batch, safeFailure(error));
    }
  }
}

async function processBatch(batch: ClaimedBatch): Promise<void> {
  while (!stopped) {
    try {
      if (!(await applyRows(batch, ROWS_PER_QUERY))) {
        await completeBatch(batch);
        return;
      }
    } catch (error) {
      safeFailure(error);
      await applyRowsOneByOne(batch);
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loop(): Promise<void> {
  while (!stopped) {
    try {
      const batch = await claimBatch();
      if (batch) await processBatch(batch).finally(forgetLampList);
      else await delay(IDLE_DELAY_MS);
    } catch {
      console.warn('Import queue worker paused after a database error');
      await delay(ERROR_DELAY_MS);
    }
  }
}

export async function startImportQueueWorker(): Promise<void> {
  if (running) return;
  running = true;
  stopped = false;
  lockClient = await pool.connect();
  const { rows } = await lockClient.query<{ locked: boolean }>('SELECT pg_try_advisory_lock($1) AS locked', [
    WORKER_LOCK,
  ]);
  if (!rows[0]?.locked) {
    lockClient.release();
    lockClient = undefined;
    running = false;
    console.log('Import queue worker is active in another backend process');
    return;
  }
  loopPromise = loop();
  console.log('Import queue worker started');
}

export async function stopImportQueueWorker(): Promise<void> {
  stopped = true;
  await loopPromise;
  loopPromise = undefined;
  if (lockClient) {
    try {
      await lockClient.query('SELECT pg_advisory_unlock($1)', [WORKER_LOCK]);
    } catch {
      /* pool shutdown may already be underway */
    }
    lockClient.release();
    lockClient = undefined;
  }
  running = false;
}
