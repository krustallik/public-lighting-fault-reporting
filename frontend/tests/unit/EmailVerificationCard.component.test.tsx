// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EmailVerificationCard } from '@admin/components/EmailVerificationCard/EmailVerificationCard';

const { getContactVerificationSettings, setEmailVerificationSetting, setPhoneVerificationSetting } = vi.hoisted(() => ({
  getContactVerificationSettings: vi.fn(),
  setEmailVerificationSetting: vi.fn(),
  setPhoneVerificationSetting: vi.fn(),
}));
vi.mock('@admin/services/adminApi', () => ({
  adminApi: { getContactVerificationSettings, setEmailVerificationSetting, setPhoneVerificationSetting },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
beforeEach(() => {
  getContactVerificationSettings.mockResolvedValue({
    email: { enabled: false, configured: true, health: { works: true, from: 'hlasenia@example.test', error: null } },
    phone: {
      enabled: false,
      configured: true,
      health: { works: true, balance: 0.5, currency: 'EUR', from: 'Kosice', error: null },
    },
    mapTiles: { works: true, provider: 'tile.openstreetmap.org', error: null },
    alertEmailConfigured: true,
  });
});

const emailLabel = 'Overovať e-mail jednorazovým kódom';
const phoneLabel = 'Overovať telefónne číslo SMS kódom';

describe('EmailVerificationCard', () => {
  it('shows colored status pills, map tiles status, collapsible help, and saves toggles', async () => {
    setEmailVerificationSetting.mockResolvedValue({ enabled: true, mailConfigured: true });
    setPhoneVerificationSetting.mockResolvedValue({ enabled: true, smsConfigured: true });
    const user = userEvent.setup();
    render(<EmailVerificationCard />);
    expect(screen.getByText('Načítavam…')).toBeTruthy();

    const emailToggle = (await screen.findByRole('checkbox', { name: emailLabel })) as HTMLInputElement;
    const phoneToggle = screen.getByRole('checkbox', { name: phoneLabel }) as HTMLInputElement;
    expect(emailToggle.checked).toBe(false);
    expect(phoneToggle.checked).toBe(false);
    expect(screen.getByText('hlasenia@example.test')).toBeTruthy();
    expect(screen.getByText('Odosielateľ: Kosice')).toBeTruthy();
    expect(screen.getByText('Mapové podklady')).toBeTruthy();
    expect(screen.getByText('tile.openstreetmap.org')).toBeTruthy();

    // Helper text stays hidden behind the "?" toggle until clicked.
    expect(screen.queryByText(/Formát telefónu aj e-mailu/)).toBeNull();
    await user.click(screen.getByRole('button', { name: /Nápoveda/ }));
    expect(screen.getByText(/Formát telefónu aj e-mailu/)).toBeTruthy();
    expect(screen.getByText(/ALERT_EMAIL/)).toBeTruthy();

    await user.click(emailToggle);
    await waitFor(() => expect(setEmailVerificationSetting).toHaveBeenCalledWith(true));
    await waitFor(() =>
      expect((screen.getByRole('checkbox', { name: emailLabel }) as HTMLInputElement).checked).toBe(true),
    );

    await user.click(phoneToggle);
    await waitFor(() => expect(setPhoneVerificationSetting).toHaveBeenCalledWith(true));
    await waitFor(() =>
      expect((screen.getByRole('checkbox', { name: phoneLabel }) as HTMLInputElement).checked).toBe(true),
    );
  });

  it('disables turning on unconfigured channels while still allowing turning them off', async () => {
    getContactVerificationSettings.mockResolvedValue({
      email: { enabled: false, configured: false, health: null },
      phone: { enabled: true, configured: false, health: null },
    });
    render(<EmailVerificationCard />);
    expect(((await screen.findByRole('checkbox', { name: emailLabel })) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('checkbox', { name: phoneLabel }) as HTMLInputElement).disabled).toBe(false);
  });

  it('shows a safe error when saving fails or loading fails', async () => {
    setEmailVerificationSetting.mockRejectedValueOnce(new Error('Overenie e-mailu nie je možné zapnúť.'));
    const user = userEvent.setup();
    const { unmount } = render(<EmailVerificationCard />);
    await user.click(await screen.findByRole('checkbox', { name: emailLabel }));
    expect((await screen.findByRole('alert')).textContent).toContain('nie je možné zapnúť');
    unmount();

    getContactVerificationSettings.mockRejectedValueOnce({ reason: 'unknown' });
    render(<EmailVerificationCard />);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Nastavenie overenia kontaktov sa nepodarilo načítať',
    );
    expect(screen.queryByRole('checkbox', { name: emailLabel })).toBeNull();
  });
});
