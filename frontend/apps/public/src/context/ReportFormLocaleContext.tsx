import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getReportFormMessages, type ReportFormMessages } from '@/i18n/reportFormMessages';
import { readStoredReportFormLocale, storeReportFormLocale, type ReportFormLocale } from '@/i18n/reportFormLocale';

interface ReportFormLocaleContextValue {
  locale: ReportFormLocale;
  setLocale: (locale: ReportFormLocale) => void;
  messages: ReportFormMessages;
}

const ReportFormLocaleContext = createContext<ReportFormLocaleContextValue | null>(null);

export function ReportFormLocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<ReportFormLocale>(readStoredReportFormLocale);

  const setLocale = useCallback((next: ReportFormLocale) => {
    setLocaleState(next);
    storeReportFormLocale(next);
  }, []);

  // "Back" in the browser may show the page as it was before the language was changed on the guide.
  useEffect(() => {
    const onRestored = (event: PageTransitionEvent) => {
      if (event.persisted) setLocaleState(readStoredReportFormLocale());
    };
    window.addEventListener('pageshow', onRestored);
    return () => window.removeEventListener('pageshow', onRestored);
  }, []);

  const value = useMemo(
    () => ({
      locale,
      setLocale,
      messages: getReportFormMessages(locale),
    }),
    [locale, setLocale],
  );

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = value.messages.page.title;
  }, [locale, value]);

  return <ReportFormLocaleContext.Provider value={value}>{children}</ReportFormLocaleContext.Provider>;
}

export function useReportFormLocale(): ReportFormLocaleContextValue {
  const context = useContext(ReportFormLocaleContext);
  if (!context) {
    throw new Error('useReportFormLocale must be used within ReportFormLocaleProvider');
  }
  return context;
}
