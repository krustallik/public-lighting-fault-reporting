import { Router } from 'express';
import { logAdminActivity } from '../services/adminActivity.service.js';
import type { AppSettingsService } from '../services/appSettings.service.js';
import type { MailHealth } from '../services/emailVerification/emailVerificationProvider.js';
import type { SmsHealth } from '../services/emailVerification/smsVerificationProvider.js';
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

export interface VerificationHealthOptions {
  smsConfigured?: boolean;
  checkMailHealth?: () => Promise<MailHealth>;
  checkSmsHealth?: () => Promise<SmsHealth>;
}

function readBooleanBody(body: unknown): boolean {
  if (
    body === null ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length !== 1 ||
    typeof (body as { enabled?: unknown }).enabled !== 'boolean'
  ) {
    throw new AppError(400, 'Telo požiadavky musí byť presne { "enabled": boolean }.');
  }
  return (body as { enabled: boolean }).enabled;
}

/** Admin-only runtime switches. The caller mounts it behind the admin session guard. */
export function createAdminSettingsRouter(
  settings: AppSettingsService,
  mailConfigured: boolean,
  forwarding: ForwardingSettingOptions = { allowed: false, target: '' },
  verification: VerificationHealthOptions = {},
): Router {
  const router = Router();
  const smsConfigured = verification.smsConfigured ?? false;
  const audit = forwarding.audit ?? logAdminActivity;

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
      await audit(
        request.admin?.id ?? null,
        body.enabled ? 'ausemio_forwarding_enabled' : 'ausemio_forwarding_disabled',
        'app_setting',
        null,
        {},
      );
      response.json({ success: true, data: await forwardingState() });
    }),
  );

  const emailState = async () => ({ enabled: await settings.getEmailVerificationEnabled(), mailConfigured });
  const phoneState = async () => ({ enabled: await settings.getPhoneVerificationEnabled(), smsConfigured });

  router.get(
    '/contact-verification',
    asyncHandler(async (_request, response) => {
      const [emailEnabled, phoneEnabled, mailHealth, smsHealth] = await Promise.all([
        settings.getEmailVerificationEnabled(),
        settings.getPhoneVerificationEnabled(),
        mailConfigured && verification.checkMailHealth ? verification.checkMailHealth() : Promise.resolve(null),
        smsConfigured && verification.checkSmsHealth ? verification.checkSmsHealth() : Promise.resolve(null),
      ]);
      response.json({
        success: true,
        data: {
          email: { enabled: emailEnabled, configured: mailConfigured, health: mailHealth },
          phone: { enabled: phoneEnabled, configured: smsConfigured, health: smsHealth },
        },
      });
    }),
  );

  router.get(
    '/email-verification',
    asyncHandler(async (_request, response) => {
      response.json({ success: true, data: await emailState() });
    }),
  );

  router.put(
    '/email-verification',
    asyncHandler(async (request, response) => {
      const enabled = readBooleanBody(request.body);
      await settings.setEmailVerificationEnabled(enabled, { mailConfigured });
      if (request.admin?.id) {
        await audit(request.admin.id, 'email_verification_changed', 'app_setting', null, { enabled });
      }
      response.json({ success: true, data: await emailState() });
    }),
  );

  router.get(
    '/phone-verification',
    asyncHandler(async (_request, response) => {
      response.json({ success: true, data: await phoneState() });
    }),
  );

  router.put(
    '/phone-verification',
    asyncHandler(async (request, response) => {
      const enabled = readBooleanBody(request.body);
      await settings.setPhoneVerificationEnabled(enabled, { smsConfigured });
      if (request.admin?.id) {
        await audit(request.admin.id, 'phone_verification_changed', 'app_setting', null, { enabled });
      }
      response.json({ success: true, data: await phoneState() });
    }),
  );

  return router;
}
