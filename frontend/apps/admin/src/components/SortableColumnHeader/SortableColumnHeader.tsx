import styles from './SortableColumnHeader.module.css';

export type SortOrder = 'asc' | 'desc';

interface SortableColumnHeaderProps {
  label: string;
  column: string;
  sortBy: string;
  sortOrder: SortOrder;
  disabled?: boolean;
  onSort: (column: string, order: SortOrder) => void;
}

export function SortableColumnHeader({
  label,
  column,
  sortBy,
  sortOrder,
  disabled = false,
  onSort,
}: SortableColumnHeaderProps) {
  const isActive = sortBy === column;

  const handleLabelClick = () => {
    if (isActive) {
      onSort(column, sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      onSort(column, 'asc');
    }
  };

  return (
    <button
      type="button"
      className={styles.label}
      onClick={handleLabelClick}
      disabled={disabled}
      aria-pressed={isActive}
      aria-label={
        isActive
          ? `Zmeniť zoradenie ${label} na ${sortOrder === 'asc' ? 'zostupné' : 'vzostupné'}`
          : `Zoradiť podľa ${label}, vzostupne`
      }
    >
      {label}
      <span aria-hidden="true" className={isActive ? styles.arrowActive : styles.arrow}>
        {isActive ? (sortOrder === 'asc' ? '↑' : '↓') : '↕'}
      </span>
    </button>
  );
}
