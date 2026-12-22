import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ImportRowsTable } from '@admin/components/ImportRowsTable/ImportRowsTable';
import { RequestError } from '@admin/components/RequestError/RequestError';
import { useAdminRequest } from '@admin/hooks/useAdminRequest';
import { adminApi } from '@admin/services/adminApi';
import shared from '@admin/styles/adminShared.module.css';
import { updateAdminQuery } from '@admin/utils/adminUrlState';
import { importOutcomeLabel } from '@admin/utils/importLabels';
import styles from './AdminLogsPage.module.css';

const PAGE_SIZE = 25;
const OUTCOMES = ['failed', 'skipped', 'created', 'updated', 'unchanged'];

/** What happened to each row of one import. The filter and the position are in the address. */
export function ImportBatchRows({ batchId }: { batchId: number }) {
  const [params, setParams] = useSearchParams();
  const cursor = Number(params.get('batchCursor')) || 0;
  const outcome = OUTCOMES.find((known) => known === params.get('batchOutcome')) ?? '';
  const { data, loading, error, reload } = useAdminRequest(
    useCallback(
      () => adminApi.getImportRows(batchId, { limit: PAGE_SIZE, cursor, ...(outcome ? { outcome } : {}) }),
      [batchId, cursor, outcome],
    ),
    { failure: 'Detail importu sa nepodarilo načítať' },
  );
  const show = (updates: Record<string, string | number | null>) => updateAdminQuery(setParams, updates);
  const nextCursor = data?.nextCursor ?? null;

  return (
    <section className={styles.panel} aria-labelledby="import-batch-detail-heading">
      <header className={shared.header}>
        <h2 id="import-batch-detail-heading">Dávka #{batchId} — výsledky riadkov</h2>
        <button
          type="button"
          className={shared.buttonSecondary}
          onClick={() => show({ batch: null, batchCursor: null, batchOutcome: null })}
        >
          Zavrieť detail
        </button>
      </header>
      <label className={`${shared.selectField} ${styles.rowFilter}`}>
        Zobraziť
        <select
          value={outcome}
          onChange={(event) => show({ batchOutcome: event.target.value || null, batchCursor: null })}
        >
          <option value="">Všetky riadky</option>
          {OUTCOMES.map((value) => (
            <option key={value} value={value}>
              {importOutcomeLabel(value)}
            </option>
          ))}
        </select>
      </label>
      <RequestError message={error} onRetry={reload} />
      {loading && !data && <p role="status">Načítavam riadky…</p>}
      {data?.items.length === 0 && <p className={shared.emptyState}>Žiadne takéto riadky.</p>}
      {data && data.items.length > 0 && <ImportRowsTable rows={data.items} />}
      <div className={styles.rowsPaging}>
        {cursor > 0 && (
          <button type="button" className={shared.buttonSecondary} onClick={() => show({ batchCursor: null })}>
            Na začiatok
          </button>
        )}
        {nextCursor !== null && (
          <button type="button" className={shared.buttonSecondary} onClick={() => show({ batchCursor: nextCursor })}>
            Načítať ďalších {PAGE_SIZE}
          </button>
        )}
      </div>
    </section>
  );
}
