import { en } from './messages/en';
import { FORWARDING, REPEATED } from './messages/forwarding';
import { sk } from './messages/sk';
import type { ReportFormMessages } from './messages/types';
import type { ReportFormLocale } from './reportFormLocale';

export type { ReportFailureReason, ReportFormMessages } from './messages/types';

const MESSAGES: Record<ReportFormLocale, ReportFormMessages> = { sk, en };

/** The base texts say that a report is only stored here; `forwarding` replaces the ones that change when it goes to the city. */
export function getReportFormMessages(locale: ReportFormLocale, forwarding = false): ReportFormMessages {
  const messages = MESSAGES[locale];
  if (!forwarding) return messages;
  return {
    ...messages,
    form: { ...messages.form, ...FORWARDING[locale].form },
    result: { ...messages.result, ...FORWARDING[locale].result },
  };
}

export function getForwardedResultMessages(
  locale: ReportFormLocale,
  outcome: 'sent' | 'repeat',
): ReportFormMessages['result'] {
  const { result } = getReportFormMessages(locale, true);
  return outcome === 'repeat' ? { ...result, ...REPEATED[locale] } : result;
}
