import { describe, expect, it } from 'vitest';
import { buildVoMultipart, type VoDraftForMultipart } from '../../src/integrations/ausemio/buildVoMultipart.js';

const lamp = { inventoryNumber: '20557', latitude: 48.743176, longitude: 21.26789 };
const draft: VoDraftForMultipart = {
  faultType: 'Q1',
  detailDescription: 'Lampa nesvieti',
  telephone: '+421900123456',
  email: 'resident@example.test',
  locale: 'sk',
};
const keys = (entries: Array<[string, string | Blob]>) => entries.map(([key]) => key);
const file = (name: string) => ({ name, type: 'image/jpeg', data: new Blob(['x'], { type: 'image/jpeg' }) });

describe('buildVoMultipart', () => {
  it('emits exactly the agreed keys in the agreed order', () => {
    const entries = buildVoMultipart({ draft, lamp, files: [file('a.jpg'), file('b.jpg')] });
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
    const map = new Map(buildVoMultipart({ draft, lamp, files: [] }));
    expect(map.get('properties[vyber_sluzby]')).toBe('2');
    expect(map.get('properties[detail_decription]')).toBe(
      'Lampa nesvieti\n\n— Automaticky doplnené aplikáciou —\nID stožiara: 20557\nSúradnice: 48.743176, 21.267890'
    );
    expect(map.get('properties[typ_poruchy]')).toBe('Q1');
    expect(map.get('properties[tel_cislo]')).toBe('+421900123456');
    expect(map.get('email')).toBe('resident@example.test');
    expect(map.get('locale')).toBe('sk');
  });

  it('never sends locality, location block, coordinates fields or an asset', () => {
    const all = keys(buildVoMultipart({ draft, lamp, files: [file('a.jpg')] }));
    for (const forbidden of [
      'properties[ulica_miesto_poruchy_lokalita]', 'properties[lokalizacia_blok]', 'asset',
      'location[longitude]', 'location[latitude]',
    ]) expect(all).not.toContain(forbidden);
    expect(all.some((key) => key.startsWith('location['))).toBe(false);
  });

  it('adds properties[iny_druh_poruchy] right after the fault type only for Q99', () => {
    const other = buildVoMultipart({ draft: { ...draft, faultType: 'Q99', otherFaultText: 'Bliká' }, lamp, files: [] });
    expect(keys(other).slice(0, 5)).toEqual([
      'properties[vyber_sluzby]', 'properties[detail_decription]', 'properties[typ_poruchy]',
      'properties[iny_druh_poruchy]', 'properties[tel_cislo]',
    ]);
    expect(new Map(other).get('properties[iny_druh_poruchy]')).toBe('Bliká');

    const regular = buildVoMultipart({ draft: { ...draft, faultType: 'Q2', otherFaultText: 'ignored' }, lamp, files: [] });
    expect(keys(regular)).not.toContain('properties[iny_druh_poruchy]');
  });

  it('sends no fault type at all when the draft has none, and still composes the block when the text is empty', () => {
    const map = new Map(buildVoMultipart({ draft: { ...draft, faultType: undefined, detailDescription: undefined }, lamp, files: [] }));
    expect(map.has('properties[typ_poruchy]')).toBe(false);
    expect(map.get('properties[detail_decription]')).toBe(
      '— Automaticky doplnené aplikáciou —\nID stožiara: 20557\nSúradnice: 48.743176, 21.267890'
    );
  });

  it('attaches file parts as Blobs and keeps their order', () => {
    const entries = buildVoMultipart({ draft, lamp, files: [file('first.jpg'), file('second.jpg')] });
    const parts = entries.filter(([key]) => key === 'files[]');
    expect(parts).toHaveLength(2);
    expect(parts.every(([, value]) => value instanceof Blob)).toBe(true);
  });

  it('refuses more than five files', () => {
    const six = Array.from({ length: 6 }, (_, index) => file(`${index}.jpg`));
    expect(() => buildVoMultipart({ draft, lamp, files: six })).toThrow(/at most 5/i);
  });
});
