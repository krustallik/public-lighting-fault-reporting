import type { ReportFormLocale } from '../reportFormLocale';
import type { ReportFormMessages } from './types';

/** Texts for the time when reports really go to the city system. */
export const FORWARDING: Record<ReportFormLocale, { form: Partial<ReportFormMessages['form']>; result: Partial<ReportFormMessages['result']> }> = {
  sk: {
    form: {
      destinationHint: 'Hlásenie sa odošle do systému mesta AUSEMIO.',
      reviewFinalHint: 'Popis, telefón, e-mail a prílohy sa odošlú do systému AUSEMIO. V našej histórii zostane iba čas, typ a poloha poruchy.',
      consentCheckbox: 'Súhlasím s odoslaním hlásenia a mojich kontaktných údajov do systému mesta AUSEMIO.',
      consentDataNoticeBefore: 'Popis, telefón, e-mail a prílohy sa odošlú do systému ',
      consentDataNoticeAfter: '. V našej histórii zostane iba čas, typ a poloha poruchy.',
      submit: 'Odoslať hlásenie',
      submitFailed: 'Hlásenie sa nepodarilo odoslať',
    },
    result: {
      successTitle: 'Hlásenie bolo odoslané',
      statusBadge: 'ODOSLANÉ',
      successMessage: 'Vaše hlásenie sme odoslali do systému mesta AUSEMIO.',
      statusText: 'odoslané do AUSEMIO',
      explanation: 'Ďalšie spracovanie je na meste. V našej histórii zostal iba čas, typ a poloha poruchy.',
    },
  },
  en: {
    form: {
      destinationHint: 'The report will be sent to the city system AUSEMIO.',
      reviewFinalHint: 'Your description, phone, e-mail and attachments are sent to AUSEMIO. Our history keeps only the time, type and location of the fault.',
      consentCheckbox: 'I agree that the report and my contact details are sent to the city system AUSEMIO.',
      consentDataNoticeBefore: 'Your description, phone, e-mail and attachments are sent to ',
      consentDataNoticeAfter: '. Our history keeps only the time, type and location of the fault.',
      submit: 'Send report',
      submitFailed: 'The report could not be sent',
    },
    result: {
      successTitle: 'The report was sent',
      statusBadge: 'SENT',
      successMessage: 'We sent your report to the city system AUSEMIO.',
      statusText: 'sent to AUSEMIO',
      explanation: 'The city handles it from here. Our history keeps only the time, type and location of the fault.',
    },
  },
};

/** A repeat of an attempt we already have: we cannot say here whether the first one reached the city. */
export const REPEATED: Record<ReportFormLocale, Partial<ReportFormMessages['result']>> = {
  sk: {
    successTitle: 'Toto hlásenie sme už prijali',
    statusBadge: 'PRIJATÉ',
    alreadyRecordedMessage: 'Hlásenie už máme uložené z predchádzajúceho pokusu. Druhýkrát sme ho neodoslali.',
    statusText: 'prijaté skôr',
    explanation: 'V našej histórii zostal iba čas, typ a poloha poruchy.',
  },
  en: {
    successTitle: 'We already have this report',
    statusBadge: 'RECEIVED',
    alreadyRecordedMessage: 'The report is already stored from your earlier attempt. We did not send it a second time.',
    statusText: 'received earlier',
    explanation: 'Our history keeps only the time, type and location of the fault.',
  },
};
