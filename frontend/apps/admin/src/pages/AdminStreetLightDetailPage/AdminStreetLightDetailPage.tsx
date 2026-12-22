import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { adminPath } from '@admin/config/adminRoutes';
import { formatOperatorDateTime } from '@admin/utils/formatOperatorDateTime';
import { adminApi } from '@admin/services/adminApi';
import { mapAdminStreetLight } from '@admin/types/admin';
import styles from '@admin/styles/adminShared.module.css';
import { errorMessage } from '@admin/utils/errorMessage';

export function AdminStreetLightDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [point, setPoint] = useState<ReturnType<typeof mapAdminStreetLight> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!id) return;
    adminApi
      .getStreetLight(Number(id))
      .then((row) => setPoint(mapAdminStreetLight(row)))
      .catch((err) => setError(errorMessage(err, 'Načítanie zlyhalo')));
  }, [id]);

  const handleDelete = async () => {
    if (
      !id ||
      !window.confirm(`Naozaj zmazať svetelný bod ${point?.inventoryNumber ?? id}? Túto zmenu nemožno vrátiť.`)
    )
      return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await adminApi.deleteStreetLight(Number(id));
      void navigate(adminPath('street-lights'));
    } catch (err) {
      setDeleteError(errorMessage(err, 'Zmazanie zlyhalo'));
      setDeleting(false);
    }
  };

  if (error) {
    return (
      <section className={styles.page}>
        <p className={styles.error} role="alert">
          {error}
        </p>
        <Link to={adminPath('street-lights')} className={styles.buttonSecondary}>
          Späť na zoznam
        </Link>
      </section>
    );
  }
  if (!point) return <p role="status">Načítavam…</p>;

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.heading}>Svetelný bod {point.inventoryNumber}</h1>
        <div className={styles.actions}>
          <Link to={adminPath('street-lights')} className={styles.buttonSecondary}>
            Späť na zoznam
          </Link>
          <Link to={adminPath('street-lights', point.id, 'edit')} className={styles.buttonSecondary}>
            Upraviť
          </Link>
          <button type="button" className={styles.buttonDanger} disabled={deleting} onClick={() => void handleDelete()}>
            {deleting ? 'Mažem…' : 'Zmazať'}
          </button>
        </div>
      </header>
      {deleteError && (
        <p className={styles.error} role="alert">
          {deleteError}
        </p>
      )}

      <dl className={`${styles.card} ${styles.detailGrid}`}>
        <dt>Číslo stožiara</dt>
        <dd>{point.inventoryNumber ?? '—'}</dd>
        <dt>ID v evidencii</dt>
        <dd>{point.id}</dd>
        <dt>Súradnice</dt>
        <dd>
          {point.latitude}, {point.longitude}
        </dd>
        <dt>Vytvorené</dt>
        <dd>{formatOperatorDateTime(point.createdAt)}</dd>
        <dt>Upravené</dt>
        <dd>{formatOperatorDateTime(point.updatedAt)}</dd>
      </dl>
    </section>
  );
}
