// 青逝痕 Tenkinoko 制作
import type { MetaCompGuide } from '../data/strongholdData';
import type { SeasonCatalog } from '../data/seasonCatalog';
import { workshopLineupToMetaCompGuide, type WorkshopFormation } from '../desktop/lineupWorkshopModel';
import { syncPlazaComps, type PlazaCompRecord, type PlazaSyncResponse } from './plazaApi';

const DB_NAME = 'prts-stronghold-plaza-v1';
const STORE_NAME = 'sync_state';
const STATE_KEY = 'snapshot_v1';

export interface PlazaCacheState {
  lastSyncAt: string;
  itemsById: Record<string, PlazaCompRecord>;
  likedIds: string[];
  favoritedIds: string[];
}

export const EMPTY_PLAZA_CACHE: PlazaCacheState = {
  lastSyncAt: '',
  itemsById: {},
  likedIds: [],
  favoritedIds: [],
};

let memoryFallback: PlazaCacheState = EMPTY_PLAZA_CACHE;

function openPlazaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadCachedPlazaState(): Promise<PlazaCacheState> {
  const db = await openPlazaDb();
  if (!db) return memoryFallback;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(STATE_KEY);
      req.onsuccess = () => {
        const raw = req.result as Partial<PlazaCacheState> | undefined;
        if (!raw || typeof raw !== 'object' || !raw.itemsById) {
          resolve(EMPTY_PLAZA_CACHE);
          return;
        }
        const state: PlazaCacheState = {
          lastSyncAt: typeof raw.lastSyncAt === 'string' ? raw.lastSyncAt : '',
          itemsById: raw.itemsById,
          likedIds: Array.isArray(raw.likedIds) ? raw.likedIds : [],
          favoritedIds: Array.isArray(raw.favoritedIds) ? raw.favoritedIds : [],
        };
        memoryFallback = state;
        resolve(state);
      };
      req.onerror = () => resolve(memoryFallback);
    } catch {
      resolve(memoryFallback);
    }
  });
}

export async function saveCachedPlazaState(state: PlazaCacheState): Promise<void> {
  memoryFallback = state;
  const db = await openPlazaDb();
  if (!db) return;
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(state, STATE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function mergePlazaSyncDelta(
  prev: PlazaCacheState,
  delta: PlazaSyncResponse,
  options: { isFullRefresh?: boolean; hasSession?: boolean } = {},
): PlazaCacheState {
  const nextMap: Record<string, PlazaCompRecord> = options.isFullRefresh ? {} : { ...prev.itemsById };
  for (const id of delta.deletedIds || []) {
    delete nextMap[id];
  }
  for (const item of delta.items || []) {
    nextMap[item.id] = item;
  }
  return {
    lastSyncAt: delta.serverTime || prev.lastSyncAt,
    itemsById: nextMap,
    likedIds: options.hasSession ? [...(delta.viewerVotes?.likedIds ?? [])] : prev.likedIds,
    favoritedIds: options.hasSession ? [...(delta.viewerVotes?.favoritedIds ?? [])] : prev.favoritedIds,
  };
}

export async function syncPlazaCacheIncremental(options: {
  token?: string | null;
  forceFull?: boolean;
  signal?: AbortSignal;
} = {}): Promise<PlazaCacheState> {
  const current = await loadCachedPlazaState();
  const isFullRefresh = Boolean(options.forceFull || !current.lastSyncAt);
  const delta = await syncPlazaComps({
    since: isFullRefresh ? undefined : current.lastSyncAt,
    token: options.token,
    signal: options.signal,
  });
  const merged = mergePlazaSyncDelta(current, delta, {
    isFullRefresh,
    hasSession: Boolean(options.token),
  });
  await saveCachedPlazaState(merged);
  return merged;
}

export function applyLocalPlazaCompUpsert(prev: PlazaCacheState, item: PlazaCompRecord): PlazaCacheState {
  return {
    ...prev,
    itemsById: {
      ...prev.itemsById,
      [item.id]: item,
    },
  };
}

export function applyLocalPlazaCompDelete(prev: PlazaCacheState, compId: string): PlazaCacheState {
  const nextMap = { ...prev.itemsById };
  delete nextMap[compId];
  return {
    ...prev,
    itemsById: nextMap,
    likedIds: prev.likedIds.filter(id => id !== compId),
    favoritedIds: prev.favoritedIds.filter(id => id !== compId),
  };
}

export function applyLocalPlazaVotePatch(
  prev: PlazaCacheState,
  compId: string,
  patch: {
    kind: 'upvote' | 'favorite';
    active: boolean;
    likeCount?: number;
    favoriteCount?: number;
  },
): PlazaCacheState {
  const existing = prev.itemsById[compId];
  const nextItems = existing
    ? {
      ...prev.itemsById,
      [compId]: {
        ...existing,
        likeCount: patch.likeCount ?? existing.likeCount,
        favoriteCount: patch.favoriteCount ?? existing.favoriteCount,
      },
    }
    : prev.itemsById;

  const updateSet = (list: string[], id: string, active: boolean) =>
    active ? (list.includes(id) ? list : [...list, id]) : list.filter(x => x !== id);

  return {
    ...prev,
    itemsById: nextItems,
    likedIds: patch.kind === 'upvote' ? updateSet(prev.likedIds, compId, patch.active) : prev.likedIds,
    favoritedIds: patch.kind === 'favorite' ? updateSet(prev.favoritedIds, compId, patch.active) : prev.favoritedIds,
  };
}

export function applyLocalPlazaCommentCount(prev: PlazaCacheState, compId: string, commentCount: number): PlazaCacheState {
  const existing = prev.itemsById[compId];
  const nextCount = Math.max(0, commentCount);
  if (!existing || existing.commentCount === nextCount) return prev;
  return {
    ...prev,
    itemsById: {
      ...prev.itemsById,
      [compId]: {
        ...existing,
        commentCount: nextCount,
      },
    },
  };
}

export function buildPlazaGuidesAndMaps(
  cache: PlazaCacheState,
  catalog: SeasonCatalog,
): {
  plazaGuides: MetaCompGuide[];
  plazaMapPositions: Record<string, Record<string, WorkshopFormation[]>>;
  builtinStatsById: Record<string, { likeCount: number; commentCount: number; favoriteCount: number; updatedAt: string }>;
} {
  const plazaGuides: MetaCompGuide[] = [];
  const plazaMapPositions: Record<string, Record<string, WorkshopFormation[]>> = {};
  const builtinStatsById: Record<string, { likeCount: number; commentCount: number; favoriteCount: number; updatedAt: string }> = {};

  for (const record of Object.values(cache.itemsById)) {
    if (record.sourceKind === 'builtin') {
      builtinStatsById[record.id] = {
        likeCount: record.likeCount,
        commentCount: record.commentCount,
        favoriteCount: record.favoriteCount,
        updatedAt: record.updatedAt,
      };
      continue;
    }
    try {
      const converted = workshopLineupToMetaCompGuide(
        {
          ...record.lineup,
          id: record.id,
          cloudCompId: record.id,
          origin: 'plaza',
          source: 'community',
          likeCount: record.likeCount,
          commentCount: record.commentCount,
          favoriteCount: record.favoriteCount,
          updatedAt: record.updatedAt,
          author: { nickname: record.authorNickname },
        },
        catalog,
      );
      plazaGuides.push({
        ...converted,
        id: record.id,
        cloudCompId: record.id,
        sourceKind: 'plaza',
        authorId: record.authorId,
        authorNickname: record.authorNickname,
        likeCount: record.likeCount,
        commentCount: record.commentCount,
        favoriteCount: record.favoriteCount,
        updatedAt: record.updatedAt,
      });
      if (record.lineup.mapPositions && Object.keys(record.lineup.mapPositions).length > 0) {
        plazaMapPositions[record.id] = record.lineup.mapPositions;
      }
    } catch {
      // skip malformed cached record safely
    }
  }

  plazaGuides.sort((a, b) => (b.likeCount ?? 0) - (a.likeCount ?? 0) || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return { plazaGuides, plazaMapPositions, builtinStatsById };
}
