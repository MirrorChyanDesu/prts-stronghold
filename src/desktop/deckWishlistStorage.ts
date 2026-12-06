// 青逝痕 Tenkinoko 制作
// Pure localStorage helpers for per-match deck-pool wishlist (zero React / portrait / chart imports).
import type { BattleReport } from './battleReportData';

export type WishlistTargetTier = 'key' | 'track' | 'hold';

export interface PersistedWishlist {
  chars: string[];
  traps: string[];
  modes?: Record<string, WishlistTargetTier>;
}

export const WISHLIST_STORAGE_PREFIX = 'prts:deck-wishlist:v1:';
export const MAX_PERSISTED_WISHLIST_KEYS = 30;
const SHOP_TARGETS_KEY = 'prts:shop-targets:v1';
const SHOP_TARGETS_EVENT = 'prts-shop-targets-change';

const wishlistMemoryCache = new Map<string, PersistedWishlist>();
const wishlistChangeListeners = new Set<() => void>();
let wishlistWriteSeq = 0;

function prunePersistedWishlists(keepFullKey: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const entries: Array<{ key: string; updatedAt: number; idx: number }> = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(WISHLIST_STORAGE_PREFIX)) continue;
      let updatedAt = 0;
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw) as { updatedAt?: unknown };
          if (typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)) {
            updatedAt = parsed.updatedAt;
          }
        }
      } catch {
        updatedAt = 0;
      }
      entries.push({ key, updatedAt, idx: i });
    }
    if (entries.length <= MAX_PERSISTED_WISHLIST_KEYS) return;
    entries.sort((a, b) => a.updatedAt - b.updatedAt || a.idx - b.idx);
    let excess = entries.length - MAX_PERSISTED_WISHLIST_KEYS;
    for (const item of entries) {
      if (excess <= 0) break;
      if (item.key === keepFullKey) continue;
      localStorage.removeItem(item.key);
      wishlistMemoryCache.delete(item.key.slice(WISHLIST_STORAGE_PREFIX.length));
      excess--;
    }
  } catch {
    // ignore storage errors
  }
}

export function subscribeWishlistChanges(listener: () => void): () => void {
  wishlistChangeListeners.add(listener);
  return () => {
    wishlistChangeListeners.delete(listener);
  };
}

function sanitizeWishlistModes(raw: unknown): Record<string, WishlistTargetTier> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const clean: Record<string, WishlistTargetTier> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const id = k.trim();
    if (id && (v === 'key' || v === 'track' || v === 'hold')) {
      clean[id] = v;
    }
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

export function buildDeckMatchKey(
  report?: Pick<BattleReport, 'match' | 'mode' | 'bannedCovenants'> | null,
): string {
  return report
    ? `${report.match ?? 'live'}:${report.mode || 'std'}:${report.bannedCovenants.slice().sort().join(',')}`
    : 'none';
}

export function hasPersistedWishlist(matchKey: string): boolean {
  if (!matchKey || matchKey === 'none') return false;
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(WISHLIST_STORAGE_PREFIX + matchKey) !== null;
    }
  } catch {
    // ignore storage errors
  }
  return wishlistMemoryCache.has(matchKey);
}

export function readPersistedWishlist(matchKey: string, forceFresh = false): PersistedWishlist {
  if (!forceFresh) {
    const cached = wishlistMemoryCache.get(matchKey);
    if (cached) return cached;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(WISHLIST_STORAGE_PREFIX + matchKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedWishlist>;
        const modes = sanitizeWishlistModes(parsed.modes);
        const data: PersistedWishlist = {
          chars: Array.isArray(parsed.chars) ? parsed.chars.filter((x): x is string => typeof x === 'string') : [],
          traps: Array.isArray(parsed.traps) ? parsed.traps.filter((x): x is string => typeof x === 'string') : [],
          ...(modes ? { modes } : {}),
        };
        wishlistMemoryCache.set(matchKey, data);
        return data;
      }
    }
  } catch {
    // ignore storage errors
  }
  const empty: PersistedWishlist = { chars: [], traps: [] };
  if (forceFresh) wishlistMemoryCache.set(matchKey, empty);
  return empty;
}

export function writePersistedWishlist(matchKey: string, data: PersistedWishlist): void {
  const modes = sanitizeWishlistModes(data.modes);
  const clean: PersistedWishlist = {
    chars: [...data.chars],
    traps: [...data.traps],
    ...(modes ? { modes } : {}),
  };
  wishlistMemoryCache.delete(matchKey);
  wishlistMemoryCache.set(matchKey, clean);
  while (wishlistMemoryCache.size > MAX_PERSISTED_WISHLIST_KEYS) {
    const oldest = wishlistMemoryCache.keys().next().value;
    if (oldest === undefined || oldest === matchKey) break;
    wishlistMemoryCache.delete(oldest);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const updatedAt = Math.max(Date.now(), ++wishlistWriteSeq);
      const fullKey = WISHLIST_STORAGE_PREFIX + matchKey;
      localStorage.setItem(fullKey, JSON.stringify({ ...clean, updatedAt }));
      prunePersistedWishlists(fullKey);
    }
  } catch {
    // ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new Event(SHOP_TARGETS_EVENT));
    } catch {
      // ignore event dispatch errors in minimal environments
    }
  } else {
    for (const listener of wishlistChangeListeners) {
      try {
        listener();
      } catch {
        // ignore listener errors
      }
    }
  }
}

export function seedWishlistFromShopTargets(
  matchKey: string | undefined | null,
  userState?: { customEntries?: ReadonlyArray<{ id?: string; kind?: string }> },
): PersistedWishlist | null {
  if (!matchKey || matchKey === 'none') return null;
  if (hasPersistedWishlist(matchKey)) return null;

  let entries = userState?.customEntries;
  if (!entries) {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(SHOP_TARGETS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { customEntries?: unknown };
          if (Array.isArray(parsed?.customEntries)) {
            entries = parsed.customEntries as ReadonlyArray<{ id?: string; kind?: string }>;
          }
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  if (!entries || !entries.length) return null;

  const chars = [...new Set(
    entries
      .filter(e => e && e.kind === 'operator' && typeof e.id === 'string' && e.id.trim().length > 0)
      .map(e => e.id!.trim()),
  )];
  const traps = [...new Set(
    entries
      .filter(e => e && e.kind === 'equip' && typeof e.id === 'string' && e.id.trim().length > 0)
      .map(e => e.id!.trim()),
  )];
  if (!chars.length && !traps.length) return null;

  const seeded: PersistedWishlist = { chars, traps };
  writePersistedWishlist(matchKey, seeded);
  return seeded;
}
