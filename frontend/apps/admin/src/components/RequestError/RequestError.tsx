import styles from '@admin/styles/adminShared.module.css';

/** Says why data could not be loaded and lets the operator try again. */
export function RequestError({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  if (!message) return null;
  return (
    <>
      <p className={styles.error} role="alert">
        {message}
      </p>
      <button type="button" className={styles.buttonSecondary} onClick={onRetry}>
        Skúsiť znova
      </button>
    </>
  );
}
