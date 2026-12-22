import { describe, expect, it } from 'vitest';
import { AUTO_BLOCK_TITLE, composeCityReportDescription } from '../../src/utils/reportDetailDescription.js';

const lamp = { inventoryNumber: '20557', latitude: 48.7431757979, longitude: 21.2678899542 };
const AUTO_BLOCK = '— Automaticky doplnené aplikáciou —\nID stožiara: 20557\nSúradnice: 48.743176, 21.267890';

describe('composeCityReportDescription', () => {
  it('puts the resident text first, then a blank line, then the automatic block', () => {
    expect(composeCityReportDescription('Lampa nesvieti', lamp)).toBe(`Lampa nesvieti\n\n${AUTO_BLOCK}`);
  });

  it.each([undefined, null, '', '   ', '\n\t \r\n'])(
    'emits only the automatic block when the resident text is %j',
    (text) => {
      expect(composeCityReportDescription(text, lamp)).toBe(AUTO_BLOCK);
    },
  );

  it('formats coordinates with a dot and exactly six decimals', () => {
    const text = composeCityReportDescription('x', { inventoryNumber: 'A', latitude: 48.5, longitude: 21 });
    expect(text).toContain('Súradnice: 48.500000, 21.000000');
  });

  it('keeps a text pole id with a comma and spaces unchanged', () => {
    const text = composeCityReportDescription('x', {
      inventoryNumber: 'SOL 001, Aténska',
      latitude: 48.758672,
      longitude: 21.262478,
    });
    expect(text).toContain('ID stožiara: SOL 001, Aténska\n');
  });

  it('does not duplicate the automatic block when the text already ends with the same block', () => {
    const once = composeCityReportDescription('Lampa nesvieti', lamp);
    expect(composeCityReportDescription(once, lamp)).toBe(once);
    expect(composeCityReportDescription(`  ${once}  \n`, lamp)).toBe(once);
  });

  it('contains the automatic block exactly once even when the resident pasted a block for another lamp', () => {
    const foreign = composeCityReportDescription('Starý text', {
      inventoryNumber: '999',
      latitude: 48.1,
      longitude: 21.1,
    });
    const result = composeCityReportDescription(foreign, lamp);
    expect(result.split(AUTO_BLOCK_TITLE)).toHaveLength(2);
    expect(result).toContain('ID stožiara: 20557');
    expect(result).not.toContain('ID stožiara: 999');
    expect(result.startsWith('Starý text\n\n')).toBe(true);
  });

  it('keeps a very long resident text in full before the block', () => {
    const long = `${'Dlhý popis. '.repeat(500)}koniec`;
    const result = composeCityReportDescription(long, lamp);
    expect(result).toBe(`${long}\n\n${AUTO_BLOCK}`);
    expect(result.length).toBeGreaterThan(5000);
  });

  it('trims surrounding whitespace of the resident text but keeps its inner lines', () => {
    expect(composeCityReportDescription('  riadok 1\n\nriadok 3  ', lamp)).toBe(
      `riadok 1\n\nriadok 3\n\n${AUTO_BLOCK}`,
    );
  });

  it('omits the pole type, height and locality: the block has exactly three lines', () => {
    expect(composeCityReportDescription(null, lamp).split('\n')).toHaveLength(3);
  });
});
