import { describe, expect, it, vi } from 'vitest';
import { createAusemioSubmitter } from '../../src/integrations/ausemio/ausemioSubmitter.js';
import { buildReportMultipart } from '../../src/integrations/ausemio/buildReportMultipart.js';
import { withoutPersonalData, type DeliveryLogEntry } from '../../src/integrations/ausemio/deliveryLog.js';

const parts = buildReportMultipart({
  draft: {
    faultType: 'Q99',
    otherFaultText: 'Private other-fault text',
    detailDescription: 'Private resident words',
    telephone: '+421901234567',
    email: 'resident@example.test',
    locale: 'sk',
  },
  lamp: { inventoryNumber: 'SOL 001, Aténska', latitude: 48.743176, longitude: 21.26789 },
  files: [new File(['SECRET-BYTES'], 'face-of-neighbour.jpg', { type: 'image/jpeg' })],
});
const KEYS = [
  'properties[vyber_sluzby]',
  'properties[detail_decription]',
  'properties[typ_poruchy]',
  'properties[iny_druh_poruchy]',
  'properties[tel_cislo]',
  'files[]',
  'email',
  'locale',
];

describe('sending a report to the city', () => {
  it('posts one form with everything in it and logs nothing about the resident', async () => {
    const fetchImpl = vi.fn(
      async (_url: unknown, _init?: RequestInit) => new Response('<html>ok</html>', { status: 201 }),
    );
    const entries: DeliveryLogEntry[] = [];
    const url = 'https://city.invalid/public_issues';
    expect(
      await createAusemioSubmitter(
        url,
        async (entry) => {
          entries.push(entry);
        },
        fetchImpl as never,
      )(parts),
    ).toBe('accepted');

    // One GET for the cookie of the site, then exactly one POST.
    expect(fetchImpl.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['GET', 'POST']);
    const [calledUrl, init] = fetchImpl.mock.calls[1];
    const body = init?.body as FormData;
    expect(calledUrl).toBe(url);
    expect([...body.keys()]).toEqual(KEYS);
    expect(body.get('properties[tel_cislo]')).toBe('+421901234567');
    const photo = body.get('files[]') as File;
    expect([photo.name, await photo.text()]).toEqual(['face-of-neighbour.jpg', 'SECRET-BYTES']);

    expect(entries).toEqual([expect.objectContaining({ status: 'sent', responsePayload: { status: 201 } })]);
    const logged = JSON.stringify(entries);
    for (const personal of ['421', 'resident', 'Private', 'face-of-neighbour', 'SECRET-BYTES'])
      expect(logged).not.toContain(personal);
  });

  it('does not lose the result when the log cannot be written', async () => {
    const send = createAusemioSubmitter(
      'https://city.invalid/',
      async () => {
        throw new Error('db down');
      },
      (async () => new Response('', { status: 200 })) as never,
    );
    await expect(send(parts)).resolves.toBe('accepted');
  });

  it('keeps the texts of a failed answer or of a network error out of the log', async () => {
    const entries: DeliveryLogEntry[] = [];
    const answers = [
      async () => new Response('', { status: 200 }),
      async () => new Response('SERVER SECRET', { status: 503 }),
      async () => {
        throw new Error('offline');
      },
      async () => {
        throw new Error('connect 10.0.0.5:443 SERVER SECRET');
      },
    ];
    const send = createAusemioSubmitter(
      'https://city.invalid/',
      async (entry) => {
        entries.push(entry);
      },
      (() => answers.shift()!()) as never,
    );
    expect([await send(parts), await send(parts)]).toEqual(['unknown', 'unknown']);
    expect(entries).toEqual([
      expect.objectContaining({ status: 'unconfirmed', errorMessage: 'HTTP 503', responsePayload: { status: 503 } }),
      expect.objectContaining({
        status: 'unconfirmed',
        errorMessage: 'Network error',
        responsePayload: { status: null },
      }),
    ]);
    expect(JSON.stringify(entries)).not.toContain('SERVER SECRET');
  });
});

describe('what the log keeps of a report', () => {
  it('keeps the names of the fields, the fault and the lamp', () => {
    const logged = withoutPersonalData(parts);
    expect(logged.map(({ key }) => key)).toEqual(KEYS);
    expect(Object.fromEntries(logged.map(({ key, value }) => [key, value]))).toEqual({
      'properties[vyber_sluzby]': '2',
      'properties[detail_decription]':
        '[hidden]\n— Automaticky doplnené aplikáciou —\nID stožiara: SOL 001, Aténska\nSúradnice: 48.743176, 21.267890',
      'properties[typ_poruchy]': 'Q99',
      'properties[iny_druh_poruchy]': '[hidden]',
      'properties[tel_cislo]': '[hidden]',
      'files[]': { file: true, sizeBytes: 12, mediaType: 'image/jpeg' },
      email: '[hidden]',
      locale: 'sk',
    });
  });

  it('hides a description that carries no block of ours', () => {
    expect(withoutPersonalData([['properties[detail_decription]', 'Only words']])[0].value).toBe('[hidden]');
  });
});

describe('the answer of the city', () => {
  const url = 'https://city.invalid/public_issues';

  async function sendWith(answers: Response[]) {
    const fetchImpl = vi.fn(async () => answers.shift()!);
    const entries: DeliveryLogEntry[] = [];
    const outcome = await createAusemioSubmitter(
      url,
      async (entry) => {
        entries.push(entry);
      },
      fetchImpl as never,
    )([['email', 'resident@example.test']]);
    return { outcome, entries, calls: fetchImpl.mock.calls as unknown as Array<[string, RequestInit]> };
  }

  it('returns the XSRF cookie of the site the way its own page does', async () => {
    const page = new Response('', {
      status: 200,
      headers: [
        ['set-cookie', 'XSRF-TOKEN=a%3Db; Path=/'],
        ['set-cookie', '_session=s1; HttpOnly'],
      ],
    });
    const { outcome, calls } = await sendWith([page, new Response('{}', { status: 201 })]);
    expect(outcome).toBe('accepted');
    expect(calls[0][0]).toBe('https://city.invalid/');
    expect(calls[1][1].redirect).toBe('manual');
    expect(calls[1][1].headers).toEqual({
      Accept: 'application/json',
      Cookie: 'XSRF-TOKEN=a%3Db; _session=s1',
      'X-XSRF-TOKEN': 'a=b',
    });
  });

  it('sends without a token when the site gives none or cannot be asked', async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response('', { status: 200 }));
    const outcome = await createAusemioSubmitter(
      url,
      async () => undefined,
      fetchImpl as never,
    )([['email', 'r@x.test']]);
    expect(outcome).toBe('accepted');
    expect(fetchImpl.mock.calls[1][1].headers).toEqual({ Accept: 'application/json' });
  });

  it('treats a redirect as no clear answer', async () => {
    const { outcome } = await sendWith([new Response(''), new Response(null, { status: 302 })]);
    expect(outcome).toBe('unknown');
  });

  const failure = (code: string) =>
    Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) });

  it.each([
    [new Response('', { status: 422 }), 'refused', 'failed'],
    [new Response('', { status: 403 }), 'refused', 'failed'],
    [new Response('', { status: 408 }), 'unknown', 'unconfirmed'],
    [new Response('', { status: 500 }), 'unknown', 'unconfirmed'],
    [failure('ENOTFOUND'), 'refused', 'failed'],
    [failure('ECONNREFUSED'), 'refused', 'failed'],
    [failure('UND_ERR_CONNECT_TIMEOUT'), 'refused', 'failed'],
    [failure('ECONNRESET'), 'unknown', 'unconfirmed'],
    [new DOMException('timed out', 'TimeoutError'), 'unknown', 'unconfirmed'],
  ])('calls a report refused only when the city cannot have it (case %#)', async (answer, outcome, status) => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response(''));
    if (answer instanceof Response) fetchImpl.mockResolvedValueOnce(answer);
    else fetchImpl.mockRejectedValueOnce(answer);
    const entries: DeliveryLogEntry[] = [];
    expect(
      await createAusemioSubmitter(
        url,
        async (entry) => {
          entries.push(entry);
        },
        fetchImpl as never,
      )([['email', 'r@x.test']]),
    ).toBe(outcome);
    expect(entries[0].status).toBe(status);
  });

  it('logs which fields were refused, never their values', async () => {
    const refusal = new Response(
      JSON.stringify({ errors: { 'properties.ulica': ['resident@example.test is bad'], email: ['x'] } }),
      { status: 422, headers: { 'content-type': 'application/json' } },
    );
    const { entries } = await sendWith([new Response(''), refusal]);
    expect(entries[0].responsePayload).toEqual({ status: 422, errorFields: ['properties.ulica', 'email'] });
    expect(JSON.stringify(entries[0].responsePayload)).not.toContain('resident@');
  });

  it.each([
    [
      'a list of errors',
      { errors: [{ field: 'email', message: 'resident@example.test' }, { message: 'x' }, null] },
      { status: 422, errorFields: ['email'] },
    ],
    ['no list of fields', { errors: 'resident@example.test is bad' }, { status: 422 }],
    ['an empty answer', null, { status: 422 }],
  ])('logs a refusal with %s without its texts', async (_case, body, logged) => {
    const { entries } = await sendWith([new Response(''), new Response(JSON.stringify(body), { status: 422 })]);
    expect(entries[0]).toMatchObject({ status: 'failed', errorMessage: 'HTTP 422' });
    expect(entries[0].responsePayload).toEqual(logged);
  });
});
