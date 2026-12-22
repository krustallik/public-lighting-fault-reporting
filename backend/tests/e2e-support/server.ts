import { createServer } from 'node:http';
import { createApp } from '../../src/app.js';
import { assertMigrationsCurrent } from '../../src/db/migrate.js';
import { pool } from '../../src/db/pool.js';
import {
  startImportQueueWorker,
  stopImportQueueWorker,
} from '../../src/services/streetLightsImport/importQueueWorker.js';
import type { VerificationEmail } from '../../src/services/emailVerification/emailVerificationProvider.js';
import { assertDisposableDatabase } from './disposableDatabase.js';

assertDisposableDatabase(process.env);

const port = Number(process.env.PORT ?? 5000);
const emailPort = Number(process.env.EMAIL_E2E_PORT ?? 5001);
const emailTestJwtSecret = Buffer.from([
  19, 203, 44, 91, 7, 166, 230, 51, 116, 9, 189, 64, 233, 18, 143, 78, 91, 4, 172, 225, 36, 105, 252, 11, 147, 55, 204,
  63, 18, 171, 99, 240,
]).toString('base64url');
let latestVerification: VerificationEmail | undefined;
/** Small enough for a test to exceed. */
const reportUploadLimits = { maxFileBytes: 64, maxFiles: 2, maxTotalBytes: 96 };
const publicApp = createApp(process.env, { reportUploadLimits });
const emailVerificationApp = createApp(
  {
    ...process.env,
    EMAIL_VERIFICATION_ENABLED: 'true',
    SMTP_HOST: 'never-used.invalid',
    MAIL_FROM: 'lighting@example.test',
    JWT_SECRET: emailTestJwtSecret,
  },
  {
    reportUploadLimits,
    emailVerificationProvider: {
      async sendVerificationCode(message) {
        latestVerification = message;
      },
    },
  },
);
const server = createServer(publicApp);
const emailVerificationServer = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/__test/email-verification/latest-code') {
    response.setHeader('Cache-Control', 'no-store');
    if (!latestVerification) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ code: latestVerification.code, email: latestVerification.email }));
    return;
  }
  emailVerificationApp(request, response);
});

async function start(): Promise<void> {
  await assertMigrationsCurrent(pool);
  await startImportQueueWorker();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
  await new Promise<void>((resolve, reject) => {
    emailVerificationServer.once('error', reject);
    emailVerificationServer.listen(emailPort, '127.0.0.1', () => resolve());
  });
  process.stdout.write(`E2E_BACKEND_READY ${port},${emailPort}\n`);
}

void start().catch(async () => {
  await pool.end();
  process.exitCode = 1;
});

const shutdown = () => {
  void stopImportQueueWorker().finally(() => {
    const closePublic = new Promise<void>((resolve) => {
      if (server.listening) server.close(() => resolve());
      else resolve();
    });
    const closeEmail = new Promise<void>((resolve) => {
      if (emailVerificationServer.listening) emailVerificationServer.close(() => resolve());
      else resolve();
    });
    void Promise.all([closePublic, closeEmail]).finally(() => {
      void pool.end();
    });
  });
};

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
