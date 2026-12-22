import { describe, expect, it } from 'vitest';
import { parseCsvRecords } from '../../src/services/csvRecords.js';

describe('parseCsvRecords', () => {
  it('splits LF and CRLF records and ignores blank lines', () => {
    expect(parseCsvRecords('a,b\r\n1,2\n\n3,4\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
    ]);
  });

  it('keeps a final record that has no trailing newline and keeps empty trailing cells', () => {
    expect(parseCsvRecords('a,b')).toEqual([['a', 'b']]);
    expect(parseCsvRecords('a,')).toEqual([['a', '']]);
    expect(parseCsvRecords('')).toEqual([]);
  });

  it('reads quoted cells with separators, line breaks and doubled quotes', () => {
    expect(parseCsvRecords('"a,b","line\r\nbreak","say ""hi"""\n')).toEqual([['a,b', 'line\r\nbreak', 'say "hi"']]);
  });

  it('accepts spaces and tabs between a closing quote and the next separator', () => {
    expect(parseCsvRecords('"a" ,"b"\n')).toEqual([['a', 'b']]);
    expect(parseCsvRecords('"a"\t,b\n')).toEqual([['a', 'b']]);
  });

  it('uses a custom delimiter', () => {
    expect(parseCsvRecords('cislo___04;LAT\n20557;48,72', ';')).toEqual([
      ['cislo___04', 'LAT'],
      ['20557', '48,72'],
    ]);
  });

  it('keeps a quote that appears inside an unquoted cell', () => {
    expect(parseCsvRecords('a"b,c\n')).toEqual([['a"b', 'c']]);
  });

  it('rejects text after a closing quote and an unclosed quoted field', () => {
    expect(() => parseCsvRecords('"a"b,c\n')).toThrow('Chybné úvodzovky v CSV (riadok 1)');
    expect(() => parseCsvRecords('"a,b\n')).toThrow('Neukončené úvodzovky v CSV (riadok 1)');
  });
});
