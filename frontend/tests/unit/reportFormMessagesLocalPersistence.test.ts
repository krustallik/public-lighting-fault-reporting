import { afterEach, describe, expect, it, vi } from 'vitest';
import { getReportFormMessages } from '@/i18n/reportFormMessages';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('getReportFormMessages in local-persistence mode', () => {
  it('returns the base copy unchanged when the submission mode is not local-persistence', () => {
    vi.stubEnv('VITE_REPORT_SUBMISSION_MODE', 'disabled');
    const base = getReportFormMessages('sk');

    expect(getReportFormMessages('sk')).toBe(base);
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
