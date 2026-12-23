// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportSubmissionError } from '@/services/api';
import type { ReportReceipt } from '@/types/reportSubmission';
import {
  getLightPointMock,
  getForwardingMock,
  submitReportMock,
  ReportFormTestRouter,
  ReportDraftReloadRouter,
  persistedDraftId,
  point,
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

describe('report form: sending to the city and the summary', () => {
  describe('while reports go to the city system', () => {
    const receipt: ReportReceipt = {
      success: true,
      duplicate: false,
      forwarded: true,
      filesReceived: 0,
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
      submitReportMock.mockResolvedValue(receipt);
      const user = userEvent.setup();
      render(<ReportFormTestRouter />);
      expect(await screen.findByText('Hlásenie sa odošle do systému mesta AUSEMIO.')).not.toBeNull();
      await fillAndSend(user);
      expect(await screen.findByRole('heading', { name: 'Hlásenie bolo odoslané' })).not.toBeNull();
      expect(submitReportMock.mock.calls[0][0].get('forwardingConsent')).toBe('true');
    });

    it('does not claim that a repeated attempt was sent', async () => {
      submitReportMock.mockResolvedValue({ ...receipt, duplicate: true, forwarded: false });
      const user = userEvent.setup();
      render(<ReportFormTestRouter />);
      await fillAndSend(user);
      expect(await screen.findByRole('heading', { name: 'Toto hlásenie sme už prijali' })).not.toBeNull();
      expect(document.body.textContent).not.toMatch(/bolo odoslané|neodoslalo/);
    });

    it('keeps the form ready for another try when the city system refuses', async () => {
      submitReportMock
        .mockRejectedValueOnce(new ReportSubmissionError(502, 'REPORT_FORWARDING_FAILED'))
        .mockResolvedValueOnce(receipt);
      const user = userEvent.setup();
      render(<ReportFormTestRouter />);
      await fillAndSend(user);
      expect(await screen.findByText(/Systém mesta hlásenie neprijal/)).not.toBeNull();
      await reviewAndSend(user, 'Odoslať hlásenie');
      expect(await screen.findByRole('heading', { name: 'Hlásenie bolo odoslané' })).not.toBeNull();
    });

    it('asks for consent again when forwarding was switched on after the form was opened', async () => {
      getForwardingMock.mockResolvedValue(false);
      submitReportMock
        .mockRejectedValueOnce(new ReportSubmissionError(409, 'REPORT_FORWARDING_CONSENT_REQUIRED'))
        .mockResolvedValueOnce(receipt);
      const user = userEvent.setup();
      render(<ReportFormTestRouter />);
      await submitValidReport(user);
      expect(await screen.findByText(/potvrďte súhlas znova/)).not.toBeNull();
      expect(submitReportMock.mock.calls[0][0].has('forwardingConsent')).toBe(false);
      await waitFor(() => expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false));
      await user.click(screen.getByRole('checkbox'));
      await reviewAndSend(user, 'Odoslať hlásenie');
      expect(await screen.findByRole('heading', { name: 'Hlásenie bolo odoslané' })).not.toBeNull();
      expect(submitReportMock.mock.calls[1][0].get('forwardingConsent')).toBe('true');
    });

    describe('when the city does not answer', () => {
      const unanswered: ReportReceipt = { ...receipt, forwarded: false, unconfirmed: true, retryAfterSeconds: 600 };
      const retryButton = () => screen.getByRole('button', { name: /^Odoslať znova/ }) as HTMLButtonElement;

      it('sends the resident to the mailbox and holds the repeat back for ten minutes', async () => {
        submitReportMock.mockResolvedValue(unanswered);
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
        submitReportMock.mockResolvedValueOnce({ ...unanswered, retryAfterSeconds: 2 }).mockResolvedValueOnce(receipt);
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
        await waitFor(() => expect(screen.getByText(/sa odošlú do systému AUSEMIO|Ak potvrdenie/)).not.toBeNull());
        await user.click(retryButton());
        expect(await screen.findByRole('heading', { name: 'Hlásenie bolo odoslané' })).not.toBeNull();
        const [first, second] = submitReportMock.mock.calls.map(([data]) => data);
        expect(second.get('forwardingConsent')).toBe('true');
        expect(second.get('submissionAttemptId')).toBe(first.get('submissionAttemptId'));
      });

      it('closes the report when the resident got the confirmation', async () => {
        submitReportMock.mockResolvedValue(unanswered);
        const user = userEvent.setup();
        render(<ReportFormTestRouter />);
        await fillAndSend(user);
        await user.click(await screen.findByRole('button', { name: 'Potvrdenie mi prišlo' }));
        expect(await screen.findByRole('heading', { name: 'Hlásenie bolo odoslané' })).not.toBeNull();
        expect(submitReportMock).toHaveBeenCalledTimes(1);
        expect(Object.keys(localStorage).filter((key) => key.includes('report-draft'))).toEqual([]);
      });
    });
  });

  describe('the summary before sending', () => {
    async function openSummary(user: ReturnType<typeof userEvent.setup>) {
      await user.type(screen.getByLabelText(/Bližší popis/), 'Lampa bliká');
      await user.click(screen.getByRole('radio', { name: 'Iný druh poruchy' }));
      await user.type(screen.getByRole('textbox', { name: 'Iný druh poruchy *' }), 'Bzučí');
      await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
      await user.click(screen.getByRole('button', { name: 'Ďalej' }));
      await user.upload(screen.getByLabelText('Prílohy'), new File(['x'], 'lampa.jpg', { type: 'image/jpeg' }));
      await user.type(screen.getByLabelText(/E-mail/), 'reporter@exmaple.test');
      await user.click(screen.getByRole('checkbox'));
      await user.click(screen.getByRole('button', { name: 'Pokračovať na kontrolu' }));
      return screen.findByRole('dialog', { name: 'Zhrnutie hlásenia' });
    }
    const rows = (summary: HTMLElement) =>
      Object.fromEntries(
        Array.from(summary.querySelectorAll('dl > div')).map((row) => [
          row.querySelector('dt')?.textContent,
          row.querySelector('dd')?.textContent,
        ]),
      );

    it('shows everything that was filled in and sends nothing until it is confirmed', async () => {
      getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
      submitReportMock.mockResolvedValue({
        success: true,
        duplicate: false,
        filesReceived: 1,
        receiptId: persistedDraftId,
      });
      const user = userEvent.setup();
      render(<ReportFormTestRouter />);
      await waitForLamp('LP-1');
      const summary = await openSummary(user);
      expect(rows(summary)).toEqual({
        'Svetelný bod': 'LP-1',
        'Typ poruchy': 'Iný druh poruchy: Bzučí',
        'Popis poruchy': 'Lampa bliká',
        Prílohy: 'lampa.jpg',
        'E-mail': 'reporter@exmaple.test',
        Telefón: '+421901234567',
      });
      expect(submitReportMock).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Späť upraviť' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      const email = screen.getByLabelText(/E-mail/);
      await user.clear(email);
      await user.type(email, 'reporter@example.test');
      await reviewAndSend(user);
      await waitFor(() => expect(submitReportMock).toHaveBeenCalledTimes(1));
      expect(submitReportMock.mock.calls[0][0].get('email')).toBe('reporter@example.test');
    });
  });
});
