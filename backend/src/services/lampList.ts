import { promisify } from 'node:util';
import { gzip as gzipCallback } from 'node:zlib';
import { pool } from '../db/pool.js';
import type { LightPointRow } from '../types/lightPoint.js';

const gzip = promisify(gzipCallback);
/** Changes made past this process, such as a restored backup, show after this time at the latest. */
const MAX_AGE_MS = 30_000;

interface LampList {
  plain: Buffer;
  gzip: Buffer;
}

let current: { list: Promise<LampList>; expiresAt: number } | undefined;

async function buildLampList(): Promise<LampList> {
  const { rows: data } = await pool.query<LightPointRow>(
    `SELECT id, inventory_number, ST_Y(geom)::text AS latitude, ST_X(geom)::text AS longitude
       FROM light_points ORDER BY id`,
  );
  const plain = Buffer.from(JSON.stringify({ success: true, data }));
  return { plain, gzip: await gzip(plain) };
}

/**
 * The answer with all lamps, kept ready between their changes: every visitor of the map downloads it,
 * and with tens of thousands of lamps it is several megabytes that would be put together again each time.
 */
export function readLampList(): Promise<LampList> {
  if (!current || current.expiresAt <= Date.now()) {
    const entry = { list: buildLampList(), expiresAt: Date.now() + MAX_AGE_MS };
    current = entry;
    entry.list.catch(() => {
      if (current === entry) current = undefined;
    });
  }
  return current.list;
}

/** To be called after every committed change of the lamps. */
export function forgetLampList(): void {
  current = undefined;
}
