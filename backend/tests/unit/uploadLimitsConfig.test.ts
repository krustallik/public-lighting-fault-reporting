import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { REPORT_UPLOAD_LIMITS } from '../../src/middleware/reportUpload.js';

it('keeps the largest allowed upload below the request limit of Nginx', () => {
  const template = readFileSync(new URL('../../../frontend/nginx/default.conf.template', import.meta.url), 'utf8');
  const limitMiB = Number(template.match(/client_max_body_size\s+(\d+)m;/)?.[1]);
  // At least 1 MiB stays free for the text fields and the multipart framing.
  expect(REPORT_UPLOAD_LIMITS.maxTotalBytes).toBeLessThanOrEqual((limitMiB - 1) * 1024 * 1024);
});
