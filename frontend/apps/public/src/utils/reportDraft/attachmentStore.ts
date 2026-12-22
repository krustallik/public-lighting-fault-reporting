import { isDraftId } from './draftId';

const DATABASE = 'plfr-public-report-attachments';
const STORE = 'draft-attachments';

/** Files are stored as their content and metadata, because some browsers cannot store a `File` itself. */
interface StoredFile {
  name: string;
  type: string;
  lastModified: number;
  content: Blob;
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Browser attachment storage is unavailable.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: 'draftId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open browser attachment storage.'));
    request.onblocked = () => reject(new Error('Browser attachment storage is blocked by another tab.'));
  });
}

/** Runs one change of the stored attachments and waits until the browser has really written it. */
async function change(failure: string, run: (store: IDBObjectStore) => void): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite');
      const fail = () => reject(transaction.error ?? new Error(failure));
      transaction.oncomplete = () => resolve();
      transaction.onerror = fail;
      transaction.onabort = fail;
      run(transaction.objectStore(STORE));
    });
  } finally {
    database.close();
  }
}

export async function saveReportAttachments(id: string | null, files: readonly File[]): Promise<void> {
  if (!isDraftId(id)) return;
  const stored = files.map((file): StoredFile => ({
    name: file.name,
    type: file.type,
    lastModified: file.lastModified,
    content: file.slice(0, file.size, file.type),
  }));
  await change('Could not save attachments.', (store) => {
    store.put({ draftId: id, files: stored });
  });
}

export async function removeReportAttachments(id: string | null): Promise<void> {
  if (!isDraftId(id) || typeof indexedDB === 'undefined') return;
  await change('Could not remove attachments.', (store) => {
    store.delete(id);
  });
}

/** Removes the attachments of all drafts for which `keep` says no. */
export async function removeOtherAttachments(keep: (draftId: string) => boolean): Promise<void> {
  await change('Could not clean expired browser attachments.', (store) => {
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const draftId = (cursor.value as { draftId?: unknown } | null)?.draftId;
      if (typeof draftId !== 'string' || !keep(draftId)) cursor.delete();
      cursor.continue();
    };
  });
}

export async function readReportAttachments(id: string | null): Promise<File[]> {
  if (!isDraftId(id)) return [];
  const database = await openDatabase();
  try {
    const record = await new Promise<{ files?: unknown } | undefined>((resolve, reject) => {
      const request = database.transaction(STORE, 'readonly').objectStore(STORE).get(id);
      request.onsuccess = () => resolve(request.result as { files?: unknown } | undefined);
      request.onerror = () => reject(request.error ?? new Error('Could not restore attachments.'));
    });
    return Array.isArray(record?.files) ? record.files.flatMap(toFile) : [];
  } finally {
    database.close();
  }
}

function toFile(entry: unknown): File[] {
  if (entry instanceof File) return [entry];
  const { name, type, lastModified, content } = (entry ?? {}) as Partial<StoredFile>;
  if (
    typeof name !== 'string' ||
    typeof type !== 'string' ||
    typeof lastModified !== 'number' ||
    !(content instanceof Blob)
  )
    return [];
  return [new File([content], name, { type, lastModified })];
}
