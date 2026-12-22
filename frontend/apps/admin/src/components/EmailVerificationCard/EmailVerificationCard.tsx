import { useEffect, useState } from 'react';
import { adminApi } from '@admin/services/adminApi';
import type { EmailVerificationSetting } from '@admin/types/admin';
import shared from '@admin/styles/adminShared.module.css';
import { errorMessage } from '@admin/utils/errorMessage';
import styles from './EmailVerificationCard.module.css';

/** Runtime switch for the one-time e-mail code check on the public report form. */
export function EmailVerificationCard() {
  const [verification, setVerification] = useState<EmailVerificationSetting | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    adminApi
      .getEmailVerificationSetting()
      .then((setting) => {
        if (!cancelled) setVerification(setting);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadFailed(true);
        setError('Nastavenie overenia e-mailu sa nepodarilo načítať');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = async (enabled: boolean) => {
    setSaving(true);
    setError(null);
    try {
      setVerification(await adminApi.setEmailVerificationSetting(enabled));
    } catch (err) {
      setError(errorMessage(err, 'Zmenu sa nepodarilo uložiť'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={`${shared.card} ${styles.card}`} aria-labelledby="email-verification-heading">
      <h2 id="email-verification-heading">Overenie e-mailu</h2>
      {verification && (
        <label
          className={shared.checkboxRow}
          title={verification.mailConfigured ? undefined : 'Na serveri ešte nie je nastavené odosielanie e-mailov'}
        >
          <input
            type="checkbox"
            checked={verification.enabled}
            disabled={saving || (!verification.enabled && !verification.mailConfigured)}
            onChange={(event) => void toggle(event.target.checked)}
          />
          <span>Overovať e-mail jednorazovým kódom pred odoslaním hlásenia</span>
        </label>
      )}
      {verification && !verification.enabled && !verification.mailConfigured && (
        <p className={shared.muted}>Zapnúť sa dá až po nastavení odosielania e-mailov na serveri.</p>
      )}
      {error && (
        <p className={shared.error} role="alert">
          {error}
        </p>
      )}
      {!verification && !loadFailed && <p>Načítavam…</p>}
    </section>
  );
}
