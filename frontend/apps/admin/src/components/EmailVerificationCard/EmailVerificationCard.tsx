import { useEffect, useState } from 'react';
import { adminApi } from '@admin/services/adminApi';
import type { EmailVerificationSetting } from '@admin/types/admin';
import styles from '@admin/styles/adminShared.module.css';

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
      .then((setting) => { if (!cancelled) setVerification(setting); })
      .catch(() => {
        if (cancelled) return;
        setLoadFailed(true);
        setError('Nastavenie overenia e-mailu sa nepodarilo načítať');
      });
    return () => { cancelled = true; };
  }, []);

  const toggle = async (enabled: boolean) => {
    setSaving(true);
    setError(null);
    try {
      setVerification(await adminApi.setEmailVerificationSetting(enabled));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Zmenu sa nepodarilo uložiť');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={styles.card}>
      {verification && (
        <label
          className={styles.checkboxRow}
          title={verification.resendConfigured ? undefined : 'Vyžaduje nastavený RESEND_API_KEY na serveri'}
        >
          <input
            type="checkbox"
            checked={verification.enabled}
            disabled={saving || (!verification.enabled && !verification.resendConfigured)}
            onChange={(event) => void toggle(event.target.checked)}
          />
          <span>Overovať e-mail jednorazovým kódom pred odoslaním hlásenia</span>
        </label>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!verification && !loadFailed && <p>Načítavam…</p>}
    </section>
  );
}
