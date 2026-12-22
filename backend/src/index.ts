import './standardEntrypointGuard.js';
import { config } from './config/index.js';
import { pool } from './db/pool.js';
import { assertMigrationsCurrent } from './db/migrate.js';
import { createApp } from './app.js';
import { startImportQueueWorker, stopImportQueueWorker } from './services/importQueueWorker.service.js';
import { PostgresEmailVerificationStore } from './services/emailVerificationStore.js';
import { PostgresFaultHistoryStore } from './services/faultReportHistory.service.js';

const app = createApp(process.env);

async function start(): Promise<void> {
  let server: ReturnType<typeof app.listen> | undefined;
  let emailVerificationCleanup: NodeJS.Timeout | undefined;
  let submissionAttemptCleanup: NodeJS.Timeout | undefined;
  try {
    await pool.query('SELECT 1');
    await assertMigrationsCurrent(pool);
    // Retention is database housekeeping, independent of whether new verification
    // requests are currently enabled. This also drains old digests after a flag-off.
    const emailVerificationStore = new PostgresEmailVerificationStore(pool);
    await emailVerificationStore.cleanupExpired();
    emailVerificationCleanup = setInterval(() => {
      void emailVerificationStore.cleanupExpired().catch(() => console.error('Email verification cleanup failed'));
    }, 15 * 60 * 1000);
    emailVerificationCleanup.unref();
    const faultHistoryStore = new PostgresFaultHistoryStore(pool);
    await faultHistoryStore.cleanupExpiredSubmissionAttempts();
    await faultHistoryStore.recordInterruptedDeliveries();
    submissionAttemptCleanup = setInterval(() => {
      void faultHistoryStore.cleanupExpiredSubmissionAttempts().catch(() => console.error('Submission attempt cleanup failed'));
      void faultHistoryStore.recordInterruptedDeliveries().catch(() => console.error('Recording interrupted deliveries failed'));
    }, 15 * 60 * 1000);
    submissionAttemptCleanup.unref();
    await startImportQueueWorker();
    console.log('Database connection and migration ledger verified');
  } catch {
    console.error('Database connection failed');
    process.exit(1);
  }

  server = app.listen(config.port, () => {
    console.log(`Backend listening on port ${config.port}`);
  });

  const shutdown = async () => {
    if (emailVerificationCleanup) clearInterval(emailVerificationCleanup);
    if (submissionAttemptCleanup) clearInterval(submissionAttemptCleanup);
    await stopImportQueueWorker();
    if (server?.listening) await new Promise<void>((resolve) => server!.close(() => resolve()));
    await pool.end();
  };
  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });
}

start();
