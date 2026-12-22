import express, { type Express } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { createRuntimeConfig } from './config/index.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import healthRoutes from './routes/health.routes.js';
import lightPointsRoutes from './routes/lightPoints.routes.js';
import adminRoutes from './routes/admin.routes.js';
import {
  createAusemioSubmitter,
  createPostgresIntegrationLogSink,
  type AusemioSubmitter,
} from './integrations/ausemio/ausemioSubmitter.js';
import { mountLocalTestSubmitRoutes, type ReportForwarding } from './routes/ausemioTest.routes.js';
import { createProxyTrustPredicate, parseTrustedProxyCidrs } from './security/clientAddress.js';
import { kosiceServiceAreaClassifier } from './domain/serviceArea.js';
import { createAdminCsrfGuard, createHostBoundary } from './middleware/productionRequestBoundary.js';
import { pool } from './db/pool.js';
import { createEmailVerificationRouter } from './routes/emailVerification.routes.js';
import { EmailVerificationCrypto } from './services/emailVerificationCrypto.js';
import type { EmailVerificationProvider } from './services/emailVerificationProvider.js';
import { ResendEmailVerificationProvider } from './services/emailVerificationProvider.js';
import { EmailVerificationService } from './services/emailVerification.service.js';
import type { EmailVerificationStore } from './services/emailVerificationStore.js';
import { PostgresEmailVerificationStore } from './services/emailVerificationStore.js';
import { PostgresFaultHistoryStore, type FaultHistoryStore } from './services/faultReportHistory.service.js';
import { createAppSettingsService, type AppSettingsService } from './services/appSettings.service.js';
import { createAdminSettingsRouter } from './routes/adminSettings.routes.js';
import { requireAdmin } from './middleware/requireAdmin.js';

export interface AppOptions {
  serviceAreaClassifier?: typeof kosiceServiceAreaClassifier;
  /** Test-only seam. Production uses the configured Resend adapter. */
  emailVerificationProvider?: EmailVerificationProvider;
  /** Test seam for isolated persistence tests. Production uses the runtime PostgreSQL pool. */
  emailVerificationStore?: EmailVerificationStore;
  /** Test seam for local metadata-only report history. */
  faultHistoryStore?: FaultHistoryStore;
  /** Test seam for the DB-backed runtime settings (the email-verification switch). */
  appSettings?: AppSettingsService;
  /** Test seam for the dry-run log. Production builds it from REPORT_SUBMISSION_MODE=ausemio-dry-run. */
  ausemioSubmitter?: AusemioSubmitter;
  /** Test seam for the real send that the admin switch turns on. */
  ausemioLiveSubmitter?: AusemioSubmitter;
}

/** Build the active API surface without starting database or background services. */
export function createApp(
  env: Record<string, string | undefined> = process.env,
  options: AppOptions = {}
): Express {
  const runtimeConfig = createRuntimeConfig(env);
  const app = express();
  const trustedProxyCidrs = parseTrustedProxyCidrs(runtimeConfig.trustProxyCidrs.join(','));
  app.set('trust proxy', trustedProxyCidrs.length > 0
    ? createProxyTrustPredicate(trustedProxyCidrs)
    : false);

  if (runtimeConfig.nodeEnv !== 'production') {
    app.use(cors({ origin: runtimeConfig.corsOrigin, credentials: true }));
  }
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
  const faultHistoryStore = options.faultHistoryStore ?? new PostgresFaultHistoryStore(
    pool,
    options.serviceAreaClassifier ?? kosiceServiceAreaClassifier
  );
  // The environment flag is only the initial default; the admin switch (app_settings) decides at runtime.
  const appSettings = options.appSettings ?? createAppSettingsService({
    query: pool.query.bind(pool) as typeof pool.query,
    defaultEmailVerificationEnabled: runtimeConfig.emailVerification.enabled,
  });
  const emailVerificationAvailable = Boolean(runtimeConfig.emailVerification.resendApiKey) ||
    runtimeConfig.emailVerification.enabled || options.emailVerificationProvider !== undefined;
  const emailVerificationService = emailVerificationAvailable
    ? new EmailVerificationService(
      options.emailVerificationStore ?? new PostgresEmailVerificationStore(pool),
      options.emailVerificationProvider ?? new ResendEmailVerificationProvider(
        runtimeConfig.emailVerification.resendApiKey,
        runtimeConfig.emailVerification.resendFromEmail
      ),
      new EmailVerificationCrypto(runtimeConfig.jwtSecret)
    )
    : undefined;
  const isEmailVerificationEnabled = () => appSettings.getEmailVerificationEnabled();
  app.use(
    '/api/reports',
    publicHost,
    createEmailVerificationRouter(isEmailVerificationEnabled, emailVerificationService)
  );
  app.use('/api/light-points', publicHost, lightPointsRoutes);
  const mode = runtimeConfig.reportSubmissionMode;
  const ausemioSubmitter = options.ausemioSubmitter ?? (mode === 'ausemio-dry-run'
    ? createAusemioSubmitter(mode, runtimeConfig.ausemioSubmit, fetch, createPostgresIntegrationLogSink(pool))
    : undefined);
  const forwardingAllowed = runtimeConfig.ausemioSubmit.liveConfirm !== '' && mode !== 'disabled';
  const forwarding: ReportForwarding | undefined = forwardingAllowed ? {
    isEnabled: () => appSettings.getAusemioForwardingEnabled(),
    submitter: options.ausemioLiveSubmitter
      ?? createAusemioSubmitter('ausemio-live', runtimeConfig.ausemioSubmit, fetch, createPostgresIntegrationLogSink(pool)),
  } : undefined;
  const submitMounted = mountLocalTestSubmitRoutes(
    app, env, emailVerificationService, faultHistoryStore, isEmailVerificationEnabled, ausemioSubmitter, forwarding
  ) !== undefined;
  // The public form asks this to word its notice and consent correctly.
  app.get('/api/reports/submission/status', publicHost, async (_request, response, next) => {
    try {
      response.json({ forwarding: submitMounted && forwarding !== undefined && await forwarding.isEnabled() });
    } catch (error) {
      next(error);
    }
  });
  app.use(
    '/api/admin/settings',
    adminHost,
    createAdminCsrfGuard(runtimeConfig),
    requireAdmin,
    createAdminSettingsRouter(appSettings, emailVerificationAvailable, {
      allowed: forwardingAllowed,
      target: runtimeConfig.ausemioSubmit.url,
    })
  );
  app.use('/api/admin', adminHost, createAdminCsrfGuard(runtimeConfig), adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
