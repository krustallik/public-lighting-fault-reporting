import { useSearchParams } from 'react-router-dom';
import shared from '@admin/styles/adminShared.module.css';
import { normalizePageParam, readPageParam, updateAdminQuery } from '@admin/utils/adminUrlState';
import { ActivityLog } from './ActivityLog';
import styles from './AdminLogsPage.module.css';
import { ForwardingLog } from './ForwardingLog';
import { ImportBatchRows } from './ImportBatchRows';
import { ImportLog } from './ImportLog';
import { InventoryLog } from './InventoryLog';
import { LogTabs, readLogTab, type LogTab } from './LogTabs';

const inAddress = (page: number) => (page === 1 ? null : page);

export function AdminLogsPage() {
  const [params, setParams] = useSearchParams();
  const tab = readLogTab(params.get('tab'));
  const batchId = Number(params.get('batch')) || null;
  // Every tab remembers its own page; `page` alone comes from older links.
  const pageKey = params.has(`${tab}Page`) ? `${tab}Page` : 'page';

  const selectTab = (next: LogTab) =>
    updateAdminQuery(setParams, { tab: next, page: inAddress(readPageParam(params, `${next}Page`)) });
  const paging = {
    page: readPageParam(params, pageKey),
    onPageChange: (page: number) =>
      updateAdminQuery(setParams, { tab, page: inAddress(page), [`${tab}Page`]: inAddress(page) }),
    onPageCount: (pages: number) => normalizePageParam(params, setParams, pages, pageKey),
  };

  return (
    <section className={`${shared.page} ${shared.widePage}`}>
      <header className={shared.header}>
        <div>
          <h1 className={shared.heading}>Záznamy</h1>
          <p className={shared.muted}>Čas je slovenský. Kontaktné údaje ani texty hlásení sa tu nezobrazujú.</p>
        </div>
      </header>
      <LogTabs selected={tab} onSelect={selectTab} />
      <section id="log-panel" role="tabpanel" tabIndex={0} aria-labelledby={`log-tab-${tab}`} className={styles.panel}>
        {tab === 'activity' && <ActivityLog paging={paging} />}
        {tab === 'inventory' && <InventoryLog paging={paging} />}
        {tab === 'imports' && (
          <ImportLog
            paging={paging}
            onOpen={(id) => updateAdminQuery(setParams, { batch: id, batchCursor: null, batchOutcome: null })}
          />
        )}
        {tab === 'forwarding' && <ForwardingLog />}
      </section>
      {batchId !== null && <ImportBatchRows key={batchId} batchId={batchId} />}
    </section>
  );
}
