import { describe, expect, it, vi } from 'vitest';
import { readImportSource } from '../../src/services/importSource/readImportSource.js';
import { ImportColumnsError } from '../../src/services/importSource/readResult.js';
import { parseImportSource } from '../support/streetLightsImport.js';

const csv = (text: string) => Buffer.from(text, 'utf8');
const read = (text: string, name = 'lamps.csv') => readImportSource(csv(text), name);
const payloads = (buffer: Buffer, name = 'lamps.csv') => readImportSource(buffer, name).rows.map((row) => row.payload);
const LAMP = { inventory_number: '20557', latitude: 48.7431, longitude: 21.2678 };

describe('delimiters and number formats', () => {
  it.each([
    [';', 'semicolon'],
    [',', 'comma'],
    ['\t', 'tab'],
    ['|', 'pipe'],
  ])('detects the %j delimiter (%s)', (delimiter) => {
    const text = [
      ['inventory_number', 'latitude', 'longitude'],
      ['20557', '48.7431', '21.2678'],
    ]
      .map((cells) => cells.join(delimiter))
      .join('\n');
    const result = read(text);
    expect(result.rows.map((row) => row.payload)).toEqual([LAMP]);
    expect(result.detected).toMatchObject({ format: 'csv', delimiter, encoding: 'utf-8' });
  });

  it('reads a decimal comma, padded cells and degree signs', () => {
    expect(payloads(csv('inventory_number ; latitude ; longitude\n 20557 ; 48,7431 ; 21,2678°\n'))).toEqual([LAMP]);
  });

  it('reads quoted decimal commas in a comma separated file', () => {
    expect(payloads(csv('inventory_number,latitude,longitude\n20557,"48,7431","21,2678"'))).toEqual([LAMP]);
  });

  it('honours the Excel "sep=" line', () => {
    expect(payloads(csv('sep=;\r\ninventory_number;latitude;longitude\r\n20557;48,7431;21,2678'))).toEqual([LAMP]);
  });

  it('skips a title line above the header and blank lines inside the data', () => {
    const result = read('Zoznam stožiarov;;\n;;\ncislo;lat;lon\n20557;48,7431;21,2678\n;;\n');
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].payload).toEqual(LAMP);
  });

  it('tolerates trailing delimiters on data rows', () => {
    expect(payloads(csv('cislo;lat;lon\n20557;48,7431;21,2678;;'))).toEqual([LAMP]);
  });

  it('says how many columns a broken row has', () => {
    const [row] = read('inventory_number,latitude,longitude\n20557,48,7431,21,2678').rows;
    expect(row).toMatchObject({ errorCode: 'malformed_record', payload: null });
    expect(row.message).toBe('Riadok má iný počet stĺpcov než hlavička (5 namiesto 3)');
  });
});

describe('encodings', () => {
  const text = 'číslo stožiara;zemepisná šírka;zemepisná dĺžka\nAténska 1;48,7431;21,2678';
  const expected = [{ inventory_number: 'Aténska 1', latitude: 48.7431, longitude: 21.2678 }];
  const windows1250 = () => {
    const table: Record<string, number> = { č: 0xe8, í: 0xed, ž: 0x9e, á: 0xe1, š: 0x9a, ĺ: 0xe5, é: 0xe9 };
    return Buffer.from([...text].map((char) => table[char] ?? char.charCodeAt(0)));
  };

  it.each([
    ['utf-8', Buffer.from(text, 'utf8')],
    ['utf-8', Buffer.from(`\uFEFF${text}`, 'utf8')],
    ['utf-16le', Buffer.from(`\uFEFF${text}`, 'utf16le')],
    ['utf-16be', Buffer.from(`\uFEFF${text}`, 'utf16le').swap16()],
    ['utf-16le', Buffer.from(text, 'utf16le')],
    ['utf-16be', Buffer.from(text, 'utf16le').swap16()],
    ['windows-1250', windows1250()],
  ])('reads %s', (encoding, buffer) => {
    const result = readImportSource(buffer, 'lamps.csv');
    expect(result.detected.encoding).toBe(encoding);
    expect(result.rows.map((row) => row.payload)).toEqual(expected);
  });

  it('tells an Excel workbook apart from a text file', () => {
    expect(() => readImportSource(Buffer.from('PK\u0003\u0004rest'), 'lamps.csv')).toThrow('Uložte ho ako CSV');
  });
});

describe('column names', () => {
  it.each([
    'Inventory_Number,LAT,LON',
    'INVENTORYNUMBER,Latitude (WGS84),Longitude (WGS84)',
    'Inventárne číslo,GPS_LAT,GPS_LNG',
    'cislo___04,lat,long',
  ])('recognises the header %s', (header) => {
    expect(payloads(csv(`${header}\n20557,48.7431,21.2678`))).toEqual([LAMP]);
  });

  it('takes the pole number of the city export, not the other "cislo" columns', () => {
    const result = read('ogc_fid_01;cislo___04;cislo_v_09;cislo_f_10;LAT;LON\n1;20557;7;8;48,7431;21,2678');
    expect(result.rows[0].payload).toEqual(LAMP);
    expect(result.detected.columns).toEqual(['ogc_fid_01', 'cislo___04', 'cislo_v_09', 'cislo_f_10', 'LAT', 'LON']);
    expect(result.detected.mapping).toEqual({ number: 1, latitude: 4, longitude: 5 });
  });

  it('asks for the columns when it cannot find them, and then uses the chosen ones', () => {
    const text = 'stlp;y_coord;x_coord\n20557;48,7431;21,2678';
    let error: unknown;
    try {
      read(text);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ImportColumnsError);
    expect(error).toMatchObject({
      status: 422,
      code: 'IMPORT_COLUMNS_UNKNOWN',
      details: { columns: ['stlp', 'y_coord', 'x_coord'], sample: [['20557', '48,7431', '21,2678']] },
    });
    const chosen = readImportSource(csv(text), 'lamps.csv', { number: 0, latitude: 1, longitude: 2 });
    expect(chosen.rows.map((row) => row.payload)).toEqual([LAMP]);
  });

  it('keeps the first line as data when the chosen columns show there is no header', () => {
    const chosen = readImportSource(csv('20557;48,7431;21,2678'), 'lamps.csv', {
      number: 0,
      latitude: 1,
      longitude: 2,
    });
    expect(chosen.rows.map((row) => row.payload)).toEqual([LAMP]);
  });

  it('does not guess between two columns with the same meaning', () => {
    expect(() => read('cislo;lat;LAT;lon\n1;48,7;48,8;21,2')).toThrow(ImportColumnsError);
  });

  it.each([
    { number: 0, latitude: 0, longitude: 2 },
    { number: 0, latitude: 1, longitude: 9 },
  ])('refuses the column choice %o', (mapping) => {
    expect(() => readImportSource(csv('a;b;c\n1;2;3'), 'lamps.csv', mapping)).toThrow('Neplatný výber stĺpcov');
  });
});

describe('JSON and GeoJSON', () => {
  const item = { inventory_number: '20557', latitude: 48.7431, longitude: 21.2678 };

  it.each([
    ['array', [item]],
    ['our own export', { schemaVersion: 1, items: [item] }],
    ['data wrapper', { data: [item] }],
    ['single object', item],
    ['numeric id and string coordinates', [{ cislo: 20557, lat: '48,7431', LON: '21,2678' }]],
  ])('reads %s', (_name, value) => {
    expect(payloads(csv(JSON.stringify(value)), 'lamps.json')).toEqual([LAMP]);
  });

  it('reads GeoJSON with any recognised number property', () => {
    const value = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [21.2678, 48.7431] },
          properties: { cislo___04: 20557 },
        },
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: { cislo___04: 1 } },
      ],
    };
    const result = readImportSource(csv(JSON.stringify(value)), 'lamps.geojson');
    expect(result.rows[0].payload).toEqual(LAMP);
    expect(result.rows[1]).toMatchObject({ errorCode: 'invalid_geometry' });
    expect(result.detected.format).toBe('geojson');
  });

  it('asks for the columns of unknown JSON keys', () => {
    expect(() => read(JSON.stringify([{ a: 1, b: 48.7, c: 21.2 }]), 'x.json')).toThrow(ImportColumnsError);
    const chosen = readImportSource(csv(JSON.stringify([{ a: 20557, b: 48.7431, c: 21.2678 }])), 'x.json', {
      number: 0,
      latitude: 1,
      longitude: 2,
    });
    expect(chosen.rows.map((row) => row.payload)).toEqual([LAMP]);
  });

  it.each(['[]', '{"items":[]}', '{"type":"FeatureCollection","features":[]}'])('reports %s as empty', (text) => {
    expect(() => read(text, 'x.json')).toThrow('neobsahuje žiadne dátové riadky');
  });

  it('reads JSON by its content when the name says nothing', () => {
    expect(payloads(csv(` \n${JSON.stringify([item])}`), 'lamps')).toEqual([LAMP]);
  });

  it('marks the entries that are not lamps and keeps the others', () => {
    const { rows } = read(JSON.stringify([item, 5, null, ['x']]), 'x.json');
    expect(rows[0].payload).toEqual(LAMP);
    expect(rows.slice(1).map(({ rowIndex, errorCode }) => [rowIndex, errorCode])).toEqual([
      [2, 'invalid_row'],
      [3, 'invalid_row'],
      [4, 'invalid_row'],
    ]);
  });

  it('refuses JSON without a list of lamps', () => {
    expect(() => read('"lamps"', 'x.json')).toThrow('Nepodporovaná štruktúra JSON súboru');
    expect(() => read('{"type":"FeatureCollection"}', 'x.json')).toThrow('musí obsahovať pole features');
  });

  it.each([
    ['endless nesting', '['.repeat(200_000) + ']'.repeat(200_000)],
    ['millions of empty objects', `[${'{},'.repeat(1_000_000)}{}]`],
  ])('refuses %s before building it in memory', (_name, text) => {
    const parse = vi.spyOn(JSON, 'parse');
    try {
      expect(() => read(text, 'x.json')).toThrow('Súbor JSON má priveľa záznamov alebo vnorených údajov');
      expect(parse).not.toHaveBeenCalled();
    } finally {
      parse.mockRestore();
    }
  });

  it('does not count brackets inside a text as nesting', () => {
    const number = `\\"${'['.repeat(60)}`;
    expect(read(`[{"cislo":"${number}","lat":48.7,"lon":21.2}]`, 'x.json').rows[0].payload).toMatchObject({
      latitude: 48.7,
    });
  });

  it('refuses objects with hundreds of different keys', () => {
    const wide = Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`k${i}`, i]));
    expect(() => read(JSON.stringify([wide]), 'x.json')).toThrow('Súbor má priveľa stĺpcov');
  });

  it('reports invalid JSON', () => {
    expect(() => read('{"items":[', 'x.json')).toThrow('Súbor nie je platný JSON');
  });
});

describe('row problems', () => {
  const rowsFor = (...lines: string[]) => read(['cislo;lat;lon', ...lines].join('\n')).rows;

  it('explains every bad coordinate', () => {
    const rows = rowsFor('1;;21,2', '2;abc;21,2', '3;48,7;', '4;5391000;262000', '5;0;0', '6;21,26;48,72');
    expect(rows.map((row) => row.errorCode)).toEqual(Array(6).fill('invalid_coordinates'));
    expect(rows.map((row) => row.message)).toEqual([
      'Chýba zemepisná šírka',
      'Neplatná zemepisná šírka „abc“',
      'Chýba zemepisná dĺžka',
      'Súradnice sú mimo platného rozsahu (očakávajú sa stupne WGS84, napr. 48,72 a 21,26)',
      'Súradnice sú 0, 0 – poloha chýba',
      'Zemepisná šírka a dĺžka sú zrejme prehodené',
    ]);
  });

  it('checks each coordinate on its own', () => {
    const range = 'Súradnice sú mimo platného rozsahu (očakávajú sa stupne WGS84, napr. 48,72 a 21,26)';
    expect(rowsFor('1;90,1;21,2', '2;-90,1;21,2', '3;48,7;180,1', '4;48,7;-180,1').map((row) => row.message)).toEqual(
      Array(4).fill(range),
    );
    // On the equator, on the meridian, and near the swapped range but not in it.
    for (const line of ['1;0;21,2', '2;48,7;0', '3;21,26;47', '4;21,26;50', '5;16;48,72', '6;23;48,72', '7;90;180']) {
      expect(rowsFor(line)[0]).toMatchObject({
        payload: expect.any(Object),
        warning: expect.stringContaining('mimo územia Košíc'),
      });
    }
  });

  it('accepts a lamp outside Košice with a warning', () => {
    const [row] = rowsFor('1;48,1486;17,1077');
    expect(row.payload).not.toBeNull();
    expect(row.warning).toBe('Poloha je mimo územia Košíc – k takejto lampe sa nedá odoslať hlásenie');
    expect(rowsFor('1;48,7205;21,2575')[0].warning).toBeUndefined();
  });

  it('marks placeholder "ID" rows as skipped, not failed', () => {
    const [row] = rowsFor('ID;48,7;21,2');
    expect(row).toMatchObject({ skip: true, errorCode: 'placeholder_id', payload: null });
  });

  it.each([
    ['', 'missing_inventory_number'],
    ['2,06E+04', 'number_in_scientific_notation'],
    ['x'.repeat(201), 'inventory_number_too_long'],
    ['a\u0000b', 'invalid_inventory_number'],
  ])('rejects the number %j', (value, code) => {
    expect(rowsFor(`${value};48,7;21,2`)[0]).toMatchObject({ errorCode: code, payload: null });
  });

  it('removes the Excel text wrapper from a number', () => {
    expect(rowsFor('="00123";48,7;21,2')[0].inventoryNumber).toBe('00123');
  });

  it('reports broken quoting in Slovak with the line', () => {
    expect(() => read('cislo;lat;lon\n1;"48,7;21,2')).toThrow('Neukončené úvodzovky v CSV (riadok 2)');
    expect(() => read('cislo;lat;lon\n"1"x;48,7;21,2')).toThrow('Chybné úvodzovky v CSV (riadok 2)');
  });

  it.each(['', '  \n ', 'cislo;lat;lon\n'])('reports the empty file %j', (text) => {
    expect(() => read(text)).toThrow(/Súbor je prázdny|neobsahuje žiadne dátové riadky/);
  });

  it('refuses a file with an endless cell, whether quoted or not, and names the line', () => {
    const endless = 'x'.repeat(10_001);
    expect(() => read(`cislo;lat;lon\n${endless};48,7;21,2`)).toThrow('Riadok 2 obsahuje príliš dlhý text');
    expect(() => read(`cislo;lat;lon\n"${endless}";48,7;21,2`)).toThrow('Riadok 2 obsahuje príliš dlhý text');
    expect(() => read(`cislo;lat;lon\n1;48,7;21,2;${'y'.repeat(10_000)}`)).not.toThrow();
  });

  it('refuses a row with hundreds of columns', () => {
    expect(() => read(`cislo;lat;lon\n${';'.repeat(500)}`)).toThrow('Riadok 2 má priveľa stĺpcov');
  });

  it('stops reading as soon as there are more rows than an import may have', () => {
    // The broken quoting comes after the limit: only a reader that did not stop would complain about it.
    const text = `cislo;lat;lon\n${'1;2;3\n'.repeat(50_100)}"broken"x;1;2`;
    expect(() => read(text)).toThrow('Súbor presahuje limit 50000 riadkov');
  });

  it('keeps parseImportSource returning the same rows', () => {
    const buffer = csv('cislo;lat;lon\n20557;48,7431;21,2678');
    expect(parseImportSource(buffer, 'text/csv', 'x.csv')).toEqual(readImportSource(buffer, 'x.csv').rows);
  });
});
