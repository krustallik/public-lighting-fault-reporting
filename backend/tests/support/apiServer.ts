import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach } from 'vitest';
import { AUTH_COOKIE, authConfig } from '../../src/config/auth.js';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';

export const seededUsers: string[] = [];
export const seededActivityActors: string[] = [];
export const seededInventory: string[] = [];
export const seededImportFiles: string[] = [];
export const seededSubmissionAttemptIds: string[] = [];
let server: Server | undefined;
export let baseUrl = '';

export async function startApi(useCommittedServiceArea = false): Promise<void> {
  const env = {
    NODE_ENV: 'test',
    JWT_SECRET: authConfig.jwtSecret,
    EMAIL_VERIFICATION_ENABLED: 'false',
  };
  server = createServer(createApp(env, useCommittedServiceArea ? {} : { serviceAreaClassifier: () => 'inside' }));
  await new Promise<void>((resolve, reject) => {
    server?.once('error', reject);
    server?.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function stopApi(): Promise<void> {
  if (!server?.listening) return;
  await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
  server = undefined;
}

export async function createAdmin(): Promise<{ id: number; username: string; password: string }> {
  const username = `coverage-api-${randomUUID()}`;
  const password = 'synthetic-api-password';
  seededUsers.push(username);
  const passwordHash = await bcrypt.hash(password, 4);
  const { rows } = await pool.query<{ id: number }>(
    'INSERT INTO admins (username, password_hash, full_name) VALUES ($1, $2, $3) RETURNING id',
    [username, passwordHash, 'Synthetic API Admin'],
  );
  return { id: rows[0].id, username, password };
}

export function cookieHeader(response: Response): string {
  const setCookie = response.headers.get('set-cookie') ?? '';
  const values = setCookie.split(/,\s*(?=[^;,]+=)/).map((cookie) => cookie.split(';', 1)[0]);
  const access = values.find((value) => value.startsWith(`${AUTH_COOKIE.access}=`));
  const refresh = values.find((value) => value.startsWith(`${AUTH_COOKIE.refresh}=`));
  return [access, refresh].filter(Boolean).join('; ');
}

/** Stops the API after every test and removes everything the test created. */
export function cleanUpAfterEachTest(): void {
  afterEach(async () => {
    await stopApi();
    if (seededSubmissionAttemptIds.length) {
      const attempts = seededSubmissionAttemptIds.splice(0);
      await pool.query(
        `DELETE FROM fault_report_history
        WHERE id IN (SELECT history_id FROM report_submission_attempts WHERE attempt_id = ANY($1::uuid[]))`,
        [attempts],
      );
      await pool.query('DELETE FROM report_submission_attempts WHERE attempt_id = ANY($1::uuid[])', [attempts]);
    }
    if (seededImportFiles.length) {
      await pool.query('DELETE FROM import_batches WHERE filename = ANY($1::text[])', [seededImportFiles.splice(0)]);
    }
    if (seededUsers.length) {
      await pool.query('DELETE FROM admin_activity_logs WHERE actor_username_snapshot = ANY($1::text[])', [
        seededUsers,
      ]);
    }
    if (seededActivityActors.length) {
      await pool.query('DELETE FROM admin_activity_logs WHERE actor_username_snapshot = ANY($1::text[])', [
        seededActivityActors.splice(0),
      ]);
    }
    if (seededInventory.length) {
      await pool.query(
        `DELETE FROM fault_report_history WHERE light_point_id IN
        (SELECT id FROM light_points WHERE inventory_number = ANY($1::text[]))`,
        [seededInventory],
      );
      await pool.query('DELETE FROM light_points WHERE inventory_number = ANY($1::text[])', [
        seededInventory.splice(0),
      ]);
    }
    if (seededUsers.length) {
      await pool.query('DELETE FROM admins WHERE username = ANY($1::text[])', [seededUsers.splice(0)]);
    }
  });
}
