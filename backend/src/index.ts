import { config } from './config/index.js';
import { pool } from './db/pool.js';
import { assertMigrationsCurrent } from './db/migrate.js';
import { createApp } from './app.js';
import { startImportQueueWorker, stopImportQueueWorker } from './services/streetLightsImport/importQueueWorker.js';
import { SmtpEmailVerificationProvider } from './services/emailVerification/emailVerificationProvider.js';
import { PostgresEmailVerificationStore } from './services/emailVerification/emailVerificationStore.js';
import { SevenSmsVerificationProvider } from './services/emailVerification/smsVerificationProvider.js';
import { PostgresFaultHistoryStore } from './services/faultHistory/faultHistoryStore.js';
import { createServiceHealthMonitor } from './services/serviceHealthMonitor.js';

const HOUSEKEEPING_INTERVAL_MS = 15 * 60 * 1000;

/** Work on the database that no request waits for. The codes are deleted even when verification is switched off. */
const emailVerification = new PostgresEmailVerificationStore(pool);
const faultHistory = new PostgresFaultHistoryStore(pool);
const emailProvider = config.emailVerification.smtp && new SmtpEmailVerificationProvider(config.emailVerification.smtp);
const smsProvider = config.phoneVerification.sms && new SevenSmsVerificationProvider(config.phoneVerification.sms);
const healthMonitor = createServiceHealthMonitor({
  mapTileUrl: config.mapTiles.url,
  alertEmail: config.alerts.email,
  checkMailHealth: emailProvider?.checkHealth.bind(emailProvider),
  checkSmsHealth: smsProvider?.checkHealth.bind(smsProvider),
  sendAlertEmail: emailProvider?.sendAlertEmail.bind(emailProvider),
});
const housekeeping: Array<[name: string, run: () => Promise<unknown>]> = [
  ['Email verification cleanup', () => emailVerification.cleanupExpired()],
  ['Submission attempt cleanup', () => faultHistory.cleanupExpiredSubmissionAttempts()],
  ['Recording interrupted deliveries', () => faultHistory.recordInterruptedDeliveries()],
  ['External service health check', () => healthMonitor.checkAll()],
];

async function start(): Promise<void> {
  try {
    await pool.query('SELECT 1');
    await assertMigrationsCurrent(pool);
    for (const [, run] of housekeeping) await run();
    await startImportQueueWorker();
    console.log('Database connection and migration ledger verified');
  } catch {
    console.error('Database connection failed');
    process.exit(1);
  }

  const timer = setInterval(() => {
    for (const [name, run] of housekeeping) run().catch(() => console.error(`${name} failed`));
  }, HOUSEKEEPING_INTERVAL_MS);
  const server = createApp(process.env, {
    ...(emailProvider ? { emailVerificationProvider: emailProvider } : {}),
    ...(smsProvider ? { smsVerificationProvider: smsProvider } : {}),
    healthMonitor,
  }).listen(config.port, () => {
    console.log(`Backend listening on port ${config.port}`);
  });

  const shutdown = async () => {
    clearInterval(timer);
    await stopImportQueueWorker();
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

void start();
