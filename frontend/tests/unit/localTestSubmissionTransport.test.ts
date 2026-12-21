import { describe, expect, it, vi } from 'vitest';
import { postLocalTestSubmission } from '@/utils/localTestSubmissionTransport';

const fetchRuntime = { mode: 'development', productionBuild: false } as const;

describe('local-test endpoint origin guard', () => {
  it.each([
    ['development localhost', 'http://localhost:5000/api', fetchRuntime, 'http://localhost:5000/api/dev/ausemio-test-submit'],
    ['development IPv4 loopback', 'http://127.0.0.1:5000/api', fetchRuntime, 'http://127.0.0.1:5000/api/dev/ausemio-test-submit'],
    ['development IPv6 loopback', 'http://[::1]:5000/api', fetchRuntime, 'http://[::1]:5000/api/dev/ausemio-test-submit'],
    ['case-insensitive hostname and trailing path slashes', 'http://LOCALHOST:5000/api///', fetchRuntime, 'http://localhost:5000/api/dev/ausemio-test-submit'],
    ['test-mode localhost', 'http://localhost:5000/api', { mode: 'test', productionBuild: false }, 'http://localhost:5000/api/dev/ausemio-test-submit'],
  ])('allows %s and posts only to the local test endpoint', async (_case, apiBase, runtime, expectedUrl) => {
    const fetcher = vi.fn().mockResolvedValue(new Response('{}'));
    await postLocalTestSubmission(new FormData(), apiBase, runtime, fetcher);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe(expectedUrl);
  });

  it('resolves the relative /api of the Docker dev stack against its loopback page origin', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('{}'));
    await postLocalTestSubmission(new FormData(), '/api', {
      mode: 'development', productionBuild: false, pageOrigin: 'http://localhost:18097',
    }, fetcher);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe('http://localhost:18097/api/dev/ausemio-test-submit');
  });

  it.each([
    ['a relative API on a non-loopback page origin', '/api', 'https://example.com'],
    ['a relative API without any page origin', '/api', undefined],
    ['a protocol-relative API host', '//example.com/api', 'http://localhost:18097'],
  ])('refuses %s in development', async (_case, apiBase, pageOrigin) => {
    const fetcher = vi.fn();
    await expect(postLocalTestSubmission(new FormData(), apiBase, {
      mode: 'development', productionBuild: false, pageOrigin,
    }, fetcher)).rejects.toMatchObject({ code: 'LOCAL_TEST_TRANSPORT_CONFIG' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('allows a production-built static local-UAT app only on its same-origin loopback API', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('{}'));
    await postLocalTestSubmission(new FormData(), '/api', {
      mode: 'local-uat', productionBuild: true, localUatBuild: true, pageOrigin: 'http://127.0.0.1:8097',
    }, fetcher);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:8097/api/dev/ausemio-test-submit');
  });

  it('allows the production local-persistence endpoint only on the approved public HTTPS origin', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('{}'));
    await postLocalTestSubmission(new FormData(), '/api', {
      mode: 'production',
      productionBuild: true,
      hostedLocalPersistence: true,
      pageOrigin: 'https://mapa-svietidiel.sk',
    }, fetcher);

    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0][0]).toBe('https://mapa-svietidiel.sk/api/reports/local-submit');
  });

  it.each([
    ['production mode', 'http://localhost:5000/api', { mode: 'production', productionBuild: false }],
    ['production build', 'http://localhost:5000/api', { mode: 'development', productionBuild: true }],
    ['ordinary production mode even when the local flag is set', 'http://127.0.0.1:8097/api', {
      mode: 'production', productionBuild: true, localUatBuild: true, pageOrigin: 'http://127.0.0.1:8097',
    }],
    ['remote origin in local UAT mode', 'https://example.com/api', {
      mode: 'local-uat', productionBuild: true, localUatBuild: true, pageOrigin: 'https://example.com',
    }],
    ['hosted sink on an unapproved origin', '/api', {
      mode: 'production', productionBuild: true, hostedLocalPersistence: true, pageOrigin: 'https://example.com',
    }],
    ['hosted sink on HTTP', '/api', {
      mode: 'production', productionBuild: true, hostedLocalPersistence: true, pageOrigin: 'http://mapa-svietidiel.sk',
    }],
    ['hosted sink with a cross-origin API', 'https://example.com/api', {
      mode: 'production', productionBuild: true, hostedLocalPersistence: true, pageOrigin: 'https://mapa-svietidiel.sk',
    }],
    ['hosted sink with a different API path', '/api/admin', {
      mode: 'production', productionBuild: true, hostedLocalPersistence: true, pageOrigin: 'https://mapa-svietidiel.sk',
    }],
    ['cross-origin API in local UAT mode', 'http://localhost:5000/api', {
      mode: 'local-uat', productionBuild: true, localUatBuild: true, pageOrigin: 'http://127.0.0.1:8097',
    }],
    ['unsupported mode', 'http://localhost:5000/api', { mode: 'staging', productionBuild: false }],
    ['external host', 'https://example.com/api', fetchRuntime],
    ['hostname with localhost suffix', 'http://localhost.example.test/api', fetchRuntime],
    ['hostname with loopback-looking suffix', 'http://127.0.0.1.example.test/api', fetchRuntime],
    ['private LAN host', 'http://192.168.1.20:5000/api', fetchRuntime],
    ['IPv4-mapped IPv6 hostname', 'http://[::ffff:127.0.0.1]:5000/api', fetchRuntime],
    ['AUSEMIO host', 'https://kosice.ausem.io/api', fetchRuntime],
    ['malformed URL', 'not a URL', fetchRuntime],
    ['ftp protocol', 'ftp://localhost:5000/api', fetchRuntime],
    ['file protocol', 'file://localhost/api', fetchRuntime],
    ['websocket protocol', 'ws://localhost:5000/api', fetchRuntime],
    ['URL credentials', 'http://user:password@localhost:5000/api', fetchRuntime],
    ['URL query', 'http://localhost:5000/api?debug=true', fetchRuntime],
    ['URL hash', 'http://localhost:5000/api#section', fetchRuntime],
  ])('classifies %s as a configuration rejection before fetch', async (_case, apiBase, runtime) => {
    const fetcher = vi.fn();

    await expect(postLocalTestSubmission(new FormData(), apiBase, runtime, fetcher))
      .rejects.toMatchObject({
        name: 'LocalTestTransportConfigurationError',
        code: 'LOCAL_TEST_TRANSPORT_CONFIG',
      });
    expect(fetcher).toHaveBeenCalledTimes(0);
  });
});
