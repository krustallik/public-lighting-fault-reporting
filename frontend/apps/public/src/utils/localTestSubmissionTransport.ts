export class LocalTestTransportConfigurationError extends Error {
  readonly code = 'LOCAL_TEST_TRANSPORT_CONFIG';

  constructor(message = 'Local test submission requires a development/test runtime and a loopback API origin.') {
    super(message);
    this.name = 'LocalTestTransportConfigurationError';
  }
}

export interface LocalTestRuntime {
  mode: string;
  productionBuild: boolean;
  localUatBuild?: boolean;
  hostedLocalPersistence?: boolean;
  pageOrigin?: string;
}

export function resolveLocalTestSubmitUrl(apiBase: string, runtime: LocalTestRuntime): string {
  const staticLocalUat = runtime.productionBuild && runtime.mode === 'local-uat' && runtime.localUatBuild === true;
  const hostedLocalPersistence = runtime.productionBuild && runtime.mode === 'production' &&
    runtime.hostedLocalPersistence === true;
  if ((runtime.productionBuild && !staticLocalUat && !hostedLocalPersistence) ||
    (!runtime.productionBuild && runtime.mode !== 'development' && runtime.mode !== 'test')) {
    throw new LocalTestTransportConfigurationError('Local test submission is disabled outside development/test mode.');
  }

  // The Docker dev stack proxies the API under a relative "/api"; resolve it against the page
  // origin (the loopback and same-origin checks below still apply). "//host" is not relative.
  const relativeBase = /^\/(?!\/)/.test(apiBase);
  const resolveAgainstPage = staticLocalUat || hostedLocalPersistence || relativeBase;

  let url: URL;
  try {
    url = resolveAgainstPage ? new URL(apiBase, runtime.pageOrigin) : new URL(apiBase);
  } catch {
    throw new LocalTestTransportConfigurationError('The local test API base URL is malformed.');
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const loopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  let samePageOrigin = true;
  if (resolveAgainstPage) {
    try {
      samePageOrigin = url.origin === new URL(runtime.pageOrigin ?? '').origin;
    } catch {
      samePageOrigin = false;
    }
  }
  if (hostedLocalPersistence) {
    if (
      url.protocol !== 'https:' ||
      url.origin !== 'https://mapa-svietidiel.sk' ||
      url.pathname.replace(/\/+$/, '') !== '/api' ||
      !samePageOrigin ||
      url.username !== '' ||
      url.password !== '' ||
      url.search !== '' ||
      url.hash !== ''
    ) {
      throw new LocalTestTransportConfigurationError('Hosted local submission requires the approved same-origin HTTPS site.');
    }
    const apiPath = url.pathname.replace(/\/+$/, '');
    return `${url.origin}${apiPath}/reports/local-submit`;
  }
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    !loopback ||
    !samePageOrigin ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw new LocalTestTransportConfigurationError('Local test submission requires an HTTP(S) loopback API origin.');
  }

  const apiPath = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${apiPath}/dev/ausemio-test-submit`;
}

export async function postLocalTestSubmission(
  formData: FormData,
  apiBase: string,
  runtime: LocalTestRuntime,
  fetcher: typeof fetch = fetch
): Promise<Response> {
  const url = resolveLocalTestSubmitUrl(apiBase, runtime);
  return fetcher(url, { method: 'POST', body: formData });
}
