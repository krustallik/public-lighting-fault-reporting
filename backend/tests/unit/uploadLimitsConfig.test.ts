import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCAL_TEST_UPLOAD_LIMITS } from '../../src/routes/ausemioTest.routes.js';

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

/** The report form promises these limits, so no checked-in setup may quietly enforce other ones. */
describe('report upload limits across configuration files', () => {
  const expected = {
    LOCAL_TEST_MAX_FILE_BYTES: DEFAULT_LOCAL_TEST_UPLOAD_LIMITS.maxFileBytes,
    LOCAL_TEST_MAX_FILES: DEFAULT_LOCAL_TEST_UPLOAD_LIMITS.maxFiles,
    LOCAL_TEST_MAX_TOTAL_UPLOAD_BYTES: DEFAULT_LOCAL_TEST_UPLOAD_LIMITS.maxTotalUploadBytes,
  };

  it.each([
    '.env.example',
    'docker-compose.yml',
    'docker-compose.local-uat-docker.yml',
    'scripts/local-uat/Common.ps1',
  ])('%s uses the backend defaults', (path) => {
    const content = read(path);
    for (const [key, value] of Object.entries(expected)) {
      // Matches `KEY=1`, `KEY: "1"`, `KEY = '1'` and the compose form `KEY: ${KEY:-1}`.
      const match = content.match(new RegExp(`${key}\\s*[=:]\\s*(?:\\$\\{${key}:-)?["']?(\\d+)`));
      expect({ key, value: Number(match?.[1]) }).toEqual({ key, value });
    }
  });

  it('keeps the total upload limit reachable through the Nginx request-body cap', () => {
    const capMiB = Number(read('frontend/nginx/default.conf.template').match(/client_max_body_size\s+(\d+)m;/)?.[1]);
    // At least 1 MiB stays free for the text fields and multipart framing.
    expect(DEFAULT_LOCAL_TEST_UPLOAD_LIMITS.maxTotalUploadBytes).toBeLessThanOrEqual((capMiB - 1) * 1024 * 1024);
  });
});
