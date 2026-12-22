/** Zero-based positions in the list of column names of the file. */
export interface ColumnMapping {
  number: number;
  latitude: number;
  longitude: number;
}

/** Ignores case, accents, separators and a "(WGS84)" style suffix. */
function normalizeColumnName(name: string): string {
  return name
    .replace(/\([^)]*\)/g, '')
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

// Earlier patterns win, so a column called "inventory_number" beats a plain "cislo".
const NUMBER_PATTERNS = [
  /^inventory(number|num|no)$/,
  /^(inventarnecislo|invcislo)$/,
  /^cislo(stoziara|stlpa|svietidla|svetelnehobodu|lampy)$/,
  // "cislo___04" of the city export; "cislo_v_09" and "cislo_f_10" keep their letter and do not match.
  /^cislo\d*$/,
  /^evidencnecislo$/,
  /^(number|polenumber|poleid|lampnumber|lampid)$/,
];

const coordinatePattern = (names: string) => [new RegExp(`^(gps|wgs84)?(${names})(wgs84|deg|dd)?$`)];
const LATITUDE_PATTERNS = coordinatePattern('lat|latitude|zemepisnasirka|gpssirka');
const LONGITUDE_PATTERNS = coordinatePattern('lon|lng|long|longitude|zemepisnadlzka|gpsdlzka');

/** The position of the single best column, or -1 when there is none or two are equally good. */
function findColumn(names: string[], patterns: RegExp[]): number {
  for (const pattern of patterns) {
    const matches = names.flatMap((name, index) => (pattern.test(name) ? [index] : []));
    if (matches.length) return matches.length === 1 ? matches[0] : -1;
  }
  return -1;
}

export function detectColumns(columns: string[]): ColumnMapping {
  const names = columns.map(normalizeColumnName);
  return {
    number: findColumn(names, NUMBER_PATTERNS),
    latitude: findColumn(names, LATITUDE_PATTERNS),
    longitude: findColumn(names, LONGITUDE_PATTERNS),
  };
}
