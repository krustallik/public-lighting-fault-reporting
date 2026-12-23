import { AppError } from '../../utils/AppError.js';
import { MAX_IMPORT_ROWS } from './readResult.js';

/** A lamp in GeoJSON takes four objects and arrays inside a list inside an object; the rest is a reserve. */
const MAX_CONTAINERS = MAX_IMPORT_ROWS * 10;
const MAX_DEPTH = 50;

/**
 * Counts the objects and arrays of a JSON text without building them. `JSON.parse` has no limits of its own:
 * a file full of brackets would take all the memory of the server.
 */
export function assertModestJson(text: string): void {
  let containers = 0;
  let depth = 0;
  let inText = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inText) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inText = false;
    } else if (ch === '"') inText = true;
    else if (ch === ']' || ch === '}') depth -= 1;
    else if (ch === '[' || ch === '{') {
      containers += 1;
      depth += 1;
      if (containers > MAX_CONTAINERS || depth > MAX_DEPTH) {
        throw new AppError(413, 'Súbor JSON má priveľa záznamov alebo vnorených údajov');
      }
    }
  }
}
