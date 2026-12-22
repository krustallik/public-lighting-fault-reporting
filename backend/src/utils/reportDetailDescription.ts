export const AUTO_BLOCK_TITLE = '— Automaticky doplnené aplikáciou —';

export interface ReportLamp {
  inventoryNumber: string;
  latitude: number;
  longitude: number;
}

/**
 * Builds AUSEMIO `properties[detail_decription]`: the resident's text first, then the automatic
 * block with the pole ID and coordinates. Any automatic block already present in the resident's
 * text (an earlier composition, or one pasted for another lamp) is cut off, so the block we add
 * is the only one and always describes the selected lamp. The code lets the city and our
 * administrator recognise the report, also when it was sent twice.
 */
export function composeCityReportDescription(
  residentText: string | null | undefined,
  lamp: ReportLamp,
  code?: string,
): string {
  let text = residentText?.trim() ?? '';
  const existingBlock = text.indexOf(AUTO_BLOCK_TITLE);
  if (existingBlock >= 0) text = text.slice(0, existingBlock).trim();

  const block = [
    AUTO_BLOCK_TITLE,
    `ID stožiara: ${lamp.inventoryNumber}`,
    `Súradnice: ${lamp.latitude.toFixed(6)}, ${lamp.longitude.toFixed(6)}`,
    ...(code ? [`Kód hlásenia: ${code}`] : []),
  ].join('\n');
  return text ? `${text}\n\n${block}` : block;
}
