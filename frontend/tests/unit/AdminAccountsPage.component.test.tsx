// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminAccountsPage } from '@admin/pages/AdminAccountsPage/AdminAccountsPage';

const { api, auth } = vi.hoisted(() => ({
  api: {
    listAdminAccounts: vi.fn(),
    createAdminAccount: vi.fn(),
    changeAdminPassword: vi.fn(),
    deleteAdminAccount: vi.fn(),
  },
  auth: { admin: { id: 1, username: 'first', fullName: null, isMain: true } },
}));
vi.mock('@admin/services/adminApi', () => ({ adminApi: api }));
vi.mock('@admin/context/AdminAuthContext', () => ({ useAdminAuth: () => auth }));

const first = { id: 1, username: 'first', fullName: null, isMain: true, createdAt: '2026-10-01T10:00:00.000Z' };
const second = {
  id: 2,
  username: 'second',
  fullName: 'Second Operator',
  isMain: false,
  createdAt: '2026-10-02T10:00:00.000Z',
};

beforeEach(() => {
  vi.resetAllMocks();
  auth.admin.isMain = true;
  api.listAdminAccounts.mockResolvedValue([first, second]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function typePasswords(
  user: ReturnType<typeof userEvent.setup>,
  container: HTMLElement,
  password: string,
  repeated = password,
) {
  for (const [label, value] of [
    ['Nové heslo', password],
    ['Zopakujte heslo', repeated],
  ] as const) {
    await user.clear(within(container).getByLabelText(label));
    await user.type(within(container).getByLabelText(label), value);
  }
}

describe('AdminAccountsPage', () => {
  it('shows every account to the first administrator, who cannot delete themself', async () => {
    render(<AdminAccountsPage />);
    const rows = within(await screen.findByRole('table'))
      .getAllByRole('row')
      .slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('first (prvý administrátor)'),
      expect.stringContaining('Second Operator'),
    ]);
    expect(screen.queryByRole('button', { name: 'Zmazať účet first' })).toBeNull();
  });

  it('lets another administrator only add an account', async () => {
    auth.admin.isMain = false;
    render(<AdminAccountsPage />);
    expect(screen.getByText('Heslá mení a účty maže prvý administrátor.')).toBeTruthy();
    expect(screen.getByText('Pridať administrátorský účet')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(api.listAdminAccounts).not.toHaveBeenCalled();
  });

  it('deletes an account only after a confirmation', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const user = userEvent.setup();
    render(<AdminAccountsPage />);
    await user.click(await screen.findByRole('button', { name: 'Zmazať účet second' }));
    expect(confirm.mock.calls[0][0]).toContain('second');
    expect(api.deleteAdminAccount).not.toHaveBeenCalled();

    api.listAdminAccounts.mockResolvedValue([first]);
    await user.click(screen.getByRole('button', { name: 'Zmazať účet second' }));
    expect(api.deleteAdminAccount).toHaveBeenCalledWith(2);
    expect((await screen.findByRole('status')).textContent).toBe('Účet second bol zmazaný.');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Zmazať účet second' })).toBeNull());
  });

  it('says why an account was not deleted and keeps it in the list', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    api.deleteAdminAccount.mockRejectedValue(new Error('Server neodpovedá.'));
    const user = userEvent.setup();
    render(<AdminAccountsPage />);
    await user.click(await screen.findByRole('button', { name: 'Zmazať účet second' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Server neodpovedá.');
    expect(screen.getByRole('button', { name: 'Zmazať účet second' })).toBeTruthy();
  });

  it('changes a password after both entries match and fit the limit of the server', async () => {
    const user = userEvent.setup();
    render(<AdminAccountsPage />);
    await user.click(await screen.findByRole('button', { name: 'Zmeniť heslo účtu second' }));
    const form = screen.getByRole('region', { name: 'Nové heslo pre účet second' });
    const save = within(form).getByRole('button', { name: 'Zmeniť heslo' });

    await typePasswords(user, form, 'a-long-password-123', 'a-different-password');
    await user.click(save);
    expect((await within(form).findByRole('alert')).textContent).toBe('Heslá sa nezhodujú.');
    // 40 letters, but 80 bytes.
    await typePasswords(user, form, 'ž'.repeat(40));
    await user.click(save);
    expect((await within(form).findByRole('alert')).textContent).toBe('Heslo je príliš dlhé, skráťte ho.');
    expect(api.changeAdminPassword).not.toHaveBeenCalled();

    await typePasswords(user, form, 'a-long-password-123');
    await user.click(save);
    expect(api.changeAdminPassword).toHaveBeenCalledWith(2, 'a-long-password-123');
    expect((await screen.findByRole('status')).textContent).toBe('Heslo účtu second bolo zmenené.');
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('adds an account and leaves out an empty full name', async () => {
    api.createAdminAccount
      .mockRejectedValueOnce(new Error('Administrátor s týmto menom už existuje'))
      .mockResolvedValueOnce({ id: 9, username: 'newadmin' });
    const user = userEvent.setup();
    render(<AdminAccountsPage />);
    await screen.findByRole('table');
    await user.click(screen.getByText('Pridať administrátorský účet'));
    const panel = screen.getByText('Pridať administrátorský účet').closest('details')!;
    await user.type(within(panel).getByLabelText('Používateľské meno'), 'newadmin');
    await typePasswords(user, panel, 'a-long-password-123');
    await user.click(within(panel).getByRole('button', { name: 'Vytvoriť účet' }));
    expect((await within(panel).findByRole('alert')).textContent).toBe('Administrátor s týmto menom už existuje');
    expect((within(panel).getByLabelText('Používateľské meno') as HTMLInputElement).value).toBe('newadmin');

    await user.click(within(panel).getByRole('button', { name: 'Vytvoriť účet' }));
    expect(api.createAdminAccount).toHaveBeenLastCalledWith({ username: 'newadmin', password: 'a-long-password-123' });
    expect((await screen.findByRole('status')).textContent).toBe('Účet newadmin bol vytvorený.');
    expect(api.listAdminAccounts).toHaveBeenCalledTimes(2);
  });
});
