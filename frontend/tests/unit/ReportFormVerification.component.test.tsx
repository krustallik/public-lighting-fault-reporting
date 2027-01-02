// @vitest-environment jsdom
import { act } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { api, EmailVerificationApiError, ReportSubmissionError } from '@/services/api';
import { saveReportDraft, saveReportVerification } from '@/utils/reportDraftStorage';
import {
  getLightPointMock,
  getEmailVerificationStatusMock,
  getPhoneVerificationStatusMock,
  submitReportMock,
  ReportFormTestRouter,
  ReportDraftReloadRouter,
  persistedDraftId,
  persistedReportValues,
  point,
  advanceToContactStep,
  reviewAndSend,
  setUpReportForm,
} from './support/reportFormPage';

vi.mock('@/services/lightPointsApi', () => ({
  getLightPoint: vi.fn(),
}));

setUpReportForm();

describe('report form: e-mail verification', () => {
  it('requires a verified email before the review step and sends the bound token with final submission', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: true });
    const requestCodeMock = vi.spyOn(api, 'requestEmailVerificationCode').mockResolvedValue({
      success: true,
      intentId: '55c9af58-a37b-4f89-9039-bcc3737cd302',
      expiresInSeconds: 600,
      retryAfterSeconds: 60,
    });
    const verifyCodeMock = vi.spyOn(api, 'verifyEmailCode').mockResolvedValue({
      success: true,
      verificationToken: 'A'.repeat(43),
      expiresInSeconds: 570,
    });
    submitReportMock
      .mockRejectedValueOnce(new ReportSubmissionError(503, 'REPORT_UNAVAILABLE'))
      .mockRejectedValueOnce(new ReportSubmissionError(0, 'REPORT_CONNECTION_FAILED'))
      .mockResolvedValue({
        success: true,
        duplicate: false,
        filesReceived: 0,
        receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
      });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await advanceToContactStep(user);
    await user.type(screen.getByLabelText('E-mail *'), 'resident@example.test');

    await user.click(screen.getByRole('button', { name: 'Poslať kód' }));
    await waitFor(() => expect(requestCodeMock).toHaveBeenCalledWith('resident@example.test', 'sk', undefined));
    expect(screen.queryByRole('button', { name: 'Uložiť hlásenie lokálne' })).toBeNull();

    await user.type(screen.getByLabelText('Jednorazový kód'), '123456');
    await user.click(screen.getByRole('button', { name: 'Overiť e-mail' }));
    await waitFor(() =>
      expect(verifyCodeMock).toHaveBeenCalledWith(
        '55c9af58-a37b-4f89-9039-bcc3737cd302',
        'resident@example.test',
        '123456',
      ),
    );
    expect(screen.getByText('Krok 3 z 3')).toBeTruthy();
    expect(screen.getByText('Overený e-mail')).toBeTruthy();
    const reviewConsent = screen.getByRole('checkbox') as HTMLInputElement;
    expect(reviewConsent.checked).toBe(false);
    const reviewSubmit = screen.getByRole('button', { name: 'Uložiť hlásenie lokálne' }) as HTMLButtonElement;
    expect(reviewSubmit.disabled).toBe(true);
    await user.click(reviewConsent);
    expect(reviewSubmit.disabled).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Späť' }));
    expect(screen.getByText('Krok 2 z 3')).toBeTruthy();
    expect(screen.getByText('E-mail je overený.')).toBeTruthy();
    const continueButton = screen.getByRole('button', { name: /Pokračovať/ });
    continueButton.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByText('Krok 3 z 3')).toBeTruthy();
    expect(screen.getByText('Overený e-mail')).toBeTruthy();
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    await reviewAndSend(user);
    await waitFor(() => expect(submitReportMock).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Overenie e-mailu je dočasne nedostupné.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' })).toBeTruthy();
    const pendingConsent = screen.getByRole('checkbox') as HTMLInputElement;
    expect(pendingConsent.closest('fieldset')?.disabled).toBe(true);
    expect(pendingConsent.matches(':disabled')).toBe(true);
    expect(screen.getByText('Krok 3 z 3')).toBeTruthy();
    expect(screen.getByText('LP-1')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' }));
    await waitFor(() => expect(submitReportMock).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Overenie e-mailu je dočasne nedostupné.')).toBeTruthy();
    expect(screen.getByText('Krok 3 z 3')).toBeTruthy();
    expect(screen.getByText('LP-1')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' }));
    await waitFor(() => expect(submitReportMock).toHaveBeenCalledTimes(3));
    expect(await screen.findByText('Hlásenie uložené lokálne — nie je oficiálne prijaté')).toBeTruthy();
    const formData = submitReportMock.mock.calls[0][0];
    expect(submitReportMock.mock.calls.map(([data]) => data.get('submissionAttemptId'))).toEqual([
      formData.get('submissionAttemptId'),
      formData.get('submissionAttemptId'),
      formData.get('submissionAttemptId'),
    ]);
    expect(formData.get('emailVerificationIntentId')).toBe('55c9af58-a37b-4f89-9039-bcc3737cd302');
    expect(formData.get('emailVerificationToken')).toBe('A'.repeat(43));
  });

  it('shows the failure page, not a verification problem, when the server fails on a verified report', async () => {
    getLightPointMock.mockResolvedValue(point(42, 'LP-42'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: true });
    submitReportMock.mockRejectedValue(new ReportSubmissionError(500, 'REPORT_FAILED'));
    saveReportDraft(persistedDraftId, {
      target: { kind: 'light-point', lightPointId: 42 },
      formValues: persistedReportValues,
      step: 3,
      attachmentCount: 0,
    });
    saveReportVerification(persistedDraftId, {
      intentId: 'intent-verified-42',
      email: 'resident@example.test',
      expiresAt: Date.now() + 5 * 60_000,
      retryAt: null,
      verificationToken: 'A'.repeat(43),
    });
    const user = userEvent.setup();
    render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=3`} />);
    await screen.findByText('Zhrnutie hlásenia');
    const consent = screen.getByRole('checkbox') as HTMLInputElement;
    if (!consent.checked) await user.click(consent);
    await reviewAndSend(user);
    await waitFor(() => expect(screen.queryByText('Zhrnutie hlásenia')).toBeNull());
    expect(screen.queryByText('Overenie e-mailu je dočasne nedostupné.')).toBeNull();
    expect(submitReportMock).toHaveBeenCalledTimes(1);
  });

  it('clears a verified capability when the email changes after returning from review', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: true });
    vi.spyOn(api, 'requestEmailVerificationCode').mockResolvedValue({
      success: true,
      intentId: '55c9af58-a37b-4f89-9039-bcc3737cd302',
      expiresInSeconds: 600,
      retryAfterSeconds: 60,
    });
    vi.spyOn(api, 'verifyEmailCode').mockResolvedValue({
      success: true,
      verificationToken: 'A'.repeat(43),
      expiresInSeconds: 570,
    });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await advanceToContactStep(user);
    await user.type(screen.getByLabelText('E-mail *'), 'resident@example.test');
    await user.click(screen.getByRole('button', { name: /Posla/ }));
    const codeInput = await screen.findByLabelText(/Jednoraz/);
    await user.type(codeInput, '123456');
    await user.click(screen.getByRole('button', { name: /Overi/ }));
    await screen.findByText('Krok 3 z 3');
    await user.click(screen.getByRole('button', { name: /Sp/ }));
    expect(screen.getByText('E-mail je overený.')).toBeTruthy();

    await user.clear(screen.getByLabelText('E-mail *'));
    await user.type(screen.getByLabelText('E-mail *'), 'different@example.test');
    expect(screen.queryByLabelText(/Jednoraz/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Overi/ })).toBeNull();
    expect(screen.queryByText('E-mail je overený.')).toBeNull();
    expect(screen.queryByRole('button', { name: /kontrol/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Posla/ })).toBeTruthy();
  });

  it('shows a quiet retry countdown and blocks a first code request after rate limiting', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: true });
    const requestCodeMock = vi
      .spyOn(api, 'requestEmailVerificationCode')
      .mockRejectedValue(new EmailVerificationApiError(429, 'EMAIL_VERIFICATION_RATE_LIMITED', 60));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await advanceToContactStep(user);
    await user.type(screen.getByLabelText('E-mail *'), 'resident@example.test');

    const requestButton = screen.getByRole('button', { name: 'Poslať kód' });
    // Time passes between any two readings of the clock; the countdown must still begin at 60.
    let clock = Date.now();
    const dateNow = vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1));
    await user.click(requestButton);

    const countdown = await screen.findByRole('timer');
    expect(countdown.textContent).toContain('Kód si môžete vyžiadať o 60 s.');
    dateNow.mockRestore();
    expect(countdown.getAttribute('aria-live')).toBe('off');
    expect(requestButton.hasAttribute('disabled')).toBe(true);
    expect(requestCodeMock).toHaveBeenCalledTimes(1);

    const email = screen.getByLabelText('E-mail *');
    await user.clear(email);
    await user.type(email, 'different@example.test');
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.getByRole('button', { name: 'Poslať kód' }).hasAttribute('disabled')).toBe(false);
  });

  it('recomputes OTP expiry from wall time when the page resumes after device sleep', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: true });
    vi.spyOn(api, 'requestEmailVerificationCode').mockResolvedValue({
      success: true,
      intentId: '55c9af58-a37b-4f89-9039-bcc3737cd302',
      expiresInSeconds: 600,
      retryAfterSeconds: 60,
    });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await advanceToContactStep(user);
    await user.type(screen.getByLabelText('E-mail *'), 'resident@example.test');
    await user.click(screen.getByRole('button', { name: 'Poslať kód' }));
    await screen.findByLabelText('Jednorazový kód');

    const originalNow = Date.now();
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(originalNow + 601_000);
    try {
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
      });

      expect(screen.queryByLabelText('Jednorazový kód')).toBeNull();
      expect(screen.getByText('Platnosť kódu vypršala. Vyžiadajte si nový kód.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Poslať kód' }).hasAttribute('disabled')).toBe(false);
    } finally {
      dateNow.mockRestore();
    }
  });

  it('does not allow continuing to review after the verification capability expires', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: true });
    vi.spyOn(api, 'requestEmailVerificationCode').mockResolvedValue({
      success: true,
      intentId: '55c9af58-a37b-4f89-9039-bcc3737cd302',
      expiresInSeconds: 600,
      retryAfterSeconds: 60,
    });
    vi.spyOn(api, 'verifyEmailCode').mockResolvedValue({
      success: true,
      verificationToken: 'A'.repeat(43),
      expiresInSeconds: 570,
    });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await advanceToContactStep(user);
    await user.type(screen.getByLabelText('E-mail *'), 'resident@example.test');
    await user.click(screen.getByRole('button', { name: /Posla/ }));
    await user.type(await screen.findByLabelText(/Jednoraz/), '123456');
    await user.click(screen.getByRole('button', { name: /Overi/ }));
    await screen.findByText('Krok 3 z 3');
    await user.click(screen.getByRole('button', { name: /Sp/ }));
    expect(screen.getByText('Krok 2 z 3')).toBeTruthy();
    const continueButton = screen.getByRole('button', { name: /kontrol/ });

    const originalNow = Date.now();
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(originalNow + 571_000);
    try {
      continueButton.focus();
      await user.keyboard('{Enter}');

      expect(screen.getByText('Krok 2 z 3')).toBeTruthy();
      expect(screen.queryByText(/E-mail je overen/)).toBeNull();
      expect(screen.queryByRole('button', { name: /kontrol/ })).toBeNull();
      expect(screen.getByRole('button', { name: /Posla/ })).toBeTruthy();
    } finally {
      dateNow.mockRestore();
    }
  });

  it('preserves the report and returns to verification when the server rejects an expired capability', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: true });
    vi.spyOn(api, 'requestEmailVerificationCode').mockResolvedValue({
      success: true,
      intentId: '55c9af58-a37b-4f89-9039-bcc3737cd302',
      expiresInSeconds: 600,
      retryAfterSeconds: 60,
    });
    vi.spyOn(api, 'verifyEmailCode').mockResolvedValue({
      success: true,
      verificationToken: 'A'.repeat(43),
      expiresInSeconds: 570,
    });
    submitReportMock.mockRejectedValue(new ReportSubmissionError(403, 'EMAIL_VERIFICATION_REQUIRED'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await advanceToContactStep(user);
    await user.type(screen.getByLabelText('E-mail *'), 'resident@example.test');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Poslať kód' }));
    await screen.findByLabelText('Jednorazový kód');
    await user.type(screen.getByLabelText('Jednorazový kód'), '123456');
    await user.click(screen.getByRole('button', { name: 'Overiť e-mail' }));
    await screen.findByText('Krok 3 z 3');

    await reviewAndSend(user);

    expect(await screen.findByText('Krok 2 z 3')).toBeTruthy();
    expect((screen.getByLabelText('E-mail *') as HTMLInputElement).value).toBe('resident@example.test');
    expect(screen.getByRole('button', { name: 'Poslať kód' })).toBeTruthy();
    expect(screen.getByText('Platnosť kódu vypršala. Vyžiadajte si nový kód.')).toBeTruthy();
    expect(submitReportMock).toHaveBeenCalledTimes(1);
  });

  it('restores the pending OTP input and intent after reload without persisting the entered code', async () => {
    getLightPointMock.mockResolvedValue(point(42, 'LP-42'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: true });
    const requestCodeMock = vi.spyOn(api, 'requestEmailVerificationCode').mockReset();
    saveReportDraft(persistedDraftId, {
      target: { kind: 'light-point', lightPointId: 42 },
      formValues: persistedReportValues,
      step: 2,
      attachmentCount: 0,
    });
    saveReportVerification(persistedDraftId, {
      intentId: 'intent-pending-42',
      email: 'resident@example.test',
      expiresAt: Date.now() + 5 * 60_000,
      retryAt: Date.now() + 30_000,
      verificationToken: null,
    });
    const user = userEvent.setup();

    render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=2`} />);

    const codeInput = await screen.findByLabelText('Jednorazový kód');
    expect(codeInput).toHaveProperty('value', '');
    expect(screen.getByText('Kód bol odoslaný. Skontrolujte poštu a zadajte ho nižšie.')).not.toBeNull();
    expect(requestCodeMock).not.toHaveBeenCalled();
    await user.type(codeInput, '123456');
    const storedDraft = localStorage.getItem(`plfr:public-report-draft:v1:${persistedDraftId}`) ?? '';
    const storedVerification = sessionStorage.getItem(`plfr:public-report-verification:v1:${persistedDraftId}`) ?? '';
    expect(storedDraft).not.toContain('verificationCode');
    expect(storedVerification).not.toContain('123456');
  });

  it('restores an unexpired verified review capability and permits Back then Continue', async () => {
    getLightPointMock.mockResolvedValue(point(42, 'LP-42'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: true });
    saveReportDraft(persistedDraftId, {
      target: { kind: 'light-point', lightPointId: 42 },
      formValues: persistedReportValues,
      step: 3,
      attachmentCount: 0,
    });
    saveReportVerification(persistedDraftId, {
      intentId: 'intent-verified-42',
      email: 'resident@example.test',
      expiresAt: Date.now() + 5 * 60_000,
      retryAt: null,
      verificationToken: 'A'.repeat(43),
    });
    const user = userEvent.setup();

    render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=3`} />);

    expect(await screen.findByText('Zhrnutie hlásenia')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Späť' }));
    expect(screen.getByText('Krok 2 z 3')).not.toBeNull();
    expect(screen.getByText('E-mail je overený.')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Pokračovať na kontrolu' }));
    expect(screen.getByText('Zhrnutie hlásenia')).not.toBeNull();
  });

  it('requires SMS phone verification on step 1 when enabled and attaches the phone token on submit', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    getPhoneVerificationStatusMock.mockResolvedValue({ enabled: true });
    const requestSms = vi.spyOn(api, 'requestPhoneVerificationCode').mockResolvedValue({
      success: true,
      intentId: '66c9af58-a37b-4f89-9039-bcc3737cd302',
      expiresInSeconds: 600,
      retryAfterSeconds: 60,
    });
    const verifySms = vi.spyOn(api, 'verifyPhoneCode').mockResolvedValue({
      success: true,
      verificationToken: 'B'.repeat(43),
      expiresInSeconds: 570,
    });
    submitReportMock.mockResolvedValue({
      success: true,
      duplicate: false,
      filesReceived: 0,
      receiptId: '77c9af58-a37b-4f89-9039-bcc3737cd302',
    });

    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Poslať SMS kód' })).toBeTruthy());

    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    expect(screen.getByText('Pred pokračovaním overte telefónne číslo SMS kódom.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Poslať SMS kód' }));
    await waitFor(() => expect(requestSms).toHaveBeenCalledWith('+421901234567', 'sk', undefined));
    await user.type(await screen.findByLabelText('Jednorazový kód'), '654321');
    await user.click(screen.getByRole('button', { name: 'Overiť telefón' }));
    await waitFor(() =>
      expect(verifySms).toHaveBeenCalledWith('66c9af58-a37b-4f89-9039-bcc3737cd302', '+421901234567', '654321'),
    );
    expect(await screen.findByText('Telefónne číslo je overené.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    expect(screen.getByText('Krok 2 z 2')).toBeTruthy();
    await user.type(screen.getByLabelText(/E-mail/), 'resident@example.test');
    await user.click(screen.getByRole('checkbox'));
    await reviewAndSend(user);

    await waitFor(() => expect(submitReportMock).toHaveBeenCalledTimes(1));
    const formData = submitReportMock.mock.calls[0][0];
    expect(formData.get('phoneVerificationIntentId')).toBe('66c9af58-a37b-4f89-9039-bcc3737cd302');
    expect(formData.get('phoneVerificationToken')).toBe('B'.repeat(43));
  });
});
