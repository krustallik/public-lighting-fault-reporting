import { useEffect, useId, useState } from 'react';
import { adminApi } from '@admin/services/adminApi';
import type { ContactVerificationSettings, MailHealth, MapTilesHealth, SmsHealth } from '@admin/types/admin';
import shared from '@admin/styles/adminShared.module.css';
import { errorMessage } from '@admin/utils/errorMessage';
import styles from './EmailVerificationCard.module.css';

type PillState = 'works' | 'warn' | 'broken' | 'off';

function formatCredit(balance: number, currency: string): string {
  const formatted = balance.toLocaleString('sk-SK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${formatted} ${currency === 'EUR' ? '€' : currency}`;
}

function mailPill(
  configured: boolean,
  health: MailHealth | null,
): { state: PillState; label: string; detail?: string } {
  if (!configured) return { state: 'off', label: 'Vypnuté', detail: 'SMTP server nie je nastavený.' };
  if (!health) return { state: 'works', label: 'Nastavené' };
  if (health.works) return { state: 'works', label: 'Funguje', detail: health.from };
  if (health.error === 'login') return { state: 'broken', label: 'Nefunguje', detail: 'Prihlásenie na SMTP zlyhalo.' };
  if (health.error === 'connection')
    return { state: 'broken', label: 'Nefunguje', detail: 'Nedá sa pripojiť na SMTP.' };
  return { state: 'broken', label: 'Nefunguje', detail: 'SMTP server hlási chybu.' };
}

function smsPill(configured: boolean, health: SmsHealth | null): { state: PillState; label: string; detail?: string } {
  if (!configured) return { state: 'off', label: 'Vypnuté', detail: 'SMS brána nie je nastavená.' };
  if (!health) return { state: 'works', label: 'Nastavené' };
  if (health.works) {
    const low = health.balance !== null && health.balance < 1;
    const label = health.balance !== null ? `Funguje · ${formatCredit(health.balance, health.currency)}` : 'Funguje';
    return { state: low ? 'warn' : 'works', label, detail: `Odosielateľ: ${health.from}` };
  }
  if (health.error === 'credit') return { state: 'broken', label: 'Nefunguje', detail: 'Došiel kredit na SMS bráne.' };
  if (health.error === 'auth') return { state: 'broken', label: 'Nefunguje', detail: 'Neplatný API kľúč SMS brány.' };
  if (health.error === 'connection')
    return { state: 'broken', label: 'Nefunguje', detail: 'Nedá sa spojiť s SMS bránou.' };
  return { state: 'broken', label: 'Nefunguje', detail: 'SMS brána hlási chybu.' };
}

function mapPill(health: MapTilesHealth | null | undefined): { state: PillState; label: string; detail?: string } {
  if (!health) return { state: 'off', label: 'Neoverené' };
  if (health.works) return { state: 'works', label: 'Funguje', detail: health.provider };
  return {
    state: 'broken',
    label: 'Nefunguje',
    detail: health.error === 'http' ? `${health.provider} vrátil chybu.` : `${health.provider} je nedostupný.`,
  };
}

/** Runtime switches for one-time e-mail/SMS OTP codes and live status of external services. */
export function EmailVerificationCard() {
  const helpId = useId();
  const [settings, setSettings] = useState<ContactVerificationSettings | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState<'email' | 'phone' | null>(null);

  useEffect(() => {
    let cancelled = false;
    adminApi
      .getContactVerificationSettings()
      .then((data) => {
        if (!cancelled) setSettings(data);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadFailed(true);
        setError('Nastavenie overenia kontaktov sa nepodarilo načítať');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleEmail = async (enabled: boolean) => {
    setSaving('email');
    setError(null);
    try {
      const updated = await adminApi.setEmailVerificationSetting(enabled);
      setSettings((prev) =>
        prev
          ? { ...prev, email: { ...prev.email, enabled: updated.enabled, configured: updated.mailConfigured } }
          : prev,
      );
    } catch (err) {
      setError(errorMessage(err, 'Zmenu sa nepodarilo uložiť'));
    } finally {
      setSaving(null);
    }
  };

  const togglePhone = async (enabled: boolean) => {
    setSaving('phone');
    setError(null);
    try {
      const updated = await adminApi.setPhoneVerificationSetting(enabled);
      setSettings((prev) =>
        prev
          ? { ...prev, phone: { ...prev.phone, enabled: updated.enabled, configured: updated.smsConfigured } }
          : prev,
      );
    } catch (err) {
      setError(errorMessage(err, 'Zmenu sa nepodarilo uložiť'));
    } finally {
      setSaving(null);
    }
  };

  const mail = settings ? mailPill(settings.email.configured, settings.email.health) : null;
  const sms = settings ? smsPill(settings.phone.configured, settings.phone.health) : null;
  const tiles = settings?.mapTiles ? mapPill(settings.mapTiles) : null;

  return (
    <section className={`${shared.card} ${styles.card}`} aria-labelledby="contact-verification-heading">
      <div className={styles.header}>
        <h2 id="contact-verification-heading">Overenie kontaktov a stav služieb</h2>
        <button
          type="button"
          className={styles.helpButton}
          aria-expanded={helpOpen}
          aria-controls={helpId}
          aria-label="Nápoveda: Overenie kontaktov a stav služieb"
          title={helpOpen ? 'Skryť vysvetlenie' : 'Zobraziť vysvetlenie'}
          onClick={() => setHelpOpen((open) => !open)}
        >
          ?
        </button>
      </div>

      {helpOpen && (
        <div id={helpId} className={styles.helpPanel}>
          <p>Formát telefónu aj e-mailu sa kontroluje vždy. Prepínače zapínajú dodatočné 6-miestne jednorazové kódy.</p>
          <p>
            Server pravidelne kontroluje dostupnosť SMTP, SMS brány a mapových podkladov.
            {settings?.alertEmailConfigured
              ? ' Pri výpadku externej služby automaticky odošle upozornenie na e-mail správcu (ALERT_EMAIL).'
              : ' Ak správca nastaví ALERT_EMAIL na serveri, pri výpadku dostane automatické upozornenie e-mailom.'}
          </p>
        </div>
      )}

      {settings && mail && sms && (
        <div className={styles.serviceList}>
          <div className={styles.serviceRow}>
            <label
              className={`${shared.checkboxRow} ${styles.toggleLabel}`}
              title={settings.email.configured ? undefined : 'Na serveri ešte nie je nastavené odosielanie e-mailov'}
            >
              <input
                type="checkbox"
                checked={settings.email.enabled}
                disabled={saving !== null || (!settings.email.enabled && !settings.email.configured)}
                onChange={(event) => void toggleEmail(event.target.checked)}
              />
              <span>Overovať e-mail jednorazovým kódom</span>
            </label>
            <span className={styles.statusPill} data-state={mail.state}>
              {mail.label}
            </span>
            {mail.detail && (
              <p className={`${mail.state === 'broken' ? shared.error : shared.muted} ${styles.serviceDetail}`}>
                {mail.detail}
              </p>
            )}
          </div>

          <div className={styles.serviceRow}>
            <label
              className={`${shared.checkboxRow} ${styles.toggleLabel}`}
              title={settings.phone.configured ? undefined : 'Na serveri ešte nie je nastavená SMS brána'}
            >
              <input
                type="checkbox"
                checked={settings.phone.enabled}
                disabled={saving !== null || (!settings.phone.enabled && !settings.phone.configured)}
                onChange={(event) => void togglePhone(event.target.checked)}
              />
              <span>Overovať telefónne číslo SMS kódom</span>
            </label>
            <span className={styles.statusPill} data-state={sms.state}>
              {sms.label}
            </span>
            {sms.detail && (
              <p className={`${sms.state === 'broken' ? shared.error : shared.muted} ${styles.serviceDetail}`}>
                {sms.detail}
              </p>
            )}
          </div>

          {tiles && (
            <div className={styles.serviceRow}>
              <div className={styles.serviceMeta}>
                <strong>Mapové podklady</strong>
                {tiles.detail && (
                  <span className={tiles.state === 'broken' ? shared.error : shared.muted}>{tiles.detail}</span>
                )}
              </div>
              <span className={styles.statusPill} data-state={tiles.state}>
                {tiles.label}
              </span>
            </div>
          )}
        </div>
      )}

      {error && (
        <p className={shared.error} role="alert">
          {error}
        </p>
      )}
      {!settings && !loadFailed && <p>Načítavam…</p>}
    </section>
  );
}
