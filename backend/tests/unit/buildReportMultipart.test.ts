import { describe, expect, it } from 'vitest';
import { buildReportMultipart, type AusemioParts } from '../../src/integrations/ausemio/buildReportMultipart.js';

const lamp = { inventoryNumber: '20557', latitude: 48.743176, longitude: 21.26789 };
const draft = {
  faultType: 'Q1',
  detailDescription: 'Lampa nesvieti',
  telephone: '+421900123456',
  email: 'resident@example.test',
  locale: 'sk' as const,
};
const keys = (entries: AusemioParts) => entries.map(([key]) => key);
const file = (name: string) => new File(['x'], name, { type: 'image/jpeg' });

describe('buildReportMultipart', () => {
  it('emits exactly the agreed keys in the agreed order', () => {
    const entries = buildReportMultipart({ draft, lamp, files: [file('a.jpg'), file('b.jpg')] });
    expect(keys(entries)).toEqual([
      'properties[vyber_sluzby]',
      'properties[detail_decription]',
      'properties[typ_poruchy]',
      'properties[tel_cislo]',
      'files[]',
      'files[]',
      'email',
      'locale',
    ]);
  });

  it('sends service 2, the composed description, the fault type, phone, email and locale', () => {
    const map = new Map(buildReportMultipart({ draft, lamp, files: [] }));
    expect(map.get('properties[vyber_sluzby]')).toBe('2');
    expect(map.get('properties[detail_decription]')).toBe(
      'Lampa nesvieti\n\n— Automaticky doplnené aplikáciou —\nID stožiara: 20557\nSúradnice: 48.743176, 21.267890',
    );
    expect(map.get('properties[typ_poruchy]')).toBe('Q1');
    expect(map.get('properties[tel_cislo]')).toBe('+421900123456');
    expect(map.get('email')).toBe('resident@example.test');
    expect(map.get('locale')).toBe('sk');
  });

  it('never sends locality, location block, coordinates fields or an asset', () => {
    const all = keys(buildReportMultipart({ draft, lamp, files: [file('a.jpg')] }));
    for (const forbidden of [
      'properties[ulica_miesto_poruchy_lokalita]',
      'properties[lokalizacia_blok]',
      'asset',
      'location[longitude]',
      'location[latitude]',
    ])
      expect(all).not.toContain(forbidden);
    expect(all.some((key) => key.startsWith('location['))).toBe(false);
  });

  it('adds properties[iny_druh_poruchy] right after the fault type only for Q99', () => {
    const other = buildReportMultipart({
      draft: { ...draft, faultType: 'Q99', otherFaultText: 'Bliká' },
      lamp,
      files: [],
    });
    expect(keys(other).slice(0, 5)).toEqual([
      'properties[vyber_sluzby]',
      'properties[detail_decription]',
      'properties[typ_poruchy]',
      'properties[iny_druh_poruchy]',
      'properties[tel_cislo]',
    ]);
    expect(new Map(other).get('properties[iny_druh_poruchy]')).toBe('Bliká');

    const regular = buildReportMultipart({
      draft: { ...draft, faultType: 'Q2', otherFaultText: 'ignored' },
      lamp,
      files: [],
    });
    expect(keys(regular)).not.toContain('properties[iny_druh_poruchy]');
  });

  it('sends no fault type at all when the draft has none, and still composes the block when the text is empty', () => {
    const map = new Map(
      buildReportMultipart({
        draft: { ...draft, faultType: undefined, detailDescription: undefined },
        lamp,
        files: [],
      }),
    );
    expect(map.has('properties[typ_poruchy]')).toBe(false);
    expect(map.get('properties[detail_decription]')).toBe(
      '— Automaticky doplnené aplikáciou —\nID stožiara: 20557\nSúradnice: 48.743176, 21.267890',
    );
  });

  it('attaches the files unchanged and in their order', () => {
    const files = [file('first.jpg'), file('second.jpg')];
    const parts = buildReportMultipart({ draft, lamp, files }).filter(([key]) => key === 'files[]');
    expect(parts.map(([, value]) => value)).toEqual(files);
  });
});
