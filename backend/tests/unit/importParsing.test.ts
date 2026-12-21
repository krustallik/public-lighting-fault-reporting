import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseImportBuffer } from '../../src/services/streetLightsImport.service.js';

describe('import source parser', () => {
  it('provides a local UAT CSV fixture with rejected synthetic rows', () => {
    const fixture = readFileSync(new URL('../../../database/import-examples/street-lights.invalid-local-uat.csv', import.meta.url));
    const rows = parseImportBuffer(fixture, 'text/csv', 'street-lights.invalid-local-uat.csv');
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.errorCode)).toEqual(['invalid_coordinates', 'missing_inventory_number']);
    expect(rows.every((row) => row.payload === null)).toBe(true);
  });

  it('reads only id and coordinates; extra legacy columns are ignored, not errors', () => {
    const rows = parseImportBuffer(
      Buffer.from('inventory_number,latitude,longitude,address,external_id,district,lamp_type,status\r\n" LP-1 ",48.1,17.1,"Main, ""East""\r\nSecond",EXT-9,D1,LED,broken'),
      'text/csv', 'points.csv'
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ rowIndex: 1, inventoryNumber: 'LP-1' });
    expect(rows[0].errorCode).toBeUndefined();
    expect(rows[0].payload).toEqual({ inventory_number: 'LP-1', latitude: 48.1, longitude: 17.1 });
  });

  it('keeps a text pole id with a comma and spaces intact', () => {
    const rows = parseImportBuffer(
      Buffer.from('inventory_number,latitude,longitude\n"SOL 001, Aténska",48.758672,21.262478\n'),
      'text/csv', 'points.csv'
    );
    expect(rows[0].inventoryNumber).toBe('SOL 001, Aténska');
    expect(rows[0].payload?.inventory_number).toBe('SOL 001, Aténska');
  });

  it('keeps malformed source records as row failures instead of filtering them out', () => {
    const rows = parseImportBuffer(
      Buffer.from('inventory_number,latitude,longitude\nLP-1,48.1,17.1\n,48.2,17.2\nLP-3,not-lat,17.3'),
      'text/csv', 'points.csv'
    );
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.rowIndex)).toEqual([1, 2, 3]);
    expect(rows.map((row) => row.errorCode)).toEqual([undefined, 'missing_inventory_number', 'invalid_coordinates']);
  });

  it('retains single-field hash records as malformed rows and preserves later source row numbers', () => {
    const rows = parseImportBuffer(
      Buffer.from('inventory_number,latitude,longitude\n#something\n"#ordinary-value",48.2,17.2\nLP-AFTER-HASH,48.3,17.3'),
      'text/csv', 'hash-records.csv'
    );

    expect(rows.map((row) => row.rowIndex)).toEqual([1, 2, 3]);
    expect(rows[0]).toMatchObject({
      inventoryNumber: '', payload: null, errorCode: 'malformed_record',
    });
    expect(rows[1]).toMatchObject({ rowIndex: 2, inventoryNumber: '#ordinary-value' });
    expect(rows[1].payload?.inventory_number).toBe('#ordinary-value');
    expect(rows[2]).toMatchObject({ rowIndex: 3, inventoryNumber: 'LP-AFTER-HASH' });
  });

  it('requires inventory_number in JSON and ignores other properties', () => {
    const rows = parseImportBuffer(
      Buffer.from(JSON.stringify([
        { inventory_number: 'LP-2', external_id: 'EXT-2', lat: 48.2, lon: 17.2, lampType: 'LED', status: 'nonsense' },
        { external_id: 'EXT-ONLY', lat: 48.3, lon: 17.3 },
      ])),
      'application/json', 'points.json'
    );
    expect(rows[0].payload).toEqual({ inventory_number: 'LP-2', latitude: 48.2, longitude: 17.2 });
    expect(rows[1]).toMatchObject({ errorCode: 'missing_inventory_number' });
  });

  it('reads GeoJSON Point coordinates as longitude then latitude', () => {
    const rows = parseImportBuffer(
      Buffer.from(JSON.stringify({
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [17.3, 48.3] },
          properties: { inventoryNumber: 'LP-3', external_id: 'LEGACY-3', address: '' },
        }],
      })),
      'application/geo+json', 'points.geojson'
    );
    expect(rows[0].payload).toEqual({ inventory_number: 'LP-3', latitude: 48.3, longitude: 17.3 });
  });
});
