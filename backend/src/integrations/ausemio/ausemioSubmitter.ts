import type { AusemioParts } from './buildReportMultipart.js';
import { withoutPersonalData, type DeliveryLog } from './deliveryLog.js';

/** `refused`: the city certainly does not have the report. `unknown`: it may have it, so do not simply send it again. */
export type DeliveryOutcome = 'accepted' | 'refused' | 'unknown';

/** Sends one built report to the city. */
export type AusemioSubmitter = (parts: AusemioParts) => Promise<DeliveryOutcome>;

const REQUEST_TIMEOUT_MS = 20_000;
const LOG_STATUS = { accepted: 'sent', refused: 'failed', unknown: 'unconfirmed' } as const;

const NEVER_CONNECTED = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/** `fetch` puts the network error into `cause`. */
function neverConnected(error: unknown): boolean {
  const code = (error as { cause?: { code?: unknown } } | null)?.cause?.code;
  return typeof code === 'string' && NEVER_CONNECTED.has(code);
}

/** A redirect or a server error can follow a stored report just as well as a lost one. */
function outcomeOfStatus(status: number): DeliveryOutcome {
  if (status >= 200 && status < 300) return 'accepted';
  return status >= 400 && status < 500 && status !== 408 ? 'refused' : 'unknown';
}

/**
 * The city page is a browser app with the default XSRF names: the site sets an `XSRF-TOKEN` cookie and
 * expects it back in `X-XSRF-TOKEN`. Failing to get one is not fatal; the answer to the POST tells the truth.
 */
async function siteHeaders(url: string, fetchImpl: typeof fetch): Promise<Record<string, string>> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  try {
    const page = await fetchImpl(new URL('/', url).toString(), { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    const cookies = page.headers.getSetCookie().map((cookie) => cookie.split(';', 1)[0].trim());
    await page.body?.cancel().catch(() => undefined);
    if (cookies.length) headers.Cookie = cookies.join('; ');
    const token = cookies.find((cookie) => cookie.startsWith('XSRF-TOKEN='));
    if (token) headers['X-XSRF-TOKEN'] = decodeURIComponent(token.slice('XSRF-TOKEN='.length));
  } catch {
    // Send without them.
  }
  return headers;
}

/** Only the names of refused fields: the messages can repeat what the resident typed. */
async function refusedFieldNames(response: Response): Promise<string[] | undefined> {
  try {
    const { errors } = (await response.json()) as { errors?: unknown };
    if (!errors || typeof errors !== 'object') return undefined;
    const names = Array.isArray(errors)
      ? errors
          .map((item) => (item as { field?: unknown } | null)?.field)
          .filter((name): name is string => typeof name === 'string')
      : Object.keys(errors);
    return names.length ? names.slice(0, 20).map((name) => name.slice(0, 60)) : undefined;
  } catch {
    return undefined;
  }
}

/** No real report has been sent yet, so what the city server accepts is still unconfirmed. */
export function createAusemioSubmitter(
  url: string,
  log: DeliveryLog,
  fetchImpl: typeof fetch = fetch,
): AusemioSubmitter {
  return async (parts) => {
    const body = new FormData();
    for (const [key, value] of parts) body.append(key, value);

    let outcome: DeliveryOutcome;
    let status: number | null = null;
    let errorMessage: string | undefined;
    let errorFields: string[] | undefined;
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        body,
        headers: await siteHeaders(url, fetchImpl),
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      status = response.status;
      outcome = outcomeOfStatus(status);
      if (outcome !== 'accepted') {
        errorMessage = `HTTP ${status}`;
        errorFields = await refusedFieldNames(response);
      }
      await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      outcome = neverConnected(error) ? 'refused' : 'unknown';
      errorMessage = 'Network error';
    }

    try {
      await log({
        status: LOG_STATUS[outcome],
        requestPayload: { url, parts: withoutPersonalData(parts) },
        responsePayload: { status, ...(errorFields ? { errorFields } : {}) },
        errorMessage,
      });
    } catch {
      // The report has already been sent (or has already failed); a broken log must not change that outcome.
    }
    return outcome;
  };
}
