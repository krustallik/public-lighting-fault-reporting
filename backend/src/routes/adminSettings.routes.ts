import { Router } from 'express';
import type { AppSettingsService } from '../services/appSettings.service.js';
import { AppError } from '../utils/AppError.js';

/** Admin-only runtime switches. The caller mounts it behind the admin session guard. */
export function createAdminSettingsRouter(settings: AppSettingsService, resendConfigured: boolean): Router {
  const router = Router();
  const state = async () => ({ enabled: await settings.getEmailVerificationEnabled(), resendConfigured });

  router.get('/email-verification', async (_request, response, next) => {
    try {
      response.json({ success: true, data: await state() });
    } catch (error) {
      next(error);
    }
  });

  router.put('/email-verification', async (request, response, next) => {
    try {
      const body: unknown = request.body;
      if (body === null || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).length !== 1 || typeof (body as { enabled?: unknown }).enabled !== 'boolean') {
        throw new AppError(400, 'Telo požiadavky musí byť presne { "enabled": boolean }.');
      }
      await settings.setEmailVerificationEnabled((body as { enabled: boolean }).enabled, { resendConfigured });
      response.json({ success: true, data: await state() });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
