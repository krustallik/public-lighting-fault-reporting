import styles from './AdminImportPanel.module.css';

export interface ImportCount {
  label: string;
  count: number;
  bad?: boolean;
  selected?: boolean;
  onSelect?: () => void;
}

/** Numbers of an import; one with `onSelect` is a button that shows its rows. */
export function ImportCounts({ items }: { items: readonly ImportCount[] }) {
  return (
    <ul className={styles.counts}>
      {items.map(({ label, count, bad, selected, onSelect }) => (
        <li key={label} className={bad && count > 0 ? styles.countBad : undefined}>
          {onSelect && count > 0 ? (
            <button type="button" aria-pressed={selected} onClick={onSelect}>
              <strong>{count}</strong> {label}
            </button>
          ) : (
            <>
              <strong>{count}</strong>
              {label}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
