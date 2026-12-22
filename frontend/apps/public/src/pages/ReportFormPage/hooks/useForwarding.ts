import { useCallback, useEffect, useMemo, useState } from 'react';
import { useReportFormLocale } from '@/context/ReportFormLocaleContext';
import { getReportFormMessages } from '@/i18n/reportFormMessages';
import { api } from '@/services/api';

/** Whether reports go on to the city system right now. The notices and the consent are worded by it. */
export function useForwarding() {
  const { locale, messages: storedOnlyMessages } = useReportFormLocale();
  const [forwarding, setForwarding] = useState(false);
  const [agreed, setAgreed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void api.getSubmissionForwarding().then((enabled) => {
      if (!cancelled) setForwarding(enabled);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const messages = useMemo(
    () => (forwarding ? getReportFormMessages(locale, true) : storedOnlyMessages),
    [forwarding, locale, storedOnlyMessages],
  );
  /** Only a consent ticked under the forwarding notice counts, not one restored with the draft. */
  const agree = useCallback((checked: boolean) => setAgreed(forwarding && checked), [forwarding]);
  /** The server forwards although this page did not know it yet. */
  const askForConsentAgain = useCallback(() => {
    setForwarding(true);
    setAgreed(false);
  }, []);

  return { locale, messages, forwarding, agreed: forwarding && agreed, agree, askForConsentAgain };
}

export type Forwarding = ReturnType<typeof useForwarding>;
