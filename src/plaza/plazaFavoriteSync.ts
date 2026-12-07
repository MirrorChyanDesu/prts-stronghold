import type { PlazaCacheState } from '../shared/plazaSyncStore';

export interface FavoriteMutationGuard {
  desired: boolean;
  seq: number;
  inFlight: boolean;
  mutatedAt: number;
  likeCount?: number;
  favoriteCount?: number;
}

export function setLocalFavoriteInList(
  current: readonly string[],
  compId: string,
  active: boolean,
): string[] {
  if (active) {
    return [compId, ...current.filter(id => id !== compId)];
  }
  return current.filter(id => id !== compId);
}

export function applyOptimisticFavoriteCache(
  prev: PlazaCacheState,
  compId: string,
  desired: boolean,
): PlazaCacheState {
  const wasCloudFav = prev.favoritedIds.includes(compId);
  const nextFavoritedIds = desired
    ? (wasCloudFav ? prev.favoritedIds : [...prev.favoritedIds, compId])
    : (wasCloudFav ? prev.favoritedIds.filter(id => id !== compId) : prev.favoritedIds);

  const existing = prev.itemsById[compId];
  const nextItems = existing && wasCloudFav !== desired
    ? {
        ...prev.itemsById,
        [compId]: {
          ...existing,
          favoriteCount: Math.max(0, existing.favoriteCount + (desired ? 1 : -1)),
        },
      }
    : prev.itemsById;

  if (nextFavoritedIds === prev.favoritedIds && nextItems === prev.itemsById) {
    return prev;
  }

  return {
    ...prev,
    favoritedIds: nextFavoritedIds,
    itemsById: nextItems,
  };
}

export function restoreFavoriteCacheSnapshot(
  prev: PlazaCacheState,
  compId: string,
  prevCloudHas: boolean,
  prevFavoriteCount: number | undefined,
): PlazaCacheState {
  const currentlyHas = prev.favoritedIds.includes(compId);
  const nextFavoritedIds = prevCloudHas
    ? (currentlyHas ? prev.favoritedIds : [...prev.favoritedIds, compId])
    : (currentlyHas ? prev.favoritedIds.filter(id => id !== compId) : prev.favoritedIds);

  const existing = prev.itemsById[compId];
  const nextItems = existing && prevFavoriteCount !== undefined && existing.favoriteCount !== prevFavoriteCount
    ? {
        ...prev.itemsById,
        [compId]: {
          ...existing,
          favoriteCount: prevFavoriteCount,
        },
      }
    : prev.itemsById;

  if (nextFavoritedIds === prev.favoritedIds && nextItems === prev.itemsById) {
    return prev;
  }

  return {
    ...prev,
    favoritedIds: nextFavoritedIds,
    itemsById: nextItems,
  };
}

export function reconcileSyncedCacheWithFavoriteGuards(
  synced: PlazaCacheState,
  guards: Map<string, FavoriteMutationGuard>,
  syncStartedAt: number,
): { cache: PlazaCacheState; patched: boolean } {
  let acc = synced;
  let patched = false;

  for (const [compId, entry] of Array.from(guards.entries())) {
    if (entry.inFlight || entry.mutatedAt >= syncStartedAt) {
      const hasFav = acc.favoritedIds.includes(compId);
      const nextFavoritedIds = entry.desired
        ? (hasFav ? acc.favoritedIds : [...acc.favoritedIds, compId])
        : (hasFav ? acc.favoritedIds.filter(id => id !== compId) : acc.favoritedIds);

      const existing = acc.itemsById[compId];
      const nextFavCount = entry.favoriteCount ?? existing?.favoriteCount;
      const nextLikeCount = entry.likeCount ?? existing?.likeCount;
      const shouldPatchCounts = existing !== undefined
        && (nextFavCount !== existing.favoriteCount || nextLikeCount !== existing.likeCount);
      const nextItems = shouldPatchCounts
        ? {
            ...acc.itemsById,
            [compId]: {
              ...existing,
              favoriteCount: nextFavCount,
              likeCount: nextLikeCount,
            },
          }
        : acc.itemsById;

      if (nextFavoritedIds !== acc.favoritedIds || nextItems !== acc.itemsById) {
        acc = {
          ...acc,
          favoritedIds: nextFavoritedIds,
          itemsById: nextItems,
        };
        patched = true;
      }
    } else {
      guards.delete(compId);
    }
  }

  return { cache: acc, patched };
}
