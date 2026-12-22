// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AdminLoginPage } from '@admin/pages/AdminLoginPage/AdminLoginPage';

const { login } = vi.hoisted(() => ({ login: vi.fn() }));
vi.mock('@admin/context/AdminAuthContext', () => ({ useAdminAuth: () => ({ admin: null, login }) }));

afterEach(cleanup);

it.each([
  ['wrong credentials', Object.assign(new Error('x'), { status: 401 }), 'Neplatné prihlasovacie údaje'],
  ['too many attempts', Object.assign(new Error('x'), { status: 429 }), 'Priveľa pokusov o prihlásenie. Skúste to znova o 15 minút.'],
  ['a server that does not answer', new TypeError('Failed to fetch'), 'Server neodpovedá. Skúste to znova o chvíľu.'],
])('names the real reason after %s', async (_name, error, text) => {
  login.mockRejectedValueOnce(error);
  const user = userEvent.setup();
  render(<MemoryRouter><AdminLoginPage /></MemoryRouter>);
  await user.type(screen.getByLabelText('Používateľské meno'), 'op');
  await user.type(screen.getByLabelText('Heslo'), 'correct-password');
  await user.click(screen.getByRole('button', { name: 'Prihlásiť sa' }));
  expect((await screen.findByRole('alert')).textContent).toBe(text);
});
