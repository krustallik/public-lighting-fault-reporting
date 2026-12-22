import { request as httpRequest } from 'node:http';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createReportUpload,
  REPORT_UPLOAD_LIMITS,
  type ReportUploadLimits,
} from '../../src/middleware/reportUpload.js';
import { createReportsRouter } from '../../src/routes/reports.routes.js';
import { listen, stopListening } from '../support/httpServer.js';
import { acceptingHistory, REPORT_FIELDS, reportForm } from '../support/reportForm.js';

interface Answer {
  filesReceived?: number;
  error?: { code: string };
}

async function start(limits: ReportUploadLimits = REPORT_UPLOAD_LIMITS) {
  const recordSubmission = vi.fn(acceptingHistory.recordSubmission);
  const app = express();
  app.use(
    '/api/reports',
    createReportsRouter({
      faultHistory: { ...acceptingHistory, recordSubmission },
      upload: createReportUpload(true, limits),
    }),
  );
  const url = `${await listen(app)}/api/reports`;
  const post = async (form: FormData): Promise<[number, Answer]> => {
    const response = await fetch(url, { method: 'POST', body: form });
    return [response.status, (await response.json()) as Answer];
  };
  return { url, post, recordSubmission };
}

/** Sends everything but the end of the request, so that several uploads can overlap. */
function heldUpload(url: string, bytes: number) {
  const boundary = 'held-upload';
  const request = httpRequest(url, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
  });
  const answer = new Promise<[number, Answer]>((resolve, reject) => {
    request.once('error', reject);
    request.once('response', (response) => {
      let body = '';
      response.on('data', (chunk) => {
        body += chunk;
      });
      response.once('end', () => resolve([response.statusCode ?? 0, JSON.parse(body) as Answer]));
    });
  });
  for (const [key, value] of Object.entries(REPORT_FIELDS)) {
    request.write(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`);
  }
  request.write(
    `--${boundary}\r\nContent-Disposition: form-data; name="files[]"; filename="held.bin"\r\nContent-Type: image/jpeg\r\n\r\n`,
  );
  const written = new Promise<void>((resolve) => {
    request.write(Buffer.alloc(bytes, 1), () => resolve());
  });
  return { request, answer, written, finish: () => request.end(`\r\n--${boundary}--\r\n`) };
}

afterEach(stopListening);

describe('the limits of the attachments', () => {
  const { maxFileBytes, maxFiles, maxTotalBytes } = REPORT_UPLOAD_LIMITS;
  const files = (...sizes: number[]) => sizes.map((bytes, index) => ({ name: `${index}.bin`, bytes }));

  it.each([
    ['no file', []],
    ['an empty file', [0]],
    ['the largest file', [maxFileBytes]],
    ['the most files', Array.from({ length: maxFiles }, () => 1)],
    ['the largest sum', [maxFileBytes, maxTotalBytes - maxFileBytes]],
  ])('accepts %s', async (_case, sizes) => {
    const { post } = await start();
    const [status, body] = await post(reportForm({}, files(...sizes)));
    expect([status, body.filesReceived]).toEqual([200, sizes.length]);
  });

  it.each([
    ['one byte more in a file', [maxFileBytes + 1]],
    ['one file more', Array.from({ length: maxFiles + 1 }, () => 1)],
    ['one byte more in all files', [maxFileBytes, maxTotalBytes - maxFileBytes, 1]],
  ])('refuses %s and records nothing', async (_case, sizes) => {
    const { post, recordSubmission } = await start();
    const [status, body] = await post(reportForm({}, files(...sizes)));
    expect([status, body.error?.code]).toEqual([413, 'REPORT_TOO_LARGE']);
    expect(recordSubmission).not.toHaveBeenCalled();
  });

  it('counts the bytes of text, not its characters', async () => {
    const { post } = await start();
    const longest = 'é'.repeat(32768);
    expect((await post(reportForm({ 'properties[detail_decription]': longest })))[0]).toBe(200);
    const [status, body] = await post(reportForm({ 'properties[detail_decription]': `${longest}a` }));
    expect([status, body.error?.code]).toEqual([413, 'REPORT_TOO_LARGE']);
  });

  it('counts every request on its own while they overlap', async () => {
    const { url } = await start({ maxFileBytes: 8, maxFiles: 2, maxTotalBytes: 10 });
    const first = heldUpload(url, 6);
    const second = heldUpload(url, 6);
    await Promise.all([first.written, second.written]);
    const tooLarge = heldUpload(url, 9);
    tooLarge.finish();
    expect((await tooLarge.answer)[0]).toBe(413);
    first.finish();
    second.finish();
    expect(await Promise.all([first.answer, second.answer])).toMatchObject([
      [200, { filesReceived: 1 }],
      [200, { filesReceived: 1 }],
    ]);
  });

  it('records nothing when the resident leaves during the upload, and serves the next one', async () => {
    const { url, post, recordSubmission } = await start();
    const held = heldUpload(url, 1024);
    held.answer.catch(() => undefined);
    await held.written;
    held.request.destroy();
    expect((await post(reportForm()))[0]).toBe(200);
    expect(recordSubmission).toHaveBeenCalledTimes(1);
  });
});

describe('a request that is not a report form', () => {
  it.each([
    ['broken multipart', { headers: { 'Content-Type': 'multipart/form-data' }, body: 'malformed' }],
    [
      'a file under another name',
      {
        body: (() => {
          const form = reportForm();
          form.append('unexpected[]', new Blob(['x']), 'x.bin');
          return form;
        })(),
      },
    ],
    ['no body', {}],
  ])('is refused: %s', async (_case, init) => {
    const { url } = await start();
    const response = await fetch(url, { method: 'POST', ...init });
    expect(response.status).toBe(400);
    expect(((await response.json()) as Answer).error?.code).toBe('REPORT_INVALID');
  });
});
