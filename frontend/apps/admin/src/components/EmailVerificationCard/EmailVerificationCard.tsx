import { useEffect, useState } from 'react';
import { adminApi } from '@admin/services/adminApi';
import type { ContactVerificationSettings, MailHealth, SmsHealth } from '@admin/types/admin';
import shared from '@admin/styles/adminShared.module.css';
import { errorMessage } from '@admin/utils/errorMessage';
import styles from './EmailVerificationCard.module.css';

function mailStatusText(configured: boolean, health: MailHealth | null): { ok: boolean; text: string } {
  if (!configured) return { ok: false, text: 'E-mailová služba nie je na serveri nastavená.' };
  if (!health) return { ok: true, text: 'E-mailová služba je nastavená.' };
  if (health.works) return { ok: true, text: `E-mail funguje (${health.from}).` };
  if (health.error === 'login') return { ok: false, text: 'E-mail: prihlásenie na SMTP server zlyhalo.' };
  if (health.error === 'connection') return { ok: false, text: 'E-mail: nepodarilo sa pripojiť na SMTP server.' };
  return { ok: false, text: 'E-mail: služba momentálne hlási chybu.' };
}

function smsStatusText(configured: boolean, health: SmsHealth | null): { ok: boolean; text: string } {
  if (!configured) return { ok: false, text: 'SMS brána nie je na serveri nastavená.' };
  if (!health) return { ok: true, text: 'SMS brána je nastavená.' };
  if (health.works) {
    const credit = health.balance !== null ? ` · kredit ${health.balance.toFixed(2)} ${health.currency}` : '';
    return { ok: true, text: `SMS funguje (${health.from})${credit}.` };
  }
  if (health.error === 'credit') return { ok: false, text: 'SMS: došiel kredit na bráne.' };
  if (health.error === 'auth') return { ok: false, text: 'SMS: neplatný API kľúč.' };
  if (health.error === 'connection') return { ok: false, text: 'SMS: nepodarilo sa spojiť s SMS bránou.' };
  return { ok: false, text: 'SMS: brána momentálne hlási chybu.' };
}

/** Runtime switches for one-time e-mail and SMS verification codes on the public report form. */
export function EmailVerificationCard() {
  const [settings, setSettings] = useState<ContactVerificationSettings | null>(null);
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

  const mailStatus = settings ? mailStatusText(settings.email.configured, settings.email.health) : null;
  const smsStatus = settings ? smsStatusText(settings.phone.configured, settings.phone.health) : null;

  return (
    <section className={`${shared.card} ${styles.card}`} aria-labelledby="contact-verification-heading">
      <div className={styles.body}>
        <h2 id="contact-verification-heading">Overenie kontaktov (OTP)</h2>
        {settings && (
          <div className={styles.channels}>
            <div className={styles.channel}>
              <label
                className={shared.checkboxRow}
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
              {mailStatus && <p className={mailStatus.ok ? styles.ok : styles.warn}>{mailStatus.text}</p>}
            </div>

            <div className={styles.channel}>
              <label
                className={shared.checkboxRow}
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
              {smsStatus && <p className={smsStatus.ok ? styles.ok : styles.warn}>{smsStatus.text}</p>}
            </div>
          </div>
        )}
        {error && (
          <p className={shared.error} role="alert">
            {error}
          </p>
        )}
        {!settings && !loadFailed && <p>Načítavam…</p>}
      </div>
      <p className={`${shared.muted} ${styles.footerNote}`}>
        Formát telefónu aj e-mailu sa kontroluje vždy. Prepínače zapínajú dodatočné 6-miestne jednorazové kódy.
      </p>
    </section>
  );
}
