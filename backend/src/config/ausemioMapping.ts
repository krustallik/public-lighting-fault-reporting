/**
 * Literal field keys used by the repository form and local test sink. The public client's
 * semantic property names are observed, but exact external multipart serialization and
 * server acceptance have not been established.
 */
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

/** VO – verejné osvetlenie service code in AUSEMIO (not the slug verejne_osvetlenie). */
export const AUSEMIO_SERVICE_VO = '2';

/** Local form values; exact external wire encoding and accepted server values are unknown. */
export const AUSEMIO_SUBMIT_LOCALES = ['sk', 'en'] as const;
export type AusemioSubmitLocale = (typeof AUSEMIO_SUBMIT_LOCALES)[number];
export const AUSEMIO_DEFAULT_SUBMIT_LOCALE: AusemioSubmitLocale = 'sk';

export function isValidSubmitLocale(value: string): value is AusemioSubmitLocale {
  return (AUSEMIO_SUBMIT_LOCALES as readonly string[]).includes(value);
}
