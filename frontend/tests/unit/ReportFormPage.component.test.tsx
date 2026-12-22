// @vitest-environment jsdom
import { act } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ReportFormPage } from '@/pages/ReportFormPage/ReportFormPage';
import { ResultPage } from '@/pages/ResultPage/ResultPage';
import { ReportFormLocaleProvider } from '@/context/ReportFormLocaleContext';
import {
  api,
  EmailVerificationApiError,
  LocalTestEndpointError,
  LocalTestTransportUnavailableError,
} from '@/services/api';
import * as reportDraftStorage from '@/utils/reportDraftStorage';
import { getLightPoint } from '@/services/lightPointsApi';
import { saveReportDraft, saveReportVerification } from '@/utils/reportDraftStorage';
import type { LightPoint } from '@/types/lightPoint';
import type { LocalTestSubmitResponse } from '@/types/localTestSubmit';

vi.mock('@/services/lightPointsApi', () => ({
  getLightPoint: vi.fn(),
}));

const getLightPointMock = vi.mocked(getLightPoint);
let getEmailVerificationStatusMock: MockInstance<typeof api.getEmailVerificationStatus>;
let getForwardingMock: MockInstance<typeof api.getSubmissionForwarding>;
let sendLocalTestMock: MockInstance<typeof api.sendLocalTestSubmission>;

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function TargetControls() {
  const navigate = useNavigate();

  return (
    <nav aria-label="Synthetic test targets">
      <button type="button" onClick={() => navigate('/report', { state: { reportTarget: { kind: 'light-point', lightPointId: 1 } } })}>Target A</button>
      <button type="button" onClick={() => navigate('/report', { state: { reportTarget: { kind: 'light-point', lightPointId: 2 } } })}>Target B</button>
      <button type="button" onClick={() => navigate(-1)}>Browser back</button>
    </nav>
  );
}

function LocationSearchProbe() {
  const location = useLocation();
  return <div data-testid="location-search">{location.search}</div>;
}

function ReportFormTestRouter({ withMapHistory = false }: { withMapHistory?: boolean }) {
  return (
    <ReportFormLocaleProvider>
      <MemoryRouter
        initialEntries={withMapHistory
          ? ['/map', { pathname: '/report', state: { reportTarget: { kind: 'light-point', lightPointId: 1 } } }]
          : [{ pathname: '/report', state: { reportTarget: { kind: 'light-point', lightPointId: 1 } } }]}
      >
        <TargetControls />
        <LocationSearchProbe />
        <Routes>
          <Route path="/report" element={<ReportFormPage />} />
          <Route path="/result" element={<ResultPage />} />
        </Routes>
      </MemoryRouter>
    </ReportFormLocaleProvider>
  );
}

function ReportDraftReloadRouter({ search, withTargetControls = false }: { search: string; withTargetControls?: boolean }) {
  return (
    <ReportFormLocaleProvider>
      <MemoryRouter initialEntries={[{ pathname: '/report', search }]}>
        {withTargetControls && <TargetControls />}
        <Routes>
          <Route path="/report" element={<ReportFormPage />} />
          <Route path="/result" element={<ResultPage />} />
        </Routes>
      </MemoryRouter>
    </ReportFormLocaleProvider>
  );
}

const persistedDraftId = '294f7192-4f29-4cfb-a181-dc0c06d2a7a1';
const persistedReportValues = {
  detailDescription: 'Saved report detail',
  faultType: 'Q',
  otherFaultText: '',
  phone: '+421901234567',
  email: 'resident@example.test',
  consent: true,
};

function point(id: number, inventoryNumber: string): LightPoint {
  return { id, inventory_number: inventoryNumber, latitude: 48.7, longitude: 21.25 };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function waitForLamp(inventoryNumber: string) {
  await waitFor(() => {
    expect(screen.getByTestId('selected-lamp').textContent).toContain(inventoryNumber);
  });
}

async function advanceToContactStep(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() => {
    expect((screen.getByRole('button', { name: /^(Ďalej|Next)$/ }) as HTMLButtonElement).disabled).toBe(false);
  });
  await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
  await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
  await user.click(screen.getByRole('button', { name: /^(Ďalej|Next)$/ }));
  expect(screen.getByText(/^(Krok 2 z [23]|Step 2 of [23])$/)).not.toBeNull();
}

/** Without e-mail verification the summary opens first; with it, or for a repeat, the button sends directly. */
async function reviewAndSend(user: ReturnType<typeof userEvent.setup>, sendLabel = 'Odoslať na lokálny testovací endpoint') {
  const review = screen.queryByRole('button', { name: /^(Pokračovať na kontrolu|Continue to review)$/ });
  if (review) {
    await user.click(review);
    await screen.findByRole('dialog');
  }
  await user.click(screen.getByRole('button', { name: sendLabel }));
}

async function submitValidReport(user: ReturnType<typeof userEvent.setup>, email = 'reporter@example.test') {
  await waitFor(() => {
    expect((screen.getByRole('button', { name: /^(Ďalej|Next)$/ }) as HTMLButtonElement).disabled).toBe(false);
  });
  await user.type(screen.getByLabelText(/Bližší popis/), 'ručný popis');
  await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
  await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
  await user.click(screen.getByRole('button', { name: 'Ďalej' }));
  await user.type(screen.getByLabelText(/E-mail/), email);
  await user.click(screen.getByRole('checkbox'));
  await reviewAndSend(user);
}

beforeEach(() => {
  vi.restoreAllMocks();
  getEmailVerificationStatusMock = vi.spyOn(api, 'getEmailVerificationStatus');
  sendLocalTestMock = vi.spyOn(api, 'sendLocalTestSubmission');
  getForwardingMock = vi.spyOn(api, 'getSubmissionForwarding').mockResolvedValue(false);
  localStorage.clear();
  sessionStorage.clear();
  getLightPointMock.mockReset();
  getEmailVerificationStatusMock.mockReset().mockResolvedValue({ enabled: false });
  sendLocalTestMock.mockReset();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('ReportFormPage mounted target and interaction behavior', () => {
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
    sendLocalTestMock
      .mockRejectedValueOnce(new LocalTestEndpointError('unavailable', 503, 'LOCAL_TEST_SUBMISSION_UNAVAILABLE'))
      .mockRejectedValueOnce(new LocalTestTransportUnavailableError())
      .mockResolvedValue({ success: true, status: 'local_test_received', duplicate: false, filesReceived: 0, receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf' });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await advanceToContactStep(user);
    await user.type(screen.getByLabelText('E-mail *'), 'resident@example.test');

    await user.click(screen.getByRole('button', { name: 'Poslať kód' }));
    await waitFor(() => expect(requestCodeMock).toHaveBeenCalledWith('resident@example.test', 'sk', undefined));
    expect(screen.queryByRole('button', { name: 'Odoslať na lokálny testovací endpoint' })).toBeNull();

    await user.type(screen.getByLabelText('Jednorazový kód'), '123456');
    await user.click(screen.getByRole('button', { name: 'Overiť e-mail' }));
    await waitFor(() => expect(verifyCodeMock).toHaveBeenCalledWith(
      '55c9af58-a37b-4f89-9039-bcc3737cd302',
      'resident@example.test',
      '123456'
    ));
    expect(screen.getByText('Krok 3 z 3')).toBeTruthy();
    expect(screen.getByText('Overený e-mail')).toBeTruthy();
    const reviewConsent = screen.getByRole('checkbox') as HTMLInputElement;
    expect(reviewConsent.checked).toBe(false);
    const reviewSubmit = screen.getByRole('button', { name: 'Odoslať na lokálny testovací endpoint' }) as HTMLButtonElement;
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
    await waitFor(() => expect(sendLocalTestMock).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Overenie e-mailu je dočasne nedostupné.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' })).toBeTruthy();
    const pendingConsent = screen.getByRole('checkbox') as HTMLInputElement;
    expect(pendingConsent.closest('fieldset')?.disabled).toBe(true);
    expect(pendingConsent.matches(':disabled')).toBe(true);
    expect(screen.getByText('Krok 3 z 3')).toBeTruthy();
    expect(screen.getByText('LP-1')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' }));
    await waitFor(() => expect(sendLocalTestMock).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Overenie e-mailu je dočasne nedostupné.')).toBeTruthy();
    expect(screen.getByText('Krok 3 z 3')).toBeTruthy();
    expect(screen.getByText('LP-1')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' }));
    await waitFor(() => expect(sendLocalTestMock).toHaveBeenCalledTimes(3));
    expect(await screen.findByText('LOCAL TEST / SIMULATED')).toBeTruthy();
    const formData = sendLocalTestMock.mock.calls[0][0];
    expect(sendLocalTestMock.mock.calls.map(([data]) => data.get('submissionAttemptId')))
      .toEqual([formData.get('submissionAttemptId'), formData.get('submissionAttemptId'), formData.get('submissionAttemptId')]);
    expect(formData.get('emailVerificationIntentId')).toBe('55c9af58-a37b-4f89-9039-bcc3737cd302');
    expect(formData.get('emailVerificationToken')).toBe('A'.repeat(43));
  });

  it('shows the failure page, not a verification problem, when the server fails on a verified report', async () => {
    getLightPointMock.mockResolvedValue(point(42, 'LP-42'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: true });
    sendLocalTestMock.mockRejectedValue(new LocalTestEndpointError('Hlásenie sa nepodarilo uložiť', 500, 'LOCAL_TEST_FAILED'));
    saveReportDraft(persistedDraftId, {
      target: { kind: 'light-point', lightPointId: 42 }, formValues: persistedReportValues, step: 3, attachmentCount: 0,
    });
    saveReportVerification(persistedDraftId, {
      intentId: 'intent-verified-42', email: 'resident@example.test', expiresAt: Date.now() + 5 * 60_000, retryAt: null, verificationToken: 'A'.repeat(43),
    });
    const user = userEvent.setup();
    render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=3`} />);
    await screen.findByText('Zhrnutie hlásenia');
    const consent = screen.getByRole('checkbox') as HTMLInputElement;
    if (!consent.checked) await user.click(consent);
    await reviewAndSend(user);
    await waitFor(() => expect(screen.queryByText('Zhrnutie hlásenia')).toBeNull());
    expect(screen.queryByText('Overenie e-mailu je dočasne nedostupné.')).toBeNull();
    expect(sendLocalTestMock).toHaveBeenCalledTimes(1);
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
    const requestCodeMock = vi.spyOn(api, 'requestEmailVerificationCode')
      .mockRejectedValue(new EmailVerificationApiError(429, 'EMAIL_VERIFICATION_RATE_LIMITED', 60));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await advanceToContactStep(user);
    await user.type(screen.getByLabelText('E-mail *'), 'resident@example.test');

    const requestButton = screen.getByRole('button', { name: 'Poslať kód' });
    await user.click(requestButton);

    const countdown = await screen.findByRole('timer');
    expect(countdown.textContent).toContain('Kód si môžete vyžiadať o 60 s.');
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
      await act(async () => { window.dispatchEvent(new Event('focus')); });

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
    sendLocalTestMock.mockRejectedValue(new LocalTestEndpointError(
      'Verify the submitted email address before submitting this report.',
      403,
      'EMAIL_VERIFICATION_REQUIRED'
    ));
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
    expect(sendLocalTestMock).toHaveBeenCalledTimes(1);
  });

  it('waits for browser attachment cleanup before showing the successful submission result', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    sendLocalTestMock.mockResolvedValue({ success: true, status: 'local_test_received', duplicate: false, filesReceived: 0, receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf' });
    const cleanupPending = deferred<void>();
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.type(screen.getByLabelText(/Bližší popis/), 'Synthetic privacy cleanup check');
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421900000001');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.type(screen.getByLabelText(/E-mail/), 'uat-synthetic@example.invalid');
    await user.click(screen.getByRole('checkbox'));

    const removeAttachments = vi.spyOn(reportDraftStorage, 'removeReportAttachments')
      .mockReturnValueOnce(cleanupPending.promise);
    await reviewAndSend(user);
    await waitFor(() => expect(sendLocalTestMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(removeAttachments).toHaveBeenCalledOnce());
    expect(screen.queryByText('LOCAL TEST / SIMULATED')).toBeNull();

    await act(async () => cleanupPending.resolve());
    expect(await screen.findByText('LOCAL TEST / SIMULATED')).not.toBeNull();
  });

  it('shows local success and a safe notice when submitted attachment cleanup must be retried', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    sendLocalTestMock.mockResolvedValue({ success: true, status: 'local_test_received', duplicate: false, filesReceived: 1, receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf' });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.type(screen.getByLabelText(/Bližší popis/), 'Synthetic cleanup failure check');
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421900000001');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.upload(screen.getByLabelText('Prílohy'), new File(['synthetic'], 'synthetic.txt', { type: 'text/plain' }));
    await user.type(screen.getByLabelText(/E-mail/), 'uat-synthetic@example.invalid');
    await user.click(screen.getByRole('checkbox'));
    const search = screen.getByTestId('location-search').textContent ?? '';
    const completedDraftId = new URLSearchParams(search).get('draft');

    const removeAttachments = vi.spyOn(reportDraftStorage, 'removeReportAttachments')
      .mockRejectedValueOnce(new Error('Synthetic IndexedDB failure'));
    await reviewAndSend(user);

    expect(await screen.findByText('LOCAL TEST / SIMULATED')).not.toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Aplikácia sa ich pokúsi odstrániť pri ďalšom otvorení.');
    expect(removeAttachments).toHaveBeenCalledOnce();
    expect(completedDraftId).not.toBeNull();
    expect(localStorage.getItem(`plfr:public-report-attachment-cleanup:v1:${completedDraftId}`)).toBe('1');
    expect(localStorage.getItem(`plfr:public-report-draft:v1:${completedDraftId}`)).toBeNull();
  });

  it('does not promise a retry when browser storage rejects both cleanup marker and draft removal', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    sendLocalTestMock.mockResolvedValue({ success: true, status: 'local_test_received', duplicate: false, filesReceived: 1, receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf' });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.type(screen.getByLabelText(/Bližší popis/), 'Synthetic cleanup storage failure');
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421900000001');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.upload(screen.getByLabelText('Prílohy'), new File(['synthetic'], 'synthetic.txt', { type: 'text/plain' }));
    await user.type(screen.getByLabelText(/E-mail/), 'uat-synthetic@example.invalid');
    await user.click(screen.getByRole('checkbox'));
    const search = screen.getByTestId('location-search').textContent ?? '';
    const completedDraftId = new URLSearchParams(search).get('draft');
    const originalSetItem = Storage.prototype.setItem;
    const originalRemoveItem = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key.startsWith('plfr:public-report-attachment-cleanup:v1:')) throw new Error('Synthetic storage failure');
      return originalSetItem.call(this, key, value);
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, key: string) {
      if (this === localStorage && key.startsWith('plfr:public-report-draft:v1:')) throw new Error('Synthetic storage failure');
      return originalRemoveItem.call(this, key);
    });
    vi.spyOn(reportDraftStorage, 'removeReportAttachments').mockRejectedValueOnce(new Error('Synthetic IndexedDB failure'));

    await reviewAndSend(user);

    expect(await screen.findByText('LOCAL TEST / SIMULATED')).not.toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Prehliadač nepotvrdil odstránenie príloh ani uloženie požiadavky na opakovanie.');
    expect(screen.getByRole('alert').textContent).not.toContain('pokúsi odstrániť pri ďalšom otvorení');
    expect(completedDraftId).not.toBeNull();
    expect(localStorage.getItem(`plfr:public-report-attachment-cleanup:v1:${completedDraftId}`)).toBeNull();
    expect(localStorage.getItem(`plfr:public-report-draft:v1:${completedDraftId}`)).not.toBeNull();
  });

  it('clears a stale manually injected phone error as soon as a valid value is entered and still rejects a later invalid value', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));

    const phone = screen.getByLabelText(/Tel\. kontakt na Vás/) as HTMLInputElement;
    await user.type(phone, '0901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    expect(await screen.findByText(/medzinárodnom formáte/)).not.toBeNull();

    await user.clear(phone);
    await user.type(phone, '+421951449039');
    await waitFor(() => expect(screen.queryByText(/medzinárodnom formáte/)).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    expect(screen.getByText('Krok 2 z 2')).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Späť' }));
    const phoneAfterBack = screen.getByLabelText(/Tel\. kontakt na Vás/) as HTMLInputElement;
    await user.clear(phoneAfterBack);
    await user.type(phoneAfterBack, '0901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    expect(await screen.findByText(/medzinárodnom formáte/)).not.toBeNull();
    expect(screen.getByText('Krok 1 z 2')).not.toBeNull();
  });

  it('keeps user edits without refetching the same lamp after locale changes', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);

    await waitForLamp('LP-1');
    const detail = screen.getByLabelText(/Bližší popis/) as HTMLTextAreaElement;
    await user.type(detail, 'Manual lamp detail');

    await user.click(screen.getByRole('button', { name: 'Angličtina' }));
    await waitFor(() => expect(getLightPointMock).toHaveBeenCalledTimes(1));
    expect(detail.value).toBe('Manual lamp detail');
    expect(screen.getByTestId('selected-lamp').textContent).toContain('LP-1');

    await user.clear(detail);
    await user.click(screen.getByRole('button', { name: 'Slovak' }));
    await waitFor(() => expect(getLightPointMock).toHaveBeenCalledTimes(1));
    expect(detail.value).toBe('');
  });

  it('resets form values, step, validation errors, and selected files when target A changes to B', async () => {
    getLightPointMock.mockImplementation(async (id) =>
      id === 1 ? point(1, 'LP-1') : point(2, 'LP-2')
    );
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await advanceToContactStep(user);

    const oldFileInput = screen.getByLabelText('Prílohy') as HTMLInputElement;
    const attachment = new File(['synthetic'], 'synthetic.txt', { type: 'text/plain' });
    await user.upload(oldFileInput, attachment);
    expect(oldFileInput.files?.length).toBe(1);
    expect(screen.getByText(/synthetic\.txt/)).not.toBeNull();

    await user.type(screen.getByLabelText(/E-mail/), 'not-an-email');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Pokračovať na kontrolu' }));
    expect(await screen.findByText('Neplatný e-mail')).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Target B' }));
    await waitForLamp('LP-2');
    expect(screen.getByText(/^(Krok 1 z 2|Step 1 of 2)$/)).not.toBeNull();
    expect((screen.getByLabelText(/Bližší popis/) as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByLabelText(/Tel\. kontakt na Vás/) as HTMLInputElement).value).toBe('');
    expect((screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }) as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByText(/synthetic\.txt/)).toBeNull();

    await advanceToContactStep(user);
    expect((screen.getByLabelText(/E-mail/) as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('Neplatný e-mail')).toBeNull();
    const newFileInput = screen.getByLabelText('Prílohy') as HTMLInputElement;
    expect(newFileInput).not.toBe(oldFileInput);
    expect(newFileInput.files?.length).toBe(0);
  });

  it('clears the visible file error and remounts the file input after a target change', async () => {
    getLightPointMock.mockImplementation(async (id) =>
      id === 1 ? point(1, 'LP-1') : point(2, 'LP-2')
    );
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await advanceToContactStep(user);

    const oldFileInput = screen.getByLabelText('Prílohy') as HTMLInputElement;
    const tooLarge = new File(['x'], 'oversized.txt', { type: 'text/plain' });
    Object.defineProperty(tooLarge, 'size', { configurable: true, value: 10 * 1024 * 1024 + 1 });
    await user.upload(oldFileInput, tooLarge);
    expect(await screen.findByText('Súbor môže mať najviac 10 MiB')).not.toBeNull();
    expect(oldFileInput.files?.length).toBe(0);
    expect(oldFileInput.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(oldFileInput.getAttribute('aria-describedby') ?? '')?.textContent)
      .toBe('Súbor môže mať najviac 10 MiB');

    await user.click(screen.getByRole('button', { name: 'Target B' }));
    await waitForLamp('LP-2');
    await advanceToContactStep(user);

    const newFileInput = screen.getByLabelText('Prílohy') as HTMLInputElement;
    expect(newFileInput).not.toBe(oldFileInput);
    expect(newFileInput.files?.length).toBe(0);
    expect(screen.queryByText('Súbor môže mať najviac 10 MiB')).toBeNull();
  });

  it('does not let a stale target A response overwrite resolved target B data', async () => {
    const pendingA = deferred<LightPoint>();
    getLightPointMock
      .mockImplementationOnce(() => pendingA.promise)
      .mockResolvedValueOnce(point(2, 'LP-2'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitFor(() => expect(getLightPointMock).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: 'Target B' }));
    await waitForLamp('LP-2');
    await act(async () => pendingA.resolve(point(1, 'LP-1')));
    await waitForLamp('LP-2');
    expect(screen.getByTestId('selected-lamp').textContent).not.toContain('LP-1');
    expect((screen.getByLabelText(/Bližší popis/) as HTMLTextAreaElement).value).toBe('');
  });

  it('ignores a rejected stale target A request after target B has loaded', async () => {
    const pendingA = deferred<LightPoint>();
    getLightPointMock
      .mockImplementationOnce(() => pendingA.promise)
      .mockResolvedValueOnce(point(2, 'LP-2'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitFor(() => expect(getLightPointMock).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole('button', { name: 'Target B' }));
    await waitForLamp('LP-2');
    await act(async () => pendingA.reject(new Error('Synthetic stale request failure')));
    await waitForLamp('LP-2');
    expect(screen.getByTestId('selected-lamp').textContent).not.toContain('LP-1');
    expect((screen.getByLabelText(/Bližší popis/) as HTMLTextAreaElement).value).toBe('');
  });

  it('shows the Q99 field, clears it on a non-Q99 choice, and does not restore stale text', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    sendLocalTestMock.mockResolvedValue({
      success: true,
      status: 'local_test_received', duplicate: false,
      filesReceived: 0, receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
    });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');

    await user.click(screen.getByRole('radio', { name: 'Iný druh poruchy' }));
    const otherFault = screen.getByRole('textbox', { name: 'Iný druh poruchy' }) as HTMLTextAreaElement;
    await user.type(otherFault, 'Synthetic custom fault');
    expect(otherFault.value).toBe('Synthetic custom fault');

    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    expect(screen.queryByRole('textbox', { name: 'Iný druh poruchy' })).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Iný druh poruchy' }));
    expect((screen.getByRole('textbox', { name: 'Iný druh poruchy' }) as HTMLTextAreaElement).value).toBe('');

    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.type(screen.getByLabelText(/E-mail/), 'reporter@example.test');
    await user.click(screen.getByRole('checkbox'));
    await reviewAndSend(user);

    expect(await screen.findByText('LOCAL TEST / SIMULATED')).not.toBeNull();
    const submitted = sendLocalTestMock.mock.calls[0][0];
    expect(submitted.get('properties[typ_poruchy]')).toBe('Q99');
    expect(submitted.has('properties[iny_druh_poruchy]')).toBe(false);
  });

  it('renders only the allowed fields: lamp, optional description, fault type, phone', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');

    expect(screen.queryByLabelText('Prílohy')).toBeNull();
    expect(screen.getByLabelText(/Bližší popis poruchy/)).not.toBeNull();
    expect(screen.getByRole('group', { name: 'Typ poruchy *' })).not.toBeNull();
    expect(screen.getByLabelText(/Tel\. kontakt na Vás/)).not.toBeNull();

    // No address, locality, block or coordinate controls of any kind.
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText(/Ulica|Lokalita|Lokalizácia|Blok|Street|Locality|Pred blokom/i)).toBeNull();
    expect(screen.queryByTestId('locality-field')).toBeNull();
    expect(screen.queryByLabelText(/Zemepisná|Latitude|Longitude/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /Upraviť lokalitu|Change locality|Skopírovať|Copy/ })).toBeNull();

    const form = document.querySelector('form');
    expect(form).not.toBeNull();
    const stepOneControls = Array.from(form!.querySelectorAll('label, legend, [data-testid="selected-lamp"] > p:first-child'))
      .map((element) => element.textContent?.trim() ?? '')
      .filter((text) => /^(Vybraný svetelný bod|Bližší popis poruchy \(nepovinné\)|Typ poruchy|Tel\. kontakt na Vás)( \*)?$/.test(text));
    expect(stepOneControls).toEqual([
      'Vybraný svetelný bod',
      'Bližší popis poruchy (nepovinné)',
      'Typ poruchy *',
      'Tel. kontakt na Vás *',
    ]);
    expect(screen.getByTestId('selected-lamp').textContent).toContain('LP-1');
  });

  it('does not put the lamp number or coordinates into the description the resident edits', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');

    const detail = screen.getByLabelText(/Bližší popis poruchy/) as HTMLTextAreaElement;
    expect(detail.value).toBe('');
  });

  it('still lets the resident report when the lamp number cannot be loaded', async () => {
    getLightPointMock.mockRejectedValue(new Error('Synthetic lookup failure'));
    sendLocalTestMock.mockResolvedValue({ success: true, status: 'local_test_received', duplicate: false, filesReceived: 0, receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf' });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);

    expect(await screen.findByText(/Číslo svetelného bodu sa teraz nepodarilo načítať/)).not.toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.type(screen.getByLabelText(/E-mail/), 'synthetic@example.test');
    await user.click(screen.getByRole('checkbox'));
    await reviewAndSend(user);

    await waitFor(() => expect(sendLocalTestMock).toHaveBeenCalledTimes(1));
    expect(sendLocalTestMock.mock.calls[0][0].get('lightPointId')).toBe('1');
  });

  it('shows attachments first, then contact and verification, with consent after them', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: true });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    expect(screen.queryByLabelText('Prílohy')).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));

    const attachments = screen.getByLabelText<HTMLInputElement>('Prílohy');
    // Several files of any type: a phone photo, a video, a PDF.
    expect(attachments.multiple).toBe(true);
    expect(attachments.accept).toBe('');
    const email = screen.getByLabelText('E-mail *');
    const verification = screen.getByRole('group', { name: 'Overenie e-mailu' });
    const consent = screen.getByRole('checkbox');
    expect(attachments.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(email.compareDocumentPosition(verification) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(verification.compareDocumentPosition(consent) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  it('announces step-one required errors and focuses the first invalid field', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');

    await user.click(screen.getByRole('button', { name: 'Ďalej' }));

    const faultError = 'Vyberte typ poruchy';
    const phoneError = 'Zadajte číslo v medzinárodnom formáte, napr. +421901234567 (8 až 15 číslic).';
    expect(await screen.findByText(faultError)).not.toBeNull();
    expect(screen.getByText(phoneError)).not.toBeNull();
    expect(screen.getByText('Krok 1 z 2')).not.toBeNull();
    const phone = screen.getByLabelText(/Tel\. kontakt na Vás/) as HTMLInputElement;
    expect(phone.getAttribute('aria-invalid')).toBe('true');
    expect(phone.getAttribute('aria-describedby')?.split(/\s+/)).toContain('phone-error');
    expect(document.getElementById('phone-error')?.textContent).toBe(phoneError);
    expect(document.getElementById('faultType-error')?.textContent).toBe(faultError);
    expect(screen.getAllByRole('alert').some((alert) =>
      alert.textContent?.includes('Skontrolujte označené polia')
    )).toBe(true);
  });

  it('preserves step-one selections on Back/Next and keeps submit disabled until consent', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));

    const submit = screen.getByRole('button', { name: 'Pokračovať na kontrolu' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    const attachment = new File(['synthetic'], 'back-next.txt', { type: 'text/plain' });
    await user.upload(screen.getByLabelText('Prílohy'), attachment);
    expect(screen.getByText(/back-next\.txt/)).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Späť' }));
    expect((screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText(/Tel\. kontakt na Vás/) as HTMLInputElement).value).toBe('+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    expect(screen.getByText('Krok 2 z 2')).not.toBeNull();
    expect(screen.getByText(/back-next\.txt/)).not.toBeNull();
    const submitAfterNext = screen.getByRole('button', { name: 'Pokračovať na kontrolu' }) as HTMLButtonElement;
    expect(submitAfterNext.disabled).toBe(true);

    sendLocalTestMock.mockResolvedValue({
      success: true,
      status: 'local_test_received', duplicate: false,
      filesReceived: 1, receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
    });
    await user.type(screen.getByLabelText(/E-mail/), 'synthetic@example.test');
    await user.click(screen.getByRole('checkbox'));
    await reviewAndSend(user);
    await waitFor(() => expect(sendLocalTestMock).toHaveBeenCalledTimes(1));
    const formData = sendLocalTestMock.mock.calls[0][0];
    expect((formData.get('files[]') as File).name).toBe('back-next.txt');
  });

  it('keeps invalid email on the contact step and requires explicit consent before local submit', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.type(screen.getByLabelText(/E-mail/), 'bad-address');

    const submit = screen.getByRole('button', { name: 'Pokračovať na kontrolu' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await user.click(screen.getByRole('checkbox'));
    expect(submit.disabled).toBe(false);
    await user.click(submit);

    expect(await screen.findByText('Neplatný e-mail')).not.toBeNull();
    const email = screen.getByLabelText(/E-mail/) as HTMLInputElement;
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(email.getAttribute('aria-describedby') ?? '')?.textContent)
      .toBe('Neplatný e-mail');
    expect(document.activeElement).toBe(email);
    expect(screen.getByRole('alert').textContent).toContain('Skontrolujte označené polia');
    expect(screen.getByText('Krok 2 z 2')).not.toBeNull();
    expect(sendLocalTestMock).not.toHaveBeenCalled();
  });

  it('submits synthetic VO data only to the mocked local seam and renders local receipt semantics', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const response: LocalTestSubmitResponse = {
      success: true,
      status: 'local_test_received', duplicate: false,
      filesReceived: 1, receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
    };
    const pendingSubmit = deferred<LocalTestSubmitResponse>();
    sendLocalTestMock.mockReturnValue(pendingSubmit.promise);
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.click(screen.getByRole('button', { name: 'Angličtina' }));
    await waitForLamp('LP-1');

    await user.click(screen.getByRole('radio', { name: 'Street light does not turn on' }));
    await user.type(screen.getByLabelText(/Phone number/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.type(screen.getByLabelText(/Email/), 'reporter@example.test');
    await user.click(screen.getByRole('checkbox'));

    const attachment = new File(['synthetic'], 'synthetic.txt', { type: 'text/plain' });
    await user.upload(screen.getByLabelText('Attachments'), attachment);
    await reviewAndSend(user, 'Send to local test endpoint');

    const submitting = await screen.findByRole('button', { name: 'Submitting…' }) as HTMLButtonElement;
    expect(submitting.disabled).toBe(true);
    expect(screen.queryByText('LOCAL TEST / SIMULATED')).toBeNull();
    await act(async () => pendingSubmit.resolve(response));
    expect(await screen.findByText('LOCAL TEST / SIMULATED')).not.toBeNull();
    expect(screen.getByText(/does not establish acceptance by an external system/i)).not.toBeNull();
    expect(sendLocalTestMock).toHaveBeenCalledTimes(1);

    const submitted = sendLocalTestMock.mock.calls[0][0];
    expect(Array.from(submitted.keys())).toEqual([
      'properties[vyber_sluzby]',
      'lightPointId',
      'properties[typ_poruchy]',
      'properties[tel_cislo]',
      'files[]',
      'email',
      'locale',
      'submissionAttemptId',
    ]);
    expect(submitted.get('submissionAttemptId')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
    expect(submitted.get('lightPointId')).toBe('1');
    expect(submitted.get('properties[vyber_sluzby]')).toBe('2');
    expect(submitted.get('properties[typ_poruchy]')).toBe('Q');
    expect(submitted.get('properties[tel_cislo]')).toBe('+421901234567');
    expect(submitted.get('email')).toBe('reporter@example.test');
    expect(submitted.get('locale')).toBe('en');
    expect((submitted.get('files[]') as File).name).toBe('synthetic.txt');
    for (const removed of [
      'reportTarget', 'automaticAddress', 'automaticAddressProof',
      'properties[ulica_miesto_poruchy_lokalita]', 'properties[lokalizacia_blok]',
      'properties[detail_decription]', 'consent',
    ]) {
      expect(submitted.has(removed)).toBe(false);
    }
  });

  it('starts a fresh submission attempt after success and browser Back', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    sendLocalTestMock.mockResolvedValue({
      success: true,
      status: 'local_test_received', duplicate: false,
      filesReceived: 0,
      receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
    });
    const user = userEvent.setup();
    render(<ReportFormTestRouter withMapHistory />);

    await submitValidReport(user);
    expect(await screen.findByText('LOCAL TEST / SIMULATED')).not.toBeNull();
    const firstAttemptId = String(sendLocalTestMock.mock.calls[0][0].get('submissionAttemptId'));

    await user.click(screen.getByRole('button', { name: 'Browser back' }));
    await user.click(screen.getByRole('button', { name: 'Target A' }));
    await waitForLamp('LP-1');
    await submitValidReport(user, 'second-report@example.test');
    expect(await screen.findByText('LOCAL TEST / SIMULATED')).not.toBeNull();
    const secondAttemptId = String(sendLocalTestMock.mock.calls[1][0].get('submissionAttemptId'));

    expect(sendLocalTestMock).toHaveBeenCalledTimes(2);
    expect(firstAttemptId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(secondAttemptId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(secondAttemptId).not.toBe(firstAttemptId);
  });

  it('sends exactly one local request after rapid double activation', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const pendingSubmit = deferred<LocalTestSubmitResponse>();
    sendLocalTestMock.mockReturnValue(pendingSubmit.promise);
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await advanceToContactStep(user);
    await user.type(screen.getByLabelText(/E-mail/), 'rapid-activation@example.test');
    await user.click(screen.getByRole('checkbox'));

    await user.click(screen.getByRole('button', { name: 'Pokračovať na kontrolu' }));
    await user.dblClick(await screen.findByRole('button', { name: 'Odoslať na lokálny testovací endpoint' }));

    const submitting = await screen.findByRole('button', { name: 'Odosiela sa…' }) as HTMLButtonElement;
    expect(submitting.disabled).toBe(true);
    expect(screen.queryByText(/Výsledok predchádzajúceho pokusu nie je potvrdený/)).toBeNull();
    expect(sendLocalTestMock).toHaveBeenCalledTimes(1);

    await act(async () => pendingSubmit.resolve({
      success: true,
      status: 'local_test_received', duplicate: false,
      filesReceived: 0, receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
    }));
    expect(await screen.findByText('LOCAL TEST / SIMULATED')).not.toBeNull();
  });

  it('renders a local failure result without attempting an alternate report transport', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    sendLocalTestMock.mockRejectedValue(Object.assign(new Error('Synthetic local endpoint unavailable'), {
      code: 'LOCAL_TEST_TRANSPORT_UNAVAILABLE',
    }));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.type(screen.getByLabelText(/E-mail/), 'reporter@example.test');
    await user.click(screen.getByRole('checkbox'));
    await reviewAndSend(user);

    expect(await screen.findByText('Hlásenie sa nepodarilo odoslať')).not.toBeNull();
    expect(screen.queryByText('LOCAL_TEST_TRANSPORT_UNAVAILABLE')).toBeNull();
    expect(screen.getByText(/Nepodarilo sa spojiť so serverom.*zostali uložené/)).not.toBeNull();
    expect(sendLocalTestMock).toHaveBeenCalledTimes(1);
  });

  it('leads from the failed result back to the filled form and sends the same attempt again', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    sendLocalTestMock
      .mockRejectedValueOnce(new LocalTestTransportUnavailableError())
      .mockResolvedValueOnce({
        success: true, status: 'local_test_received', duplicate: false, filesReceived: 0,
        receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
      });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await submitValidReport(user);

    await user.click(await screen.findByRole('link', { name: 'Vrátiť sa k hláseniu a skúsiť znova' }));
    expect((screen.getByLabelText('E-mail *') as HTMLInputElement).value).toBe('reporter@example.test');
    await user.click(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' }));
    expect(await screen.findByText('LOCAL TEST / SIMULATED')).not.toBeNull();
    const [first, second] = sendLocalTestMock.mock.calls.map(([form]) => form.get('submissionAttemptId'));
    expect(second).toBe(first);
  });

  it('keeps an unconfirmed attempt locked when its repeat is refused for sending too often', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    sendLocalTestMock
      .mockRejectedValueOnce(new LocalTestTransportUnavailableError())
      .mockRejectedValueOnce(new LocalTestEndpointError('too many', 429, 'LOCAL_TEST_RATE_LIMITED'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await submitValidReport(user);
    await user.click(await screen.findByRole('link', { name: 'Vrátiť sa k hláseniu a skúsiť znova' }));
    await user.click(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' }));
    expect(await screen.findByText(/priveľa hlásení/)).not.toBeNull();
    await user.click(screen.getByRole('link', { name: 'Vrátiť sa k hláseniu a skúsiť znova' }));
    expect((screen.getByLabelText('E-mail *') as HTMLInputElement).matches(':disabled')).toBe(true);
  });

  it('returns to step 1 with its fields marked when step 2 was opened by address', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    saveReportDraft(persistedDraftId, {
      target: { kind: 'light-point', lightPointId: 1 },
      formValues: { ...persistedReportValues, faultType: '', phone: '', consent: false },
      step: 1, attachmentCount: 0,
    });
    const user = userEvent.setup();
    render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=2`} />);
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Pokračovať na kontrolu' }));

    expect(await screen.findByText('Krok 1 z 2')).not.toBeNull();
    expect(screen.getByText('Vyberte typ poruchy')).not.toBeNull();
    expect(screen.getByLabelText(/Tel\. kontakt na Vás/).getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect((document.activeElement as HTMLInputElement | null)?.name).toBe('faultType'));
    expect(sendLocalTestMock).not.toHaveBeenCalled();
  });

  it('restores an ambiguous submission as locked and retries the same attempt after browser Back', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    sendLocalTestMock
      .mockRejectedValueOnce(new LocalTestTransportUnavailableError())
      .mockResolvedValueOnce({
        success: true,
        status: 'local_test_received', duplicate: false,
        filesReceived: 0,
        receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
      });
    const user = userEvent.setup();
    render(<ReportFormTestRouter withMapHistory />);

    await submitValidReport(user);
    expect(await screen.findByText('Hlásenie sa nepodarilo odoslať')).not.toBeNull();
    const firstFormData = sendLocalTestMock.mock.calls[0][0];
    const attemptId = String(firstFormData.get('submissionAttemptId'));
    expect(JSON.parse(localStorage.getItem(`plfr:public-report-draft:v1:${attemptId}`) ?? 'null')?.submissionPending).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(screen.getByText(/Výsledok predchádzajúceho pokusu nie je potvrdený/)).toBeTruthy();
    const email = await screen.findByLabelText('E-mail *') as HTMLInputElement;
    expect(email.closest('fieldset[disabled]')).not.toBeNull();
    expect(email.matches(':disabled')).toBe(true);
    expect(email.value).toBe('reporter@example.test');
    const pendingConsent = screen.getByRole('checkbox') as HTMLInputElement;
    expect(pendingConsent.closest('fieldset')?.disabled).toBe(true);
    expect(pendingConsent.matches(':disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' })).toBeTruthy();
    expect(email.value).toBe('reporter@example.test');

    await user.click(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' }));
    expect(await screen.findByText('LOCAL TEST / SIMULATED')).not.toBeNull();
    const retryFormData = sendLocalTestMock.mock.calls[1][0];
    expect(retryFormData.get('submissionAttemptId')).toBe(attemptId);
    expect(retryFormData.get('email')).toBe(firstFormData.get('email'));
    expect(retryFormData.get('properties[ulica_miesto_poruchy_lokalita]'))
      .toBe(firstFormData.get('properties[ulica_miesto_poruchy_lokalita]'));
  });

  it('retries the exact prepared payload with the same attempt id after a reload', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    sendLocalTestMock
      .mockRejectedValueOnce(new LocalTestTransportUnavailableError())
      .mockResolvedValueOnce({
        success: true,
        status: 'local_test_received', duplicate: false,
        filesReceived: 0,
        receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
      });
    const user = userEvent.setup();
    const firstRender = render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.type(screen.getByLabelText(/Bližší popis/), 'Synthetic landmark');
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.type(screen.getByLabelText(/E-mail/), 'reporter@example.test');
    await user.click(screen.getByRole('checkbox'));
    await reviewAndSend(user);

    expect(await screen.findByText('Hlásenie sa nepodarilo odoslať')).not.toBeNull();
    const firstFormData = sendLocalTestMock.mock.calls[0][0];
    const attemptId = String(firstFormData.get('submissionAttemptId'));
    const firstDetail = firstFormData.get('properties[detail_decription]');
    expect(firstDetail).toBe('Synthetic landmark');
    expect(firstFormData.get('lightPointId')).toBe('1');
    const stored = JSON.parse(localStorage.getItem(`plfr:public-report-draft:v1:${attemptId}`) ?? 'null');
    expect(stored?.preparedSubmission?.formValues?.detailDescription).toBe(firstDetail);
    expect(JSON.stringify(stored)).not.toMatch(/automaticAddress|locality|locationBlock|userEditedFields/);

    firstRender.unmount();
    render(<ReportDraftReloadRouter search={`?draft=${attemptId}&step=3`} />);
    await user.click(await screen.findByRole('button', { name: 'Zopakovať odoslanie hlásenia' }));
    expect(await screen.findByText('LOCAL TEST / SIMULATED')).not.toBeNull();

    const retryFormData = sendLocalTestMock.mock.calls[1][0];
    expect(Array.from(retryFormData.entries())).toEqual(Array.from(firstFormData.entries()));
  });

  it('does not submit a pending retry when its saved payload cannot be restored', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const now = Date.now();
    localStorage.setItem(`plfr:public-report-draft:v1:${persistedDraftId}`, JSON.stringify({
      target: { kind: 'light-point', lightPointId: 1 },
      formValues: persistedReportValues,
      step: 3,
      attachmentCount: 0,
      submissionPending: true,
      submissionPendingSince: now,
      preparedSubmission: { formValues: { email: 'invalid snapshot' }, locale: 'sk' },
      updatedAt: now,
    }));

    render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=3`} />);

    expect(screen.getByText(/nemožno bezpečne zopakovať/)).not.toBeNull();
    const retry = screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' }) as HTMLButtonElement;
    expect(retry.disabled).toBe(true);
    expect(sendLocalTestMock).not.toHaveBeenCalled();
  });

  it('blocks an already-open pending retry when its receipt deadline passes', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const startedAt = Date.now();
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(startedAt);
    const preparedSubmission = { formValues: persistedReportValues, locale: 'sk' as const };
    saveReportDraft(persistedDraftId, {
      target: { kind: 'light-point', lightPointId: 1 },
      formValues: persistedReportValues,
      step: 3,
      attachmentCount: 0,
      submissionPending: true,
      submissionPendingSince: startedAt,
      submissionRetryBlocked: false,
      preparedSubmission,
    }, startedAt);
    render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=3`} />);

    const retry = await screen.findByRole('button', { name: 'Zopakovať odoslanie hlásenia' }) as HTMLButtonElement;
    expect(retry.disabled).toBe(false);
    dateNow.mockReturnValue(startedAt + 30 * 24 * 60 * 60 * 1000 + 1);

    fireEvent.submit(retry.closest('form')!);
    await waitFor(() => expect(sendLocalTestMock).not.toHaveBeenCalled());
    expect(JSON.parse(localStorage.getItem(`plfr:public-report-draft:v1:${persistedDraftId}`) ?? 'null')?.submissionPending).toBe(true);

    act(() => window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(retry.disabled).toBe(true));
    expect(await screen.findByText(/nemožno bezpečne zopakovať/)).not.toBeNull();
  });

  it('redirects a refreshed report route without ephemeral target state to the map recovery path', async () => {
    render(
      <ReportFormLocaleProvider>
        <MemoryRouter initialEntries={['/report']}>
          <Routes>
            <Route path="/report" element={<ReportFormPage />} />
            <Route path="/map" element={<h1>Map recovery</h1>} />
          </Routes>
        </MemoryRouter>
      </ReportFormLocaleProvider>
    );

    expect(await screen.findByRole('heading', { name: 'Map recovery' })).not.toBeNull();
  });

  it('restores the selected inventory target and entered fields after a report route reload', async () => {
    getLightPointMock.mockResolvedValue(point(42, 'LP-42'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: false });
    saveReportDraft(persistedDraftId, {
      target: { kind: 'light-point', lightPointId: 42 },
      formValues: persistedReportValues,
      step: 2,
      attachmentCount: 0,
    });

    render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=2`} />);

    expect(await screen.findByLabelText('E-mail *')).toHaveProperty('value', 'resident@example.test');
    expect(screen.getByText('Krok 2 z 2')).not.toBeNull();
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    expect(getLightPointMock).toHaveBeenCalledWith(42);
  });

  it('opens a draft saved before the simplification and drops its locality and block', async () => {
    getLightPointMock.mockResolvedValue(point(42, 'LP-42'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: false });
    localStorage.setItem(`plfr:public-report-draft:v1:${persistedDraftId}`, JSON.stringify({
      target: { kind: 'light-point', lightPointId: 42 },
      formValues: { ...persistedReportValues, locality: 'Jarná', locationBlock: 'Q10' },
      step: 1,
      attachmentCount: 0,
      userEditedFields: ['locality'],
      updatedAt: Date.now(),
    }));

    render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=1`} />);

    await waitForLamp('LP-42');
    expect((screen.getByLabelText(/Bližší popis/) as HTMLTextAreaElement).value).toBe('Saved report detail');
    expect(screen.queryByText(/Jarná/)).toBeNull();
    const rewritten = localStorage.getItem(`plfr:public-report-draft:v1:${persistedDraftId}`) ?? '';
    expect(rewritten).not.toMatch(/locality|locationBlock|userEditedFields/);
  });

  it('does not restore attachments from the previous target when an IndexedDB read finishes late', async () => {
    getLightPointMock.mockImplementation(async (id) => point(id, `LP-${id}`));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: false });
    saveReportDraft(persistedDraftId, {
      target: { kind: 'light-point', lightPointId: 1 },
      formValues: persistedReportValues,
      step: 2,
      attachmentCount: 1,
    });
    const delayedRestore = deferred<File[]>();
    const attachmentReader = vi.spyOn(reportDraftStorage, 'readReportAttachments')
      .mockReturnValueOnce(delayedRestore.promise);
    const user = userEvent.setup();

    try {
      render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=2`} withTargetControls />);
      await waitFor(() => expect(attachmentReader).toHaveBeenCalledWith(persistedDraftId));
      await user.click(screen.getByRole('button', { name: 'Target B' }));
      await waitFor(() => expect(getLightPointMock).toHaveBeenCalledWith(2));
      await act(async () => {
        delayedRestore.resolve([new File(['stale attachment'], 'old-target.txt', { type: 'text/plain' })]);
      });

      expect(screen.queryByText('old-target.txt')).toBeNull();
    } finally {
      attachmentReader.mockRestore();
    }
  });

  it('puts only the opaque draft id and current step in the URL', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: false });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);

    await waitFor(() => expect(screen.getByTestId('location-search').textContent).toMatch(/^\?draft=[0-9a-f-]{36}&step=1$/i));
    await advanceToContactStep(user);
    await waitFor(() => expect(screen.getByTestId('location-search').textContent).toMatch(/^\?draft=[0-9a-f-]{36}&step=2$/i));
    expect(screen.getByTestId('location-search').textContent).not.toContain('resident@example.test');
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

  it.each([
    ['expired verification', 'resident@example.test', Date.now() - 1],
    ['verification for a different email', 'another@example.test', Date.now() + 60_000],
  ])('returns a restored %s to contact step without bypassing verification', async (_caseName, savedEmail, expiresAt) => {
    getLightPointMock.mockResolvedValue(point(42, 'LP-42'));
    getEmailVerificationStatusMock.mockResolvedValue({ enabled: true });
    saveReportDraft(persistedDraftId, {
      target: { kind: 'light-point', lightPointId: 42 },
      formValues: persistedReportValues,
      step: 3,
      attachmentCount: 0,
    });
    saveReportVerification(persistedDraftId, {
      intentId: 'intent-stale-42',
      email: savedEmail,
      expiresAt,
      retryAt: null,
      verificationToken: 'A'.repeat(43),
    });

    render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=3`} />);

    expect(await screen.findByLabelText('E-mail *')).toHaveProperty('value', 'resident@example.test');
    await waitFor(() => expect(screen.getByText('Krok 2 z 3')).not.toBeNull());
    expect(screen.queryByText('Zhrnutie hlásenia')).toBeNull();
  });

  describe('while reports go to the city system', () => {
    const receipt: LocalTestSubmitResponse = {
      success: true, status: 'locally_recorded', duplicate: false, forwarded: true, filesReceived: 0,
      receiptId: '55c9af58-a37b-4f89-9039-bcc3737cd302',
    };
    async function fillAndSend(user: ReturnType<typeof userEvent.setup>) {
      await advanceToContactStep(user);
      await user.type(screen.getByLabelText(/E-mail/), 'reporter@example.test');
      await user.click(screen.getByRole('checkbox'));
      await reviewAndSend(user, 'Odoslať hlásenie');
    }

    beforeEach(() => {
      getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
      getForwardingMock.mockResolvedValue(true);
    });

    it('asks for consent to forwarding, sends it along and says the report was sent', async () => {
      sendLocalTestMock.mockResolvedValue(receipt);
      const user = userEvent.setup();
      render(<ReportFormTestRouter />);
      expect(await screen.findByText('Hlásenie sa odošle do systému mesta AUSEMIO.')).not.toBeNull();
      await fillAndSend(user);
      expect(await screen.findByRole('heading', { name: 'Hlásenie bolo odoslané' })).not.toBeNull();
      expect(sendLocalTestMock.mock.calls[0][0].get('forwardingConsent')).toBe('true');
    });

    it('does not claim that a repeated attempt was sent', async () => {
      sendLocalTestMock.mockResolvedValue({ ...receipt, duplicate: true, forwarded: false });
      const user = userEvent.setup();
      render(<ReportFormTestRouter />);
      await fillAndSend(user);
      expect(await screen.findByRole('heading', { name: 'Toto hlásenie sme už prijali' })).not.toBeNull();
      expect(document.body.textContent).not.toMatch(/bolo odoslané|neodoslalo/);
    });

    it('keeps the form ready for another try when the city system refuses', async () => {
      sendLocalTestMock.mockRejectedValueOnce(new LocalTestEndpointError('failed', 502, 'REPORT_FORWARDING_FAILED')).mockResolvedValueOnce(receipt);
      const user = userEvent.setup();
      render(<ReportFormTestRouter />);
      await fillAndSend(user);
      expect(await screen.findByText(/Systém mesta hlásenie neprijal/)).not.toBeNull();
      await reviewAndSend(user, 'Odoslať hlásenie');
      expect(await screen.findByRole('heading', { name: 'Hlásenie bolo odoslané' })).not.toBeNull();
    });

    it('asks for consent again when forwarding was switched on after the form was opened', async () => {
      getForwardingMock.mockResolvedValue(false);
      sendLocalTestMock.mockRejectedValueOnce(new LocalTestEndpointError('consent', 409, 'REPORT_FORWARDING_CONSENT_REQUIRED')).mockResolvedValueOnce(receipt);
      const user = userEvent.setup();
      render(<ReportFormTestRouter />);
      await submitValidReport(user);
      expect(await screen.findByText(/potvrďte súhlas znova/)).not.toBeNull();
      expect(sendLocalTestMock.mock.calls[0][0].has('forwardingConsent')).toBe(false);
      await waitFor(() => expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false));
      await user.click(screen.getByRole('checkbox'));
      await reviewAndSend(user, 'Odoslať hlásenie');
      expect(await screen.findByRole('heading', { name: 'Hlásenie bolo odoslané' })).not.toBeNull();
      expect(sendLocalTestMock.mock.calls[1][0].get('forwardingConsent')).toBe('true');
    });

    describe('when the city does not answer', () => {
      const unanswered: LocalTestSubmitResponse = { ...receipt, forwarded: false, unconfirmed: true, retryAfterSeconds: 600 };
      const retryButton = () => screen.getByRole('button', { name: /^Odoslať znova/ }) as HTMLButtonElement;

      it('sends the resident to the mailbox and holds the repeat back for ten minutes', async () => {
        sendLocalTestMock.mockResolvedValue(unanswered);
        const user = userEvent.setup();
        render(<ReportFormTestRouter />);
        await fillAndSend(user);
        expect(await screen.findByRole('heading', { name: 'Čakáme na potvrdenie od mesta' })).not.toBeNull();
        expect(screen.getByText(/Skontrolujte poštu reporter@example\.test.*Ak do 10 minút/)).not.toBeNull();
        expect(retryButton().textContent).toMatch(/^Odoslať znova o (10:00|9:5\d)$/);
        expect(retryButton().disabled).toBe(true);
        expect(document.body.textContent).not.toMatch(/bolo odoslané|neprijal/);
      });

      it('repeats the same report with its consent, also after the page was opened again', async () => {
        sendLocalTestMock.mockResolvedValueOnce({ ...unanswered, retryAfterSeconds: 2 }).mockResolvedValueOnce(receipt);
        const user = userEvent.setup();
        const view = render(<ReportFormTestRouter />);
        await fillAndSend(user);
        await screen.findByRole('heading', { name: 'Čakáme na potvrdenie od mesta' });
        const search = screen.getByTestId('location-search').textContent ?? '';
        view.unmount();
        render(<ReportDraftReloadRouter search={search} />);
        expect(retryButton().disabled).toBe(true);
        await waitFor(() => expect(retryButton().disabled).toBe(false), { timeout: 4000 });
        expect(retryButton().textContent).toBe('Odoslať znova');
        await waitFor(() => expect(screen.getByText(/Súhlasím s odoslaním|Ak potvrdenie/)).not.toBeNull());
        await user.click(retryButton());
        expect(await screen.findByRole('heading', { name: 'Hlásenie bolo odoslané' })).not.toBeNull();
        const [first, second] = sendLocalTestMock.mock.calls.map(([data]) => data);
        expect(second.get('forwardingConsent')).toBe('true');
        expect(second.get('submissionAttemptId')).toBe(first.get('submissionAttemptId'));
      });

      it('closes the report when the resident got the confirmation', async () => {
        sendLocalTestMock.mockResolvedValue(unanswered);
        const user = userEvent.setup();
        render(<ReportFormTestRouter />);
        await fillAndSend(user);
        await user.click(await screen.findByRole('button', { name: 'Potvrdenie mi prišlo' }));
        expect(await screen.findByRole('heading', { name: 'Hlásenie bolo odoslané' })).not.toBeNull();
        expect(sendLocalTestMock).toHaveBeenCalledTimes(1);
        expect(Object.keys(localStorage).filter((key) => key.includes('report-draft'))).toEqual([]);
      });
    });
  });

  describe('the summary before sending', () => {
    async function openSummary(user: ReturnType<typeof userEvent.setup>) {
      await user.type(screen.getByLabelText(/Bližší popis/), 'Lampa bliká');
      await user.click(screen.getByRole('radio', { name: 'Iný druh poruchy' }));
      await user.type(screen.getByRole('textbox', { name: 'Iný druh poruchy' }), 'Bzučí');
      await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
      await user.click(screen.getByRole('button', { name: 'Ďalej' }));
      await user.upload(screen.getByLabelText('Prílohy'), new File(['x'], 'lampa.jpg', { type: 'image/jpeg' }));
      await user.type(screen.getByLabelText(/E-mail/), 'reporter@exmaple.test');
      await user.click(screen.getByRole('checkbox'));
      await user.click(screen.getByRole('button', { name: 'Pokračovať na kontrolu' }));
      return screen.findByRole('dialog', { name: 'Zhrnutie hlásenia' });
    }
    const rows = (summary: HTMLElement) => Object.fromEntries(Array.from(summary.querySelectorAll('dl > div'))
      .map((row) => [row.querySelector('dt')?.textContent, row.querySelector('dd')?.textContent]));

    it('shows everything that was filled in and sends nothing until it is confirmed', async () => {
      getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
      sendLocalTestMock.mockResolvedValue({ success: true, status: 'local_test_received', duplicate: false, filesReceived: 1, receiptId: persistedDraftId });
      const user = userEvent.setup();
      render(<ReportFormTestRouter />);
      await waitForLamp('LP-1');
      const summary = await openSummary(user);
      expect(rows(summary)).toEqual({
        'Svetelný bod': 'LP-1', 'Typ poruchy': 'Iný druh poruchy: Bzučí', 'Popis poruchy': 'Lampa bliká',
        'Prílohy': 'lampa.jpg', 'E-mail': 'reporter@exmaple.test', 'Telefón': '+421901234567',
      });
      expect(sendLocalTestMock).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Späť upraviť' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      const email = screen.getByLabelText(/E-mail/);
      await user.clear(email);
      await user.type(email, 'reporter@example.test');
      await reviewAndSend(user);
      await waitFor(() => expect(sendLocalTestMock).toHaveBeenCalledTimes(1));
      expect(sendLocalTestMock.mock.calls[0][0].get('email')).toBe('reporter@example.test');
    });
  });
});
