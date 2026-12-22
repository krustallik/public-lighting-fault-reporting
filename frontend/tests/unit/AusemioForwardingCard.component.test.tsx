// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AusemioForwardingCard } from '@admin/components/AusemioForwardingCard/AusemioForwardingCard';
import { AdminLayout } from '@admin/components/AdminLayout/AdminLayout';

const { getAusemioForwardingSetting, setAusemioForwardingSetting } = vi.hoisted(() => ({
  getAusemioForwardingSetting: vi.fn(),
  setAusemioForwardingSetting: vi.fn(),
}));
vi.mock('@admin/services/adminApi', () => ({ adminApi: { getAusemioForwardingSetting, setAusemioForwardingSetting } }));
vi.mock('@admin/context/AdminAuthContext', () => ({ useAdminAuth: () => ({ admin: null, logout: vi.fn() }) }));

const target = 'https://city.test/public_issues';
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;

beforeEach(() => {
  getAusemioForwardingSetting.mockResolvedValue({ enabled: false, allowed: true, target });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AusemioForwardingCard', () => {
  it('turns on only after the explanation and the typed word', async () => {
    setAusemioForwardingSetting.mockResolvedValue({ enabled: true, allowed: true, target });
    const user = userEvent.setup();
    render(<AusemioForwardingCard />);
    await user.click(await screen.findByRole('button', { name: 'Zapnúť odosielanie…' }));
    expect(screen.getByText(target)).toBeTruthy();
    await user.click(button('Rozumiem, pokračovať'));
    expect(button('Zapnúť odosielanie').disabled).toBe(true);
    await user.type(screen.getByRole('textbox'), 'odoslat{Enter}');
    expect(button('Zapnúť odosielanie').disabled).toBe(true);
    expect(setAusemioForwardingSetting).not.toHaveBeenCalled();
    await user.clear(screen.getByRole('textbox'));
    await user.type(screen.getByRole('textbox'), 'ODOSLAT');
    await user.click(button('Zapnúť odosielanie'));
    expect(setAusemioForwardingSetting).toHaveBeenCalledWith(true, 'ODOSLAT');
    expect(await screen.findByText('Zapnuté')).toBeTruthy();
  });

  it('forgets the typed word when cancelled', async () => {
    const user = userEvent.setup();
    render(<AusemioForwardingCard />);
    for (let round = 0; round < 2; round += 1) {
      await user.click(await screen.findByRole('button', { name: 'Zapnúť odosielanie…' }));
      await user.click(button('Rozumiem, pokračovať'));
      expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('');
      await user.type(screen.getByRole('textbox'), 'ODOSLAT');
      await user.click(button('Zrušiť'));
    }
    expect(setAusemioForwardingSetting).not.toHaveBeenCalled();
  });

  it('cannot be started on a server without the permission', async () => {
    getAusemioForwardingSetting.mockResolvedValue({ enabled: false, allowed: false, target });
    render(<AusemioForwardingCard />);
    expect(((await screen.findByRole('button', { name: 'Zapnúť odosielanie…' })) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText('Zapnúť sa dá až vtedy, keď to povolí správca servera.')).toBeTruthy();
  });

  it('stays off and shows the reason when the server refuses', async () => {
    setAusemioForwardingSetting.mockRejectedValue(new Error('Odosielanie nie je povolené.'));
    const user = userEvent.setup();
    render(<AusemioForwardingCard />);
    await user.click(await screen.findByRole('button', { name: 'Zapnúť odosielanie…' }));
    await user.click(button('Rozumiem, pokračovať'));
    await user.type(screen.getByRole('textbox'), 'ODOSLAT{Enter}');
    expect((await screen.findByRole('alert')).textContent).toContain('nie je povolené');
    expect(screen.getByText('Vypnuté')).toBeTruthy();
  });

  it('offers no switch when its state is unknown', async () => {
    getAusemioForwardingSetting.mockRejectedValue(new Error('offline'));
    render(<AusemioForwardingCard />);
    expect((await screen.findByRole('alert')).textContent).toBe('Nastavenie odosielania sa nepodarilo načítať');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('warns on every admin page while on, and one click turns it off everywhere', async () => {
    getAusemioForwardingSetting.mockResolvedValue({ enabled: true, allowed: true, target });
    setAusemioForwardingSetting.mockResolvedValue({ enabled: false, allowed: true, target });
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AdminLayout />
        <AusemioForwardingCard />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Odosielanie do AUSEMIO je zapnuté.')).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: 'Vypnúť odosielanie' }));
    expect(setAusemioForwardingSetting).toHaveBeenCalledWith(false, undefined);
    await waitFor(() => expect(screen.queryByText('Odosielanie do AUSEMIO je zapnuté.')).toBeNull());
  });
});
