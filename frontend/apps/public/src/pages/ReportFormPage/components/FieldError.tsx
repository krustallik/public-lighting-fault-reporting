import styles from '../fields.module.css';

/** Message under a field; the field points to it by `aria-describedby`. */
export function FieldError({ field, message }: { field: string; message?: string | null }) {
  if (!message) return null;
  return (
    <span className={styles.error} id={`${field}-error`}>
      {message}
    </span>
  );
}

/** Attributes that tell a screen reader about a wrong field. */
export function errorAttributes(field: string, message: unknown, hintId?: string) {
  const describedBy = [message ? `${field}-error` : '', hintId ?? ''].filter(Boolean).join(' ');
  return { 'aria-invalid': Boolean(message), 'aria-describedby': describedBy || undefined };
}
