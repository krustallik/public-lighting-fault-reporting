// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import {
  advanceToContactStep,
  getLightPointMock,
  point,
  ReportFormTestRouter,
  reviewAndSend,
  setUpReportForm,
  submitReportMock,
  waitForLamp,
} from './support/reportFormPage';

vi.mock('@/services/lightPointsApi', () => ({ getLightPoint: vi.fn() }));

setUpReportForm();

it('a browser that forbids storage can still fill in and send a report, once', async () => {
  const forbidden = () => {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  };
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(forbidden);
  vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(forbidden);
  getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
  submitReportMock.mockResolvedValue({ success: true, duplicate: false, filesReceived: 0, receiptId: 'receipt' });
  const user = userEvent.setup();
  render(<ReportFormTestRouter />);
  await waitForLamp('LP-1');
  expect(screen.getByText(/nepodarilo uložiť do tohto prehliadača/)).toBeTruthy();

  await user.click(screen.getByRole('button', { name: 'EN – Angličtina' }));
  await user.click(screen.getByRole('button', { name: 'SK – Slovak' }));
  await advanceToContactStep(user);
  await user.type(screen.getByLabelText(/E-mail/), 'synthetic@example.test');
  await user.click(screen.getByRole('checkbox'));
  await reviewAndSend(user);

  await waitFor(() => expect(submitReportMock).toHaveBeenCalledOnce());
  expect(await screen.findByText('Hlásenie uložené lokálne — nie je oficiálne prijaté')).toBeTruthy();
  vi.restoreAllMocks();
});
