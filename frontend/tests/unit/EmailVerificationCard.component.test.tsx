// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EmailVerificationCard } from '@admin/components/EmailVerificationCard/EmailVerificationCard';

const { getEmailVerificationSetting, setEmailVerificationSetting } = vi.hoisted(() => ({
  getEmailVerificationSetting: vi.fn(),
  setEmailVerificationSetting: vi.fn(),
}));
vi.mock('@admin/services/adminApi', () => ({
  adminApi: { getEmailVerificationSetting, setEmailVerificationSetting },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
beforeEach(() => {
  getEmailVerificationSetting.mockResolvedValue({ enabled: false, mailConfigured: true });
});

const label = 'Overovať e-mail jednorazovým kódom pred odoslaním hlásenia';

describe('EmailVerificationCard', () => {
  it('shows the current state and sends the new value when toggled', async () => {
    setEmailVerificationSetting.mockResolvedValue({ enabled: true, mailConfigured: true });
    const user = userEvent.setup();
    render(<EmailVerificationCard />);
    expect(screen.getByText('Načítavam…')).toBeTruthy();
    const toggle = (await screen.findByRole('checkbox', { name: label })) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    await user.click(toggle);
    await waitFor(() => expect(setEmailVerificationSetting).toHaveBeenCalledWith(true));
    await waitFor(() => expect((screen.getByRole('checkbox', { name: label }) as HTMLInputElement).checked).toBe(true));
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText(/Zmena sa prejaví/)).toBeNull();
  });

  it('cannot be switched on without a mail server, but a running switch can always be switched off', async () => {
    getEmailVerificationSetting.mockResolvedValue({ enabled: false, mailConfigured: false });
    const { unmount } = render(<EmailVerificationCard />);
    expect(((await screen.findByRole('checkbox', { name: label })) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByText(/SMTP/)).toBeNull();
    expect(screen.getByTitle('Na serveri ešte nie je nastavené odosielanie e-mailov')).toBeTruthy();
    unmount();

    getEmailVerificationSetting.mockResolvedValue({ enabled: true, mailConfigured: false });
    render(<EmailVerificationCard />);
    expect(((await screen.findByRole('checkbox', { name: label })) as HTMLInputElement).disabled).toBe(false);
  });

  it('keeps the previous state and shows the server message when the change is refused', async () => {
    setEmailVerificationSetting.mockRejectedValue(
      new Error('Overenie e-mailu nie je možné zapnúť bez nastavenej pošty.'),
    );
    const user = userEvent.setup();
    render(<EmailVerificationCard />);
    await user.click(await screen.findByRole('checkbox', { name: label }));
    expect((await screen.findByRole('alert')).textContent).toContain('bez nastavenej pošty');
    expect((screen.getByRole('checkbox', { name: label }) as HTMLInputElement).checked).toBe(false);
  });

  it('uses a generic message when the change fails without a readable reason', async () => {
    setEmailVerificationSetting.mockRejectedValue({ reason: 'unknown' });
    const user = userEvent.setup();
    render(<EmailVerificationCard />);
    await user.click(await screen.findByRole('checkbox', { name: label }));
    expect((await screen.findByRole('alert')).textContent).toContain('Zmenu sa nepodarilo uložiť');
  });

  it('shows a safe error and no switch when the setting cannot be loaded', async () => {
    getEmailVerificationSetting.mockRejectedValue({ reason: 'unknown' });
    render(<EmailVerificationCard />);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Nastavenie overenia e-mailu sa nepodarilo načítať',
    );
    expect(screen.queryByRole('checkbox', { name: label })).toBeNull();
    expect(screen.queryByText('Načítavam…')).toBeNull();
  });
});
