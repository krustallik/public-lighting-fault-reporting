import { describe, expect, it, vi } from 'vitest';
import {
  createAusemioSubmitter,
  maskPartsForLog,
  type IntegrationLogEntry,
} from '../../src/integrations/ausemio/ausemioSubmitter.js';
import { buildVoMultipart } from '../../src/integrations/ausemio/buildVoMultipart.js';

const URL = 'https://kosice.ausem.io/public_issues';
const lamp = { inventoryNumber: 'SOL 001, Aténska', latitude: 48.743176, longitude: 21.26789 };

function parts(files: Array<{ name: string; bytes: string }> = []) {
  return buildVoMultipart({
    draft: {
      faultType: 'Q99', otherFaultText: 'Private other-fault text', detailDescription: 'Private resident words',
      telephone: '+421901234567', email: 'resident@example.test', locale: 'sk',
    },
    lamp,
    files: files.map((file) => ({ name: file.name, type: 'image/jpeg', data: new File([file.bytes], file.name, { type: 'image/jpeg' }) })),
  });
}

function collectingSink() {
  const entries: IntegrationLogEntry[] = [];
  return { entries, sink: async (entry: IntegrationLogEntry) => { entries.push(entry); } };
}

describe('AUSEMIO submitter', () => {
  it('dry-run never calls fetch and logs the parts with phone, email and resident text masked', async () => {
    const fetchImpl = vi.fn();
    const { entries, sink } = collectingSink();
    const submitter = createAusemioSubmitter('ausemio-dry-run', { url: URL }, fetchImpl as never, sink);

    const result = await submitter.submit(parts([{ name: 'face-of-neighbour.jpg', bytes: 'SECRET-BYTES' }]));

    expect(result).toEqual({ outcome: 'accepted', status: null, dryRun: true });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ integrationType: 'ausemio-dry-run', status: 'dry_run' });
    const logged = JSON.stringify(entries[0]);
    for (const secret of ['+421901234567', 'resident@example.test', 'Private resident words',
      'Private other-fault text', 'face-of-neighbour', 'SECRET-BYTES']) {
      expect(logged).not.toContain(secret);
    }
    // The keys, the non-personal values and the automatic block are kept so the payload can be compared with the real form.
    const keys = (entries[0].requestPayload as { parts: Array<{ key: string }> }).parts.map((part) => part.key);
    expect(keys).toEqual([
      'properties[vyber_sluzby]', 'properties[detail_decription]', 'properties[typ_poruchy]',
      'properties[iny_druh_poruchy]', 'properties[tel_cislo]', 'files[]', 'email', 'locale',
    ]);
    expect(logged).toContain('SOL 001, Aténska');
    expect(logged).toContain('48.743176, 21.267890');
  });

  it('refuses to be created in live mode without the explicit confirmation', () => {
    expect(() => createAusemioSubmitter('ausemio-live', { url: URL }, vi.fn() as never)).toThrow(/SEND_REAL_REPORTS/);
    expect(() => createAusemioSubmitter('ausemio-live', { url: URL, liveConfirm: 'yes' }, vi.fn() as never)).toThrow(/SEND_REAL_REPORTS/);
  });

  it('live with confirmation posts one multipart request to the configured URL and returns the status', async () => {
    const fetchImpl = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response('<html>ok</html>', { status: 201 }));
    const { entries, sink } = collectingSink();
    const submitter = createAusemioSubmitter('ausemio-live', { url: URL, liveConfirm: 'SEND_REAL_REPORTS' }, fetchImpl as never, sink);

    const result = await submitter.submit(parts([{ name: 'lamp.jpg', bytes: 'JPEGDATA' }]));

    expect(result).toEqual({ outcome: 'accepted', status: 201, dryRun: false });
    // One GET for the site's XSRF cookie, then exactly one POST.
    expect(fetchImpl.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['GET', 'POST']);
    const [calledUrl, init] = fetchImpl.mock.calls[1];
    expect(calledUrl).toBe(URL);
    const body = init?.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect([...body.keys()]).toEqual([
      'properties[vyber_sluzby]', 'properties[detail_decription]', 'properties[typ_poruchy]',
      'properties[iny_druh_poruchy]', 'properties[tel_cislo]', 'files[]', 'email', 'locale',
    ]);
    expect(body.get('properties[tel_cislo]')).toBe('+421901234567');
    expect((body.get('files[]') as File).name).toBe('lamp.jpg');
    expect(entries[0]).toMatchObject({ integrationType: 'ausemio-live', status: 'sent' });
    expect(JSON.stringify(entries[0])).not.toContain('resident@example.test');
  });

  it('maps a non-2xx answer to an unknown outcome without putting the response body into the log or throwing', async () => {
    const fetchImpl = vi.fn(async () => new Response('INTERNAL SERVER SECRET <stack trace>', { status: 503 }));
    const { entries, sink } = collectingSink();
    const submitter = createAusemioSubmitter('ausemio-live', { url: URL, liveConfirm: 'SEND_REAL_REPORTS' }, fetchImpl as never, sink);

    await expect(submitter.submit(parts())).resolves.toEqual({ outcome: 'unknown', status: 503, dryRun: false });
    expect(entries[0]).toMatchObject({ status: 'unconfirmed', errorMessage: 'HTTP 503' });
    expect(JSON.stringify(entries[0])).not.toContain('SERVER SECRET');
  });

  it('maps a network failure to an unknown outcome with no status and a generic message', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('connect ECONNREFUSED 10.0.0.5:443 secret-host'); });
    const { entries, sink } = collectingSink();
    const submitter = createAusemioSubmitter('ausemio-live', { url: URL, liveConfirm: 'SEND_REAL_REPORTS' }, fetchImpl as never, sink);

    await expect(submitter.submit(parts())).resolves.toEqual({ outcome: 'unknown', status: null, dryRun: false });
    expect(entries[0]).toMatchObject({ status: 'unconfirmed', errorMessage: 'Network error' });
  });

  it('does not lose a sent report when the log sink fails after a live send', async () => {
    const submitter = createAusemioSubmitter(
      'ausemio-live', { url: URL, liveConfirm: 'SEND_REAL_REPORTS' },
      (async () => new Response('', { status: 200 })) as never,
      async () => { throw new Error('db down'); }
    );
    await expect(submitter.submit(parts())).resolves.toEqual({ outcome: 'accepted', status: 200, dryRun: false });
  });

  it.each([
    ['properties[tel_cislo]', '0901234567', '0*******67'],
    ['properties[tel_cislo]', '112', '***'],
    ['properties[tel_cislo]', '', ''],
    ['email', 'not-an-address', '***'],
    ['email', '@example.test', '***'],
  ])('hides an unusual %s %j', (key, value, expected) => {
    expect(maskPartsForLog([[key, value]] as never)).toEqual([{ key, value: expected }]);
  });

  it('masks only what is personal', () => {
    const masked = maskPartsForLog(parts()) as Array<{ key: string; value: unknown }>;
    const value = (key: string) => masked.find((part) => part.key === key)?.value;
    expect(value('properties[tel_cislo]')).toBe('+421*******67');
    expect(value('email')).toBe('r***@example.test');
    expect(value('locale')).toBe('sk');
    expect(value('properties[typ_poruchy]')).toBe('Q99');
    expect(String(value('properties[detail_decription]'))).toMatch(/^\[22 resident characters redacted\]\n— Automaticky doplnené aplikáciou —/);
    expect(value('properties[iny_druh_poruchy]')).toBe('[24 characters redacted]');
  });
});
