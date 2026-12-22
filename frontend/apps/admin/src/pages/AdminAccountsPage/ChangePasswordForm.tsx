import { useState, type FormEvent } from 'react';
import { adminApi } from '@admin/services/adminApi';
import styles from '@admin/styles/adminShared.module.css';
import type { AdminAccount } from '@admin/types/admin';
import { PASSWORD_HINT, PasswordFields, passwordProblem } from './PasswordFields';

interface ChangePasswordFormProps {
  account: AdminAccount;
  onChanged: () => void;
  onCancel: () => void;
}

export function ChangePasswordForm({ account, onChanged, onCancel }: ChangePasswordFormProps) {
  const [password, setPassword] = useState('');
  const [repeated, setRepeated] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const problem = passwordProblem(password, repeated);
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      await adminApi.changeAdminPassword(account.id, password);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Heslo sa nepodarilo zmeniť.');
      setSaving(false);
    }
  };

  return (
    <section className={styles.provisionPanel} aria-labelledby="change-password-heading">
      <h2 id="change-password-heading">Nové heslo pre účet {account.username}</h2>
      <p className={styles.muted}>{PASSWORD_HINT} Účet sa zároveň odhlási na všetkých zariadeniach.</p>
      <form className={styles.accountForm} onSubmit={(event) => void submit(event)}>
        <PasswordFields value={password} repeated={repeated} onChange={setPassword} onRepeatedChange={setRepeated} />
        <div className={styles.rowActions}>
          <button type="submit" className={styles.button} disabled={saving}>{saving ? 'Ukladám…' : 'Zmeniť heslo'}</button>
          <button type="button" className={styles.buttonSecondary} onClick={onCancel}>Zrušiť</button>
        </div>
      </form>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </section>
  );
}
