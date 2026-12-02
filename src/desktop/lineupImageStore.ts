import { useEffect, useState } from 'react';
import {
  sanitizeLegacyReferenceImageUrl,
  sanitizeWorkshopLineupLegacyImages,
  validLineup,
  type WorkshopLineup,
} from '../shared/lineupSchema';
import { resolvePreferredMediaUrl } from '../shared/prtsEndpoints';

const DB_NAME = 'prts-stronghold-media-v1';
const DB_VERSION = 1;
const STORE_NAME = 'images';
const IDB_PREFIX = 'idb://lineup-img/';
const DRAFT_KEY = 'stronghold.workshop.draft.v1';
const SAVED_KEY = 'stronghold.workshop.lineups.v1';

interface StoredImageRecord {
  key: string;
  dataUrl: string;
  bytes: number;
  updatedAt: string;
}

const memoryImageMap = new Map<string, string>();
const inflightResolves = new Map<string, Promise<string>>();
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // 忽略订阅者异常，保证存储链路不受影响
    }
  }
}

export function subscribeLineupImages(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isIdbImageRef(url: string | null | undefined): boolean {
  return typeof url === 'string' && url.startsWith(IDB_PREFIX);
}

async function hashDataUrl(dataUrl: string): Promise<string> {
  const bytes = new TextEncoder().encode(dataUrl);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 24);
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ bytes[i], 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}${bytes.length.toString(16).padStart(8, '0')}`;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openImageDb(): Promise<IDBDatabase | null> {
  if (typeof globalThis.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(resolve => {
    try {
      const req = globalThis.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

async function idbPut(record: StoredImageRecord): Promise<void> {
  const db = await openImageDb();
  if (!db) return;
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbGet(key: string): Promise<string> {
  const db = await openImageDb();
  if (!db) return '';
  return new Promise<string>(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        const result = req.result as StoredImageRecord | undefined;
        resolve(typeof result?.dataUrl === 'string' ? result.dataUrl : '');
      };
      req.onerror = () => resolve('');
    } catch {
      resolve('');
    }
  });
}

export async function storeLineupImage(dataUrl: string): Promise<string> {
  if (!dataUrl) return '';
  if (isIdbImageRef(dataUrl)) return dataUrl;
  if (!dataUrl.startsWith('data:image/')) {
    return sanitizeLegacyReferenceImageUrl(dataUrl);
  }
  const hash = await hashDataUrl(dataUrl);
  const key = `${IDB_PREFIX}${hash}`;
  memoryImageMap.set(key, dataUrl);
  notifyListeners();
  await idbPut({
    key,
    dataUrl,
    bytes: dataUrl.length,
    updatedAt: new Date().toISOString(),
  });
  return key;
}

export async function resolveLineupImageUrl(url: string | null | undefined): Promise<string> {
  const cleaned = sanitizeLegacyReferenceImageUrl(url ?? '');
  if (!cleaned) return '';
  if (!isIdbImageRef(cleaned)) return resolvePreferredMediaUrl(cleaned);
  const cached = memoryImageMap.get(cleaned);
  if (cached) return cached;
  const existing = inflightResolves.get(cleaned);
  if (existing) return existing;
  const task = idbGet(cleaned)
    .then(dataUrl => {
      if (dataUrl) {
        memoryImageMap.set(cleaned, dataUrl);
        notifyListeners();
      }
      return dataUrl;
    })
    .finally(() => {
      inflightResolves.delete(cleaned);
    });
  inflightResolves.set(cleaned, task);
  return task;
}

export function peekResolvedLineupImageUrl(url: string | null | undefined): string {
  const cleaned = sanitizeLegacyReferenceImageUrl(url ?? '');
  if (!cleaned) return '';
  if (!isIdbImageRef(cleaned)) return resolvePreferredMediaUrl(cleaned);
  const cached = memoryImageMap.get(cleaned);
  if (cached) return cached;
  void resolveLineupImageUrl(cleaned);
  return '';
}

export function useResolvedLineupImage(url: string | null | undefined): string {
  const [resolved, setResolved] = useState(() => peekResolvedLineupImageUrl(url));

  useEffect(() => {
    let active = true;
    const sync = () => {
      if (!active) return;
      setResolved(peekResolvedLineupImageUrl(url));
    };
    sync();
    void resolveLineupImageUrl(url).then(next => {
      if (active) setResolved(next);
    });
    const unsub = subscribeLineupImages(sync);
    return () => {
      active = false;
      unsub();
    };
  }, [url]);

  return resolved;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

async function migrateSingleLineup(lineup: WorkshopLineup): Promise<{ lineup: WorkshopLineup; changed: boolean }> {
  const sanitized = sanitizeWorkshopLineupLegacyImages(lineup);
  let next = sanitized.lineup;
  let changed = sanitized.changed;
  if (next.summary.referenceImageUrl.startsWith('data:image/')) {
    const key = await storeLineupImage(next.summary.referenceImageUrl);
    if (key && key !== next.summary.referenceImageUrl) {
      next = {
        ...next,
        summary: {
          ...next.summary,
          referenceImageUrl: key,
        },
      };
      changed = true;
    }
  }
  return { lineup: next, changed };
}

export async function migrateInlineLineupImages(storage?: StorageLike): Promise<number> {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) return 0;
  let migratedCount = 0;

  try {
    const rawSaved = store.getItem(SAVED_KEY);
    if (rawSaved) {
      const parsed: unknown = JSON.parse(rawSaved);
      if (Array.isArray(parsed)) {
        let anySavedChanged = false;
        const nextList: unknown[] = [];
        for (const item of parsed) {
          if (validLineup(item)) {
            const res = await migrateSingleLineup(item);
            if (res.changed) {
              anySavedChanged = true;
              migratedCount++;
            }
            nextList.push(res.lineup);
          } else {
            nextList.push(item);
          }
        }
        if (anySavedChanged) {
          store.setItem(SAVED_KEY, JSON.stringify(nextList));
        }
      }
    }
  } catch {
    // 忽略损坏存档，避免阻塞启动
  }

  try {
    const rawDraft = store.getItem(DRAFT_KEY);
    if (rawDraft) {
      const parsed = JSON.parse(rawDraft) as { savedAt?: unknown; lineup?: unknown } | null;
      if (parsed && typeof parsed === 'object' && typeof parsed.savedAt === 'string' && validLineup(parsed.lineup)) {
        const res = await migrateSingleLineup(parsed.lineup);
        if (res.changed) {
          migratedCount++;
          store.setItem(DRAFT_KEY, JSON.stringify({ savedAt: parsed.savedAt, lineup: res.lineup }));
        }
      }
    }
  } catch {
    // 忽略损坏草稿
  }

  return migratedCount;
}
