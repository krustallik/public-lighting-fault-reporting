import { createServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../src/db/pool.js';
import {
  DEFAULT_LOCAL_TEST_UPLOAD_LIMITS,
  isLocalTestSubmitEnabled,
  isProductionLocalPersistenceEnabled,
  mountLocalTestSubmitRoutes,
  type LocalTestUploadStorage,
} from '../../src/routes/ausemioTest.routes.js';
import type { AusemioSubmitter } from '../../src/integrations/ausemio/ausemioSubmitter.js';
import type { EmailVerificationService } from '../../src/services/emailVerification.service.js';
import { buildOperatorAdditionalInfo, type FaultHistoryStore, type FaultHistorySubmissionInput } from '../../src/services/faultReportHistory.service.js';
import type { PoolClient } from 'pg';
import { ReportTargetError } from '../../src/domain/reportTarget.js';

vi.mock('../../src/db/pool.js', () => ({
  pool: { query: vi.fn() },
}));

const BASE_FIELDS = {
  'properties[vyber_sluzby]': '2',
  'properties[tel_cislo]': '+421900000001',
  email: 'resident@example.test',
  locale: 'sk',
  lightPointId: '77',
  submissionAttemptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
};

const fakeFaultHistory: FaultHistoryStore = {
  async recordSubmission(_input, authorize) {
    if (authorize && !await authorize({ query: vi.fn() } as unknown as PoolClient)) {
      return { authorized: false };
    }
    return { authorized: true, automaticNotes: [] };
  },
  async listHistory() { return { items: [], total: 0 }; },
};

interface LocalTestEchoBody {
  status?: string;
  filesReceived?: number;
  receiptId?: string;
  error?: { code?: string };
}

let server: Server;
let baseUrl: string;
let storage: LocalTestUploadStorage | undefined;

async function startServer(
  env: Record<string, string | undefined> = {
    NODE_ENV: 'test',
    LOCAL_TEST_SUBMIT_ENABLED: 'true',
  },
  emailVerification?: Pick<EmailVerificationService, 'consumeSubmissionVerification'>,
  faultHistory: FaultHistoryStore = fakeFaultHistory,
  isEmailVerificationEnabled?: () => Promise<boolean>,
  submitter?: AusemioSubmitter
): Promise<void> {
  const app = express();
  storage = mountLocalTestSubmitRoutes(app, env, emailVerification, faultHistory, isEmailVerificationEnabled, submitter);
  server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
}

async function stopServer(): Promise<void> {
  if (!server?.listening) return;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function createForm(
  fields: Record<string, string> = {},
  files: Array<{ name: string; bytes: number }> = []
): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...BASE_FIELDS, ...fields })) {
    form.append(key, value);
  }
  for (const file of files) {
    form.append(
      'files[]',
      new Blob([new Uint8Array(file.bytes)], { type: 'application/octet-stream' }),
      file.name
    );
  }
  return form;
}

async function postForm(form: FormData): Promise<Response> {
  return fetch(`${baseUrl}/api/dev/ausemio-test-submit`, { method: 'POST', body: form });
}

async function postHostedForm(form: FormData): Promise<Response> {
  return fetch(`${baseUrl}/api/reports/local-submit`, { method: 'POST', body: form });
}

function startHeldFileUpload(fileName: string, initialBytes: number) {
  const boundary = `local-test-concurrency-${fileName}`;
  const request = httpRequest(new URL(`${baseUrl}/api/dev/ausemio-test-submit`), {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
  });
  const response = new Promise<{ status: number; body: LocalTestEchoBody }>((resolve, reject) => {
    request.once('error', reject);
    request.once('response', (incoming) => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
      incoming.once('error', reject);
      incoming.once('end', () => {
        try {
          resolve({
            status: incoming.statusCode ?? 0,
            body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as LocalTestEchoBody,
          });
        } catch (error) {
          reject(error);
        }
      });
    });
  });

  for (const [key, value] of Object.entries(BASE_FIELDS)) {
    request.write(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`);
  }
  request.write(
    `--${boundary}\r\nContent-Disposition: form-data; name="files[]"; filename="${fileName}"\r\nContent-Type: application/x-synthetic\r\n\r\n`
  );
  request.write(Buffer.alloc(initialBytes, 1));

  return {
    response,
    finish: () => request.end(Buffer.from(`\r\n--${boundary}--\r\n`)),
  };
}

async function waitForActiveRequests(expected: number): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (storage?.activeRequests === expected) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for ${expected} active local-test requests.`);
}

async function errorCode(response: Response): Promise<string | undefined> {
  const body = (await response.json()) as LocalTestEchoBody;
  return body.error?.code;
}

beforeEach(async () => {
  vi.mocked(pool.query).mockClear();
  await startServer();
});

afterEach(async () => {
  await stopServer();
  vi.restoreAllMocks();
});

describe('local test endpoint gate', () => {
  it('requires development/test NODE_ENV and an explicit true flag', () => {
    expect(isLocalTestSubmitEnabled({ NODE_ENV: 'development' })).toBe(false);
    expect(isLocalTestSubmitEnabled({ NODE_ENV: 'production', LOCAL_TEST_SUBMIT_ENABLED: 'true' }))
      .toBe(false);
    expect(isLocalTestSubmitEnabled({ NODE_ENV: 'test', LOCAL_TEST_SUBMIT_ENABLED: 'false' }))
      .toBe(false);
    expect(isLocalTestSubmitEnabled({ NODE_ENV: 'development', LOCAL_TEST_SUBMIT_ENABLED: 'true' }))
      .toBe(true);
    expect(isLocalTestSubmitEnabled({ NODE_ENV: 'test', LOCAL_TEST_SUBMIT_ENABLED: 'true' }))
      .toBe(true);
    expect(isProductionLocalPersistenceEnabled({ NODE_ENV: 'production', REPORT_SUBMISSION_MODE: 'local-persistence' }))
      .toBe(true);
    expect(isProductionLocalPersistenceEnabled({ NODE_ENV: 'production', LOCAL_TEST_SUBMIT_ENABLED: 'true' }))
      .toBe(false);
    expect(isProductionLocalPersistenceEnabled({ NODE_ENV: 'development', REPORT_SUBMISSION_MODE: 'local-persistence' }))
      .toBe(false);
  });

  it('does not mount in production even when the flag is true', async () => {
    await stopServer();
    await startServer({ NODE_ENV: 'production', LOCAL_TEST_SUBMIT_ENABLED: 'true' });
    const response = await postForm(createForm());
    expect(response.status).toBe(404);
    expect(storage).toBeUndefined();
  });

  it('does not mount when the opt-in flag is unset', async () => {
    await stopServer();
    await startServer({ NODE_ENV: 'development' });
    const response = await postForm(createForm());
    expect(response.status).toBe(404);
    expect(storage).toBeUndefined();
  });

  it('mounts only the same server-side persistence path in production and requires verification', async () => {
    await stopServer();
    const productionEnv = {
      NODE_ENV: 'production',
      LOCAL_TEST_SUBMIT_ENABLED: 'false',
      REPORT_SUBMISSION_MODE: 'local-persistence',
    };
    // Verification is a runtime switch now: mounting without a service is allowed (switch simply off).
    expect(() => mountLocalTestSubmitRoutes(express(), productionEnv, undefined, fakeFaultHistory)).not.toThrow();

    const consumeSubmissionVerification = vi.fn(async () => true);
    await startServer(productionEnv, { consumeSubmissionVerification }, fakeFaultHistory);
    const response = await postHostedForm(createForm({
      emailVerificationIntentId: 'b38c64e2-ec03-4d60-8046-7a64673bc4d1',
      emailVerificationToken: 'synthetic-capability-token',
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true, status: 'locally_recorded', duplicate: false, forwarded: false, filesReceived: 0, receiptId: BASE_FIELDS.submissionAttemptId,
    });
    expect(consumeSubmissionVerification).toHaveBeenCalledOnce();
    expect((await postForm(createForm())).status).toBe(404);
  });
});

describe('email-verification switch is read per submission', () => {
  const intent = { emailVerificationIntentId: 'b38c64e2-ec03-4d60-8046-7a64673bc4d1', emailVerificationToken: 'synthetic-capability-token' };

  it('follows the live flag without a restart and never consumes an intent while it is off', async () => {
    await stopServer();
    let enabled = true;
    const consumeSubmissionVerification = vi.fn(async () => true);
    await startServer(undefined, { consumeSubmissionVerification }, fakeFaultHistory, async () => enabled);

    // On: a submission without a verified intent is rejected.
    const rejected = await postForm(createForm());
    expect(rejected.status).toBe(403);
    expect(((await rejected.json()) as LocalTestEchoBody).error?.code).toBe('EMAIL_VERIFICATION_REQUIRED');
    // On: a valid intent is consumed.
    expect((await postForm(createForm(intent))).status).toBe(200);
    expect(consumeSubmissionVerification).toHaveBeenCalledTimes(1);

    // Off: the same intent-less payload now succeeds, and a stale intent from before the flip is ignored, not a crash.
    enabled = false;
    expect((await postForm(createForm())).status).toBe(200);
    const stale = await postForm(createForm(intent));
    expect(stale.status).toBe(200);
    expect(consumeSubmissionVerification).toHaveBeenCalledTimes(1);

    // Back on: enforced again immediately.
    enabled = true;
    expect((await postForm(createForm())).status).toBe(403);
  });

  it('fails the submission cleanly when the flag cannot be read', async () => {
    await stopServer();
    await startServer(undefined, { consumeSubmissionVerification: vi.fn(async () => true) }, fakeFaultHistory, async () => {
      throw new Error('settings unavailable');
    });
    const response = await postForm(createForm());
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(storage?.activeRequests).toBe(0);
  });
});

describe('guarded AUSEMIO submitter wiring', () => {
  const productionEnv = { NODE_ENV: 'production', LOCAL_TEST_SUBMIT_ENABLED: 'false', REPORT_SUBMISSION_MODE: 'ausemio-dry-run' };
  const lamp = { lightPointId: 77, inventoryNumber: 'SOL 001, Aténska', latitude: 48.743176, longitude: 21.26789 };
  const historyWithLamp = (duplicate = false): FaultHistoryStore => ({
    async recordSubmission(_input, _authorize, deliver) {
      const operatorPayload = { serviceCode: 2 as const, lamp, additionalInfo: 'unused' };
      if (!duplicate && deliver && !await deliver(operatorPayload)) return { authorized: true, undelivered: true };
      return { authorized: true, duplicate, automaticNotes: [], operatorPayload };
    },
    async listHistory() { return { items: [], total: 0 }; },
  });

  it('is mounted in production for the AUSEMIO modes and hands the built multipart to the submitter', async () => {
    await stopServer();
    const submit = vi.fn(async (_parts: Array<[string, string | Blob]>) => ({ ok: true, status: null, dryRun: true }));
    await startServer(productionEnv, undefined, historyWithLamp(), async () => false, { submit });

    const response = await postHostedForm(createForm(
      { 'properties[detail_decription]': 'Resident words', 'properties[typ_poruchy]': 'Q' },
      [{ name: 'a.jpg', bytes: 5 }]
    ));
    expect(response.status).toBe(200);
    expect(submit).toHaveBeenCalledTimes(1);
    const parts = submit.mock.calls[0][0] as Array<[string, string | Blob]>;
    expect(parts.map(([key]) => key)).toEqual([
      'properties[vyber_sluzby]', 'properties[detail_decription]', 'properties[typ_poruchy]',
      'properties[tel_cislo]', 'files[]', 'email', 'locale',
    ]);
    const description = parts.find(([key]) => key === 'properties[detail_decription]')?.[1];
    expect(description).toBe('Resident words\n\n— Automaticky doplnené aplikáciou —\nID stožiara: SOL 001, Aténska\nSúradnice: 48.743176, 21.267890');
    const file = parts.find(([key]) => key === 'files[]')?.[1] as Blob;
    expect(file.size).toBe(5);
    // The live send must keep the resident's file name and type, or AUSEMIO receives an anonymous blob.
    expect(file).toBeInstanceOf(File);
    expect((file as File).name).toBe('a.jpg');
    expect(file.type).toBe('application/octet-stream');
    // Not one of ours may leak: the lamp row id and the attempt id never go to AUSEMIO.
    expect(JSON.stringify(parts.map(([key]) => key))).not.toMatch(/lightPointId|submissionAttemptId/);
  });

  it('does not resend a duplicate attempt, and does not expose an upstream failure detail', async () => {
    await stopServer();
    const submit = vi.fn(async () => ({ ok: true, status: null, dryRun: true }));
    await startServer(productionEnv, undefined, historyWithLamp(true), async () => false, { submit });
    expect((await postHostedForm(createForm())).status).toBe(200);
    expect(submit).not.toHaveBeenCalled();

    await stopServer();
    const failing = vi.fn(async () => ({ ok: false, status: 503, dryRun: false }));
    await startServer(productionEnv, undefined, historyWithLamp(), async () => false, { submit: failing });
    const failed = await postHostedForm(createForm());
    expect(failed.status).toBe(502);
    expect(JSON.stringify(await failed.json())).not.toContain('503');
  });

  it('keeps file bytes out of memory when no submitter is configured', async () => {
    await stopServer();
    await startServer(undefined, undefined, fakeFaultHistory);
    const response = await postForm(createForm({}, [{ name: 'a.jpg', bytes: 9 }]));
    expect(response.status).toBe(200);
    expect(((await response.json()) as LocalTestEchoBody).filesReceived).toBe(1);
  });

  it('recognises the AUSEMIO modes as production submission modes only in production', () => {
    for (const mode of ['local-persistence', 'ausemio-dry-run']) {
      expect(isProductionLocalPersistenceEnabled({ NODE_ENV: 'production', REPORT_SUBMISSION_MODE: mode })).toBe(true);
      expect(isProductionLocalPersistenceEnabled({ NODE_ENV: 'development', REPORT_SUBMISSION_MODE: mode })).toBe(false);
    }
    expect(isProductionLocalPersistenceEnabled({ NODE_ENV: 'production', REPORT_SUBMISSION_MODE: 'disabled' })).toBe(false);
  });
});

describe('local test multipart echo', () => {
  it('returns a transient metadata-only echo, no-store, and makes no DB or outbound HTTP calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const response = await postForm(createForm({}, [{ name: 'synthetic.txt', bytes: 12 }]));
    const raw = await response.text();
    const body = JSON.parse(raw) as LocalTestEchoBody;

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(body.status).toBe('local_test_received');
    expect(body).toEqual({ success: true, status: 'local_test_received', duplicate: false, forwarded: false, filesReceived: 1, receiptId: BASE_FIELDS.submissionAttemptId });
    expect(raw).not.toContain('SYNTHETIC_FILE_CONTENT');
    expect(raw).not.toContain('+421900000001');
    expect(raw).not.toContain('resident@example.test');
    expect(pool.query).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1); // The single loopback client request.
    expect(storage?.activeRequests).toBe(0);
  });

  it('preserves omitted optional values without manufacturing defaults', async () => {
    const response = await postForm(createForm());
    const body = (await response.json()) as LocalTestEchoBody;

    expect(response.status).toBe(200);
    expect(body).not.toHaveProperty('fields');
  });

  it('keeps the composed operator description and recurrence notes out of the public response', async () => {
    const note = '2 predchádzajúce hlásenia na evidovanom svietidle #77 za posledné 3 dni.';
    const operatorDescription = 'Private citizen description\n\nAutomatické poznámky pre operátora: ' + note;
    const history: FaultHistoryStore = {
      async recordSubmission(input) {
        expect(input.detailDescription).toBe('Private citizen description');
        return {
          authorized: true,
          automaticNotes: [note],
          operatorPayload: {
            serviceCode: 2,
            lamp: { lightPointId: 77, inventoryNumber: '20557', latitude: 48.7, longitude: 21.25 },
            additionalInfo: buildOperatorAdditionalInfo(input.detailDescription, [note]),
          },
        };
      },
      async listHistory() { return { items: [], total: 0 }; },
    };
    await stopServer();
    await startServer({ NODE_ENV: 'test', LOCAL_TEST_SUBMIT_ENABLED: 'true' }, undefined, history);

    const response = await postForm(createForm({
      'properties[detail_decription]': 'Private citizen description',
      lightPointId: '77',
    }));
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(JSON.parse(body)).toMatchObject({ success: true, status: 'local_test_received', duplicate: false, filesReceived: 0, receiptId: BASE_FIELDS.submissionAttemptId });
    expect(body).not.toContain(operatorDescription);
    expect(body).not.toContain(note);
  });

  it('rejects service values other than exactly 2', async () => {
    const response = await postForm(
      createForm({ 'properties[vyber_sluzby]': '16' }, [{ name: 'synthetic.txt', bytes: 12 }])
    );
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe('LOCAL_TEST_INVALID_PAYLOAD');
    expect(storage?.activeRequests).toBe(0);
  });

  it('rejects CSS keys/codes', async () => {
    const cssKeyResponse = await postForm(
      createForm({ 'properties[typ_poruchy_css]': 'Q10' })
    );
    expect(cssKeyResponse.status).toBe(400);
    expect(await errorCode(cssKeyResponse)).toBe('LOCAL_TEST_INVALID_PAYLOAD');

    const cssCodeResponse = await postForm(createForm({ 'properties[typ_poruchy]': 'Q20' }));
    expect(cssCodeResponse.status).toBe(400);
    expect(await errorCode(cssCodeResponse)).toBe('LOCAL_TEST_INVALID_PAYLOAD');

    expect(storage?.activeRequests).toBe(0);
  });

  it('requires an opaque UUIDv4 attempt identifier for every submission', async () => {
    const missing = createForm();
    missing.delete('submissionAttemptId');
    const missingResponse = await postForm(missing);
    expect(missingResponse.status).toBe(400);
    expect(await errorCode(missingResponse)).toBe('LOCAL_TEST_INVALID_PAYLOAD');

    const invalidResponse = await postForm(createForm({ submissionAttemptId: 'predictable-attempt' }));
    expect(invalidResponse.status).toBe(400);
    expect(await errorCode(invalidResponse)).toBe('LOCAL_TEST_INVALID_PAYLOAD');
    expect(storage?.activeRequests).toBe(0);
  });

  it.each([
    ['unsupported locale', { locale: 'fr' }],
    ['a phone made of letters', { 'properties[tel_cislo]': 'abc' }],
    ['a phone without the country code', { 'properties[tel_cislo]': '0900123456' }],
    ['a phone with too many digits', { 'properties[tel_cislo]': '+4219001234567890' }],
    ['an address longer than an e-mail can be', { email: `${'a'.repeat(250)}@x.sk` }],
    ['a lamp number the database cannot hold', { lightPointId: '3000000000' }],
    ['malformed email', { email: 'resident-at-example.test' }],
    ['unknown fault code', { 'properties[typ_poruchy]': 'Q5' }],
    ['Q99 detail with a different fault code', {
      'properties[typ_poruchy]': 'Q',
      'properties[iny_druh_poruchy]': 'synthetic stale text',
    }],
  ])('rejects %s as a local VO payload', async (_case, fields) => {
    const response = await postForm(createForm(fields));

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe('LOCAL_TEST_INVALID_PAYLOAD');
    expect(storage?.activeRequests).toBe(0);
  });

  it('accepts long synthetic text without echoing it', async () => {
    const longDescription = 'd'.repeat(2501);
    const longOtherFault = 'o'.repeat(2501);
    const accepted = await postForm(createForm({
      'properties[detail_decription]': longDescription,
      'properties[typ_poruchy]': 'Q99',
      'properties[iny_druh_poruchy]': longOtherFault,
      'properties[tel_cislo]': '+420777123456',
    }));

    expect(accepted.status).toBe(200);
    const body = await accepted.json() as LocalTestEchoBody;
    expect(body.status).toBe('local_test_received');
    expect(JSON.stringify(body)).not.toContain(longDescription);
    expect(JSON.stringify(body)).not.toContain(longOtherFault);
    expect(JSON.stringify(body)).not.toContain('+420777123456');

    const blankPhone = await postForm(createForm({ 'properties[tel_cislo]': '   ' }));
    expect(blankPhone.status).toBe(400);
    expect(await errorCode(blankPhone)).toBe('LOCAL_TEST_INVALID_PAYLOAD');
    expect(storage?.activeRequests).toBe(0);
  });

  it('takes 20 reports in ten minutes from one address, then asks it to wait and stores nothing more', async () => {
    const recordSubmission = vi.fn(fakeFaultHistory.recordSubmission);
    await stopServer();
    await startServer(undefined, undefined, { ...fakeFaultHistory, recordSubmission });
    for (let sent = 0; sent < 20; sent += 1) expect((await postForm(createForm())).status).toBe(200);

    const refused = await postForm(createForm());
    expect(refused.status).toBe(429);
    expect(await errorCode(refused)).toBe('LOCAL_TEST_RATE_LIMITED');
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(500);
    expect(refused.headers.get('Cache-Control')).toBe('no-store');
    expect(recordSubmission).toHaveBeenCalledTimes(20);
  });

  it('counts every address on its own behind the trusted proxy', async () => {
    await stopServer();
    const app = express();
    app.set('trust proxy', () => true);
    storage = mountLocalTestSubmitRoutes(app, { NODE_ENV: 'test', LOCAL_TEST_SUBMIT_ENABLED: 'true' }, undefined, fakeFaultHistory);
    server = createServer(app);
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const from = (address: string) => fetch(`${baseUrl}/api/dev/ausemio-test-submit`, {
      method: 'POST', body: createForm(), headers: { 'X-Forwarded-For': address },
    });
    for (let sent = 0; sent < 20; sent += 1) await from('203.0.113.7');
    expect((await from('203.0.113.7')).status).toBe(429);
    expect((await from('203.0.113.8')).status).toBe(200);
  });

  it('logs where storing a report failed, without the resident\'s data', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await stopServer();
    await startServer(undefined, undefined, {
      ...fakeFaultHistory, recordSubmission: async () => { throw new Error('resident@example.test cannot be stored'); },
    });
    expect((await postForm(createForm())).status).toBe(503);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/^Unhandled API error: POST .*ausemio-test-submit · Error/));
    expect(JSON.stringify(log.mock.calls)).not.toContain('resident@example.test');
    log.mockRestore();
  });

  it('reports the local multipart field-byte ceiling as a transport resource limit', async () => {
    const response = await postForm(
      createForm({ 'properties[detail_decription]': 'x'.repeat(65537) })
    );

    expect(response.status).toBe(413);
    expect(await errorCode(response)).toBe('LOCAL_TEST_RESOURCE_LIMIT');
    expect(storage?.activeRequests).toBe(0);
  });

  it('accepts a field exactly at the local byte ceiling', async () => {
    const exactText = 'x'.repeat(65536);
    const response = await postForm(createForm({ 'properties[detail_decription]': exactText }));
    const body = (await response.json()) as LocalTestEchoBody;

    expect(response.status).toBe(200);
    expect(body).not.toHaveProperty('fields');
    expect(storage?.activeRequests).toBe(0);
  });

  it.each([
    ['locality', { 'properties[ulica_miesto_poruchy_lokalita]': 'Spam' }],
    ['location block', { 'properties[lokalizacia_blok]': 'Q10' }],
    ['manual report target', { reportTarget: JSON.stringify({ kind: 'manual' }) }],
    ['custom map point', { reportTarget: JSON.stringify({ kind: 'custom', latitude: 48.7, longitude: 21.2 }) }],
    ['automatic address', { automaticAddress: 'Synthetic street, Košice' }],
    ['automatic address proof', { automaticAddressProof: `v1.${'A'.repeat(43)}` }],
  ])('rejects the removed %s field as an invalid payload', async (_case, fields) => {
    const response = await postForm(createForm(fields));
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe('LOCAL_TEST_INVALID_PAYLOAD');
    expect(storage?.activeRequests).toBe(0);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['zero', '0'],
    ['negative', '-4'],
    ['fractional', '7.5'],
    ['not a number', 'abc'],
    ['exponent form', '1e3'],
    ['padded with spaces', ' 77 '],
    ['beyond the safe integer range', '9007199254740993'],
  ])('rejects a %s lightPointId', async (_case, value) => {
    const form = createForm();
    form.delete('lightPointId');
    if (value !== undefined) form.append('lightPointId', value);
    const response = await postForm(form);
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe('LOCAL_TEST_INVALID_PAYLOAD');
  });

  it('accepts a report that carries no locality and no block, and passes only the lamp id to history', async () => {
    let received: FaultHistorySubmissionInput | undefined;
    const history: FaultHistoryStore = {
      async recordSubmission(input) {
        received = input;
        return { authorized: true, automaticNotes: [] };
      },
      async listHistory() { return { items: [], total: 0 }; },
    };
    await stopServer();
    await startServer(undefined, undefined, history);
    const response = await postForm(createForm({
      'properties[detail_decription]': 'Original synthetic report text.',
      'properties[typ_poruchy]': 'Q1',
    }));

    expect(response.status).toBe(200);
    expect(received).toEqual({
      submissionAttemptId: BASE_FIELDS.submissionAttemptId,
      lightPointId: 77,
      detailDescription: 'Original synthetic report text.',
      faultTypeCode: 'Q1',
    });
  });

  it('answers 404 with the invalid-location code when the lamp no longer exists, and records nothing', async () => {
    const recordSubmission = vi.fn(async () => {
      throw new ReportTargetError(404, 'light_point_not_found');
    });
    const history: FaultHistoryStore = {
      recordSubmission,
      async listHistory() { return { items: [], total: 0 }; },
    };
    await stopServer();
    await startServer(undefined, undefined, history);

    const response = await postForm(createForm({ lightPointId: '999999' }));
    const raw = await response.text();

    expect(response.status).toBe(404);
    expect(JSON.parse(raw).error.code).toBe('LOCAL_TEST_INVALID_REPORT_LOCATION');
    expect(raw).not.toContain('light_point_not_found');
    expect(recordSubmission).toHaveBeenCalledOnce();
    expect(storage?.activeRequests).toBe(0);
  });

  it('answers 422 for a lamp outside the service area', async () => {
    const history: FaultHistoryStore = {
      async recordSubmission() { throw new ReportTargetError(422, 'outside_service_area'); },
      async listHistory() { return { items: [], total: 0 }; },
    };
    await stopServer();
    await startServer(undefined, undefined, history);
    const response = await postForm(createForm());
    expect(response.status).toBe(422);
    expect(await errorCode(response)).toBe('LOCAL_TEST_INVALID_REPORT_LOCATION');
  });

  it('enforces the local field ceiling by UTF-8 byte length', async () => {
    const exactUtf8Text = 'é'.repeat(32768);
    expect(Buffer.byteLength(exactUtf8Text, 'utf8')).toBe(65536);
    const exactResponse = await postForm(
      createForm({ 'properties[detail_decription]': exactUtf8Text })
    );
    expect(exactResponse.status).toBe(200);
    expect(storage?.activeRequests).toBe(0);

    const oneByteOver = `${exactUtf8Text}a`;
    expect(Buffer.byteLength(oneByteOver, 'utf8')).toBe(65537);
    const overForm = new FormData();
    overForm.append(
      'files[]',
      new Blob([new Uint8Array([1])], { type: 'application/octet-stream' }),
      'cleanup-probe.bin'
    );
    overForm.append('properties[detail_decription]', oneByteOver);
    const overResponse = await postForm(overForm);
    expect(overResponse.status).toBe(413);
    expect(await errorCode(overResponse)).toBe('LOCAL_TEST_RESOURCE_LIMIT');
    expect(storage?.activeRequests).toBe(0);
  });

  it('rejects duplicate scalar and unknown multipart fields instead of selecting one silently', async () => {
    const duplicate = createForm();
    duplicate.append('properties[vyber_sluzby]', '2');
    const duplicateResponse = await postForm(duplicate);
    expect(duplicateResponse.status).toBe(400);
    expect(await errorCode(duplicateResponse)).toBe('LOCAL_TEST_INVALID_PAYLOAD');

    const unknownResponse = await postForm(createForm({ 'properties[unknown_synthetic]': 'value' }));
    expect(unknownResponse.status).toBe(400);
    expect(await errorCode(unknownResponse)).toBe('LOCAL_TEST_INVALID_PAYLOAD');
    expect(storage?.activeRequests).toBe(0);
  });

  it('returns 403 when a supplied verification capability is not accepted', async () => {
    await stopServer();
    const consumeSubmissionVerification = vi.fn().mockResolvedValue(false);
    await startServer({ NODE_ENV: 'test', LOCAL_TEST_SUBMIT_ENABLED: 'true' }, {
      consumeSubmissionVerification,
    });
    const intentId = '55c9af58-a37b-4f89-9039-bcc3737cd302';
    const verificationToken = 'A'.repeat(43);

    const response = await postForm(createForm({
      emailVerificationIntentId: intentId,
      emailVerificationToken: verificationToken,
    }));
    const body = await response.json() as LocalTestEchoBody;

    expect(response.status).toBe(403);
    expect(body.error?.code).toBe('EMAIL_VERIFICATION_REQUIRED');
    expect(consumeSubmissionVerification).toHaveBeenCalledWith({
      email: 'resident@example.test', intentId, verificationToken,
    }, expect.any(Object));
    expect(storage?.activeRequests).toBe(0);
  });

  it('returns a generic 503 when verification storage rejects the capability check', async () => {
    await stopServer();
    const consumeSubmissionVerification = vi.fn().mockRejectedValue(
      new Error('synthetic database password and query details')
    );
    await startServer({ NODE_ENV: 'test', LOCAL_TEST_SUBMIT_ENABLED: 'true' }, {
      consumeSubmissionVerification,
    });

    const response = await postForm(createForm({
      emailVerificationIntentId: '55c9af58-a37b-4f89-9039-bcc3737cd302',
      emailVerificationToken: 'A'.repeat(43),
    }));
    const raw = await response.text();

    expect(response.status).toBe(503);
    expect(raw).toContain('LOCAL_TEST_SUBMISSION_UNAVAILABLE');
    expect(raw).not.toContain('synthetic database password');
    expect(storage?.activeRequests).toBe(0);
  });

  it('keeps the local receipt when the supplied verification capability is accepted', async () => {
    await stopServer();
    const consumeSubmissionVerification = vi.fn().mockResolvedValue(true);
    await startServer({ NODE_ENV: 'test', LOCAL_TEST_SUBMIT_ENABLED: 'true' }, {
      consumeSubmissionVerification,
    });
    const intentId = '55c9af58-a37b-4f89-9039-bcc3737cd302';
    const verificationToken = 'A'.repeat(43);

    const response = await postForm(createForm({
      emailVerificationIntentId: intentId,
      emailVerificationToken: verificationToken,
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true, status: 'local_test_received', duplicate: false, forwarded: false, filesReceived: 0, receiptId: BASE_FIELDS.submissionAttemptId,
    });
    expect(consumeSubmissionVerification).toHaveBeenCalledTimes(1);
    expect(storage?.activeRequests).toBe(0);
  });

  it('rejects file parts under a different field name as malformed local multipart input', async () => {
    const form = createForm();
    form.append('unexpected[]', new Blob(['synthetic'], { type: 'application/x-synthetic' }), 'synthetic.bin');
    const response = await postForm(form);

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe('LOCAL_TEST_INVALID_MULTIPART');
    expect(storage?.activeRequests).toBe(0);
  });

  it('accepts an empty file with an arbitrary MIME type and returns only an aggregate receipt', async () => {
    const form = createForm();
    form.append('files[]', new Blob([], { type: 'application/x-synthetic' }), 'empty.bin');
    const response = await postForm(form);
    const body = (await response.json()) as LocalTestEchoBody;

    expect(response.status).toBe(200);
    expect(body.filesReceived).toBe(1);
    expect(storage?.activeRequests).toBe(0);
  });

  it('rejects a multipart part with no filename as a non-file field', async () => {
    const form = createForm();
    form.append('files[]', new Blob(['synthetic'], { type: 'application/x-synthetic' }), '');
    const response = await postForm(form);
    const body = (await response.json()) as LocalTestEchoBody;

    expect(response.status).toBe(400);
    expect(body.error?.code).toBe('LOCAL_TEST_INVALID_PAYLOAD');
    expect(storage?.activeRequests).toBe(0);
  });

  it('returns a deterministic client error for malformed multipart input', async () => {
    const response = await fetch(`${baseUrl}/api/dev/ausemio-test-submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data' },
      body: 'malformed',
    });
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe('LOCAL_TEST_INVALID_MULTIPART');
    expect(storage?.activeRequests).toBe(0);
  });
});

describe('local upload resource caps and cleanup', () => {
  it('uses bounded local-only defaults', () => {
    expect(DEFAULT_LOCAL_TEST_UPLOAD_LIMITS).toEqual({
      maxFileBytes: 10485760,
      maxFiles: 5,
      maxTotalUploadBytes: 16777216,
    });
  });

  it('accepts exactly the per-file byte limit and rejects limit plus one', async () => {
    const exact = await postForm(
      createForm({}, [{ name: 'exact.bin', bytes: DEFAULT_LOCAL_TEST_UPLOAD_LIMITS.maxFileBytes }])
    );
    expect(exact.status).toBe(200);
    expect(((await exact.json()) as LocalTestEchoBody).filesReceived).toBe(1);
    expect(storage?.activeRequests).toBe(0);

    const over = await postForm(
      createForm({}, [{ name: 'over.bin', bytes: DEFAULT_LOCAL_TEST_UPLOAD_LIMITS.maxFileBytes + 1 }])
    );
    expect(over.status).toBe(413);
    expect(await errorCode(over)).toBe('LOCAL_TEST_RESOURCE_LIMIT');
    expect(storage?.activeRequests).toBe(0);
  });

  it.each([0, 1, 2, 3])('accepts %s files at or below the local file-count cap', async (count) => {
    const files = Array.from({ length: count }, (_, index) => ({
      name: `file-${index}.bin`,
      bytes: 1,
    }));
    const response = await postForm(createForm({}, files));

    expect(response.status).toBe(200);
    expect(((await response.json()) as LocalTestEchoBody).filesReceived).toBe(count);
    expect(storage?.activeRequests).toBe(0);
  });

  it('accepts five files and rejects six above the local file-count cap', async () => {
    const makeFiles = (count: number) => Array.from({ length: count }, (_, index) => ({
      name: `file-${index}.bin`,
      bytes: 1,
    }));
    const five = await postForm(createForm({}, makeFiles(5)));
    expect(five.status).toBe(200);
    const over = await postForm(createForm({}, makeFiles(6)));
    expect(over.status).toBe(413);
    expect(await errorCode(over)).toBe('LOCAL_TEST_RESOURCE_LIMIT');
    expect(storage?.activeRequests).toBe(0);
  });

  it('accepts exactly the aggregate byte limit and rejects aggregate limit plus one while streaming', async () => {
    const exactFiles = [
      { name: 'first.bin', bytes: 10485760 },
      { name: 'second.bin', bytes: 6291456 },
    ];
    const exact = await postForm(createForm({}, exactFiles));
    expect(exact.status).toBe(200);
    expect(((await exact.json()) as LocalTestEchoBody).filesReceived).toBe(2);
    expect(storage?.activeRequests).toBe(0);

    const over = await postForm(
      createForm({}, [
        { name: 'first.bin', bytes: 10485760 },
        { name: 'second.bin', bytes: 6291456 },
        { name: 'one-byte-over.bin', bytes: 1 },
      ])
    );
    expect(over.status).toBe(413);
    expect(await errorCode(over)).toBe('LOCAL_TEST_RESOURCE_LIMIT');
    expect(storage?.activeRequests).toBe(0);
  });

  it.each([
    ['LOCAL_TEST_MAX_FILE_BYTES', '0'],
    ['LOCAL_TEST_MAX_FILE_BYTES', '1.5'],
    ['LOCAL_TEST_MAX_FILES', '-1'],
    ['LOCAL_TEST_MAX_FILES', '9007199254740992'],
    ['LOCAL_TEST_MAX_TOTAL_UPLOAD_BYTES', 'Infinity'],
    ['LOCAL_TEST_MAX_TOTAL_UPLOAD_BYTES', 'not-a-number'],
  ])('rejects invalid local upload limit %s=%s during route setup', (key, value) => {
    const app = express();
    expect(() => mountLocalTestSubmitRoutes(app, {
      NODE_ENV: 'test',
      LOCAL_TEST_SUBMIT_ENABLED: 'true',
      [key]: value,
    })).toThrow(`${key} must be a positive safe integer.`);
  });

  it('isolates concurrently streamed request byte counters and releases both request states', async () => {
    await stopServer();
    await startServer({
      NODE_ENV: 'test',
      LOCAL_TEST_SUBMIT_ENABLED: 'true',
      LOCAL_TEST_MAX_FILE_BYTES: '8',
      LOCAL_TEST_MAX_FILES: '2',
      LOCAL_TEST_MAX_TOTAL_UPLOAD_BYTES: '10',
    });

    const first = startHeldFileUpload('first.bin', 6);
    await waitForActiveRequests(1);
    const second = startHeldFileUpload('second.bin', 6);
    await waitForActiveRequests(2);

    const overLimit = startHeldFileUpload('over-limit.bin', 9);
    overLimit.finish();
    const rejected = await overLimit.response;
    expect(rejected.status).toBe(413);
    expect(storage?.activeRequests).toBe(2);

    first.finish();
    second.finish();
    const results = await Promise.all([first.response, second.response]);

    expect(results.map(({ status }) => status)).toEqual([200, 200]);
    expect(results.map(({ body }) => body.filesReceived)).toEqual([1, 1]);
    expect(storage?.activeRequests).toBe(0);
  });

  it('cleans the active request after a client aborts during a streamed file', async () => {
    const boundary = 'p4a-abort-boundary';
    const request = httpRequest(new URL(`${baseUrl}/api/dev/ausemio-test-submit`), {
      method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    });
    request.on('error', () => undefined);
    const closed = new Promise<void>((resolve) => request.once('close', resolve));
    request.write(
      `--${boundary}\r\nContent-Disposition: form-data; name="files[]"; filename="partial.bin"\r\nContent-Type: application/octet-stream\r\n\r\n`
    );
    request.write(Buffer.alloc(1024, 1));

    for (let attempt = 0; attempt < 100 && storage?.activeRequests === 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(storage?.activeRequests).toBe(1);
    request.destroy();
    await closed;

    for (let attempt = 0; attempt < 100 && storage?.activeRequests !== 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(storage?.activeRequests).toBe(0);
  });
});
