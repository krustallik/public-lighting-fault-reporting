const REPORT_FORM_LOCALES = ['sk', 'en'] as const;

export type ReportFormLocale = (typeof REPORT_FORM_LOCALES)[number];

export const REPORT_FORM_LOCALE_STORAGE_KEY = 'public-report-form-locale';

function isReportFormLocale(value: string): value is ReportFormLocale {
  return (REPORT_FORM_LOCALES as readonly string[]).includes(value);
}

export function readStoredReportFormLocale(): ReportFormLocale {
  try {
    const stored = sessionStorage.getItem(REPORT_FORM_LOCALE_STORAGE_KEY);
    return stored && isReportFormLocale(stored) ? stored : 'sk';
  } catch {
    return 'sk';
  }
}

/** A browser with storage switched off keeps the choice only on the open page. */
export function storeReportFormLocale(locale: ReportFormLocale): void {
  try {
    sessionStorage.setItem(REPORT_FORM_LOCALE_STORAGE_KEY, locale);
  } catch {
    // Nothing else to do.
  }
}
