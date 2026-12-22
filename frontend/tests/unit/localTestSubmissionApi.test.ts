import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/services/api';

const LOCAL_TEST_URL = 'http://localhost:5000/api/dev/ausemio-test-submit';

function expectSingleLocalPost(fetchMock: ReturnType<typeof vi.fn>) {
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe(LOCAL_TEST_URL);
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST' });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('local test submission transport', () => {
  it('posts multipart data only to the local test endpoint without an external fallback', async () => {
    const formData = new FormData();
    formData.append('properties[vyber_sluzby]', '2');
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          status: 'local_test_received',
          duplicate: false,
          filesReceived: 0,
          receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await api.sendLocalTestSubmission(formData);

    expectSingleLocalPost(fetchMock);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: formData });
    expect(fetchMock.mock.calls[0][1]).not.toHaveProperty('headers');
    expect(result.status).toBe('local_test_received');
  });

  it('accepts an explicit locally_recorded response without inventing external acceptance', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ success: true, status: 'locally_recorded', duplicate: true, filesReceived: 2, receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    ));
    vi.stubGlobal('fetch', fetchMock);

    const result = await api.sendLocalTestSubmission(new FormData());

    expectSingleLocalPost(fetchMock);
    expect(result.status).toBe('locally_recorded');
    expect(result.duplicate).toBe(true);
  });

  it('reports an unavailable local endpoint and makes no second transport attempt', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ success: false, message: 'Route not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.sendLocalTestSubmission(new FormData())).rejects.toThrow(
      /local test submission endpoint is unavailable/i
    );
    expectSingleLocalPost(fetchMock);
  });

  it('keeps the reason of a 404 that the endpoint itself sent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ success: false, error: { code: 'LOCAL_TEST_INVALID_REPORT_LOCATION', message: 'The lamp is gone.' } }),
      { status: 404, headers: { 'Content-Type': 'application/json' } }
    )));
    await expect(api.sendLocalTestSubmission(new FormData())).rejects.toMatchObject({
      status: 404, code: 'LOCAL_TEST_INVALID_REPORT_LOCATION',
    });
  });

  it('preserves a structured 5xx endpoint error instead of relabeling it as transport failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'LOCAL_TEST_SERVER_ERROR', message: 'Synthetic server-side rejection.' },
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.sendLocalTestSubmission(new FormData())).rejects.toThrow('LOCAL_TEST_SERVER_ERROR');
    expectSingleLocalPost(fetchMock);
  });

  it('reports malformed endpoint responses with a distinct local response error', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('not-json', { status: 503, headers: { 'Content-Type': 'text/plain' } })
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.sendLocalTestSubmission(new FormData())).rejects.toMatchObject({
      code: 'LOCAL_TEST_ENDPOINT_RESPONSE_ERROR',
    });
    expectSingleLocalPost(fetchMock);
  });

  it('preserves a structured 4xx validation error', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'LOCAL_TEST_INVALID_PAYLOAD', message: 'Synthetic validation failure.' },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.sendLocalTestSubmission(new FormData())).rejects.toThrow('LOCAL_TEST_INVALID_PAYLOAD');
    expectSingleLocalPost(fetchMock);
  });

  it('classifies a rejected fetch TypeError as local transport unavailable without retrying', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.sendLocalTestSubmission(new FormData())).rejects.toMatchObject({
      name: 'LocalTestTransportUnavailableError',
      code: 'LOCAL_TEST_TRANSPORT_UNAVAILABLE',
    });
    expectSingleLocalPost(fetchMock);
  });

  it('preserves a structured 413 local resource-limit error without retrying', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'LOCAL_TEST_RESOURCE_LIMIT', message: 'Synthetic local resource limit.' },
        }),
        { status: 413, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.sendLocalTestSubmission(new FormData())).rejects.toMatchObject({
      name: 'LocalTestEndpointError',
      status: 413,
      code: 'LOCAL_TEST_RESOURCE_LIMIT',
    });
    expectSingleLocalPost(fetchMock);
  });

  it('preserves a structured 500 endpoint error without retrying', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'LOCAL_TEST_SERVER_ERROR', message: 'Synthetic server error.' },
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.sendLocalTestSubmission(new FormData())).rejects.toMatchObject({
      name: 'LocalTestEndpointError',
      status: 500,
      code: 'LOCAL_TEST_SERVER_ERROR',
    });
    expectSingleLocalPost(fetchMock);
  });

  it('classifies an incomplete structured error body as a malformed response without retrying', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ success: false, error: { code: 'LOCAL_TEST_RESOURCE_LIMIT' } }),
        { status: 413, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.sendLocalTestSubmission(new FormData())).rejects.toMatchObject({
      name: 'LocalTestEndpointResponseError',
      code: 'LOCAL_TEST_ENDPOINT_RESPONSE_ERROR',
    });
    expectSingleLocalPost(fetchMock);
  });

  it.each([
    ['no duplicate marker', { duplicate: undefined }],
    ['a negative file count', { filesReceived: -1 }],
    ['no receipt number', { receiptId: undefined }],
    ['a receipt number of another shape', { receiptId: '31' }],
    ['no success flag', { success: undefined }],
    ['an unknown status', { status: 'accepted_by_city' }],
  ])('does not take an answer with %s for a stored report', async (_case, change) => {
    const accepted = { success: true, status: 'local_test_received', duplicate: false, filesReceived: 0, receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf' };
    const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const fetchMock = vi.fn().mockImplementation(async () => answer({ ...accepted, ...change }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.sendLocalTestSubmission(new FormData())).rejects.toMatchObject({
      name: 'LocalTestEndpointResponseError',
      code: 'LOCAL_TEST_ENDPOINT_RESPONSE_ERROR',
    });
    expectSingleLocalPost(fetchMock);

    fetchMock.mockImplementation(async () => answer(accepted));
    await expect(api.sendLocalTestSubmission(new FormData())).resolves.toEqual(accepted);
  });
});
