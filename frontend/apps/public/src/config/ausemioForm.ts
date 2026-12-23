/** The field names and codes of the city form for public lighting. The server reads the same ones. */

export const AUSEMIO_SERVICE_VO = '2';

export const AUSEMIO_FAULT_TYPE_OTHER = 'Q99';

export const AUSEMIO_FAULT_TYPE_CODES = [
  'Q',
  'Q1',
  'Q2',
  'Q3',
  'Q4',
  'Q6',
  'Q10',
  'Q61',
  AUSEMIO_FAULT_TYPE_OTHER,
] as const;

/** The city spells `decription` this way. */
export const AUSEMIO_FIELDS = {
  service: 'properties[vyber_sluzby]',
  detailDescription: 'properties[detail_decription]',
  faultType: 'properties[typ_poruchy]',
  otherFault: 'properties[iny_druh_poruchy]',
  phone: 'properties[tel_cislo]',
  files: 'files[]',
  email: 'email',
  locale: 'locale',
} as const;

/** Our own field, which the city form does not have: the lamp chosen on the map. */
export const LIGHT_POINT_ID_FIELD = 'lightPointId';

/** The same limits as on the server (`REPORT_UPLOAD_LIMITS`); the total fits under the 17 MiB request limit of Nginx. */
export const REPORT_FILE_MAX_COUNT = 5;
export const REPORT_FILE_MAX_MIB = 10;
export const REPORT_FILES_MAX_TOTAL_MIB = 16;

/** Longer texts are refused by the server. */
export const REPORT_TEXT_MAX_LENGTH = 2000;

/** For the file dialog. Windows does not know the type of a HEIC photo, so its endings are listed as well. */
export const REPORT_FILE_TYPES =
  'image/jpeg,image/png,image/gif,image/webp,image/heic,image/heif,image/avif,application/pdf,.heic,.heif';

/** A quick check of what the browser says about a file; the server looks at the content. */
export function isReportFileType({ name, type }: File): boolean {
  const ending = /\.[^.]+$/.exec(name.toLowerCase())?.[0];
  return REPORT_FILE_TYPES.split(',').some((known) => known === type || known === ending);
}
