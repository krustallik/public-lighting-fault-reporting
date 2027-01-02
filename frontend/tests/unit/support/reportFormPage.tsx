import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, vi, type MockInstance } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ReportFormPage } from '@/pages/ReportFormPage/ReportFormPage';
import { ResultPage } from '@/pages/ResultPage/ResultPage';
import { ReportFormLocaleProvider } from '@/context/ReportFormLocaleContext';
import { api } from '@/services/api';
import { getLightPoint } from '@/services/lightPointsApi';
import type { LightPoint } from '@/types/lightPoint';

export const getLightPointMock = vi.mocked(getLightPoint);
export let getEmailVerificationStatusMock: MockInstance<typeof api.getEmailVerificationStatus>;
export let getPhoneVerificationStatusMock: MockInstance<typeof api.getPhoneVerificationStatus>;
export let getForwardingMock: MockInstance<typeof api.getSubmissionForwarding>;
export let submitReportMock: MockInstance<typeof api.submitReport>;

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function TargetControls() {
  const navigate = useNavigate();

  return (
    <nav aria-label="Synthetic test targets">
      <button
        type="button"
        onClick={() => navigate('/report', { state: { reportTarget: { kind: 'light-point', lightPointId: 1 } } })}
      >
        Target A
      </button>
      <button
        type="button"
        onClick={() => navigate('/report', { state: { reportTarget: { kind: 'light-point', lightPointId: 2 } } })}
      >
        Target B
      </button>
      <button type="button" onClick={() => navigate(-1)}>
        Browser back
      </button>
    </nav>
  );
}

function LocationSearchProbe() {
  const location = useLocation();
  return <div data-testid="location-search">{location.search}</div>;
}

export function ReportFormTestRouter({ withMapHistory = false }: { withMapHistory?: boolean }) {
  return (
    <ReportFormLocaleProvider>
      <MemoryRouter
        initialEntries={
          withMapHistory
            ? ['/map', { pathname: '/report', state: { reportTarget: { kind: 'light-point', lightPointId: 1 } } }]
            : [{ pathname: '/report', state: { reportTarget: { kind: 'light-point', lightPointId: 1 } } }]
        }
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

export function ReportDraftReloadRouter({
  search,
  withTargetControls = false,
}: {
  search: string;
  withTargetControls?: boolean;
}) {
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

export const persistedDraftId = '294f7192-4f29-4cfb-a181-dc0c06d2a7a1';
export const persistedReportValues = {
  detailDescription: 'Saved report detail',
  faultType: 'Q',
  otherFaultText: '',
  phone: '+421901234567',
  email: 'resident@example.test',
  consent: true,
};

export function point(id: number, inventoryNumber: string): LightPoint {
  return { id, inventory_number: inventoryNumber, latitude: 48.7, longitude: 21.25 };
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

export async function waitForLamp(inventoryNumber: string) {
  await waitFor(() => {
    expect(screen.getByTestId('selected-lamp').textContent).toContain(inventoryNumber);
  });
}

export async function advanceToContactStep(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() => {
    expect((screen.getByRole('button', { name: /^(Ďalej|Next)$/ }) as HTMLButtonElement).disabled).toBe(false);
  });
  await user.click(screen.getByRole('radio', { name: 'Svietidlo vôbec nesvieti' }));
  await user.type(screen.getByLabelText(/Tel\. kontakt na Vás/), '+421901234567');
  await user.click(screen.getByRole('button', { name: /^(Ďalej|Next)$/ }));
  expect(screen.getByText(/^(Krok 2 z [23]|Step 2 of [23])$/)).not.toBeNull();
}

/** Without e-mail verification the summary opens first; with it, or for a repeat, the button sends directly. */
export async function reviewAndSend(user: ReturnType<typeof userEvent.setup>, sendLabel = 'Uložiť hlásenie lokálne') {
  const review = screen.queryByRole('button', { name: /^(Pokračovať na kontrolu|Continue to review)$/ });
  if (review) {
    await user.click(review);
    await screen.findByRole('dialog');
  }
  await user.click(screen.getByRole('button', { name: sendLabel }));
}

export async function submitValidReport(user: ReturnType<typeof userEvent.setup>, email = 'reporter@example.test') {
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

/** Registers the setup and the clean-up of every test of the form. */
export function setUpReportForm(): void {
  beforeEach(() => {
    vi.restoreAllMocks();
    getEmailVerificationStatusMock = vi.spyOn(api, 'getEmailVerificationStatus');
    getPhoneVerificationStatusMock = vi.spyOn(api, 'getPhoneVerificationStatus');
    submitReportMock = vi.spyOn(api, 'submitReport');
    getForwardingMock = vi.spyOn(api, 'getSubmissionForwarding').mockResolvedValue(false);
    localStorage.clear();
    sessionStorage.clear();
    getLightPointMock.mockReset();
    getEmailVerificationStatusMock.mockReset().mockResolvedValue({ enabled: false });
    getPhoneVerificationStatusMock.mockReset().mockResolvedValue({ enabled: false });
    submitReportMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });
}
