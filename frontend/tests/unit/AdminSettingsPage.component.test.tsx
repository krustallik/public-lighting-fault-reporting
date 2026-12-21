// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminSettingsPage } from '@admin/pages/AdminSettingsPage/AdminSettingsPage';

const { getIntegrationSettings, getEmailVerificationSetting, setEmailVerificationSetting } = vi.hoisted(() => ({
  getIntegrationSettings: vi.fn(), getEmailVerificationSetting: vi.fn(), setEmailVerificationSetting: vi.fn(),
}));
vi.mock('@admin/services/adminApi', () => ({
  adminApi: { getIntegrationSettings, getEmailVerificationSetting, setEmailVerificationSetting },
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); });
beforeEach(() => {
  getIntegrationSettings.mockResolvedValue({
    baseUrl: 'https://example.invalid', testMode: true, submitLocales: ['sk'], apiKeyConfigured: false, fieldMapping: {},
  });
  getEmailVerificationSetting.mockResolvedValue({ enabled: false, resendConfigured: true });
});

describe('AdminSettingsPage', () => {
  it('shows loading then the server-provided integration settings and field mapping', async () => {
    getIntegrationSettings.mockResolvedValue({
      baseUrl: 'https://example.invalid', testMode: true, submitLocales: ['sk', 'en'],
      apiKeyConfigured: false, fieldMapping: { subject: 'reported_object', description: 'additional_info' },
    });
    render(<AdminSettingsPage />);

    expect(screen.getByText('Načítavam…')).toBeTruthy();
    await screen.findByRole('heading', { name: 'Nastavenia integrácie' });
    expect(screen.getByText('https://example.invalid')).toBeTruthy();
    expect(screen.getAllByText('Áno')).toHaveLength(1);
    expect(screen.getAllByText('Nie')).toHaveLength(1);
    expect(screen.getByText('sk, en')).toBeTruthy();
    expect(screen.getByText('additional_info').closest('tr')?.textContent).toContain('description');
  });

  it('renders false settings instead of treating them as absent', async () => {
    getIntegrationSettings.mockResolvedValue({
      baseUrl: '', testMode: false, submitLocales: [], apiKeyConfigured: false, fieldMapping: {},
    });
    render(<AdminSettingsPage />);

    await waitFor(() => expect(screen.getAllByText('Nie')).toHaveLength(2));
    expect(screen.getByRole('heading', { name: 'Mapovanie polí (multipart/form-data)' })).toBeTruthy();
  });

  it.each([
    [new Error('settings unavailable'), 'settings unavailable'],
    [{ reason: 'unknown' }, 'Načítanie zlyhalo'],
  ])('shows a safe error when settings cannot be loaded', async (error, message) => {
    getIntegrationSettings.mockRejectedValue(error);
    render(<AdminSettingsPage />);
    await waitFor(() => expect(screen.getByText(message)).toBeTruthy());
    expect(screen.queryByRole('heading', { name: 'Nastavenia integrácie' })).toBeNull();
  });

  describe('email verification switch', () => {
    const label = 'Overovať e-mail jednorazovým kódom pred odoslaním hlásenia';

    it('shows the current state and sends the new value when toggled', async () => {
      setEmailVerificationSetting.mockResolvedValue({ enabled: true, resendConfigured: true });
      const user = userEvent.setup();
      render(<AdminSettingsPage />);
      const toggle = await screen.findByRole('checkbox', { name: label }) as HTMLInputElement;
      expect(toggle.checked).toBe(false);
      await user.click(toggle);
      await waitFor(() => expect(setEmailVerificationSetting).toHaveBeenCalledWith(true));
      await waitFor(() => expect((screen.getByRole('checkbox', { name: label }) as HTMLInputElement).checked).toBe(true));
      expect(screen.getByRole('status').textContent).toContain('zapnuté');
    });

    it('cannot be switched on without a Resend key, but a running switch can always be switched off', async () => {
      getEmailVerificationSetting.mockResolvedValue({ enabled: false, resendConfigured: false });
      const { unmount } = render(<AdminSettingsPage />);
      const disabledToggle = await screen.findByRole('checkbox', { name: label }) as HTMLInputElement;
      expect(disabledToggle.disabled).toBe(true);
      expect(screen.getByText(/RESEND_API_KEY/)).toBeTruthy();
      unmount();

      getEmailVerificationSetting.mockResolvedValue({ enabled: true, resendConfigured: false });
      render(<AdminSettingsPage />);
      expect(((await screen.findByRole('checkbox', { name: label })) as HTMLInputElement).disabled).toBe(false);
    });

    it('keeps the previous state and shows the server message when the change is refused', async () => {
      setEmailVerificationSetting.mockRejectedValue(new Error('Email verification cannot be enabled until a Resend API key is configured.'));
      const user = userEvent.setup();
      render(<AdminSettingsPage />);
      await user.click(await screen.findByRole('checkbox', { name: label }));
      expect((await screen.findByRole('alert')).textContent).toContain('Resend API key');
      expect((screen.getByRole('checkbox', { name: label }) as HTMLInputElement).checked).toBe(false);
    });

    it('still shows the integration settings when the switch cannot be loaded', async () => {
      getEmailVerificationSetting.mockRejectedValue({ reason: 'unknown' });
      render(<AdminSettingsPage />);
      expect(await screen.findByRole('heading', { name: 'Nastavenia integrácie' })).toBeTruthy();
      expect((await screen.findByRole('alert')).textContent).toContain('Nastavenie overenia e-mailu sa nepodarilo načítať');
      expect(screen.queryByRole('checkbox', { name: label })).toBeNull();
    });
  });
});
