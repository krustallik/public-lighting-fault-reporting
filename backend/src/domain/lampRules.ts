/** What makes a lamp's number and position acceptable, the same for an import and for the admin form. */

const MAX_INVENTORY_NUMBER_LENGTH = 200;

export interface LampProblem {
  code: string;
  message: string;
}

/** `inventoryNumber` is already canonical and not empty. */
export function inventoryNumberProblem(inventoryNumber: string): LampProblem | null {
  if (/[\u0000-\u001f\u007f]/.test(inventoryNumber)) {
    return { code: 'invalid_inventory_number', message: 'Číslo stožiara obsahuje neplatné znaky' };
  }
  // Excel would run such a number from an exported file as a formula.
  if (/^[=+@-]/.test(inventoryNumber)) {
    return { code: 'invalid_inventory_number', message: 'Číslo stožiara nesmie začínať znakom =, +, - alebo @' };
  }
  if (inventoryNumber.length > MAX_INVENTORY_NUMBER_LENGTH) {
    return {
      code: 'inventory_number_too_long',
      message: `Číslo stožiara je príliš dlhé (najviac ${MAX_INVENTORY_NUMBER_LENGTH} znakov)`,
    };
  }
  return null;
}

export function positionProblem(latitude: number, longitude: number): LampProblem | null {
  const problem = (message: string) => ({ code: 'invalid_coordinates', message });
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude))
    return problem('Zadajte platnú zemepisnú šírku a dĺžku');
  if (latitude === 0 && longitude === 0) return problem('Súradnice sú 0, 0 – poloha chýba');
  // Slovakia spans latitude 47.7–49.6 and longitude 16.8–22.6.
  if (latitude >= 16.8 && latitude <= 22.6 && longitude >= 47.7 && longitude <= 49.6) {
    return problem('Zemepisná šírka a dĺžka sú zrejme prehodené');
  }
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    return problem('Súradnice sú mimo platného rozsahu (očakávajú sa stupne WGS84, napr. 48,72 a 21,26)');
  }
  return null;
}
