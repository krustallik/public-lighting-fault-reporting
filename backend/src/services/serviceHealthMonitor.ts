import type { MailHealth } from './emailVerification/emailVerificationProvider.js';
import type { SmsHealth } from './emailVerification/smsVerificationProvider.js';

interface MapTilesHealth {
  works: boolean;
  provider: string;
  error: 'http' | 'connection' | null;
}

interface ExternalServicesHealth {
  mail: MailHealth | null;
  sms: SmsHealth | null;
  mapTiles: MapTilesHealth;
}

interface ServiceHealthMonitorOptions {
  mapTileUrl: string;
  alertEmail?: string;
  checkMailHealth?: () => Promise<MailHealth>;
  checkSmsHealth?: () => Promise<SmsHealth>;
  sendAlertEmail?: (to: string, subject: string, text: string) => Promise<void>;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export interface ServiceHealthMonitor {
  readonly alertEmailConfigured: boolean;
  checkAll(): Promise<ExternalServicesHealth>;
}

const TIMEOUT_MS = 8_000;
const MAP_TILES_CACHE_MS = 5 * 60_000;
const ALERT_COOLDOWN_MS = 6 * 60 * 60_000;

/** Substitutes a single Košice center tile (z=13, x=4579, y=2825) into a standard XYZ tile URL template. */
export function sampleTileUrl(template: string): { url: string; provider: string } {
  const filled = template
    .replaceAll('{s}', 'a')
    .replaceAll('{z}', '13')
    .replaceAll('{x}', '4579')
    .replaceAll('{y}', '2825')
    .replaceAll('{r}', '');
  try {
    const parsed = new URL(filled);
    return { url: parsed.toString(), provider: parsed.hostname };
  } catch {
    return { url: filled, provider: 'unknown' };
  }
}

export async function checkMapTilesHealth(template: string, fetchImpl: typeof fetch = fetch): Promise<MapTilesHealth> {
  const { url, provider } = sampleTileUrl(template);
  const headers = { 'User-Agent': 'KosiceLightingHealthCheck/1.0' };
  try {
    let response = await fetchImpl(url, { method: 'HEAD', headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status === 405) {
      response = await fetchImpl(url, {
        method: 'GET',
        headers: { ...headers, Range: 'bytes=0-0' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    }
    await response.body?.cancel().catch(() => undefined);
    const works = response.ok || response.status === 304;
    return { works, provider, error: works ? null : 'http' };
  } catch {
    return { works: false, provider, error: 'connection' };
  }
}

/**
 * Checks SMTP, SMS gateway, and map tile availability; when ALERT_EMAIL is configured and an
 * external service fails, sends a deduplicated alert e-mail (at most once per 6 hours per outage,
 * re-armed automatically once the service recovers).
 */
export function createServiceHealthMonitor(options: ServiceHealthMonitorOptions): ServiceHealthMonitor {
  const now = options.now ?? Date.now;
  const fetchImpl = options.fetchImpl ?? fetch;
  let cachedTiles: { value: MapTilesHealth; expiresAt: number } | undefined;
  const lastAlertAt = new Map<string, number>();

  const checkTilesCached = async (): Promise<MapTilesHealth> => {
    if (cachedTiles && cachedTiles.expiresAt > now()) return cachedTiles.value;
    const value = await checkMapTilesHealth(options.mapTileUrl, fetchImpl);
    cachedTiles = { value, expiresAt: now() + MAP_TILES_CACHE_MS };
    return value;
  };

  const handleState = async (key: string, works: boolean, label: string, detail: string): Promise<void> => {
    if (works) {
      lastAlertAt.delete(key);
      return;
    }
    if (!options.alertEmail || !options.sendAlertEmail) return;
    const previous = lastAlertAt.get(key);
    if (previous !== undefined && now() - previous < ALERT_COOLDOWN_MS) return;
    lastAlertAt.set(key, now());
    const when = new Date(now()).toISOString();
    const subject = `[Verejné osvetlenie Košice] Výpadok služby: ${label}`;
    const text = [
      `Externá služba „${label}“ momentálne nefunguje.`,
      `Detail: ${detail}`,
      `Čas kontroly (UTC): ${when}`,
      '',
      'Toto upozornenie sa odošle najviac raz za 6 hodín počas jedného výpadku.',
    ].join('\n');
    await options.sendAlertEmail(options.alertEmail, subject, text).catch(() => undefined);
  };

  return {
    alertEmailConfigured: Boolean(options.alertEmail && options.sendAlertEmail),
    async checkAll() {
      const [mail, sms, mapTiles] = await Promise.all([
        options.checkMailHealth ? options.checkMailHealth() : Promise.resolve(null),
        options.checkSmsHealth ? options.checkSmsHealth() : Promise.resolve(null),
        checkTilesCached(),
      ]);

      if (mail) {
        await handleState('mail', mail.works, 'E-mail (SMTP)', mail.error ?? 'unknown');
      }
      if (sms) {
        const detail =
          sms.error === 'credit'
            ? 'Došiel kredit na SMS bráne (0 EUR).'
            : sms.error === 'auth'
              ? 'Neplatný API kľúč SMS brány.'
              : 'Nepodarilo sa spojiť s SMS bránou.';
        await handleState('sms', sms.works, 'SMS brána', detail);
      }
      await handleState(
        'mapTiles',
        mapTiles.works,
        `Mapové podklady (${mapTiles.provider})`,
        mapTiles.error === 'http' ? 'Server mapových dlaždíc vrátil chybu.' : 'Server mapových dlaždíc je nedostupný.',
      );

      return { mail, sms, mapTiles };
    },
  };
}
