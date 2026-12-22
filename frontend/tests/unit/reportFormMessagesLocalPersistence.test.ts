import { afterEach, describe, expect, it, vi } from 'vitest';
import { getReportFormMessages } from '@/i18n/reportFormMessages';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('getReportFormMessages in local-persistence mode', () => {
  it('keeps the local-test wording when the submission mode is not local-persistence', () => {
    vi.stubEnv('VITE_REPORT_SUBMISSION_MODE', 'disabled');

    expect(getReportFormMessages('sk').result.successTitle).toBe('LOCAL TEST / SIMULATED');
    expect(getReportFormMessages('sk').form.submit).toBe('Odoslať na lokálny testovací endpoint');
  });

  it('uses the local-save Slovak copy for sk and keeps the rest of the base messages', () => {
    vi.stubEnv('VITE_REPORT_SUBMISSION_MODE', 'disabled');
    const base = getReportFormMessages('sk');
    vi.stubEnv('VITE_REPORT_SUBMISSION_MODE', 'local-persistence');
    const messages = getReportFormMessages('sk');

    expect(messages.form.submit).toBe('Uložiť hlásenie lokálne');
    expect(messages.form.submitFailed).toBe('Hlásenie sa nepodarilo uložiť lokálne');
    expect(messages.result.successTitle).toBe('Hlásenie uložené lokálne — nie je oficiálne prijaté');
    expect(messages.result.localTestBadge).toBe('LOKÁLNE ULOŽENÉ');
    expect(messages.form.submit).not.toBe(base.form.submit);
    expect(messages.form.emailVerificationSend).toBe(base.form.emailVerificationSend);
  });

  it.each(['sk', 'en'] as const)('speaks to a resident without technical words on the result page (%s)', (locale) => {
    vi.stubEnv('VITE_REPORT_SUBMISSION_MODE', 'local-persistence');
    const { attachmentCleanupManualNotice, ...result } = getReportFormMessages(locale).result;
    expect(attachmentCleanupManualNotice).toBeTruthy();
    expect(JSON.stringify(Object.values(result))).not.toMatch(/postgres|endpoint|lokáln\w* test|local test|databáz|database/i);
  });

  it('overrides the English copy with the local-save wording for en', () => {
    vi.stubEnv('VITE_REPORT_SUBMISSION_MODE', 'disabled');
    const base = getReportFormMessages('en');
    vi.stubEnv('VITE_REPORT_SUBMISSION_MODE', 'local-persistence');
    const messages = getReportFormMessages('en');

    expect(messages.form.submit).not.toBe(base.form.submit);
    expect(messages.result.successTitle).not.toBe(base.result.successTitle);
    expect(messages.form.emailVerificationSend).toBe(base.form.emailVerificationSend);
  });
});
