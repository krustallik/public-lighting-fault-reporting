import { Router, type NextFunction, type Request, type Response } from 'express';
import { changeAdminPassword, deleteAdmin, listAdmins, provisionAdmin } from '../services/adminAccount.service.js';
import { AppError } from '../utils/AppError.js';

const router = Router();

function requireMainAdmin(request: Request, _response: Response, next: NextFunction): void {
  next(request.admin?.isMain ? undefined : new AppError(403, 'Účty spravuje iba prvý administrátor'));
}

function accountId(request: Request): number {
  const id = Number(request.params.id);
  if (!/^\d{1,10}$/.test(request.params.id) || id < 1 || id > 2_147_483_647) throw new AppError(404, 'Administrátor sa nenašiel');
  return id;
}

router.post('/', async (request, response, next) => {
  try {
    const { username, password, fullName } = (request.body ?? {}) as Record<string, unknown>;
    if (typeof username !== 'string' || typeof password !== 'string' || (fullName !== undefined && typeof fullName !== 'string')) {
      throw new AppError(400, 'Neplatné údaje administrátora');
    }
    const created = await provisionAdmin({ username, password, ...(fullName === undefined ? {} : { fullName }) }, request.admin!);
    response.status(201).json({ success: true, data: created });
  } catch (error) {
    next(error);
  }
});

router.get('/', requireMainAdmin, async (_request, response, next) => {
  try {
    response.json({ success: true, data: await listAdmins() });
  } catch (error) {
    next(error);
  }
});

router.put('/:id/password', requireMainAdmin, async (request, response, next) => {
  try {
    const password = (request.body as { password?: unknown } | undefined)?.password;
    if (typeof password !== 'string') throw new AppError(400, 'Zadajte nové heslo');
    await changeAdminPassword(accountId(request), password, request.admin!);
    response.json({ success: true, data: null });
  } catch (error) {
    next(error);
  }
});

router.delete('/:id', requireMainAdmin, async (request, response, next) => {
  try {
    await deleteAdmin(accountId(request), request.admin!);
    response.json({ success: true, data: null });
  } catch (error) {
    next(error);
  }
});

export default router;
