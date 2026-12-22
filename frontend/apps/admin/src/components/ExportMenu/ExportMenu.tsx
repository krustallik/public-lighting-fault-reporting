import { useEffect, useId, useRef, useState } from 'react';
import { adminApi } from '@admin/services/adminApi';
import type { ExportFormat } from '@admin/services/downloadExport';
import shared from '@admin/styles/adminShared.module.css';
import { errorMessage } from '@admin/utils/errorMessage';
import styles from './ExportMenu.module.css';

const FORMATS: ReadonlyArray<{ format: ExportFormat; label: string }> = [
  { format: 'csv', label: 'CSV' },
  { format: 'json', label: 'JSON' },
  { format: 'geojson', label: 'GeoJSON' },
];

interface ExportMenuProps {
  /** Optional search text; the export then contains only the matching lamps. */
  search?: string;
}

/** One "Export" button that opens a small format menu. */
export function ExportMenu({ search = '' }: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const closeOnOutside = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('mousedown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const choose = async (format: ExportFormat) => {
    setOpen(false);
    setError(null);
    setBusy(true);
    try {
      await adminApi.exportStreetLights(format, { search: search.trim() });
    } catch (err) {
      setError(errorMessage(err, 'Export zlyhal'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={shared.buttonSecondary}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={busy}
        onClick={() => setOpen((current) => !current)}
      >
        {busy ? 'Exportujem…' : 'Export ▾'}
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label="Formát exportu" className={styles.popup}>
          {FORMATS.map(({ format, label }) => (
            <button
              key={format}
              type="button"
              role="menuitem"
              className={styles.item}
              onClick={() => void choose(format)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className={shared.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
