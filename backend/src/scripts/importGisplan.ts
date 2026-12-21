import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { importGisplanLamps, parseGisplanCsv, type GisplanSkipReason } from '../services/gisplanImport.js';

const USAGE = 'Usage: import:gisplan <file.csv> [--apply] [--replace --backup <legacy-lights-….json>]';

function optionValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const file = args.find((arg) => !arg.startsWith('--') && arg !== optionValue(args, '--backup'));
  if (!file) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  const apply = args.includes('--apply');
  const replace = args.includes('--replace');
  const backupOption = optionValue(args, '--backup');

  const { lamps, skipped } = parseGisplanCsv(fs.readFileSync(path.resolve(file), 'utf8'));
  const byReason = new Map<GisplanSkipReason, number>();
  for (const row of skipped) byReason.set(row.reason, (byReason.get(row.reason) ?? 0) + 1);
  console.info(`Parsed ${lamps.length} lamps; skipped ${skipped.length}${
    skipped.length ? ` (${[...byReason].map(([reason, count]) => `${reason}: ${count}`).join(', ')})` : ''}`);

  const { pool } = await import('../db/pool.js');
  const client = await pool.connect();
  try {
    const report = await importGisplanLamps(client, lamps, {
      apply,
      replace,
      backupPath: backupOption ? path.resolve(backupOption) : undefined,
    });
    console.info(`${apply ? 'Applied' : 'Dry run (nothing written)'}: ${JSON.stringify(report)}`);
    if (!apply) console.info('Re-run with --apply to write these changes.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'GISPLAN import failed');
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
