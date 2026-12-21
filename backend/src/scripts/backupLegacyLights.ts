import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { PoolClient } from 'pg';

/**
 * Writes every light point, with all pre-reduction columns, to a dated JSON file.
 * The file is the only copy of the old inventory details once migration 0008 runs.
 */
export async function exportLegacyLights(
  client: Pick<PoolClient, 'query'>,
  outDir: string,
  today: Date
): Promise<{ path: string; count: number }> {
  const { rows } = await client.query(
    `SELECT id, inventory_number, external_id,
            ST_Y(geom)::text AS latitude, ST_X(geom)::text AS longitude,
            address, address_geocoded_at, district, lamp_type, status,
            created_at, updated_at
       FROM light_points
      ORDER BY id`
  );

  fs.mkdirSync(outDir, { recursive: true });
  const filePath = path.join(outDir, `legacy-lights-${today.toISOString().slice(0, 10)}.json`);
  if (fs.existsSync(filePath)) {
    throw new Error(`Backup file already exists: ${filePath}`);
  }
  const payload = { exportedAt: today.toISOString(), count: rows.length, lights: rows };
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, { flag: 'wx' });
  return { path: filePath, count: rows.length };
}

async function main(): Promise<void> {
  const { pool } = await import('../db/pool.js');
  const defaultDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backups');
  const outDir = process.argv[2] ? path.resolve(process.argv[2]) : defaultDir;
  try {
    const result = await exportLegacyLights(pool, outDir, new Date());
    console.info(`Backed up ${result.count} light points to ${result.path}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Legacy backup failed');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
