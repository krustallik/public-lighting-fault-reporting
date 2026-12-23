import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { adminPath } from '@admin/config/adminRoutes';
import { adminApi } from '@admin/services/adminApi';
import { AdminApiError } from '@admin/services/adminHttp';
import {
  streetLightSchema,
  type StreetLightFormInput,
  type StreetLightFormValues,
} from '@admin/schemas/streetLightSchema';
import styles from '@admin/styles/adminShared.module.css';
import { errorMessage } from '@admin/utils/errorMessage';

export function AdminStreetLightFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(!isEdit);
  const [updatedAt, setUpdatedAt] = useState('');
  /** Why the server did not save, when the administrator can decide what to do about it. */
  const [refusal, setRefusal] = useState<'LAMP_CHANGED' | 'LAMP_OUTSIDE_CITY' | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<StreetLightFormInput, unknown, StreetLightFormValues>({
    resolver: zodResolver(streetLightSchema),
    defaultValues: {
      inventoryNumber: '',
      latitude: '',
      longitude: '',
    },
  });

  const load = useCallback(() => {
    if (!id) return;
    adminApi
      .getStreetLight(Number(id))
      .then((row) => {
        setUpdatedAt(row.updated_at);
        setRefusal(null);
        reset({
          inventoryNumber: row.inventory_number,
          latitude: Number(row.latitude),
          longitude: Number(row.longitude),
        });
        setLoaded(true);
      })
      .catch((err) => setLoadError(errorMessage(err, 'Načítanie zlyhalo')));
  }, [id, reset]);
  useEffect(load, [load]);

  const save = async (values: StreetLightFormValues, allowOutside?: true) => {
    setRefusal(null);
    try {
      if (isEdit && id) {
        await adminApi.updateStreetLight(Number(id), { ...values, updatedAt, allowOutside });
        void navigate(adminPath('street-lights', id));
      } else {
        const created = await adminApi.createStreetLight({ ...values, allowOutside });
        void navigate(adminPath('street-lights', created.id));
      }
    } catch (err) {
      const code = err instanceof AdminApiError ? err.code : undefined;
      if (code === 'LAMP_CHANGED' || code === 'LAMP_OUTSIDE_CITY') setRefusal(code);
      setError('root', {
        message: errorMessage(err, 'Uloženie zlyhalo'),
      });
    }
  };

  if (loadError) {
    return (
      <section className={styles.page}>
        <p className={styles.error} role="alert">
          {loadError}
        </p>
        <Link to={adminPath('street-lights')} className={styles.buttonSecondary}>
          Späť na zoznam
        </Link>
      </section>
    );
  }
  if (!loaded) return <p role="status">Načítavam…</p>;

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.heading}>{isEdit ? 'Upraviť svetelný bod' : 'Nový svetelný bod'}</h1>
        <Link to={adminPath('street-lights')} className={styles.buttonSecondary}>
          Späť na zoznam
        </Link>
      </header>

      <form
        className={`${styles.card} ${styles.form}`}
        onSubmit={handleSubmit((values) => save(values))}
        onChange={() => setRefusal(null)}
        noValidate
      >
        <div className={styles.field}>
          <label htmlFor="inventoryNumber">Číslo stožiara *</label>
          <input
            id="inventoryNumber"
            aria-invalid={Boolean(errors.inventoryNumber)}
            aria-describedby={errors.inventoryNumber ? 'inventoryNumber-error' : undefined}
            {...register('inventoryNumber')}
          />
          {errors.inventoryNumber && (
            <span id="inventoryNumber-error" className={styles.error}>
              {errors.inventoryNumber.message}
            </span>
          )}
        </div>

        <div className={styles.field}>
          <label htmlFor="latitude">Zemepisná šírka *</label>
          <input
            id="latitude"
            type="number"
            step="any"
            aria-invalid={Boolean(errors.latitude)}
            aria-describedby={errors.latitude ? 'latitude-error' : undefined}
            {...register('latitude')}
          />
          {errors.latitude && (
            <span id="latitude-error" className={styles.error}>
              {errors.latitude.message}
            </span>
          )}
        </div>

        <div className={styles.field}>
          <label htmlFor="longitude">Zemepisná dĺžka *</label>
          <input
            id="longitude"
            type="number"
            step="any"
            aria-invalid={Boolean(errors.longitude)}
            aria-describedby={errors.longitude ? 'longitude-error' : undefined}
            {...register('longitude')}
          />
          {errors.longitude && (
            <span id="longitude-error" className={styles.error}>
              {errors.longitude.message}
            </span>
          )}
        </div>

        {errors.root && (
          <p className={styles.error} role="alert">
            {errors.root.message}
          </p>
        )}
        {refusal === 'LAMP_CHANGED' && (
          <button type="button" className={styles.buttonSecondary} onClick={load}>
            Načítať aktuálne údaje
          </button>
        )}
        {refusal === 'LAMP_OUTSIDE_CITY' && (
          <button
            type="button"
            className={styles.buttonSecondary}
            disabled={isSubmitting}
            onClick={() => void handleSubmit((values) => save(values, true))()}
          >
            Uložiť aj tak
          </button>
        )}

        <button type="submit" className={styles.button} disabled={isSubmitting}>
          {isSubmitting ? 'Ukladám…' : 'Uložiť'}
        </button>
      </form>
    </section>
  );
}
