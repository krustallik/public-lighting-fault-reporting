/** How many bytes `recogniseAttachment` needs to see. */
export const ATTACHMENT_HEAD_BYTES = 12;

const IMAGE_BRANDS: Record<string, string> = {
  heic: 'image/heic',
  heix: 'image/heic',
  hevc: 'image/heic',
  mif1: 'image/heif',
  msf1: 'image/heif',
  avif: 'image/avif',
};

/**
 * Photos and PDF, recognised by the bytes they begin with. The name and the type from the browser prove nothing.
 * SVG is not among them: it is a page that can hold a script.
 */
export function recogniseAttachment(head: Buffer): string | null {
  const text = head.toString('latin1');
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (text.startsWith('GIF8')) return 'image/gif';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'image/webp';
  if (text.startsWith('%PDF-')) return 'application/pdf';
  return text.slice(4, 8) === 'ftyp' ? (IMAGE_BRANDS[text.slice(8, 12)] ?? null) : null;
}
