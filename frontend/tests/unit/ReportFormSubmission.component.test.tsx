// @vitest-environment jsdom
import { act } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReportSubmissionError } from '@/services/api';
import * as reportDraftStorage from '@/utils/reportDraftStorage';
import { saveReportDraft } from '@/utils/reportDraftStorage';
import type { ReportReceipt } from '@/types/reportSubmission';
import {
  getLightPointMock,
  submitReportMock,
  ReportFormTestRouter,
  ReportDraftReloadRouter,
  persistedDraftId,
  persistedReportValues,
  point,
  deferred,
  waitForLamp,
  advanceToContactStep,
  reviewAndSend,
  submitValidReport,
  setUpReportForm,
} from './support/reportFormPage';

vi.mock('@/services/lightPointsApi', () => ({
  getLightPoint: vi.fn(),
}));

setUpReportForm();

describe('report form: sending and repeating', () => {
  it('waits for browser attachment cleanup before showing the successful submission result', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    submitReportMock.mockResolvedValue({
      success: true,
      duplicate: false,
      filesReceived: 0,
      receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
    });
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

    const removeAttachments = vi
      .spyOn(reportDraftStorage, 'removeReportAttachments')
      .mockReturnValueOnce(cleanupPending.promise);
    await reviewAndSend(user);
    await waitFor(() => expect(submitReportMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(removeAttachments).toHaveBeenCalledOnce());
    expect(screen.queryByText('Hlásenie uložené lokálne — nie je oficiálne prijaté')).toBeNull();

    await act(async () => cleanupPending.resolve());
    expect(await screen.findByText('Hlásenie uložené lokálne — nie je oficiálne prijaté')).not.toBeNull();
  });

  it('shows success and a safe notice when submitted attachment cleanup must be retried', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    submitReportMock.mockResolvedValue({
      success: true,
      duplicate: false,
      filesReceived: 1,
      receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
    });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.type(screen.getByLabelText(/Bližší popis/), 'Synthetic cleanup failure check');
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421900000001');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.upload(
      screen.getByLabelText('Prílohy'),
      new File(['synthetic'], 'synthetic.txt', { type: 'text/plain' }),
    );
    await user.type(screen.getByLabelText(/E-mail/), 'uat-synthetic@example.invalid');
    await user.click(screen.getByRole('checkbox'));
    const search = screen.getByTestId('location-search').textContent ?? '';
    const completedDraftId = new URLSearchParams(search).get('draft');

    const removeAttachments = vi
      .spyOn(reportDraftStorage, 'removeReportAttachments')
      .mockRejectedValueOnce(new Error('Synthetic IndexedDB failure'));
    await reviewAndSend(user);

    expect(await screen.findByText('Hlásenie uložené lokálne — nie je oficiálne prijaté')).not.toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Aplikácia sa ich pokúsi odstrániť pri ďalšom otvorení.');
    expect(removeAttachments).toHaveBeenCalledOnce();
    expect(completedDraftId).not.toBeNull();
    expect(localStorage.getItem(`plfr:public-report-attachment-cleanup:v1:${completedDraftId}`)).toBe('1');
    expect(localStorage.getItem(`plfr:public-report-draft:v1:${completedDraftId}`)).toBeNull();
  });

  it('does not promise a retry when browser storage rejects both cleanup marker and draft removal', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    submitReportMock.mockResolvedValue({
      success: true,
      duplicate: false,
      filesReceived: 1,
      receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
    });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.type(screen.getByLabelText(/Bližší popis/), 'Synthetic cleanup storage failure');
    await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
    await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421900000001');
    await user.click(screen.getByRole('button', { name: 'Ďalej' }));
    await user.upload(
      screen.getByLabelText('Prílohy'),
      new File(['synthetic'], 'synthetic.txt', { type: 'text/plain' }),
    );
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
      if (this === localStorage && key.startsWith('plfr:public-report-draft:v1:'))
        throw new Error('Synthetic storage failure');
      return originalRemoveItem.call(this, key);
    });
    vi.spyOn(reportDraftStorage, 'removeReportAttachments').mockRejectedValueOnce(
      new Error('Synthetic IndexedDB failure'),
    );

    await reviewAndSend(user);

    expect(await screen.findByText('Hlásenie uložené lokálne — nie je oficiálne prijaté')).not.toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('vymažte údaje tejto stránky v nastaveniach prehliadača');
    expect(screen.getByRole('alert').textContent).not.toContain('pokúsi odstrániť pri ďalšom otvorení');
    expect(completedDraftId).not.toBeNull();
    expect(localStorage.getItem(`plfr:public-report-attachment-cleanup:v1:${completedDraftId}`)).toBeNull();
    expect(localStorage.getItem(`plfr:public-report-draft:v1:${completedDraftId}`)).not.toBeNull();
  });

  it('sends exactly the fields of the form in the chosen language and shows the receipt', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const response: ReportReceipt = {
      success: true,
      duplicate: false,
      filesReceived: 1,
      receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
    };
    const pendingSubmit = deferred<ReportReceipt>();
    submitReportMock.mockReturnValue(pendingSubmit.promise);
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await user.click(screen.getByRole('button', { name: 'EN – Angličtina' }));
    await waitForLamp('LP-1');

    await user.click(screen.getByRole('radio', { name: 'Street light does not turn on' }));
    await user.type(screen.getByLabelText(/Phone number/), '+421901234567');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.type(screen.getByLabelText(/Email/), 'reporter@example.test');
    await user.click(screen.getByRole('checkbox'));

    const attachment = new File(['synthetic'], 'synthetic.txt', { type: 'text/plain' });
    await user.upload(screen.getByLabelText('Attachments'), attachment);
    await reviewAndSend(user, 'Save report locally');

    const submitting = (await screen.findByRole('button', { name: 'Submitting…' })) as HTMLButtonElement;
    expect(submitting.disabled).toBe(true);
    expect(screen.queryByText('Report stored locally — not officially accepted')).toBeNull();
    await act(async () => pendingSubmit.resolve(response));
    expect(await screen.findByText('Report stored locally — not officially accepted')).not.toBeNull();
    expect(submitReportMock).toHaveBeenCalledTimes(1);

    const submitted = submitReportMock.mock.calls[0][0];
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
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(submitted.get('lightPointId')).toBe('1');
    expect(submitted.get('properties[vyber_sluzby]')).toBe('2');
    expect(submitted.get('properties[typ_poruchy]')).toBe('Q');
    expect(submitted.get('properties[tel_cislo]')).toBe('+421901234567');
    expect(submitted.get('email')).toBe('reporter@example.test');
    expect(submitted.get('locale')).toBe('en');
    expect((submitted.get('files[]') as File).name).toBe('synthetic.txt');
    for (const removed of [
      'reportTarget',
      'automaticAddress',
      'automaticAddressProof',
      'properties[ulica_miesto_poruchy_lokalita]',
      'properties[lokalizacia_blok]',
      'properties[detail_decription]',
      'consent',
    ]) {
      expect(submitted.has(removed)).toBe(false);
    }
  });

  it('starts a fresh submission attempt after success and browser Back', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    submitReportMock.mockResolvedValue({
      success: true,
      duplicate: false,
      filesReceived: 0,
      receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
    });
    const user = userEvent.setup();
    render(<ReportFormTestRouter withMapHistory />);

    await submitValidReport(user);
    expect(await screen.findByText('Hlásenie uložené lokálne — nie je oficiálne prijaté')).not.toBeNull();
    const firstAttemptId = String(submitReportMock.mock.calls[0][0].get('submissionAttemptId'));

    await user.click(screen.getByRole('button', { name: 'Browser back' }));
    await user.click(screen.getByRole('button', { name: 'Target A' }));
    await waitForLamp('LP-1');
    await submitValidReport(user, 'second-report@example.test');
    expect(await screen.findByText('Hlásenie uložené lokálne — nie je oficiálne prijaté')).not.toBeNull();
    const secondAttemptId = String(submitReportMock.mock.calls[1][0].get('submissionAttemptId'));

    expect(submitReportMock).toHaveBeenCalledTimes(2);
    expect(firstAttemptId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(secondAttemptId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(secondAttemptId).not.toBe(firstAttemptId);
  });

  it('sends exactly one request after rapid double activation', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const pendingSubmit = deferred<ReportReceipt>();
    submitReportMock.mockReturnValue(pendingSubmit.promise);
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await waitForLamp('LP-1');
    await advanceToContactStep(user);
    await user.type(screen.getByLabelText(/E-mail/), 'rapid-activation@example.test');
    await user.click(screen.getByRole('checkbox'));

    await user.click(screen.getByRole('button', { name: 'Pokračovať na kontrolu' }));
    await user.dblClick(await screen.findByRole('button', { name: 'Uložiť hlásenie lokálne' }));

    const submitting = (await screen.findByRole('button', { name: 'Odosiela sa…' })) as HTMLButtonElement;
    expect(submitting.disabled).toBe(true);
    expect(screen.queryByText(/Výsledok predchádzajúceho pokusu nie je potvrdený/)).toBeNull();
    expect(submitReportMock).toHaveBeenCalledTimes(1);

    await act(async () =>
      pendingSubmit.resolve({
        success: true,
        duplicate: false,
        filesReceived: 0,
        receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
      }),
    );
    expect(await screen.findByText('Hlásenie uložené lokálne — nie je oficiálne prijaté')).not.toBeNull();
  });

  it('shows that sending failed and does not try a second time', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    submitReportMock.mockRejectedValue(new ReportSubmissionError(0, 'REPORT_CONNECTION_FAILED'));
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
    expect(screen.queryByText('REPORT_CONNECTION_FAILED')).toBeNull();
    expect(screen.getByText(/Nepodarilo sa spojiť so serverom.*zostali uložené/)).not.toBeNull();
    expect(submitReportMock).toHaveBeenCalledTimes(1);
  });

  it('leads from the failed result back to the filled form and sends the same attempt again', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    submitReportMock
      .mockRejectedValueOnce(new ReportSubmissionError(0, 'REPORT_CONNECTION_FAILED'))
      .mockResolvedValueOnce({
        success: true,
        duplicate: false,
        filesReceived: 0,
        receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
      });
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await submitValidReport(user);

    await user.click(await screen.findByRole('link', { name: 'Vrátiť sa k hláseniu a skúsiť znova' }));
    expect((screen.getByLabelText('E-mail *') as HTMLInputElement).value).toBe('reporter@example.test');
    await user.click(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' }));
    expect(await screen.findByText('Hlásenie uložené lokálne — nie je oficiálne prijaté')).not.toBeNull();
    const [first, second] = submitReportMock.mock.calls.map(([form]) => form.get('submissionAttemptId'));
    expect(second).toBe(first);
  });

  it('keeps an unconfirmed attempt locked when its repeat is refused for sending too often', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    submitReportMock
      .mockRejectedValueOnce(new ReportSubmissionError(0, 'REPORT_CONNECTION_FAILED'))
      .mockRejectedValueOnce(new ReportSubmissionError(429, 'REPORT_RATE_LIMITED'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);
    await submitValidReport(user);
    await user.click(await screen.findByRole('link', { name: 'Vrátiť sa k hláseniu a skúsiť znova' }));
    await user.click(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' }));
    expect(await screen.findByText(/priveľa hlásení/)).not.toBeNull();
    await user.click(screen.getByRole('link', { name: 'Vrátiť sa k hláseniu a skúsiť znova' }));
    expect((screen.getByLabelText('E-mail *') as HTMLInputElement).matches(':disabled')).toBe(true);
  });

  it('restores an ambiguous submission as locked and retries the same attempt after browser Back', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    submitReportMock
      .mockRejectedValueOnce(new ReportSubmissionError(0, 'REPORT_CONNECTION_FAILED'))
      .mockResolvedValueOnce({
        success: true,
        duplicate: false,
        filesReceived: 0,
        receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
      });
    const user = userEvent.setup();
    render(<ReportFormTestRouter withMapHistory />);

    await submitValidReport(user);
    expect(await screen.findByText('Hlásenie sa nepodarilo odoslať')).not.toBeNull();
    const firstFormData = submitReportMock.mock.calls[0][0];
    const attemptId = String(firstFormData.get('submissionAttemptId'));
    expect(
      JSON.parse(localStorage.getItem(`plfr:public-report-draft:v1:${attemptId}`) ?? 'null')?.submissionPending,
    ).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Browser back' }));
    expect(screen.getByText(/Výsledok predchádzajúceho pokusu nie je potvrdený/)).toBeTruthy();
    const email = (await screen.findByLabelText('E-mail *')) as HTMLInputElement;
    expect(email.closest('fieldset[disabled]')).not.toBeNull();
    expect(email.matches(':disabled')).toBe(true);
    expect(email.value).toBe('reporter@example.test');
    const pendingConsent = screen.getByRole('checkbox') as HTMLInputElement;
    expect(pendingConsent.closest('fieldset')?.disabled).toBe(true);
    expect(pendingConsent.matches(':disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' })).toBeTruthy();
    expect(email.value).toBe('reporter@example.test');

    await user.click(screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' }));
    expect(await screen.findByText('Hlásenie uložené lokálne — nie je oficiálne prijaté')).not.toBeNull();
    const retryFormData = submitReportMock.mock.calls[1][0];
    expect(retryFormData.get('submissionAttemptId')).toBe(attemptId);
    expect(retryFormData.get('email')).toBe(firstFormData.get('email'));
    expect(retryFormData.get('properties[ulica_miesto_poruchy_lokalita]')).toBe(
      firstFormData.get('properties[ulica_miesto_poruchy_lokalita]'),
    );
  });

  it('retries the exact prepared payload with the same attempt id after a reload', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    submitReportMock
      .mockRejectedValueOnce(new ReportSubmissionError(0, 'REPORT_CONNECTION_FAILED'))
      .mockResolvedValueOnce({
        success: true,
        duplicate: false,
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
    const firstFormData = submitReportMock.mock.calls[0][0];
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
    expect(await screen.findByText('Hlásenie uložené lokálne — nie je oficiálne prijaté')).not.toBeNull();

    const retryFormData = submitReportMock.mock.calls[1][0];
    expect(Array.from(retryFormData.entries())).toEqual(Array.from(firstFormData.entries()));
  });

  it('does not submit a pending retry when its saved payload cannot be restored', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const now = Date.now();
    localStorage.setItem(
      `plfr:public-report-draft:v1:${persistedDraftId}`,
      JSON.stringify({
        target: { kind: 'light-point', lightPointId: 1 },
        formValues: persistedReportValues,
        step: 3,
        attachmentCount: 0,
        submissionPending: true,
        submissionPendingSince: now,
        preparedSubmission: { formValues: { email: 'invalid snapshot' }, locale: 'sk' },
        updatedAt: now,
      }),
    );

    render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=3`} />);

    expect(screen.getByText(/nemožno bezpečne zopakovať/)).not.toBeNull();
    const retry = screen.getByRole('button', { name: 'Zopakovať odoslanie hlásenia' }) as HTMLButtonElement;
    expect(retry.disabled).toBe(true);
    expect(submitReportMock).not.toHaveBeenCalled();
  });

  it('blocks an already-open pending retry when its receipt deadline passes', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const startedAt = Date.now();
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(startedAt);
    const preparedSubmission = { formValues: persistedReportValues, locale: 'sk' as const };
    saveReportDraft(
      persistedDraftId,
      {
        target: { kind: 'light-point', lightPointId: 1 },
        formValues: persistedReportValues,
        step: 3,
        attachmentCount: 0,
        submissionPending: true,
        submissionPendingSince: startedAt,
        submissionRetryBlocked: false,
        preparedSubmission,
      },
      startedAt,
    );
    render(<ReportDraftReloadRouter search={`?draft=${persistedDraftId}&step=3`} />);

    const retry = (await screen.findByRole('button', { name: 'Zopakovať odoslanie hlásenia' })) as HTMLButtonElement;
    expect(retry.disabled).toBe(false);
    dateNow.mockReturnValue(startedAt + 30 * 24 * 60 * 60 * 1000 + 1);

    fireEvent.submit(retry.closest('form')!);
    await waitFor(() => expect(submitReportMock).not.toHaveBeenCalled());
    expect(
      JSON.parse(localStorage.getItem(`plfr:public-report-draft:v1:${persistedDraftId}`) ?? 'null')?.submissionPending,
    ).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(retry.disabled).toBe(true));
    expect(await screen.findByText(/nemožno bezpečne zopakovať/)).not.toBeNull();
  });
});
