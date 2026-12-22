import type { Pool } from 'pg';
import { AUSEMIO_FIELDS } from '../../config/ausemioMapping.js';
import { AUTO_BLOCK_TITLE } from '../../utils/reportDetailDescription.js';

export type AusemioSubmitMode = 'ausemio-dry-run' | 'ausemio-live';

/** The literal that must be set, on purpose, before any real report leaves this server. */
export const AUSEMIO_LIVE_CONFIRMATION = 'SEND_REAL_REPORTS';

export type AusemioParts = Array<[string, string | Blob]>;

/** `refused`: the city certainly does not have the report. `unknown`: it may have it, so do not simply send it again. */
export type DeliveryOutcome = 'accepted' | 'refused' | 'unknown';

export interface AusemioSubmitResult {
  outcome: DeliveryOutcome;
  /** HTTP status of the upstream answer; `null` for a dry run or a network failure. */
  status: number | null;
  dryRun: boolean;
}

export interface AusemioSubmitter {
  submit(parts: AusemioParts): Promise<AusemioSubmitResult>;
}

export interface IntegrationLogEntry {
  integrationType: AusemioSubmitMode;
  status: 'dry_run' | 'sent' | 'failed' | 'unconfirmed';
  requestPayload: unknown;
  responsePayload?: unknown;
  errorMessage?: string;
}

export type IntegrationLogSink = (entry: IntegrationLogEntry) => Promise<void>;

const REQUEST_TIMEOUT_MS = 20_000;

function maskPhone(value: string): string {
  const prefix = value.startsWith('+') ? value.slice(0, 4) : value.slice(0, 1);
  return value.length <= prefix.length + 2 ? '*'.repeat(value.length) : `${prefix}${'*'.repeat(value.length - prefix.length - 2)}${value.slice(-2)}`;
}

function maskEmail(value: string): string {
  const at = value.lastIndexOf('@');
  return at <= 0 ? '***' : `${value[0]}***${value.slice(at)}`;
}

/**
 * What a log may keep of a payload. The keys and the non-personal values stay, so the logged request
 * can be compared with the real form; phone, e-mail, resident words and file contents/names never do.
 * The automatic block (pole ID and coordinates) is not personal and stays readable.
 */
export function maskPartsForLog(parts: AusemioParts): Array<{ key: string; value: unknown }> {
  return parts.map(([key, value]) => {
    if (typeof value !== 'string') {
      return { key, value: { file: true, sizeBytes: value.size, mediaType: value.type || 'application/octet-stream' } };
    }
    switch (key) {
      case AUSEMIO_FIELDS.phone: return { key, value: maskPhone(value) };
      case AUSEMIO_FIELDS.email: return { key, value: maskEmail(value) };
      case AUSEMIO_FIELDS.otherFault: return { key, value: `[${value.length} characters redacted]` };
      case AUSEMIO_FIELDS.detailDescription: {
        const block = value.indexOf(AUTO_BLOCK_TITLE);
        const resident = block >= 0 ? value.slice(0, block).trim() : value.trim();
        const auto = block >= 0 ? value.slice(block) : '';
        return { key, value: `[${resident.length} resident characters redacted]${auto ? `\n${auto}` : ''}` };
      }
      default: return { key, value };
    }
  });
}

function toFormData(parts: AusemioParts): FormData {
  const form = new FormData();
  for (const [key, value] of parts) {
    if (typeof value === 'string') form.append(key, value);
    else if (value instanceof File) form.append(key, value, value.name);
    else form.append(key, value, 'attachment');
  }
  return form;
}

/**
 * The city page is a browser app with the default XSRF names: the site sets an `XSRF-TOKEN` cookie and
 * expects it back in `X-XSRF-TOKEN`. Failing to get one is not fatal; the POST status tells the truth.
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

const LOG_STATUS = { accepted: 'sent', refused: 'failed', unknown: 'unconfirmed' } as const;

/** A redirect or a server error can follow a stored report just as well as a lost one. */
function outcomeOfStatus(status: number): DeliveryOutcome {
  if (status >= 200 && status < 300) return 'accepted';
  return status >= 400 && status < 500 && status !== 408 ? 'refused' : 'unknown';
}

const NEVER_CONNECTED = new Set([
  'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT',
]);

/** `fetch` puts the network error into `cause`. */
function neverConnected(error: unknown): boolean {
  const code = (error as { cause?: { code?: unknown } } | null)?.cause?.code;
  return typeof code === 'string' && NEVER_CONNECTED.has(code);
}

/** Only the names of refused fields: upstream messages can repeat what the resident typed. */
async function errorFieldNames(response: Response): Promise<string[] | undefined> {
  try {
    const body = await response.json() as { errors?: unknown };
    const errors = body?.errors;
    if (!errors || typeof errors !== 'object') return undefined;
    const names = Array.isArray(errors)
      ? errors.map((item) => (item as { field?: unknown } | null)?.field).filter((name): name is string => typeof name === 'string')
      : Object.keys(errors);
    return names.length ? names.slice(0, 20).map((name) => name.slice(0, 60)) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Sends a built AUSEMIO multipart (see `buildVoMultipart`). Dry-run only logs a masked copy and never
 * touches the network. Live needs `AUSEMIO_LIVE_CONFIRM=SEND_REAL_REPORTS`. No real send has happened yet, so what the city server accepts is still unconfirmed.
 */
export function createAusemioSubmitter(
  mode: AusemioSubmitMode,
  config: { url: string; liveConfirm?: string },
  fetchImpl: typeof fetch = fetch,
  logSink?: IntegrationLogSink
): AusemioSubmitter {
  if (mode === 'ausemio-live' && config.liveConfirm !== AUSEMIO_LIVE_CONFIRMATION) {
    throw new Error(`Live AUSEMIO submission requires AUSEMIO_LIVE_CONFIRM=${AUSEMIO_LIVE_CONFIRMATION}.`);
  }

  return {
    async submit(parts) {
      const requestPayload = { url: config.url, parts: maskPartsForLog(parts) };

      if (mode === 'ausemio-dry-run') {
        await logSink?.({ integrationType: mode, status: 'dry_run', requestPayload });
        return { outcome: 'accepted', status: null, dryRun: true };
      }

      let result: AusemioSubmitResult;
      let errorMessage: string | undefined;
      let errorFields: string[] | undefined;
      try {
        const response = await fetchImpl(config.url, {
          method: 'POST',
          body: toFormData(parts),
          headers: await siteHeaders(config.url, fetchImpl),
          redirect: 'manual',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        result = { outcome: outcomeOfStatus(response.status), status: response.status, dryRun: false };
        if (result.outcome !== 'accepted') {
          errorMessage = `HTTP ${response.status}`;
          errorFields = await errorFieldNames(response);
        }
        await response.body?.cancel().catch(() => undefined);
      } catch (error) {
        result = { outcome: neverConnected(error) ? 'refused' : 'unknown', status: null, dryRun: false };
        errorMessage = 'Network error';
      }

      try {
        await logSink?.({
          integrationType: mode,
          status: LOG_STATUS[result.outcome],
          requestPayload,
          responsePayload: { status: result.status, ...(errorFields ? { errorFields } : {}) },
          ...(errorMessage ? { errorMessage } : {}),
        });
      } catch {
        // The report has already been sent (or has already failed); a broken log must not change that outcome.
      }
      return result;
    },
  };
}

/** Writes submitter log entries to `integration_logs` (the table the admin log view already reads). */
export function createPostgresIntegrationLogSink(pool: Pick<Pool, 'query'>): IntegrationLogSink {
  return async (entry) => {
    await pool.query(
      `INSERT INTO integration_logs (integration_type, request_payload, response_payload, status, error_message)
       VALUES ($1, $2::jsonb, $3::jsonb, $4, $5)`,
      [
        entry.integrationType,
        JSON.stringify(entry.requestPayload ?? null),
        entry.responsePayload === undefined ? null : JSON.stringify(entry.responsePayload),
        entry.status,
        entry.errorMessage ?? null,
      ]
    );
  };
}
