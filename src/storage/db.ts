import type { ScoutSnapshot } from '../core/types';

const DB_NAME = 'ftc-scout-db';
const DB_VERSION = 1;
const STORE_SNAPSHOTS = 'snapshots';
const STORE_CACHE = 'httpCache';

interface CacheRecord<T = unknown> {
  key: string;
  value: T;
  expiresAt: number;
}

class MemoryStoreFallback {
  snapshots = new Map<string, ScoutSnapshot>();
  cache = new Map<string, CacheRecord>();
}

const memoryFallback = new MemoryStoreFallback();
let dbPromise: Promise<IDBDatabase> | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CACHE)) {
        db.createObjectStore(STORE_CACHE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function saveSnapshot(snapshot: ScoutSnapshot): Promise<void> {
  if (!hasIndexedDb()) {
    memoryFallback.snapshots.set(snapshot.id, snapshot);
    return;
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    tx.objectStore(STORE_SNAPSHOTS).put(snapshot);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getSnapshot(id: string): Promise<ScoutSnapshot | null> {
  if (!hasIndexedDb()) {
    return memoryFallback.snapshots.get(id) ?? null;
  }
  const db = await openDb();
  return new Promise<ScoutSnapshot | null>((resolve, reject) => {
    const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
    const req = tx.objectStore(STORE_SNAPSHOTS).get(id);
    req.onsuccess = () => resolve((req.result as ScoutSnapshot) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function listSnapshots(): Promise<ScoutSnapshot[]> {
  if (!hasIndexedDb()) {
    return Array.from(memoryFallback.snapshots.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
  }
  const db = await openDb();
  return new Promise<ScoutSnapshot[]>((resolve, reject) => {
    const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
    const req = tx.objectStore(STORE_SNAPSHOTS).getAll();
    req.onsuccess = () => {
      const list = (req.result as ScoutSnapshot[]) ?? [];
      list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteSnapshot(id: string): Promise<void> {
  if (!hasIndexedDb()) {
    memoryFallback.snapshots.delete(id);
    return;
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    tx.objectStore(STORE_SNAPSHOTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getCachedValue<T>(key: string): Promise<T | null> {
  const now = Date.now();
  if (!hasIndexedDb()) {
    const rec = memoryFallback.cache.get(key);
    if (!rec || rec.expiresAt <= now) return null;
    return rec.value as T;
  }
  const db = await openDb();
  return new Promise<T | null>((resolve) => {
    const tx = db.transaction(STORE_CACHE, 'readonly');
    const req = tx.objectStore(STORE_CACHE).get(key);
    req.onsuccess = () => {
      const rec = req.result as CacheRecord<T> | undefined;
      if (!rec || rec.expiresAt <= now) {
        resolve(null);
      } else {
        resolve(rec.value);
      }
    };
    req.onerror = () => resolve(null);
  });
}

export async function setCachedValue<T>(
  key: string,
  value: T,
  ttlMs: number,
): Promise<void> {
  const rec: CacheRecord<T> = {
    key,
    value,
    expiresAt: Date.now() + ttlMs,
  };
  if (!hasIndexedDb()) {
    memoryFallback.cache.set(key, rec);
    return;
  }
  const db = await openDb();
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_CACHE, 'readwrite');
    tx.objectStore(STORE_CACHE).put(rec);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function clearAllStorage(): Promise<void> {
  memoryFallback.snapshots.clear();
  memoryFallback.cache.clear();
  if (!hasIndexedDb()) return;
  const db = await openDb();
  await new Promise<void>((resolve) => {
    const tx = db.transaction([STORE_SNAPSHOTS, STORE_CACHE], 'readwrite');
    tx.objectStore(STORE_SNAPSHOTS).clear();
    tx.objectStore(STORE_CACHE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}
