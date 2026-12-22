import type { ServerResponse } from 'node:http';
import type { PoolClient } from 'pg';
import { pool } from '../db/pool.js';
import type { ListStreetLightsQuery } from './adminStreetLights.service.js';
import { buildStreetLightFilters } from './adminStreetLightsFilters.js';

type ExportFormat = 'csv' | 'json' | 'geojson';
interface ExportRow {
  inventory_number: string;
  longitude: number;
  latitude: number;
}

const CHUNK_ROWS = 250;
const WRITE_CHARS = 8_192;
const CSV_HEADER = 'inventory_number,latitude,longitude\r\n';
type ExportResponse = Pick<
  ServerResponse,
  'statusCode' | 'setHeader' | 'write' | 'once' | 'off' | 'destroyed' | 'writableEnded' | 'socket' | 'end' | 'destroy'
>;

function buildFilterSql(filters: ListStreetLightsQuery): { where: string; params: unknown[] } {
  return buildStreetLightFilters(filters);
}

function itemFields(row: ExportRow): Array<[string, string | number | null]> {
  return [
    ['inventory_number', row.inventory_number],
    ['latitude', Number(row.latitude)],
    ['longitude', Number(row.longitude)],
  ];
}

async function write(response: ExportResponse, value: string): Promise<void> {
  if (response.destroyed || response.writableEnded) throw new Error('Export client disconnected');
  if (response.write(value)) return;
  await new Promise<void>((resolve, reject) => {
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onClose = () => {
      cleanup();
      reject(new Error('Export client disconnected'));
    };
    const cleanup = () => {
      response.off('drain', onDrain);
      response.off('close', onClose);
    };
    response.once('drain', onDrain);
    response.once('close', onClose);
  });
}

async function writeJsonString(response: ExportResponse, value: string): Promise<void> {
  await write(response, '"');
  let offset = 0;
  while (offset < value.length) {
    let end = Math.min(value.length, offset + WRITE_CHARS);
    if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1]) && /[\uDC00-\uDFFF]/.test(value[end])) end -= 1;
    if (end === offset) end += 2;
    await write(response, JSON.stringify(value.slice(offset, end)).slice(1, -1));
    offset = end;
  }
  await write(response, '"');
}

async function writeJsonItem(response: ExportResponse, fields: Array<[string, string | number | null]>): Promise<void> {
  await write(response, '{');
  for (let index = 0; index < fields.length; index += 1) {
    if (index) await write(response, ',');
    const [name, value] = fields[index];
    await writeJsonString(response, name);
    await write(response, ':');
    if (typeof value === 'string') await writeJsonString(response, value);
    else await write(response, value === null ? 'null' : String(value));
  }
  await write(response, '}');
}

async function writeCsvField(response: ExportResponse, value: string | number | null): Promise<void> {
  if (value === null) return;
  const text = String(value);
  const quote = /[,"\r\n]/.test(text);
  if (quote) await write(response, '"');
  let offset = 0;
  while (offset < text.length) {
    const end = Math.min(text.length, offset + WRITE_CHARS);
    const chunk = text.slice(offset, end).replace(/"/g, '""');
    await write(response, chunk);
    offset = end;
  }
  if (quote) await write(response, '"');
}

async function writeCsvRow(response: ExportResponse, fields: Array<[string, string | number | null]>): Promise<void> {
  for (let index = 0; index < fields.length; index += 1) {
    if (index) await write(response, ',');
    await writeCsvField(response, fields[index][1]);
  }
  await write(response, '\r\n');
}

function clientDisconnected(response: ExportResponse): boolean {
  return response.destroyed || (!response.writableEnded && response.socket?.destroyed === true);
}

export async function streamStreetLightsExport(
  format: ExportFormat,
  filters: ListStreetLightsQuery,
  response: ExportResponse,
): Promise<void> {
  const { where, params } = buildFilterSql(filters);
  const client: PoolClient = await pool.connect();
  let inTransaction = false;
  let started = false;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    inTransaction = true;
    const readChunk = async (last: { inventory_number: string } | null): Promise<ExportRow[]> => {
      const pageParams = [...params];
      const after = last
        ? `${where ? 'AND' : 'WHERE'} inventory_number COLLATE "C" > $${pageParams.push(last.inventory_number)}::text COLLATE "C"`
        : '';
      const result = await client.query<ExportRow>(
        `SELECT inventory_number, ST_X(geom)::double precision AS longitude,
                ST_Y(geom)::double precision AS latitude
           FROM light_points ${where} ${after}
          ORDER BY inventory_number COLLATE "C" LIMIT ${CHUNK_ROWS}`,
        pageParams,
      );
      return result.rows;
    };
    let chunk = await readChunk(null);
    response.statusCode = 200;
    response.setHeader(
      'Content-Type',
      format === 'csv'
        ? 'text/csv; charset=utf-8'
        : format === 'geojson'
          ? 'application/geo+json; charset=utf-8'
          : 'application/json; charset=utf-8',
    );
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="street-lights-${new Date().toISOString().slice(0, 10)}.${format}"`,
    );
    started = true;
    if (format === 'csv') await write(response, CSV_HEADER);
    else if (format === 'json') await write(response, '{"schemaVersion":1,"items":[');
    else await write(response, '{"type":"FeatureCollection","schemaVersion":1,"features":[');
    let first = true;
    let last: { inventory_number: string } | null = null;
    while (chunk.length && !clientDisconnected(response)) {
      for (const row of chunk) {
        if (clientDisconnected(response)) break;
        if (format === 'csv') await writeCsvRow(response, itemFields(row));
        else {
          if (!first) await write(response, ',');
          first = false;
          if (format === 'json') await writeJsonItem(response, itemFields(row));
          else {
            await write(response, '{"type":"Feature","geometry":{"type":"Point","coordinates":[');
            await write(response, `${Number(row.longitude)},${Number(row.latitude)}`);
            await write(response, ']},"properties":');
            const props = itemFields(row).filter(([key]) => key === 'inventory_number');
            await writeJsonItem(response, props);
            await write(response, '}');
          }
        }
        last = { inventory_number: row.inventory_number };
      }
      if (chunk.length < CHUNK_ROWS || clientDisconnected(response)) break;
      chunk = await readChunk(last);
    }
    if (clientDisconnected(response)) {
      await client.query('ROLLBACK');
      inTransaction = false;
      return;
    }
    if (format !== 'csv') await write(response, ']}');
    await client.query('COMMIT');
    inTransaction = false;
    response.end();
  } catch (error) {
    if (inTransaction) {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* connection may already be gone */
      }
    }
    if (started) response.destroy(error instanceof Error ? error : undefined);
    else throw error;
  } finally {
    client.release();
  }
}
