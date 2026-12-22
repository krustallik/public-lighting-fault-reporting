/** The field names of the city form, copied from it letter by letter (`decription` included). Our form uses them too. */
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

/** "VO - Verejné osvetlenie" among the services of the city form. */
export const AUSEMIO_SERVICE_VO = '2';

/** "Iný druh poruchy": the resident describes the fault in words. */
export const AUSEMIO_FAULT_TYPE_OTHER = 'Q99';

export const AUSEMIO_FAULT_TYPES = ['Q', 'Q1', 'Q2', 'Q3', 'Q4', 'Q6', 'Q10', 'Q61', AUSEMIO_FAULT_TYPE_OTHER] as const;

export function isValidFaultType(value: string): boolean {
  return (AUSEMIO_FAULT_TYPES as readonly string[]).includes(value);
}

/** The languages the city form offers. */
export type AusemioSubmitLocale = 'sk' | 'en';

export function isValidSubmitLocale(value: string): value is AusemioSubmitLocale {
  return value === 'sk' || value === 'en';
}
