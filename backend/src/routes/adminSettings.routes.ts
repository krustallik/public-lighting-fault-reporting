import { Router } from 'express';
import { logAdminActivity } from '../services/adminActivity.service.js';
import type { AppSettingsService } from '../services/appSettings.service.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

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
  mailConfigured: boolean,
  forwarding: ForwardingSettingOptions = { allowed: false, target: '' },
): Router {
  const router = Router();
  const forwardingState = async () => ({
    enabled: forwarding.allowed && (await settings.getAusemioForwardingEnabled()),
    allowed: forwarding.allowed,
    target: forwarding.target,
  });

  router.get(
    '/ausemio-forwarding',
    asyncHandler(async (_request, response) => {
      response.json({ success: true, data: await forwardingState() });
    }),
  );

  router.put(
    '/ausemio-forwarding',
    asyncHandler(async (request, response) => {
      const body = (request.body ?? {}) as { enabled?: unknown; confirmation?: unknown };
      if (
        typeof body.enabled !== 'boolean' ||
        Array.isArray(body) ||
        Object.keys(body).some((key) => key !== 'enabled' && key !== 'confirmation') ||
        (body.enabled && body.confirmation !== FORWARDING_CONFIRMATION)
      ) {
        throw new AppError(400, `Zapnutie odosielania treba potvrdiť slovom ${FORWARDING_CONFIRMATION}.`);
      }
      await settings.setAusemioForwardingEnabled(body.enabled, { allowed: forwarding.allowed });
      await (forwarding.audit ?? logAdminActivity)(
        request.admin?.id ?? null,
        body.enabled ? 'ausemio_forwarding_enabled' : 'ausemio_forwarding_disabled',
        'app_setting',
        null,
        {},
      );
      response.json({ success: true, data: await forwardingState() });
    }),
  );
  const state = async () => ({ enabled: await settings.getEmailVerificationEnabled(), mailConfigured });

  router.get(
    '/email-verification',
    asyncHandler(async (_request, response) => {
      response.json({ success: true, data: await state() });
    }),
  );

  router.put(
    '/email-verification',
    asyncHandler(async (request, response) => {
      const body: unknown = request.body;
      if (
        body === null ||
        typeof body !== 'object' ||
        Array.isArray(body) ||
        Object.keys(body).length !== 1 ||
        typeof (body as { enabled?: unknown }).enabled !== 'boolean'
      ) {
        throw new AppError(400, 'Telo požiadavky musí byť presne { "enabled": boolean }.');
      }
      await settings.setEmailVerificationEnabled((body as { enabled: boolean }).enabled, { mailConfigured });
      response.json({ success: true, data: await state() });
    }),
  );

  return router;
}
