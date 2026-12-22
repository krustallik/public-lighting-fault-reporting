import multer from 'multer';
import { AppError } from '../utils/AppError.js';

const ALLOWED_MIMES = new Set([
  'text/csv',
  'application/csv',
  'application/json',
  'application/geo+json',
  'text/plain',
]);

export const IMPORT_UPLOAD_LIMITS = {
  fileSize: 16 * 1024 * 1024,
  files: 1,
  fields: 0,
  parts: 1,
  fieldNameSize: 100,
  headerPairs: 100,
} as const;

export const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: IMPORT_UPLOAD_LIMITS,
  fileFilter: (_req, file, cb) => {
    const name = file.originalname.toLowerCase();
    const allowedExt =
      name.endsWith('.csv') ||
      name.endsWith('.tsv') ||
      name.endsWith('.txt') ||
      name.endsWith('.json') ||
      name.endsWith('.geojson');

    if (/\.xlsx?$/.test(name)) {
      cb(new AppError(400, 'Súbor je zošit Excel (.xlsx/.xls). Uložte ho ako CSV a nahrajte znova.'));
      return;
    }
    if (ALLOWED_MIMES.has(file.mimetype) || allowedExt) {
      cb(null, true);
      return;
    }
    cb(new AppError(400, 'Povolené sú iba súbory CSV, TSV, TXT, JSON alebo GeoJSON'));
  },
});
