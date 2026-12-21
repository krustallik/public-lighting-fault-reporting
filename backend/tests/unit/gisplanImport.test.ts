import { describe, expect, it } from 'vitest';
import { parseGisplanCsv } from '../../src/services/gisplanImport.js';

const HEADER = 'ogc_fid_01;cislo___04;popis___08;stav_ti_34;LAT;LON';

function csv(...rows: string[]): string {
  return `\uFEFF${[HEADER, ...rows].join('\r\n')}\r\n`;
}

describe('parseGisplanCsv', () => {
  it('reads semicolon-separated rows with comma decimals and a BOM into id plus coordinates only', () => {
    const { lamps, skipped } = parseGisplanCsv(csv(
      '1382;20557;stĺp cestný 10m;1;48,743175797900001;21,267889954200001',
    ));

    expect(skipped).toEqual([]);
    expect(lamps).toHaveLength(1);
    expect(Object.keys(lamps[0]).sort()).toEqual(['inventoryNumber', 'latitude', 'longitude']);
    expect(lamps[0].inventoryNumber).toBe('20557');
    expect(lamps[0].latitude).toBeCloseTo(48.7431757979, 9);
    expect(lamps[0].longitude).toBeCloseTo(21.2678899542, 9);
  });

  it('ignores the status and description columns completely', () => {
    const { lamps } = parseGisplanCsv(csv(
      '0;20560;stĺp sadový 5m;0;48,7;21,2',
      '0;20561; ;1;48,8;21,3',
    ));
    expect(lamps.map((lamp) => lamp.inventoryNumber)).toEqual(['20560', '20561']);
  });

  it('skips the literal "ID" placeholder rows and reports them with their source row number', () => {
    const { lamps, skipped } = parseGisplanCsv(csv(
      '1;20557;a;1;48,7;21,2',
      '0;ID; ;0;48,77390041689;21,28861145580',
      '0; ID ; ;0;48,77382748160;21,28874859700',
    ));

    expect(lamps.map((lamp) => lamp.inventoryNumber)).toEqual(['20557']);
    expect(skipped).toEqual([
      { row: 3, reason: 'placeholder_id' },
      { row: 4, reason: 'placeholder_id' },
    ]);
  });

  it('keeps a text pole id with a comma and spaces exactly as written', () => {
    const { lamps } = parseGisplanCsv(csv('0;SOL 001, Aténska; ;0;48,758672358500000;21,262478399900001'));
    expect(lamps).toHaveLength(1);
    expect(lamps[0].inventoryNumber).toBe('SOL 001, Aténska');
  });

  it('trims edge spaces and applies NFC to the pole id', () => {
    const decomposed = 'SOL 001, Ate\u0301nska';
    const { lamps } = parseGisplanCsv(csv(`0;  ${decomposed}  ; ;0;48,75;21,26`));
    expect(lamps[0].inventoryNumber).toBe('SOL 001, Aténska');
  });

  it('reports a repeated pole id as duplicate_id and keeps only the first occurrence', () => {
    const { lamps, skipped } = parseGisplanCsv(csv(
      '1;20557;a;1;48,7;21,2',
      '2;20557;b;1;48,9;21,4',
    ));
    expect(lamps).toHaveLength(1);
    expect(lamps[0].latitude).toBeCloseTo(48.7, 6);
    expect(skipped).toEqual([{ row: 3, reason: 'duplicate_id' }]);
  });

  it('reports rows without an id or with unusable coordinates', () => {
    const { lamps, skipped } = parseGisplanCsv(csv(
      '1; ;a;1;48,7;21,2',
      '2;20558;a;1;abc;21,2',
      '3;20559;a;1;48,7;',
      '4;20560;a;1;91,0;21,2',
      '5;20561;a;1;48,7;181,0',
      '6;20562;a;1;48,7;21,2',
    ));
    expect(lamps.map((lamp) => lamp.inventoryNumber)).toEqual(['20562']);
    expect(skipped).toEqual([
      { row: 2, reason: 'missing_id' },
      { row: 3, reason: 'invalid_coordinates' },
      { row: 4, reason: 'invalid_coordinates' },
      { row: 5, reason: 'invalid_coordinates' },
      { row: 6, reason: 'invalid_coordinates' },
    ]);
  });

  it('rejects a file that lacks the pole id or coordinate columns', () => {
    expect(() => parseGisplanCsv('ogc_fid_01;LAT;LON\r\n1;48,7;21,2\r\n'))
      .toThrow(/cislo___04, LAT a LON/);
  });

  it('rejects a file with no data rows', () => {
    expect(() => parseGisplanCsv(`${HEADER}\r\n`)).toThrow(/neobsahuje žiadne dátové riadky/i);
  });
});
