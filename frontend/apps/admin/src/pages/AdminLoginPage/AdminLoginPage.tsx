import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useLocation, useNavigate } from 'react-router-dom';
import { AdminApiError } from '@admin/services/adminHttp';
import { useAdminAuth } from '@admin/context/AdminAuthContext';
import { adminPath } from '@admin/config/adminRoutes';
import { adminLoginSchema, type AdminLoginValues } from '@admin/schemas/adminSchema';
import { safeAdminReturnPath } from '@admin/utils/safeAdminReturnPath';
import styles from './AdminLoginPage.module.css';

/** Only a refused password may be called one; anything else would send the operator looking for a typo. */
function loginErrorMessage(error: unknown): string {
  const status = error instanceof AdminApiError ? error.status : undefined;
  if (status === 400 || status === 401) return 'Nesprávne používateľské meno alebo heslo.';
  if (status === 429) return 'Priveľa pokusov o prihlásenie. Skúste to znova o 15 minút.';
  return error instanceof AdminApiError ? error.message : 'Prihlásenie sa nepodarilo. Skúste to znova.';
}

export function AdminLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { admin, login } = useAdminAuth();
  const from = safeAdminReturnPath((location.state as { from?: unknown } | null)?.from, adminPath());

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<AdminLoginValues>({
    resolver: zodResolver(adminLoginSchema),
    defaultValues: { username: '', password: '' },
  });

  useEffect(() => {
    if (admin) {
      void navigate(from, { replace: true });
    }
  }, [admin, from, navigate]);

  const onSubmit = async (values: AdminLoginValues) => {
    try {
      await login(values.username, values.password);
      void navigate(from, { replace: true });
    } catch (error) {
      setError('root', { message: loginErrorMessage(error) });
    }
  };

  return (
    <section className={styles.section}>
      <h1 className={styles.heading}>Admin prihlásenie</h1>
      <p className={styles.note}>Správa verejného osvetlenia</p>

      <form className={styles.form} onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className={styles.field}>
          <label htmlFor="username">Používateľské meno</label>
          <input
            id="username"
            type="text"
            autoComplete="username"
            aria-invalid={Boolean(errors.username)}
            aria-describedby={errors.username ? 'username-error' : undefined}
            {...register('username')}
          />
          {errors.username && (
            <span id="username-error" className={styles.error}>
              {errors.username.message}
            </span>
          )}
        </div>

        <div className={styles.field}>
          <label htmlFor="password">Heslo</label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? 'password-error' : undefined}
            {...register('password')}
          />
          {errors.password && (
            <span id="password-error" className={styles.error}>
              {errors.password.message}
            </span>
          )}
        </div>

        {errors.root && (
          <p className={styles.error} role="alert">
            {errors.root.message}
          </p>
        )}

        <button type="submit" className={styles.button} disabled={isSubmitting}>
          {isSubmitting ? 'Prihlasujem…' : 'Prihlásiť sa'}
        </button>
      </form>
    </section>
  );
}
