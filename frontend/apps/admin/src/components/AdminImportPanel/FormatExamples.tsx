import { useState } from 'react';
import shared from '@admin/styles/adminShared.module.css';
import styles from './AdminImportPanel.module.css';

const LAMPS = [
  { inventory_number: '20557', latitude: 48.74318, longitude: 21.26789 },
  { inventory_number: '20558', latitude: 48.74326, longitude: 21.26834 },
];

const EXAMPLES = [
  {
    label: 'CSV',
    text: ['inventory_number,latitude,longitude', ...LAMPS.map((lamp) => Object.values(lamp).join(','))].join('\n'),
  },
  { label: 'JSON', text: JSON.stringify(LAMPS, null, 2) },
  {
    label: 'GeoJSON',
    text: JSON.stringify(
      {
        type: 'FeatureCollection',
        features: LAMPS.slice(0, 1).map(({ inventory_number, latitude, longitude }) => ({
          type: 'Feature',
          properties: { inventory_number },
          geometry: { type: 'Point', coordinates: [longitude, latitude] },
        })),
      },
      null,
      2,
    ),
  },
];

export function FormatExamples() {
  const [shown, setShown] = useState<string | null>(null);
  return (
    <div className={styles.examples}>
      <div className={styles.exampleButtons} role="group" aria-label="Príklady formátov">
        <span className={shared.muted}>Príklad formátu:</span>
        {EXAMPLES.map(({ label }) => (
          <button
            key={label}
            type="button"
            className={styles.chip}
            aria-pressed={shown === label}
            onClick={() => setShown(shown === label ? null : label)}
          >
            {label}
          </button>
        ))}
      </div>
      {shown && <pre className={styles.exampleCode}>{EXAMPLES.find(({ label }) => label === shown)?.text}</pre>}
    </div>
  );
}
