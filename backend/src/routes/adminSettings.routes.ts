import { Router } from 'express';
import { logAdminActivity } from '../services/adminActivity.service.js';
import type { AppSettingsService } from '../services/appSettings.service.js';
import { AppError } from '../utils/AppError.js';

/** The word the admin types to switch forwarding on. */
const FORWARDING_CONFIRMATION = 'ODOSLAT';

export interface ForwardingSettingOptions {
  /** The server's own permission (`AUSEMIO_LIVE_CONFIRM`). */
  allowed: boolean;
  target: string;
  audit?: typeof logAdminActivity;
}

/** Admin-only runtime switches. The caller mounts it behind the admin session guard. */
export function createAdminSettingsRouter(
  settings: AppSettingsService,
  resendConfigured: boolean,
  forwarding: ForwardingSettingOptions = { allowed: false, target: '' }
): Router {
  const router = Router();
  const forwardingState = async () => ({
    enabled: forwarding.allowed && await settings.getAusemioForwardingEnabled(),
    allowed: forwarding.allowed,
    target: forwarding.target,
  });

  router.get('/ausemio-forwarding', async (_request, response, next) => {
    try {
      response.json({ success: true, data: await forwardingState() });
    } catch (error) {
      next(error);
    }
  });

  router.put('/ausemio-forwarding', async (request, response, next) => {
    try {
      const body = (request.body ?? {}) as { enabled?: unknown; confirmation?: unknown };
      if (typeof body.enabled !== 'boolean' || Array.isArray(body) ||
        Object.keys(body).some((key) => key !== 'enabled' && key !== 'confirmation') ||
        (body.enabled && body.confirmation !== FORWARDING_CONFIRMATION)) {
        throw new AppError(400, `Zapnutie odosielania treba potvrdiť slovom ${FORWARDING_CONFIRMATION}.`);
      }
      await settings.setAusemioForwardingEnabled(body.enabled, { allowed: forwarding.allowed });
      await (forwarding.audit ?? logAdminActivity)(
        request.admin?.id ?? null,
        body.enabled ? 'ausemio_forwarding_enabled' : 'ausemio_forwarding_disabled',
        'app_setting', null, {}
      );
      response.json({ success: true, data: await forwardingState() });
    } catch (error) {
      next(error);
    }
  });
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
