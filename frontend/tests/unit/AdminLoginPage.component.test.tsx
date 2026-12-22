// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AdminApiError } from '@admin/services/adminHttp';
import { AdminLoginPage } from '@admin/pages/AdminLoginPage/AdminLoginPage';

const { login } = vi.hoisted(() => ({ login: vi.fn() }));
vi.mock('@admin/context/AdminAuthContext', () => ({ useAdminAuth: () => ({ admin: null, login }) }));

afterEach(cleanup);

it.each([
  ['wrong credentials', new AdminApiError('x', 401), 'Nesprávne používateľské meno alebo heslo.'],
  ['too many attempts', new AdminApiError('x', 429), 'Priveľa pokusov o prihlásenie. Skúste to znova o 15 minút.'],
  [
    'a server that does not answer',
    new AdminApiError('Server je dočasne nedostupný.', 503),
    'Server je dočasne nedostupný.',
  ],
])('names the real reason after %s', async (_name, error, text) => {
  login.mockRejectedValueOnce(error);
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <AdminLoginPage />
    </MemoryRouter>,
  );
  await user.type(screen.getByLabelText('Používateľské meno'), 'op');
  await user.type(screen.getByLabelText('Heslo'), 'correct-password');
  await user.click(screen.getByRole('button', { name: 'Prihlásiť sa' }));
  expect((await screen.findByRole('alert')).textContent).toBe(text);
});
