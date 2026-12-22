import { useState, type FormEvent } from 'react';
import { adminApi } from '@admin/services/adminApi';
import shared from '@admin/styles/adminShared.module.css';
import { errorMessage } from '@admin/utils/errorMessage';
import { PASSWORD_HINT, PasswordFields, passwordProblem } from './PasswordFields';
import styles from './AdminAccountsPage.module.css';

export function NewAccountForm({ onCreated }: { onCreated: (username: string) => void }) {
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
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
      const account = await adminApi.createAdminAccount({
        username,
        password,
        ...(fullName.trim() ? { fullName } : {}),
      });
      setUsername('');
      setFullName('');
      setPassword('');
      setRepeated('');
      setOpen(false);
      onCreated(account.username);
    } catch (cause) {
      setError(errorMessage(cause, 'Účet sa nepodarilo vytvoriť.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <details className={styles.panel} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Pridať administrátorský účet</summary>
      <p className={shared.muted}>Meno: aspoň 3 znaky bez diakritiky a medzier. {PASSWORD_HINT}</p>
      <form className={styles.form} onSubmit={(event) => void submit(event)}>
        <label>
          Používateľské meno
          <input
            autoComplete="off"
            required
            minLength={3}
            maxLength={80}
            pattern="[A-Za-z0-9._\-]{3,80}"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
          />
        </label>
        <label>
          Meno administrátora (voliteľné)
          <input
            autoComplete="off"
            maxLength={200}
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
          />
        </label>
        <PasswordFields value={password} repeated={repeated} onChange={setPassword} onRepeatedChange={setRepeated} />
        <button type="submit" className={shared.button} disabled={saving}>
          {saving ? 'Vytváram…' : 'Vytvoriť účet'}
        </button>
      </form>
      {error && (
        <p className={shared.error} role="alert">
          {error}
        </p>
      )}
    </details>
  );
}
