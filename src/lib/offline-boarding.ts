import type { BoardingScanRecord, OfflineAllowListEntry } from '../types/production';

const DB_NAME = 'campusride_offline_boarding_v1';
const DB_VERSION = 1;
const STORE_ALLOW_LIST = 'allow_list';
const STORE_SCANS = 'scan_queue';

function openBoardingDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ALLOW_LIST)) {
        db.createObjectStore(STORE_ALLOW_LIST, { keyPath: 'verificationToken' });
      }
      if (!db.objectStoreNames.contains(STORE_SCANS)) {
        const scanStore = db.createObjectStore(STORE_SCANS, { keyPath: 'id' });
        scanStore.createIndex('by_synced', 'synced', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

export async function cacheAllowListEntries(entries: OfflineAllowListEntry[]): Promise<number> {
  const db = await openBoardingDb();
  if (!db) return 0;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_ALLOW_LIST, 'readwrite');
    const store = tx.objectStore(STORE_ALLOW_LIST);
    store.clear();
    for (const entry of entries) {
      store.put(entry);
    }
    tx.oncomplete = () => resolve(entries.length);
    tx.onerror = () => resolve(0);
  });
}

export async function lookupOfflineAllowList(token: string): Promise<OfflineAllowListEntry | null> {
  const db = await openBoardingDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_ALLOW_LIST, 'readonly');
    const req = tx.objectStore(STORE_ALLOW_LIST).get(token.trim());
    req.onsuccess = () => resolve((req.result as OfflineAllowListEntry | undefined) ?? null);
    req.onerror = () => resolve(null);
  });
}

export async function getAllOfflineScans(): Promise<BoardingScanRecord[]> {
  const db = await openBoardingDb();
  if (!db) return [];
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_SCANS, 'readonly');
    const req = tx.objectStore(STORE_SCANS).getAll();
    req.onsuccess = () => {
      const items = ((req.result as BoardingScanRecord[] | undefined) ?? []).sort(
        (a, b) => b.scannedAtMs - a.scannedAtMs,
      );
      resolve(items);
    };
    req.onerror = () => resolve([]);
  });
}

export async function enqueueBoardingScan(record: BoardingScanRecord): Promise<void> {
  const db = await openBoardingDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_SCANS, 'readwrite');
    tx.objectStore(STORE_SCANS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function markScansSynced(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openBoardingDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_SCANS, 'readwrite');
    const store = tx.objectStore(STORE_SCANS);
    for (const id of ids) {
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as BoardingScanRecord | undefined;
        if (existing) {
          store.put({ ...existing, synced: true });
        }
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function countCachedAllowList(): Promise<number> {
  const db = await openBoardingDb();
  if (!db) return 0;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_ALLOW_LIST, 'readonly');
    const req = tx.objectStore(STORE_ALLOW_LIST).count();
    req.onsuccess = () => resolve(typeof req.result === 'number' ? req.result : 0);
    req.onerror = () => resolve(0);
  });
}
