// @vitest-environment jsdom
import { act } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ReportFormPage } from '@/pages/ReportFormPage/ReportFormPage';
import { ReportFormLocaleProvider } from '@/context/ReportFormLocaleContext';
import * as reportDraftStorage from '@/utils/reportDraftStorage';
import { saveReportDraft, saveReportVerification } from '@/utils/reportDraftStorage';
import type { LightPoint } from '@/types/lightPoint';
import {
  getLightPointMock,
  getEmailVerificationStatusMock,
  ReportFormTestRouter,
  ReportDraftReloadRouter,
  persistedDraftId,
  persistedReportValues,
  point,
  deferred,
  waitForLamp,
  advanceToContactStep,
  setUpReportForm,
} from './support/reportFormPage';

vi.mock('@/services/lightPointsApi', () => ({
  getLightPoint: vi.fn(),
}));

setUpReportForm();

describe('report form: selected lamp and restored draft', () => {
  it('keeps user edits without refetching the same lamp after locale changes', async () => {
    getLightPointMock.mockResolvedValue(point(1, 'LP-1'));
    const user = userEvent.setup();
    render(<ReportFormTestRouter />);

    await waitForLamp('LP-1');
    const detail = screen.getByLabelText(/Bližší popis/) as HTMLTextAreaElement;
    await user.type(detail, 'Manual lamp detail');

    await user.click(screen.getByRole('button', { name: 'EN – Angličtina' }));
    await waitFor(() => expect(getLightPointMock).toHaveBeenCalledTimes(1));
    expect(detail.value).toBe('Manual lamp detail');
    expect(screen.getByTestId('selected-lamp').textContent).toContain('LP-1');

    await user.clear(detail);
    await user.click(screen.getByRole('button', { name: 'SK – Slovak' }));
    await waitFor(() => expect(getLightPointMock).toHaveBeenCalledTimes(1));
    expect(detail.value).toBe('');
  });

  it('resets form values, step, validation errors, and selected files when target A changes to B', async () => {
    getLightPointMock.mockImplementation(async (id) => (id === 1 ? point(1, 'LP-1') : point(2, 'LP-2')));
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
    getLightPointMock.mockImplementation(async (id) => (id === 1 ? point(1, 'LP-1') : point(2, 'LP-2')));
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
    expect(document.getElementById(oldFileInput.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Súbor môže mať najviac 10 MiB',
    );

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
    getLightPointMock.mockImplementationOnce(() => pendingA.promise).mockResolvedValueOnce(point(2, 'LP-2'));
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
    getLightPointMock.mockImplementationOnce(() => pendingA.promise).mockResolvedValueOnce(point(2, 'LP-2'));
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

  it('redirects a refreshed report route without ephemeral target state to the map recovery path', async () => {
    render(
      <ReportFormLocaleProvider>
        <MemoryRouter initialEntries={['/report']}>
          <Routes>
            <Route path="/report" element={<ReportFormPage />} />
            <Route path="/map" element={<h1>Map recovery</h1>} />
          </Routes>
        </MemoryRouter>
      </ReportFormLocaleProvider>,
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
    localStorage.setItem(
      `plfr:public-report-draft:v1:${persistedDraftId}`,
      JSON.stringify({
        target: { kind: 'light-point', lightPointId: 42 },
        formValues: { ...persistedReportValues, locality: 'Jarná', locationBlock: 'Q10' },
        step: 1,
        attachmentCount: 0,
        userEditedFields: ['locality'],
        updatedAt: Date.now(),
      }),
    );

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
    const attachmentReader = vi
      .spyOn(reportDraftStorage, 'readReportAttachments')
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

    await waitFor(() =>
      expect(screen.getByTestId('location-search').textContent).toMatch(/^\?draft=[0-9a-f-]{36}&step=1$/i),
    );
    await advanceToContactStep(user);
    await waitFor(() =>
      expect(screen.getByTestId('location-search').textContent).toMatch(/^\?draft=[0-9a-f-]{36}&step=2$/i),
    );
    expect(screen.getByTestId('location-search').textContent).not.toContain('resident@example.test');
  });

  it.each([
    ['expired verification', 'resident@example.test', Date.now() - 1],
    ['verification for a different email', 'another@example.test', Date.now() + 60_000],
  ])(
    'returns a restored %s to contact step without bypassing verification',
    async (_caseName, savedEmail, expiresAt) => {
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
    },
  );
});
