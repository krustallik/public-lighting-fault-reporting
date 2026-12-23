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
import { acceptingHistory, photoBytes, REPORT_FIELDS, reportForm } from '../support/reportForm.js';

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
    request.write(photoBytes(bytes), () => resolve());
  });
  return { request, answer, written, finish: () => request.end(`\r\n--${boundary}--\r\n`) };
}

afterEach(stopListening);

describe('the limits of the attachments', () => {
  const { maxFileBytes, maxFiles, maxTotalBytes } = REPORT_UPLOAD_LIMITS;
  const files = (...sizes: number[]) => sizes.map((bytes, index) => ({ name: `${index}.bin`, bytes }));

  it.each([
    ['no file', []],
    ['the largest file', [maxFileBytes]],
    ['the most files', Array.from({ length: maxFiles }, () => 3)],
    ['the largest sum', [maxFileBytes, maxTotalBytes - maxFileBytes]],
  ])('accepts %s', async (_case, sizes) => {
    const { post } = await start();
    const [status, body] = await post(reportForm({}, files(...sizes)));
    expect([status, body.filesReceived]).toEqual([200, sizes.length]);
  });

  it.each([
    ['one byte more in a file', [maxFileBytes + 1]],
    ['one file more', Array.from({ length: maxFiles + 1 }, () => 3)],
    ['one byte more in all files', [maxFileBytes, maxTotalBytes - maxFileBytes, 3]],
  ])('refuses %s and records nothing', async (_case, sizes) => {
    const { post, recordSubmission } = await start();
    const [status, body] = await post(reportForm({}, files(...sizes)));
    expect([status, body.error?.code]).toEqual([413, 'REPORT_TOO_LARGE']);
    expect(recordSubmission).not.toHaveBeenCalled();
  });

  it('counts the bytes of text, not its characters', async () => {
    const { post } = await start();
    const longest = 'é'.repeat(32768);
    // The field itself passes here; that no resident writes 32 768 characters is checked afterwards.
    expect((await post(reportForm({ 'properties[detail_decription]': longest })))[0]).toBe(400);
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

describe('the kind of the attachments', () => {
  const send = async (content: string | Uint8Array, name: string, type: string) => {
    const { post, recordSubmission } = await start();
    const form = reportForm();
    form.append('files[]', new Blob([content], { type }), name);
    const [status, body] = await post(form);
    return { status, code: body.error?.code, recorded: recordSubmission.mock.calls.length };
  };
  const box = (brand: string) => `\0\0\0\x18ftyp${brand}\0\0\0\0`;

  it.each([
    ['JPEG', photoBytes(20)],
    ['PNG', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])],
    ['GIF', 'GIF89a...'],
    ['WebP', 'RIFF\x10\0\0\0WEBPVP8 '],
    ['HEIC of an iPhone', box('heic')],
    ['HEIF of an Android phone', box('mif1')],
    ['AVIF', box('avif')],
    ['PDF', '%PDF-1.7\n'],
  ])('accepts %s, whatever the browser calls it', async (_kind, content) => {
    expect(await send(content, 'attachment', '')).toEqual({ status: 200, code: undefined, recorded: 1 });
  });

  it.each([
    ['a program', 'MZ\x90\0\x03\0\0\0', 'setup.exe', 'application/octet-stream'],
    ['a program renamed to a photo', 'MZ\x90\0\x03\0\0\0', 'photo.jpg', 'image/jpeg'],
    ['a web page', '<!DOCTYPE html><script>', 'page.html', 'text/html'],
    ['a drawing that may hold a script', '<svg xmlns="http://www.w3.org/2000/svg">', 'a.svg', 'image/svg+xml'],
    ['a video', box('isom'), 'video.mp4', 'video/mp4'],
    ['an empty file', '', 'empty.jpg', 'image/jpeg'],
  ])('refuses %s', async (_kind, content, name, type) => {
    expect(await send(content, name, type)).toEqual({ status: 400, code: 'REPORT_FILE_TYPE', recorded: 0 });
  });

  it('recognises a photo whose first bytes arrive one by one, and passes it on under its real type', async () => {
    let received: File[] = [];
    const app = express();
    app.post('/', (request, response) => {
      createReportUpload(true)(request, response).then(
        (files) => {
          received = files;
          response.end();
        },
        () => response.status(400).end(),
      );
    });
    const url = await listen(app);
    const boundary = 'slow';
    const status = await new Promise((resolve, reject) => {
      const request = httpRequest(url, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      });
      request.once('error', reject);
      request.once('response', (response) => resolve(response.statusCode));
      request.write(
        `--${boundary}\r\nContent-Disposition: form-data; name="files[]"; filename="a.txt"\r\nContent-Type: text/plain\r\n\r\n`,
      );
      const bytes = photoBytes(20);
      void (async () => {
        for (const byte of bytes) {
          request.write(Uint8Array.of(byte));
          await new Promise((next) => setTimeout(next, 2));
        }
        request.end(`\r\n--${boundary}--\r\n`);
      })();
    });
    expect(status).toBe(200);
    expect(received.map(({ name, type, size }) => ({ name, type, size }))).toEqual([
      { name: 'a.txt', type: 'image/jpeg', size: 20 },
    ]);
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
