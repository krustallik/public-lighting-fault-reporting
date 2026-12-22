import { useState, type FormEvent } from 'react';
import { adminApi } from '@admin/services/adminApi';
import shared from '@admin/styles/adminShared.module.css';
import type { AdminAccount } from '@admin/types/admin';
import { errorMessage } from '@admin/utils/errorMessage';
import { PASSWORD_HINT, PasswordFields, passwordProblem } from './PasswordFields';
import styles from './AdminAccountsPage.module.css';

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
      setError(errorMessage(cause, 'Heslo sa nepodarilo zmeniť.'));
      setSaving(false);
    }
  };

  return (
    <section className={styles.panel} aria-labelledby="change-password-heading">
      <h2 id="change-password-heading">Nové heslo pre účet {account.username}</h2>
      <p className={shared.muted}>{PASSWORD_HINT} Účet sa zároveň odhlási na všetkých zariadeniach.</p>
      <form className={styles.form} onSubmit={(event) => void submit(event)}>
        <PasswordFields value={password} repeated={repeated} onChange={setPassword} onRepeatedChange={setRepeated} />
        <div className={styles.formActions}>
          <button type="submit" className={shared.button} disabled={saving}>
            {saving ? 'Ukladám…' : 'Zmeniť heslo'}
          </button>
          <button type="button" className={shared.buttonSecondary} onClick={onCancel}>
            Zrušiť
          </button>
        </div>
      </form>
      {error && (
        <p className={shared.error} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
