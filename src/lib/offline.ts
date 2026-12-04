export interface QueuedReport {
  id: string;
  createdAt: string;
  payload: Record<string, unknown>;
}

const DB_NAME = "kangleiwatch-offline";
const STORE = "drafts-and-queue";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("Offline storage is not available in this browser."));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open offline storage."));
  });
}

async function writeRecord(record: { id: string; [key: string]: unknown }) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not save offline data."));
  });
  db.close();
}

async function readAll(): Promise<Array<{ id: string; [key: string]: unknown }>> {
  const db = await openDb();
  const records = await new Promise<Array<{ id: string; [key: string]: unknown }>>((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not read offline data."));
  });
  db.close();
  return records;
}

export const saveDraft = (value: Record<string, unknown>) => writeRecord({ ...value, id: "report-draft" });
export const loadDraft = async () => (await readAll()).find((record) => record.id === "report-draft");
export const clearDraft = async () => {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete("report-draft");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not clear offline draft."));
  });
  db.close();
};
export const clearOfflineData = async () => {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not clear offline storage."));
  });
  db.close();
};
export const queueReport = (report: QueuedReport) => writeRecord({ ...report, id: `queue:${report.id}`, queued: true });
export const listQueuedReports = async () =>
  (await readAll())
    .filter((record) => record.queued)
    .map((record) => ({
      id: String(record.id).replace(/^queue:/, ""),
      createdAt: String(record.createdAt),
      payload: record.payload as Record<string, unknown>,
    }));
export const removeQueuedReport = async (id: string) => {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(`queue:${id}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not sync offline report."));
  });
  db.close();
};
