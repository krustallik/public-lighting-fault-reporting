import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLightPoint, getLightPoints } from '@/services/lightPointsApi';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('light points API client contract', () => {
  it('requests the list with GET and maps successful rows while filtering invalid coordinates', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              id: 42,
              inventory_number: 'LP-42',
              latitude: '48.7164',
              longitude: '21.2611',
            },
            {
              id: 43,
              inventory_number: 'LP-43',
              latitude: 'invalid',
              longitude: '21.2611',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(getLightPoints()).resolves.toEqual([
      {
        id: 42,
        inventory_number: 'LP-42',
        latitude: 48.7164,
        longitude: 21.2611,
      },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/light-points');
  });

  it('ignores extra legacy columns a stale backend may still send and never exposes them', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 5,
                inventory_number: '20557',
                latitude: '48.7',
                longitude: '21.25',
                address: 'Old street',
                lamp_type: 'LED',
                status: 'inactive',
                external_id: 'x',
                district: 'd',
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    const [lamp] = await getLightPoints();
    expect(lamp).toEqual({ id: 5, inventory_number: '20557', latitude: 48.7, longitude: 21.25 });
  });

  it('reports an unsuccessful HTTP status for the list endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('unavailable', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getLightPoints()).rejects.toThrow('Načítanie svetelných bodov zlyhalo (503)');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/light-points');
  });

  it('fails when a successful list response contains malformed JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{not-json', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getLightPoints()).rejects.toThrow(SyntaxError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('requests one point with GET and maps the successful point for a lamp', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 7,
            inventory_number: 'LP-7',
            latitude: 48.7,
            longitude: 21.25,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(getLightPoint(7)).resolves.toEqual({
      id: 7,
      inventory_number: 'LP-7',
      latitude: 48.7,
      longitude: 21.25,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/light-points/7');
  });

  it('returns the client not-found failure for a missing point without parsing an empty body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getLightPoint(999)).rejects.toThrow('Svetelný bod sa nenašiel (404)');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/light-points/999');
  });

  it('rejects an invalid point response instead of using an unusable location', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 7,
            inventory_number: 'LP-7',
            latitude: 95,
            longitude: 21.25,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(getLightPoint(7)).rejects.toThrow('Svetelný bod má neplatné súradnice');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/light-points/7');
  });
});
