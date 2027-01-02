import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import { createRuntimeConfig } from './config/index.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import healthRoutes from './routes/health.routes.js';
import lightPointsRoutes from './routes/lightPoints.routes.js';
import adminRoutes from './routes/admin.routes.js';
import { createAusemioSubmitter, type AusemioSubmitter } from './integrations/ausemio/ausemioSubmitter.js';
import { createPostgresDeliveryLog } from './integrations/ausemio/deliveryLog.js';
import { createReportUpload, type ReportUploadLimits } from './middleware/reportUpload.js';
import { createReportsRouter } from './routes/reports.routes.js';
import { createProxyTrustPredicate, parseTrustedProxyCidrs } from './security/clientAddress.js';
import { kosiceServiceAreaClassifier } from './domain/serviceArea.js';
import { createAdminCsrfGuard, createHostBoundary } from './middleware/productionRequestBoundary.js';
import { pool } from './db/pool.js';
import { createEmailVerificationRouter } from './routes/emailVerification.routes.js';
import { createPhoneVerificationRouter } from './routes/phoneVerification.routes.js';
import { EmailVerificationCrypto } from './services/emailVerification/emailVerificationCrypto.js';
import type { EmailVerificationProvider } from './services/emailVerification/emailVerificationProvider.js';
import { SmtpEmailVerificationProvider } from './services/emailVerification/emailVerificationProvider.js';
import { EmailVerificationService } from './services/emailVerification/emailVerification.service.js';
import { PhoneVerificationService } from './services/emailVerification/phoneVerification.service.js';
import {
  SevenSmsVerificationProvider,
  type SmsVerificationProvider,
} from './services/emailVerification/smsVerificationProvider.js';
import type { EmailVerificationStore } from './services/emailVerification/types.js';
import { PostgresEmailVerificationStore } from './services/emailVerification/emailVerificationStore.js';
import { PostgresFaultHistoryStore } from './services/faultHistory/faultHistoryStore.js';
import type { FaultHistoryStore } from './services/faultHistory/types.js';
import { createAppSettingsService, type AppSettingsService } from './services/appSettings.service.js';
import { createServiceHealthMonitor, type ServiceHealthMonitor } from './services/serviceHealthMonitor.js';
import { createAdminSettingsRouter } from './routes/adminSettings.routes.js';
import { requireAdmin } from './middleware/requireAdmin.js';

/** Replacements for the parts that reach outside, used by the tests. */
export interface AppOptions {
  serviceAreaClassifier?: typeof kosiceServiceAreaClassifier;
  emailVerificationProvider?: EmailVerificationProvider;
  smsVerificationProvider?: SmsVerificationProvider;
  emailVerificationStore?: EmailVerificationStore;
  faultHistoryStore?: FaultHistoryStore;
  appSettings?: AppSettingsService;
  ausemioSubmitter?: AusemioSubmitter;
  reportUploadLimits?: ReportUploadLimits;
  healthMonitor?: ServiceHealthMonitor;
}

/** Builds the API without starting the database connection or the background work. */
export function createApp(env: Record<string, string | undefined> = process.env, options: AppOptions = {}): Express {
  const runtimeConfig = createRuntimeConfig(env);
  const app = express();
  app.disable('x-powered-by');
  const trustedProxyCidrs = parseTrustedProxyCidrs(runtimeConfig.trustProxyCidrs.join(','));
  app.set('trust proxy', trustedProxyCidrs.length > 0 ? createProxyTrustPredicate(trustedProxyCidrs) : false);

  app.use(cookieParser());
  app.use(express.json());
  app.use('/api', (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', createHostBoundary(runtimeConfig, 'either'));

  app.use('/api', healthRoutes);
  const publicHost = createHostBoundary(runtimeConfig, 'public');
  const adminHost = createHostBoundary(runtimeConfig, 'admin');
  const faultHistoryStore =
    options.faultHistoryStore ??
    new PostgresFaultHistoryStore(pool, options.serviceAreaClassifier ?? kosiceServiceAreaClassifier);
  // The environment flag is only the initial default; the admin switch (app_settings) decides at runtime.
  const appSettings =
    options.appSettings ??
    createAppSettingsService({
      query: pool.query.bind(pool) as typeof pool.query,
      defaultEmailVerificationEnabled: runtimeConfig.emailVerification.enabled,
      defaultPhoneVerificationEnabled: runtimeConfig.phoneVerification.enabled,
    });
  const verificationStore = options.emailVerificationStore ?? new PostgresEmailVerificationStore(pool);
  const verificationCrypto = new EmailVerificationCrypto(runtimeConfig.jwtSecret);
  const { smtp } = runtimeConfig.emailVerification;
  const emailProvider = options.emailVerificationProvider ?? (smtp && new SmtpEmailVerificationProvider(smtp));
  const emailVerificationService =
    emailProvider && new EmailVerificationService(verificationStore, emailProvider, verificationCrypto);
  const { sms } = runtimeConfig.phoneVerification;
  const smsProvider = options.smsVerificationProvider ?? (sms && new SevenSmsVerificationProvider(sms));
  const phoneVerificationService =
    smsProvider && new PhoneVerificationService(verificationStore, smsProvider, verificationCrypto);
  // Without a provider no code can arrive, so none is asked for.
  const isEmailVerificationEnabled = async () =>
    emailVerificationService !== undefined && (await appSettings.getEmailVerificationEnabled());
  const isPhoneVerificationEnabled = async () =>
    phoneVerificationService !== undefined && (await appSettings.getPhoneVerificationEnabled());
  app.use(
    '/api/reports',
    publicHost,
    createEmailVerificationRouter(isEmailVerificationEnabled, emailVerificationService),
  );
  app.use(
    '/api/reports',
    publicHost,
    createPhoneVerificationRouter(isPhoneVerificationEnabled, phoneVerificationService),
  );
  app.use('/api/light-points', publicHost, lightPointsRoutes);
  const { submitUrl, allowed: forwardingAllowed } = runtimeConfig.ausemio;
  app.use(
    '/api/reports',
    publicHost,
    createReportsRouter({
      faultHistory: faultHistoryStore,
      emailVerification: emailVerificationService && {
        isEnabled: isEmailVerificationEnabled,
        consumeSubmissionVerification:
          emailVerificationService.consumeSubmissionVerification.bind(emailVerificationService),
      },
      phoneVerification: phoneVerificationService && {
        isEnabled: isPhoneVerificationEnabled,
        consumeSubmissionVerification:
          phoneVerificationService.consumeSubmissionVerification.bind(phoneVerificationService),
      },
      forwarding: forwardingAllowed
        ? {
            isEnabled: () => appSettings.getAusemioForwardingEnabled(),
            submit: options.ausemioSubmitter ?? createAusemioSubmitter(submitUrl, createPostgresDeliveryLog(pool)),
          }
        : undefined,
      upload: createReportUpload(forwardingAllowed, options.reportUploadLimits),
    }),
  );
  const healthMonitor =
    options.healthMonitor ??
    createServiceHealthMonitor({
      mapTileUrl: runtimeConfig.mapTiles.url,
      alertEmail: runtimeConfig.alerts.email,
      checkMailHealth: emailProvider?.checkHealth?.bind(emailProvider),
      checkSmsHealth: smsProvider?.checkHealth?.bind(smsProvider),
      sendAlertEmail: emailProvider?.sendAlertEmail?.bind(emailProvider),
    });
  app.use(
    '/api/admin/settings',
    adminHost,
    createAdminCsrfGuard(runtimeConfig),
    requireAdmin,
    createAdminSettingsRouter(
      appSettings,
      emailVerificationService !== undefined,
      { allowed: forwardingAllowed, target: submitUrl },
      {
        smsConfigured: phoneVerificationService !== undefined,
        healthMonitor,
      },
    ),
  );
  app.use('/api/admin', adminHost, createAdminCsrfGuard(runtimeConfig), adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
