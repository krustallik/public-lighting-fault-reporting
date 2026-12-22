import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/services/api';

const receipt = {
  success: true,
  duplicate: false,
  filesReceived: 0,
  receiptId: '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf',
};

function answer(body: unknown, status = 200): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}

function stubFetch(result: Response | Error) {
  const fetchMock = result instanceof Error ? vi.fn().mockRejectedValue(result) : vi.fn().mockResolvedValue(result);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('sending a report', () => {
  it('posts the form once to the report endpoint and returns the receipt', async () => {
    const formData = new FormData();
    formData.append('properties[vyber_sluzby]', '2');
    const fetchMock = stubFetch(answer({ ...receipt, duplicate: true, filesReceived: 2 }));

    await expect(api.submitReport(formData)).resolves.toEqual({ ...receipt, duplicate: true, filesReceived: 2 });
    // No Content-Type of our own: the browser has to add the multipart boundary.
    expect(fetchMock.mock.calls).toEqual([['/api/reports', { method: 'POST', body: formData }]]);
  });

  it.each([
    [400, 'REPORT_INVALID'],
    [404, 'REPORT_INVALID_LAMP'],
    [413, 'REPORT_TOO_LARGE'],
    [500, 'REPORT_FAILED'],
    [503, 'REPORT_UNAVAILABLE'],
  ])('keeps the status %i and the reason the server gave', async (status, code) => {
    const fetchMock = stubFetch(answer({ success: false, error: { code, message: 'Synthetic refusal.' } }, status));

    await expect(api.submitReport(new FormData())).rejects.toMatchObject({
      name: 'ReportSubmissionError',
      status,
      code,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the network fails', new TypeError('Failed to fetch')],
    ['there is no such endpoint', answer({ success: false, message: 'Route not found' }, 404)],
  ])('reports a failed connection without a second attempt when %s', async (_case, result) => {
    const fetchMock = stubFetch(result);

    await expect(api.submitReport(new FormData())).rejects.toMatchObject({
      status: 0,
      code: 'REPORT_CONNECTION_FAILED',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a refusal that is not JSON', 'not-json', 503],
    ['a refusal without a reason', { success: false, error: { message: 'No code.' } }, 413],
    ['no duplicate marker', { ...receipt, duplicate: undefined }, 200],
    ['a negative file count', { ...receipt, filesReceived: -1 }, 200],
    ['an endless file count', { ...receipt, filesReceived: null }, 200],
    ['no receipt number', { ...receipt, receiptId: undefined }, 200],
    ['a receipt number of another shape', { ...receipt, receiptId: '31' }, 200],
    ['no success flag', { ...receipt, success: undefined }, 200],
    ['an unconfirmed report without a waiting time', { ...receipt, unconfirmed: true }, 200],
  ])('does not take an answer with %s for an accepted or refused report', async (_case, body, status) => {
    stubFetch(answer(body, status));
    await expect(api.submitReport(new FormData())).rejects.toMatchObject({
      status: 0,
      code: 'REPORT_RESPONSE_INVALID',
    });
  });
});
