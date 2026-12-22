/** Public-client VO values used by the product's local test submission form. */

export const AUSEMIO_SERVICE_VO = '2' as const;
export const AUSEMIO_SERVICE_LABEL = 'VO - Verejné osvetlenie';

export const AUSEMIO_FAULT_TYPE_OTHER = 'Q99' as const;

export const AUSEMIO_FAULT_TYPES = [
  { value: 'Q', label: 'Svietidlo vôbec nesvieti' },
  {
    value: 'Q1',
    label: 'Svietidlo sa rozsvieti a po určitom čase / niekoľkých minútach zhasne',
  },
  { value: 'Q2', label: 'Nesvieti celá skupina svietidiel' },
  { value: 'Q3', label: 'Poškodený stožiar' },
  { value: 'Q4', label: 'Odkryté elektrické zariadenie / kabeláž' },
  { value: 'Q6', label: 'Poškodená pätica / pätka / betónový základ' },
  {
    value: 'Q10',
    label: 'Krivý alebo nahnutý stožiar / výložník / svietidlo',
  },
  {
    value: 'Q61',
    label: 'Potrebný orez drevín - zarastený stožiar / rozvádzač',
  },
  { value: AUSEMIO_FAULT_TYPE_OTHER, label: 'Iný druh poruchy' },
] as const;

/**
 * Attachment limits this app really accepts; they mirror the backend upload defaults. The total stays
 * under the 17 MiB Nginx request cap. The city form itself allows 30 MiB per file.
 */
export const REPORT_FILE_MAX_COUNT = 5;
export const REPORT_FILE_MAX_MIB = 10;
export const REPORT_FILES_MAX_TOTAL_MIB = 16;

/** Local multipart field naming the selected lamp (not an AUSEMIO field). */
export const LIGHT_POINT_ID_FIELD = 'lightPointId' as const;

/** Local form/sink keys derived from the public client mapping; external multipart serialization is unverified. */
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

export const AUSEMIO_SUBMIT_LOCALES = ['sk', 'en'] as const;
export type AusemioSubmitLocale = (typeof AUSEMIO_SUBMIT_LOCALES)[number];
