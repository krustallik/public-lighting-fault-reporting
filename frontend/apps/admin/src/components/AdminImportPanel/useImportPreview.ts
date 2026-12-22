import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { SortOrder } from '@admin/components/SortableColumnHeader/SortableColumnHeader';
import { adminApi } from '@admin/services/adminApi';
import type { ImportColumnMapping, ImportDetection, ImportPreview } from '@admin/types/admin';
import { readPageParam, updateAdminQuery } from '@admin/utils/adminUrlState';
import { errorMessage } from '@admin/utils/errorMessage';
import type { ColumnQuestion } from './ImportColumnPicker';
import { columnQuestionFrom, formatFileSize, MAX_FILE_BYTES } from './importFile';
import { NO_BATCH } from './useImportBatch';

const PAGE_SIZE = 25;
const NO_PREVIEW = { preview: null, page: null, sortBy: null, sortOrder: null };

/** Which rows of which preview are on the screen, or are wanted there. The same is in the address. */
interface PreviewView {
  previewId: string;
  page: number;
  sortBy: string;
  sortOrder: SortOrder;
}

const isSameView = (a: PreviewView | null, b: PreviewView) =>
  a !== null &&
  a.previewId === b.previewId &&
  a.page === b.page &&
  a.sortBy === b.sortBy &&
  a.sortOrder === b.sortOrder;

const viewInAddress = ({ previewId, page, sortBy, sortOrder }: PreviewView) => ({
  preview: previewId,
  page: page === 1 ? null : page,
  sortBy: sortBy === 'rowIndex' ? null : sortBy,
  sortOrder: sortOrder === 'asc' ? null : sortOrder,
});

/** The chosen file and what its import would do. The preview is kept on the server and its id in the address. */
export function useImportPreview() {
  const [params, setParams] = useSearchParams();
  const previewId = params.get('preview');
  const page = readPageParam(params);
  const sortBy = params.get('sortBy') ?? 'rowIndex';
  const sortOrder: SortOrder = params.get('sortOrder') === 'desc' ? 'desc' : 'asc';

  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [detected, setDetected] = useState<ImportDetection | null>(null);
  const [columnQuestion, setColumnQuestion] = useState<ColumnQuestion | null>(null);
  const [allowUpdate, setAllowUpdate] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  /** An answer to anything but the latest request is ignored. */
  const latestRequest = useRef(0);
  const shownView = useRef<PreviewView | null>(null);

  const showPreview = (next: ImportPreview | null, view: PreviewView | null) => {
    shownView.current = view;
    setPreview(next);
  };

  const chooseFile = (chosen: File | null) => {
    const tooLarge = chosen !== null && chosen.size > MAX_FILE_BYTES;
    setFile(tooLarge ? null : chosen);
    showPreview(null, null);
    setDetected(null);
    setColumnQuestion(null);
    setSuccess(null);
    setError(
      tooLarge
        ? `Súbor ${chosen.name} je príliš veľký (${formatFileSize(chosen.size)}). Nahrajte súbor, ktorý má najviac 16 MB, prípadne ho rozdeľte na viac častí.`
        : null,
    );
    updateAdminQuery(setParams, NO_PREVIEW, true);
  };

  useEffect(() => {
    if (!previewId) {
      shownView.current = null;
      setPreview(null);
      return;
    }
    const wanted: PreviewView = { previewId, page, sortBy, sortOrder };
    const previous = shownView.current;
    if (isSameView(previous, wanted)) return;
    let cancelled = false;
    const request = ++latestRequest.current;
    const isCurrent = () => !cancelled && request === latestRequest.current;
    setLoading(true);
    setError(null);
    adminApi
      .getImportPreviewRows(previewId, page, PAGE_SIZE, sortBy, sortOrder)
      .then((loaded) => {
        if (!isCurrent()) return;
        // Paging and sorting keep the admin's choice; only another preview starts unticked.
        if (previous?.previewId !== loaded.previewId) setAllowUpdate(false);
        const shown = { ...wanted, page: loaded.pagination.page };
        shownView.current = shown;
        setPreview(loaded);
        if (shown.page !== page) updateAdminQuery(setParams, viewInAddress(shown), true);
      })
      .catch((cause) => {
        if (!isCurrent()) return;
        setError(errorMessage(cause, 'Náhľad vypršal alebo sa nepodarilo načítať'));
        if (previous) {
          updateAdminQuery(setParams, viewInAddress(previous), true);
        } else {
          setPreview(null);
          updateAdminQuery(setParams, { preview: null, page: null }, true);
        }
      })
      .finally(() => {
        if (isCurrent()) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [previewId, page, sortBy, sortOrder, setParams]);

  const loadPreview = async (columns?: ImportColumnMapping) => {
    if (!file) {
      setError('Vyberte súbor');
      return;
    }
    const request = ++latestRequest.current;
    setLoading(true);
    setError(null);
    setSuccess(null);
    updateAdminQuery(setParams, { ...NO_PREVIEW, ...NO_BATCH }, true);
    try {
      const loaded = columns ? await adminApi.importPreview(file, columns) : await adminApi.importPreview(file);
      if (request !== latestRequest.current) return;
      const view: PreviewView = { previewId: loaded.previewId, page: 1, sortBy: 'rowIndex', sortOrder: 'asc' };
      showPreview(loaded, view);
      setDetected(loaded.detected ?? null);
      setColumnQuestion(null);
      setAllowUpdate(false);
      updateAdminQuery(setParams, { ...viewInAddress(view), ...NO_BATCH });
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setColumnQuestion(columnQuestionFrom(cause, file.name));
      setPreview(null);
      // fetch reports a TypeError when the chosen file was changed on disk meanwhile.
      setError(
        cause instanceof TypeError
          ? 'Súbor sa nepodarilo odoslať. Ak ste ho medzitým upravili, vyberte ho znova.'
          : errorMessage(cause, 'Náhľad zlyhal'),
      );
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  };

  const confirm = async () => {
    if (!preview) return;
    latestRequest.current += 1;
    setLoading(true);
    setError(null);
    try {
      const { batchId } = await adminApi.importConfirm(preview.previewId, allowUpdate);
      setSuccess(
        `Import bol zaradený do frontu ako dávka #${batchId}. Stav a výsledok môžete sledovať nižšie alebo neskôr v histórii.`,
      );
      showPreview(null, null);
      setFile(null);
      setAllowUpdate(false);
      updateAdminQuery(setParams, { ...NO_PREVIEW, ...NO_BATCH, batch: batchId });
    } catch (cause) {
      setError(errorMessage(cause, 'Import zlyhal'));
    } finally {
      setLoading(false);
    }
  };

  return {
    file,
    chooseFile,
    preview,
    detected,
    loadPreview,
    columnQuestion,
    askForColumns: setColumnQuestion,
    page,
    choosePage: (next: number) => updateAdminQuery(setParams, { page: next === 1 ? null : next }),
    sort: {
      by: sortBy,
      order: sortOrder,
      onSort: (column: string, order: SortOrder) =>
        updateAdminQuery(setParams, { sortBy: column, sortOrder: order, page: null }),
    },
    allowUpdate,
    setAllowUpdate,
    confirm,
    loading,
    error,
    setError,
    success,
    setSuccess,
  };
}

export type ImportPreviewState = ReturnType<typeof useImportPreview>;
