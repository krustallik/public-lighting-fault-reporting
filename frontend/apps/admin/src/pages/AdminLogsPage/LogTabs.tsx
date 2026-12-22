import { useRef, type KeyboardEvent } from 'react';
import styles from './AdminLogsPage.module.css';

const TABS = [
  { key: 'activity', label: 'Admin aktivity' },
  { key: 'inventory', label: 'Zmeny inventára' },
  { key: 'imports', label: 'Importy' },
  { key: 'forwarding', label: 'Odoslané do AUSEMIO' },
] as const;

export type LogTab = (typeof TABS)[number]['key'];

export function readLogTab(value: string | null): LogTab {
  return TABS.find(({ key }) => key === value)?.key ?? 'activity';
}

/** Where a key moves the choice, as a screen reader user expects from tabs. */
function nextIndex(key: string, current: number): number | null {
  switch (key) {
    case 'ArrowRight':
      return (current + 1) % TABS.length;
    case 'ArrowLeft':
      return (current + TABS.length - 1) % TABS.length;
    case 'Home':
      return 0;
    case 'End':
      return TABS.length - 1;
    default:
      return null;
  }
}

export function LogTabs({ selected, onSelect }: { selected: LogTab; onSelect: (tab: LogTab) => void }) {
  const list = useRef<HTMLDivElement>(null);

  const moveWithKeys = (event: KeyboardEvent) => {
    const index = nextIndex(
      event.key,
      TABS.findIndex(({ key }) => key === selected),
    );
    if (index === null) return;
    event.preventDefault();
    onSelect(TABS[index].key);
    (list.current?.children[index] as HTMLElement).focus();
  };

  return (
    <div
      ref={list}
      className={styles.tabs}
      role="tablist"
      aria-label="Typ prevádzkových záznamov"
      onKeyDown={moveWithKeys}
    >
      {TABS.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          role="tab"
          id={`log-tab-${key}`}
          aria-controls="log-panel"
          aria-selected={key === selected}
          tabIndex={key === selected ? 0 : -1}
          className={`${styles.tab} ${key === selected ? styles.tabActive : ''}`}
          onClick={() => onSelect(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
