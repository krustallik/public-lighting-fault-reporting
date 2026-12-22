import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { SortableColumnHeader } from '@admin/components/SortableColumnHeader/SortableColumnHeader';
import { adminPath } from '@admin/config/adminRoutes';
import { importActionLabel, importOutcomeLabel, importStatusLabel } from '@admin/utils/importLabels';
import { adminApi } from '@admin/services/adminApi';
import type { ImportColumnMapping, ImportDetection, ImportPreview } from '@admin/types/admin';
import type { ImportBatchLog, ImportBatchRow } from '@admin/types/admin';
import { ImportColumnPicker, type ColumnQuestion } from './ImportColumnPicker';
import styles from '@admin/styles/adminShared.module.css';
import { AdminPagination } from '@admin/components/AdminPagination/AdminPagination';
import { readPageParam, updateAdminQuery } from '@admin/utils/adminUrlState';

const PAGE_SIZE = 25;
/** The server's limit. A larger upload is cut off on the way, and the browser then waits for an answer forever. */
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const DELIMITER_NAMES: Record<string, string> = { ';': 'bodkočiarka', ',': 'čiarka', '\t': 'tabulátor', '|': 'zvislá čiara' };
const ENCODING_NAMES: Record<string, string> = {
  'utf-8': 'UTF-8', 'utf-16le': 'UTF-16', 'utf-16be': 'UTF-16', 'windows-1250': 'Windows-1250',
};

function describeDetection(detected: ImportDetection): string {
  const name = (index: number) => detected.columns[index];
  const { number, latitude, longitude } = detected.mapping;
  return [
    { csv: 'CSV', json: 'JSON', geojson: 'GeoJSON' }[detected.format],
    detected.delimiter && `oddeľovač: ${DELIMITER_NAMES[detected.delimiter]}`,
    ENCODING_NAMES[detected.encoding],
    name(number) && `číslo: ${name(number)}`,
    name(latitude) && `šírka: ${name(latitude)}`,
    name(longitude) && `dĺžka: ${name(longitude)}`,
  ].filter(Boolean).join(' · ');
}

/** The server could not recognise the columns and sent them back for the admin to choose. */
function columnQuestionFrom(error: unknown, fileName: string): ColumnQuestion | null {
  const { code, details } = (error ?? {}) as { code?: string; details?: { columns: string[]; sample: string[][] } };
  if (code !== 'IMPORT_COLUMNS_UNKNOWN' || !details) return null;
  return {
    ...details,
    mapping: { number: -1, latitude: -1, longitude: -1 },
    numberOnly: fileName.toLowerCase().endsWith('.geojson'),
  };
}

type ExampleKey = 'csv' | 'json' | 'geojson';

const EXAMPLES: ReadonlyArray<{ key: ExampleKey; label: string; text: string }> = [
  {
    key: 'csv',
    label: 'CSV',
    text: 'inventory_number,latitude,longitude\n20557,48.74318,21.26789\n20558,48.74326,21.26834',
  },
  {
    key: 'json',
    label: 'JSON',
    text: JSON.stringify([
      { inventory_number: '20557', latitude: 48.74318, longitude: 21.26789 },
      { inventory_number: '20558', latitude: 48.74326, longitude: 21.26834 },
    ], null, 2),
  },
  {
    key: 'geojson',
    label: 'GeoJSON',
    text: JSON.stringify({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { inventory_number: '20557' },
        geometry: { type: 'Point', coordinates: [21.26789, 48.74318] },
      }],
    }, null, 2),
  },
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface ImportCount { label: string; count: number; bad?: boolean; selected?: boolean; onSelect?: () => void }

/** Numbers of an import; one with `onSelect` is a button that shows its rows. */
function ImportCounts({ items }: { items: readonly ImportCount[] }) {
  return (
    <ul className={styles.counts}>
      {items.map(({ label, count, bad, selected, onSelect }) => (
        <li key={label} className={bad && count > 0 ? styles.countBad : undefined}>
          {onSelect && count > 0
            ? <button type="button" aria-pressed={selected} onClick={onSelect}><strong>{count}</strong> {label}</button>
            : <><strong>{count}</strong>{label}</>}
        </li>
      ))}
    </ul>
  );
}

const ALL_ROWS = 'all';
const NO_BATCH = { batch: null, batchOutcome: null, batchPage: null };

function resultCounts(batch: ImportBatchLog) {
  return [
    { outcome: ALL_ROWS, label: 'Riadkov', count: batch.total_rows },
    { outcome: 'created', label: 'Vytvorené', count: batch.created_rows },
    { outcome: 'updated', label: 'Aktualizované', count: batch.updated_rows },
    { outcome: 'unchanged', label: 'Nezmenené', count: batch.unchanged_rows },
    { outcome: 'skipped', label: 'Preskočené', count: batch.skipped_rows },
    { outcome: 'failed', label: 'Zlyhané', count: batch.failed_rows, bad: true },
  ];
}

interface AdminImportPanelProps {
  /** Extra controls shown on the right of the panel heading (for example the export menu). */
  actions?: ReactNode;
  /** Called once an import has finished, so counts elsewhere can be read again. */
  onImported?: () => void;
}

export function AdminImportPanel({ actions, onImported }: AdminImportPanelProps = {}) {
  const [params, setParams] = useSearchParams();
  const page = readPageParam(params);
  const sortBy = params.get('sortBy') ?? 'rowIndex';
  const sortOrder = params.get('sortOrder') === 'desc' ? 'desc' : 'asc';
  const previewId = params.get('preview');
  const batchId = Number(params.get('batch')) || null;
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [example, setExample] = useState<ExampleKey | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [allowUpdate, setAllowUpdate] = useState(false);
  const [detected, setDetected] = useState<ImportDetection | null>(null);
  const [columnQuestion, setColumnQuestion] = useState<ColumnQuestion | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [batch, setBatch] = useState<ImportBatchLog | null>(null);
  const [batchRows, setBatchRows] = useState<ImportBatchRow[]>([]);
  const previewRequestSequence = useRef(0);
  const loadedPreviewKey = useRef('');

  const nothingToImport = preview !== null
    && preview.summary.toCreate === 0
    && (!allowUpdate || preview.summary.toUpdate === 0);
  const updatesWaiting = nothingToImport && !allowUpdate && preview.summary.toUpdate > 0;
  const totalPages = preview?.pagination.totalPages ?? 1;
  const paginatedResults = preview?.results ?? [];

  const batchFinished = batch !== null && batch.status !== 'queued' && batch.status !== 'processing';
  const batchCounts = batch ? resultCounts(batch) : [];
  // Until a number is chosen, the rows that need attention come first.
  const shownCount = batchCounts.find(({ outcome, count }) => outcome === params.get('batchOutcome') && count > 0)
    ?? ['failed', 'skipped', ALL_ROWS].map((wanted) => batchCounts.find(({ outcome, count }) => outcome === wanted && count > 0)).find(Boolean);
  const shownOutcome = batchFinished ? shownCount?.outcome : undefined;
  const batchTotalPages = Math.max(1, Math.ceil((shownCount?.count ?? 0) / PAGE_SIZE));
  const batchPage = Math.min(readPageParam(params, 'batchPage'), batchTotalPages);

  useEffect(() => {
    if (batchId === null) { setBatch(null); return; }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const current = await adminApi.getImportStatus(batchId);
        if (cancelled) return;
        setBatch(current);
        if (current.status === 'queued' || current.status === 'processing') {
          timer = setTimeout(() => void poll(), 900);
        } else {
          onImported?.();
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Stav importu sa nepodarilo načítať');
      }
    };
    void poll();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [batchId, onImported]);

  useEffect(() => {
    if (batchId === null || shownOutcome === undefined) { setBatchRows([]); return; }
    let cancelled = false;
    adminApi.getImportRows(batchId, {
      ...(shownOutcome === ALL_ROWS ? {} : { outcome: shownOutcome }), limit: PAGE_SIZE, page: batchPage,
    })
      .then((result) => { if (!cancelled) setBatchRows(result.items); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : 'Riadky importu sa nepodarilo načítať'); });
    return () => { cancelled = true; };
  }, [batchId, shownOutcome, batchPage]);

  const closeBatch = () => {
    setSuccess(null);
    setError(null);
    updateAdminQuery(setParams, NO_BATCH);
  };

  const chooseFile = (chosen: File | null) => {
    const tooLarge = chosen !== null && chosen.size > MAX_FILE_BYTES;
    setFile(tooLarge ? null : chosen);
    setPreview(null);
    setDetected(null);
    setColumnQuestion(null);
    setSuccess(null);
    setError(tooLarge ? `Súbor ${chosen.name} je príliš veľký (${formatFileSize(chosen.size)}). Nahrajte súbor, ktorý má najviac 16 MB, prípadne ho rozdeľte na viac častí.` : null);
    loadedPreviewKey.current = '';
    updateAdminQuery(setParams, { preview: null, page: null, sortBy: null, sortOrder: null }, true);
  };

  const handleSort = (column: string, order: 'asc' | 'desc') => {
    updateAdminQuery(setParams, { sortBy: column, sortOrder: order, page: null });
  };

  useEffect(() => {
    if (!previewId) {
      loadedPreviewKey.current = '';
      setPreview(null);
      return;
    }
    const requestedKey = `${previewId}:${page}:${sortBy}:${sortOrder}`;
    if (loadedPreviewKey.current === requestedKey) return;
    let cancelled = false;
    const requestId = ++previewRequestSequence.current;
    setLoading(true); setError(null);
    adminApi.getImportPreviewRows(previewId, page, PAGE_SIZE, sortBy as 'rowIndex' | 'inventoryNumber' | 'action' | 'message', sortOrder)
      .then((data) => { if (!cancelled && requestId === previewRequestSequence.current) {
        // Paging and sorting keep the admin's choice; only another preview starts unticked.
        if (!loadedPreviewKey.current.startsWith(`${data.previewId}:`)) setAllowUpdate(false);
        setPreview(data); loadedPreviewKey.current = `${previewId}:${data.pagination.page}:${sortBy}:${sortOrder}`;
        if (data.pagination.page !== page) updateAdminQuery(setParams, { page: data.pagination.page === 1 ? null : data.pagination.page }, true);
      } })
      .catch((cause) => {
        if (!cancelled && requestId === previewRequestSequence.current) {
          setError(cause instanceof Error ? cause.message : 'Náhľad vypršal alebo sa nepodarilo načítať');
          const [loadedPreviewId, loadedPage, loadedSortBy, loadedSortOrder] = loadedPreviewKey.current.split(':');
          if (loadedPreviewId && loadedPage && loadedSortBy && loadedSortOrder) {
            updateAdminQuery(setParams, {
              preview: loadedPreviewId,
              page: loadedPage === '1' ? null : loadedPage,
              sortBy: loadedSortBy === 'rowIndex' ? null : loadedSortBy,
              sortOrder: loadedSortOrder === 'asc' ? null : loadedSortOrder,
            }, true);
          } else {
            loadedPreviewKey.current = '';
            setPreview(null);
            updateAdminQuery(setParams, { preview: null, page: null }, true);
          }
        }
      })
      .finally(() => { if (!cancelled && requestId === previewRequestSequence.current) setLoading(false); });
    return () => { cancelled = true; };
  }, [previewId, page, sortBy, sortOrder, setParams]);

  const handlePreview = async (columns?: ImportColumnMapping) => {
    if (!file) {
      setError('Vyberte súbor');
      return;
    }
    const requestId = ++previewRequestSequence.current;
    setLoading(true);
    setError(null);
    setSuccess(null);
    updateAdminQuery(setParams, { preview: null, page: null, sortBy: null, sortOrder: null, ...NO_BATCH }, true);
    try {
      const data = columns ? await adminApi.importPreview(file, columns) : await adminApi.importPreview(file);
      if (requestId !== previewRequestSequence.current) return;
      setPreview(data);
      setDetected(data.detected ?? null);
      setColumnQuestion(null);
      setAllowUpdate(false);
      loadedPreviewKey.current = `${data.previewId}:1:rowIndex:asc`;
      updateAdminQuery(setParams, { preview: data.previewId, page: null, sortBy: null, sortOrder: null, ...NO_BATCH });
    } catch (err) {
      if (requestId !== previewRequestSequence.current) return;
      const question = columnQuestionFrom(err, file.name);
      setColumnQuestion(question);
      setPreview(null);
      // fetch reports a TypeError when the chosen file was changed on disk meanwhile.
      setError(err instanceof TypeError
        ? 'Súbor sa nepodarilo odoslať. Ak ste ho medzitým upravili, vyberte ho znova.'
        : err instanceof Error ? err.message : 'Náhľad zlyhal');
    } finally {
      if (requestId === previewRequestSequence.current) setLoading(false);
    }
  };

  const handleConfirm = async () => {
    if (!preview) return;
    previewRequestSequence.current += 1;
    setLoading(true);
    setError(null);
    try {
      const result = await adminApi.importConfirm(preview.previewId, allowUpdate);
      setBatch(null);
      setSuccess(`Import bol zaradený do frontu ako dávka #${result.batchId}. Stav a výsledok môžete sledovať nižšie alebo neskôr v histórii.`);
      setPreview(null);
      setFile(null);
      setAllowUpdate(false);
      updateAdminQuery(setParams, { preview: null, page: null, sortBy: null, sortOrder: null, ...NO_BATCH, batch: result.batchId });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import zlyhal');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className={`${styles.card} ${styles.importPanel}`} aria-labelledby="import-heading">
      <div className={styles.importHeader}>
        <div>
          <h2 id="import-heading">Import svetelných bodov</h2>
          <p className={styles.muted}>
            Nahrajte súbor CSV, JSON alebo GeoJSON. Potrebné je číslo stožiara a súradnice (šírka a dĺžka).
          </p>
        </div>
        {actions}
      </div>

      <div className={styles.dropRow}>
        <input
          id="file"
          className={styles.fileInput}
          type="file"
          aria-label="Súbor"
          disabled={loading}
          accept=".csv,.tsv,.txt,.json,.geojson,application/json,text/csv"
          // Without this, choosing the same file again (after editing it) does nothing.
          onClick={(e) => { e.currentTarget.value = ''; }}
          onChange={(e) => chooseFile(e.target.files?.[0] ?? null)}
        />
        <label
          htmlFor="file"
          className={`${styles.dropzone} ${dragging ? styles.dropzoneActive : ''}`}
          onDragOver={(e) => { e.preventDefault(); if (!loading) setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!loading) chooseFile(e.dataTransfer.files?.[0] ?? null);
          }}
        >
          <strong>{file ? file.name : 'Vyberte alebo pretiahnite súbor'}</strong>
          <span>{file ? formatFileSize(file.size) : 'CSV, JSON alebo GeoJSON'}</span>
        </label>
        <button
          type="button"
          className={styles.button}
          disabled={!file || loading}
          onClick={() => void handlePreview()}
        >
          {loading ? 'Spracovávam…' : 'Náhľad importu'}
        </button>
      </div>

      <div className={styles.exampleBlock}>
        <div className={styles.exampleButtons} role="group" aria-label="Príklady formátov">
          <span className={styles.muted}>Príklad formátu:</span>
          {EXAMPLES.map((item) => (
            <button
              key={item.key}
              type="button"
              className={styles.chip}
              aria-pressed={example === item.key}
              onClick={() => setExample(example === item.key ? null : item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {example && (
          <pre className={styles.exampleCode}>
            {EXAMPLES.find((item) => item.key === example)?.text}
          </pre>
        )}
      </div>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {success && <p className={styles.success}>{success}</p>}
      {columnQuestion && (
        <ImportColumnPicker
          key={columnQuestion.columns.join('|')}
          question={columnQuestion}
          disabled={loading || !file}
          onApply={(mapping) => void handlePreview(mapping)}
        />
      )}

      {batchId !== null && !batch && error && (
        <button type="button" className={styles.buttonSecondary} onClick={closeBatch}>Zavrieť výsledok</button>
      )}
      {batchId !== null && batch && (
        <div className={styles.importResult}>
          <div className={styles.importHeader}>
            <h3 aria-live="polite">Dávka #{batch.id}: {importStatusLabel(batch.status)}</h3>
            <button type="button" className={styles.buttonSecondary} onClick={closeBatch}>Zavrieť výsledok</button>
          </div>
          <ImportCounts items={batchCounts.map(({ outcome, ...item }) => ({
            ...item,
            selected: outcome === shownOutcome,
            onSelect: batchFinished ? () => updateAdminQuery(setParams, { batchOutcome: outcome, batchPage: null }) : undefined,
          }))} />
          {batchRows.length > 0 && <>
            <div className={styles.tableWrap}>
              <table className={`${styles.table} ${styles.stackTable}`}>
                <thead><tr><th>Riadok</th><th>Číslo stožiara</th><th>Výsledok</th><th>Dôvod</th></tr></thead>
                <tbody>{batchRows.map((row) => <tr key={row.source_row_number}>
                  <td data-label="Riadok">{row.source_row_number}</td><td data-label="Číslo stožiara">{row.inventory_number ?? '—'}</td><td data-label="Výsledok">{importOutcomeLabel(row.outcome)}</td>
                  <td data-label="Dôvod">{row.safe_reason ?? (row.outcome === 'failed' ? 'Riadok sa nepodarilo spracovať' : '—')}</td>
                </tr>)}</tbody>
              </table>
            </div>
            <AdminPagination page={batchPage} totalPages={batchTotalPages} totalRecords={shownCount?.count ?? 0} label="Stránkovanie výsledku importu" onPageChange={(next) => updateAdminQuery(setParams, { batchPage: next === 1 ? null : next })} />
          </>}
          <Link to={`${adminPath('logs')}?tab=imports`}>Otvoriť históriu importov</Link>
        </div>
      )}

      {preview && (
        <div className={styles.importResult}>
          <h3>Náhľad: {preview.filename}</h3>
          {detected && (
            <p className={styles.muted}>
              Rozpoznané: {describeDetection(detected)}{' '}
              <button
                type="button"
                className={styles.linkButton}
                disabled={loading || !file}
                onClick={() => setColumnQuestion({
                  columns: detected.columns, sample: [], mapping: detected.mapping,
                  numberOnly: detected.format === 'geojson',
                })}
              >
                Zmeniť stĺpce
              </button>
            </p>
          )}
          <ImportCounts items={[
            { label: 'Riadkov', count: preview.totalRows },
            { label: 'Nové', count: preview.summary.toCreate },
            { label: 'Na aktualizáciu', count: preview.summary.toUpdate },
            { label: 'Nezmenené', count: preview.summary.unchanged },
            { label: 'Preskočené', count: preview.summary.skipped },
            { label: 'Chyby', count: preview.summary.errors, bad: true },
          ]} />

          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={allowUpdate && preview.summary.toUpdate > 0}
              disabled={preview.summary.toUpdate === 0}
              onChange={(e) => setAllowUpdate(e.target.checked)}
            />
            <span>Aktualizovať existujúce svetelné body s rovnakým číslom stožiara ({preview.summary.toUpdate})</span>
          </label>
          <p className={styles.muted}>
            {preview.summary.toUpdate === 0
              ? 'V tomto súbore sa poloha žiadneho existujúceho bodu nelíši.'
              : 'Predvolene je aktualizácia vypnutá a existujúce body sa nezmenia. Ak ju zapnete, prepíše sa im poloha zo súboru.'}
          </p>

          <div className={styles.importConfirm}>
            {nothingToImport ? (
              <p className={styles.muted} role="status">
                {updatesWaiting
                  ? 'Nové body v súbore nie sú. Ak chcete prepísať polohu existujúcich, zapnite aktualizáciu.'
                  : 'Nie je čo importovať: všetky riadky už v evidencii existujú alebo sú preskočené či chybné.'}
              </p>
            ) : (
              <p className={styles.muted}>
                Po potvrdení sa nové body vytvoria ({preview.summary.toCreate}) a existujúce aktualizujú ({allowUpdate ? preview.summary.toUpdate : 0}).
                {preview.summary.errors > 0 && ` Chybné riadky (${preview.summary.errors}) sa nenaimportujú.`}
              </p>
            )}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.button}
                disabled={loading || nothingToImport}
                onClick={() => void handleConfirm()}
              >
                Potvrdiť import
              </button>
            </div>
          </div>

          <div className={styles.tableWrap} style={{ marginTop: 'var(--space-md)' }}>
            <table className={`${styles.table} ${styles.stackTable}`}>
              <thead>
                <tr>
                  <th aria-sort={sortBy === 'rowIndex' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <SortableColumnHeader
                      label="Riadok"
                      column="rowIndex"
                      sortBy={sortBy}
                      sortOrder={sortOrder}
                      disabled={loading}
                      onSort={handleSort}
                    />
                  </th>
                  <th aria-sort={sortBy === 'inventoryNumber' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <SortableColumnHeader
                      label="Číslo stožiara"
                      column="inventoryNumber"
                      sortBy={sortBy}
                      sortOrder={sortOrder}
                      disabled={loading}
                      onSort={handleSort}
                    />
                  </th>
                  <th aria-sort={sortBy === 'action' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <SortableColumnHeader
                      label="Akcia"
                      column="action"
                      sortBy={sortBy}
                      sortOrder={sortOrder}
                      disabled={loading}
                      onSort={handleSort}
                    />
                  </th>
                  <th aria-sort={sortBy === 'message' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <SortableColumnHeader
                      label="Správa"
                      column="message"
                      sortBy={sortBy}
                      sortOrder={sortOrder}
                      disabled={loading}
                      onSort={handleSort}
                    />
                  </th>
                </tr>
              </thead>
              <tbody>
                {paginatedResults.map((row) => (
                  <tr key={row.rowIndex}>
                    <td data-label="Riadok">{row.rowIndex}</td>
                    <td data-label="Číslo stožiara">{row.inventoryNumber || '—'}</td>
                    <td data-label="Akcia">{importActionLabel(row.action)}</td>
                    <td data-label="Správa">{row.message ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {paginatedResults.length === 0 && <p className={styles.muted}>Náhľad neobsahuje žiadne riadky.</p>}
          <AdminPagination page={page} totalPages={totalPages} totalRecords={preview.totalRows} disabled={loading} onPageChange={(nextPage) => updateAdminQuery(setParams, { page: nextPage === 1 ? null : nextPage })} />

        </div>
      )}
    </section>
  );
}
