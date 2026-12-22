import { canonicalizeInventoryNumber } from '../../domain/inventoryIdentity.js';
import { kosiceServiceAreaClassifier } from '../../domain/serviceArea.js';
import type { ParsedImportRow } from '../streetLightsImport.service.js';

export const MAX_INVENTORY_NUMBER_LENGTH = 200;
const PLACEHOLDER_NUMBER = 'ID';
const RANGE_MESSAGE = 'Súradnice sú mimo platného rozsahu (očakávajú sa stupne WGS84, napr. 48,72 a 21,26)';

export function failedRow(rowIndex: number, errorCode: string, message: string, inventoryNumber = ''): ParsedImportRow {
  return { rowIndex, inventoryNumber, payload: null, errorCode, message };
}

const asText = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';

/** A decimal comma or point, with an optional degree sign or N/E letter. */
function parseCoordinate(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  const text = asText(value).replace(/\s/g, '').replace(/[°NE]+$|^[NE]/gi, '').replace(',', '.');
  return /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(text) ? Number(text) : undefined;
}

/** Turns the three raw values of one source row into a lamp or an explained failure. */
export function buildRow(rowIndex: number, rawNumber: unknown, rawLatitude: unknown, rawLongitude: unknown): ParsedImportRow {
  // Excel writes ="00123" to keep leading zeros.
  const text = asText(rawNumber).replace(/^="(.*)"$/, '$1');
  const inventoryNumber = canonicalizeInventoryNumber(text);
  if (!inventoryNumber) return failedRow(rowIndex, 'missing_inventory_number', 'Chýba číslo stožiara');
  if (inventoryNumber === PLACEHOLDER_NUMBER) {
    return { ...failedRow(rowIndex, 'placeholder_id', 'Zástupné číslo „ID“ namiesto čísla stožiara'), skip: true };
  }
  if (/[\u0000-\u001f\u007f]/.test(inventoryNumber)) {
    return failedRow(rowIndex, 'invalid_inventory_number', 'Číslo stožiara obsahuje neplatné znaky');
  }
  if (inventoryNumber.length > MAX_INVENTORY_NUMBER_LENGTH) {
    return failedRow(rowIndex, 'inventory_number_too_long', `Číslo stožiara je príliš dlhé (najviac ${MAX_INVENTORY_NUMBER_LENGTH} znakov)`);
  }
  if (/^\d+([.,]\d+)?E\+\d+$/i.test(inventoryNumber)) {
    return failedRow(rowIndex, 'number_in_scientific_notation',
      `Číslo stožiara „${inventoryNumber}“ je vo vedeckom tvare (Excel ho skrátil) – uložte stĺpec ako text`);
  }

  const invalid = (message: string) => failedRow(rowIndex, 'invalid_coordinates', message, inventoryNumber);
  const latitude = parseCoordinate(rawLatitude);
  if (latitude === undefined) {
    const raw = asText(rawLatitude);
    return invalid(raw ? `Neplatná zemepisná šírka „${raw.slice(0, 30)}“` : 'Chýba zemepisná šírka');
  }
  const longitude = parseCoordinate(rawLongitude);
  if (longitude === undefined) {
    const raw = asText(rawLongitude);
    return invalid(raw ? `Neplatná zemepisná dĺžka „${raw.slice(0, 30)}“` : 'Chýba zemepisná dĺžka');
  }
  if (latitude === 0 && longitude === 0) return invalid('Súradnice sú 0, 0 – poloha chýba');
  // Slovakia spans latitude 47.7–49.6 and longitude 16.8–22.6.
  if (latitude >= 16.8 && latitude <= 22.6 && longitude >= 47.7 && longitude <= 49.6) {
    return invalid('Zemepisná šírka a dĺžka sú zrejme prehodené');
  }
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return invalid(RANGE_MESSAGE);

  return {
    rowIndex,
    inventoryNumber,
    payload: { inventory_number: inventoryNumber, latitude, longitude },
    ...(kosiceServiceAreaClassifier({ latitude, longitude }) === 'outside'
      ? { warning: 'Poloha je mimo územia Košíc – k takejto lampe sa nedá odoslať hlásenie' }
      : {}),
  };
}
