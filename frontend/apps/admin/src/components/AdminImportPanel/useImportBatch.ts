import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { adminApi } from '@admin/services/adminApi';
import type { ImportBatchLog, ImportBatchRow } from '@admin/types/admin';
import { readPageParam, updateAdminQuery } from '@admin/utils/adminUrlState';
import { errorMessage } from '@admin/utils/errorMessage';

const PAGE_SIZE = 25;
const POLL_MS = 900;
const ALL_ROWS = 'all';
export const NO_BATCH = { batch: null, batchOutcome: null, batchPage: null };

const isRunning = ({ status }: ImportBatchLog) => status === 'queued' || status === 'processing';

function resultCounts(batch: ImportBatchLog | null) {
  if (!batch) return [];
  return [
    { outcome: ALL_ROWS, label: 'Riadkov', count: batch.total_rows },
    { outcome: 'created', label: 'Vytvorené', count: batch.created_rows },
    { outcome: 'updated', label: 'Aktualizované', count: batch.updated_rows },
    { outcome: 'unchanged', label: 'Nezmenené', count: batch.unchanged_rows },
    { outcome: 'skipped', label: 'Preskočené', count: batch.skipped_rows },
    { outcome: 'failed', label: 'Zlyhané', count: batch.failed_rows, bad: true },
  ];
}

interface ImportBatchOptions {
  onImported?: () => void;
  onError: (message: string) => void;
}

/** The confirmed import whose id is in the address: its progress, its result and the rows of the result. */
export function useImportBatch({ onImported, onError }: ImportBatchOptions) {
  const [params, setParams] = useSearchParams();
  const batchId = Number(params.get('batch')) || null;
  const [loadedBatch, setBatch] = useState<ImportBatchLog | null>(null);
  const [rows, setRows] = useState<ImportBatchRow[]>([]);
  const batch = loadedBatch?.id === batchId ? loadedBatch : null;

  useEffect(() => {
    if (batchId === null) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const current = await adminApi.getImportStatus(batchId);
        if (cancelled) return;
        setBatch(current);
        if (isRunning(current)) timer = setTimeout(() => void poll(), POLL_MS);
        else onImported?.();
      } catch (cause) {
        if (!cancelled) onError(errorMessage(cause, 'Stav importu sa nepodarilo načítať'));
      }
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [batchId, onImported, onError]);

  const counts = resultCounts(batch);
  const shownRows = (outcome: string | null) => counts.find((item) => item.outcome === outcome && item.count > 0);
  // Until a number is chosen, the rows that need attention come first.
  const shown =
    shownRows(params.get('batchOutcome')) ?? shownRows('failed') ?? shownRows('skipped') ?? shownRows(ALL_ROWS);
  const finished = batch !== null && !isRunning(batch);
  const shownOutcome = finished ? shown?.outcome : undefined;
  const totalPages = Math.max(1, Math.ceil((shown?.count ?? 0) / PAGE_SIZE));
  const page = Math.min(readPageParam(params, 'batchPage'), totalPages);

  useEffect(() => {
    if (batchId === null || shownOutcome === undefined) {
      setRows([]);
      return;
    }
    let cancelled = false;
    const filter = shownOutcome === ALL_ROWS ? {} : { outcome: shownOutcome };
    adminApi
      .getImportRows(batchId, { ...filter, limit: PAGE_SIZE, page })
      .then((result) => {
        if (!cancelled) setRows(result.items);
      })
      .catch((cause) => {
        if (!cancelled) onError(errorMessage(cause, 'Riadky importu sa nepodarilo načítať'));
      });
    return () => {
      cancelled = true;
    };
  }, [batchId, shownOutcome, page, onError]);

  return {
    batchId,
    batch,
    counts: counts.map(({ outcome, ...item }) => ({
      ...item,
      selected: outcome === shownOutcome,
      onSelect: finished ? () => updateAdminQuery(setParams, { batchOutcome: outcome, batchPage: null }) : undefined,
    })),
    rows,
    page,
    totalPages,
    totalRows: shown?.count ?? 0,
    choosePage: (next: number) => updateAdminQuery(setParams, { batchPage: next === 1 ? null : next }),
    close: () => updateAdminQuery(setParams, NO_BATCH),
  };
}

export type ImportBatchState = ReturnType<typeof useImportBatch>;
