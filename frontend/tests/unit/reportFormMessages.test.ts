import { describe, expect, it } from 'vitest';
import { getForwardedResultMessages, getReportFormMessages } from '@/i18n/reportFormMessages';

describe.each(['sk', 'en'] as const)('texts of the report form (%s)', (locale) => {
  const stored = getReportFormMessages(locale);
  const forwarded = getReportFormMessages(locale, true);

  it('says that a report is only stored here until forwarding is on', () => {
    expect(stored.form.submit).toBe(locale === 'sk' ? 'Uložiť hlásenie lokálne' : 'Save report locally');
    expect(stored.result.successTitle).toBe(
      locale === 'sk'
        ? 'Hlásenie uložené lokálne — nie je oficiálne prijaté'
        : 'Report stored locally — not officially accepted',
    );
    expect(forwarded.form.submit).toBe(locale === 'sk' ? 'Odoslať hlásenie' : 'Send report');
    expect(forwarded.result.successTitle).toBe(locale === 'sk' ? 'Hlásenie bolo odoslané' : 'The report was sent');
  });

  it('changes only the texts about where the report goes', () => {
    expect(forwarded.form.emailVerificationSend).toBe(stored.form.emailVerificationSend);
    expect(forwarded.map).toBe(stored.map);
    expect(getForwardedResultMessages(locale, 'sent')).toEqual(forwarded.result);
    expect(getForwardedResultMessages(locale, 'repeat').successTitle).not.toBe(forwarded.result.successTitle);
  });

  it('speaks to a resident without technical words', () => {
    const texts = [stored, forwarded].flatMap(({ form, result, map }) =>
      [form, result, map].map((part) => JSON.stringify(part)),
    );
    expect(texts.join('\n')).not.toMatch(/postgres|endpoint|lokáln\w* test|local test|databáz|database|backend|carto/i);
  });
});
