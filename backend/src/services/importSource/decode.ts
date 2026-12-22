import { AppError } from '../../utils/AppError.js';

export type ImportEncoding = 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1250';

/** Turns the uploaded bytes into text: BOM first, then strict UTF-8, then the Slovak Excel code page. */
export function decodeImportBuffer(buffer: Buffer): { text: string; encoding: ImportEncoding } {
  if (
    buffer.subarray(0, 2).toString('latin1') === 'PK' ||
    buffer.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))
  ) {
    throw new AppError(400, 'Súbor je zošit Excel (.xlsx/.xls). Uložte ho ako CSV a nahrajte znova.');
  }
  const decode = (encoding: ImportEncoding, fatal = false) => new TextDecoder(encoding, { fatal }).decode(buffer);
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return { text: decode('utf-16le'), encoding: 'utf-16le' };
  if (buffer[0] === 0xfe && buffer[1] === 0xff) return { text: decode('utf-16be'), encoding: 'utf-16be' };

  // UTF-16 without a BOM: text files have no zero bytes otherwise.
  const head = buffer.subarray(0, 512);
  const zeros = (parity: number) => head.filter((byte, index) => index % 2 === parity && byte === 0).length;
  if (zeros(1) > head.length / 8) return { text: decode('utf-16le'), encoding: 'utf-16le' };
  if (zeros(0) > head.length / 8) return { text: decode('utf-16be'), encoding: 'utf-16be' };

  try {
    return { text: decode('utf-8', true), encoding: 'utf-8' };
  } catch {
    return { text: decode('windows-1250'), encoding: 'windows-1250' };
  }
}
