import { ReportFormLocaleSwitch } from '@/components/ReportFormLocaleSwitch/ReportFormLocaleSwitch';
import type { MapTheme } from '@/config/mapTiles';
import type { ReportFormMessages } from '@/i18n/reportFormMessages';
import styles from './LightPointsMap.module.css';

interface Props {
  messages: ReportFormMessages['map'];
  theme: MapTheme;
  onThemeChange: (theme: MapTheme) => void;
  recenterTitle: string;
  canRecenter: boolean;
  onRecenter: () => void;
}

export function MapControls({ messages, theme, onThemeChange, recenterTitle, canRecenter, onRecenter }: Props) {
  const otherTheme = theme === 'light' ? 'dark' : 'light';
  const themeLabel = `${messages.toggleThemeLabel}: ${otherTheme === 'dark' ? messages.darkThemeLabel : messages.lightThemeLabel}`;
  return (
    <div className={styles.topControls} data-testid="map-controls-top">
      <ReportFormLocaleSwitch compact mapControl />
      <button
        className={styles.iconButton}
        type="button"
        aria-label={themeLabel}
        title={themeLabel}
        onClick={() => onThemeChange(otherTheme)}
      >
        <span aria-hidden="true">{otherTheme === 'dark' ? '☾' : '☀'}</span>
      </button>
      <button
        className={`${styles.iconButton} ${styles.recenterButton}`}
        type="button"
        aria-label={messages.recenterLabel}
        title={recenterTitle}
        onClick={onRecenter}
        disabled={!canRecenter}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
          <circle cx="12" cy="12" r="7.25" />
          <circle cx="12" cy="12" r="2.25" />
          <path d="M12 1.75v3M12 19.25v3M1.75 12h3M19.25 12h3" />
        </svg>
        <span>{messages.recenterShortLabel}</span>
      </button>
    </div>
  );
}
