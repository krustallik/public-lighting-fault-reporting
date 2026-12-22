import { useCallback, useEffect, useState } from 'react';
import { DataTable, type Column } from '@admin/components/DataTable/DataTable';
import { adminPath } from '@admin/config/adminRoutes';
import { useAdminAuth } from '@admin/context/AdminAuthContext';
import { adminApi } from '@admin/services/adminApi';
import styles from '@admin/styles/adminShared.module.css';
import type { AdminAccount } from '@admin/types/admin';
import { formatOperatorDateTime } from '@admin/utils/formatOperatorDateTime';
import { errorMessage } from '@admin/utils/errorMessage';
import { ChangePasswordForm } from './ChangePasswordForm';
import { NewAccountForm } from './NewAccountForm';

/** Every administrator may add another one; only the first one sees and manages the accounts. */
export function AdminAccountsPage() {
  const { admin } = useAdminAuth();
  const isMain = admin?.isMain === true;
  const [accounts, setAccounts] = useState<AdminAccount[] | null>(null);
  const [changing, setChanging] = useState<AdminAccount | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isMain) return;
    try {
      setAccounts(await adminApi.listAdminAccounts());
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause, 'Účty sa nepodarilo načítať.'));
    }
  }, [isMain]);

  useEffect(() => {
    void load();
  }, [load]);

  const announce = (text: string) => {
    setMessage(text);
    void load();
  };

  const remove = async (account: AdminAccount) => {
    if (!window.confirm(`Naozaj zmazať účet ${account.username}? Túto zmenu nemožno vrátiť.`)) return;
    setMessage(null);
    try {
      await adminApi.deleteAdminAccount(account.id);
      if (changing?.id === account.id) setChanging(null);
      announce(`Účet ${account.username} bol zmazaný.`);
    } catch (cause) {
      setError(errorMessage(cause, 'Účet sa nepodarilo zmazať.'));
    }
  };

  const passwordChanged = (account: AdminAccount) => {
    setChanging(null);
    // The change signs the account out everywhere, this browser included.
    if (account.id === admin?.id) window.location.assign(adminPath('login'));
    else announce(`Heslo účtu ${account.username} bolo zmenené.`);
  };

  const columns: ReadonlyArray<Column<AdminAccount>> = [
    {
      label: 'Používateľské meno',
      cell: ({ username, isMain: first }) => `${username}${first ? ' (prvý administrátor)' : ''}`,
    },
    { label: 'Meno', cell: ({ fullName }) => fullName ?? '—' },
    { label: 'Vytvorený', cell: ({ createdAt }) => formatOperatorDateTime(createdAt) },
    {
      label: 'Akcie',
      actions: true,
      cell: (account) => (
        <>
          <button
            type="button"
            className={styles.linkButton}
            aria-label={`Zmeniť heslo účtu ${account.username}`}
            onClick={() => {
              setMessage(null);
              setChanging(account);
            }}
          >
            Zmeniť heslo
          </button>
          {!account.isMain && (
            <button
              type="button"
              className={styles.linkButton}
              aria-label={`Zmazať účet ${account.username}`}
              onClick={() => void remove(account)}
            >
              Zmazať
            </button>
          )}
        </>
      ),
    },
  ];

  return (
    <section className={`${styles.page} ${styles.widePage}`}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.heading}>Administrátori</h1>
          {!isMain && <p className={styles.muted}>Heslá mení a účty maže prvý administrátor.</p>}
        </div>
      </header>
      <NewAccountForm onCreated={(username) => announce(`Účet ${username} bol vytvorený.`)} />
      {message && (
        <p className={styles.success} role="status">
          {message}
        </p>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {isMain && !accounts && !error && <p role="status">Načítavam účty…</p>}
      {changing && (
        <ChangePasswordForm
          key={changing.id}
          account={changing}
          onChanged={() => passwordChanged(changing)}
          onCancel={() => setChanging(null)}
        />
      )}
      {accounts && <DataTable columns={columns} rows={accounts} rowKey={(account) => account.id} />}
    </section>
  );
}
