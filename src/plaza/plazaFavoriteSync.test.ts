import assert from 'node:assert/strict';
import test from 'node:test';
import type { PlazaCompRecord } from '../shared/plazaApi';
import type { PlazaCacheState } from '../shared/plazaSyncStore';
import {
  applyOptimisticFavoriteCache,
  reconcileSyncedCacheWithFavoriteGuards,
  restoreFavoriteCacheSnapshot,
  setLocalFavoriteInList,
  type FavoriteMutationGuard,
} from './plazaFavoriteSync';

function makeComp(id: string, overrides: Partial<PlazaCompRecord> = {}): PlazaCompRecord {
  return {
    id,
    authorId: 'u1',
    authorNickname: 'Tester',
    sourceKind: 'plaza',
    seasonId: 'seq1',
    title: `Comp ${id}`,
    difficulty: '进阶公式',
    strategist: '维什戴尔',
    likeCount: 10,
    commentCount: 2,
    favoriteCount: 5,
    warningFlag: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    lineup: {} as PlazaCompRecord['lineup'],
    ...overrides,
  };
}

function makeCache(overrides: Partial<PlazaCacheState> = {}): PlazaCacheState {
  return {
    lastSyncAt: '2026-01-01T00:00:00.000Z',
    itemsById: {},
    likedIds: [],
    favoritedIds: [],
    ...overrides,
  };
}

test('setLocalFavoriteInList: 重复开启/重复取消幂等且置顶', () => {
  assert.deepEqual(setLocalFavoriteInList(['c1', 'c2'], 'c3', true), ['c3', 'c1', 'c2']);
  assert.deepEqual(setLocalFavoriteInList(['c1', 'c2', 'c3'], 'c2', true), ['c2', 'c1', 'c3']);
  assert.deepEqual(setLocalFavoriteInList(['c2', 'c1', 'c3'], 'c2', true), ['c2', 'c1', 'c3']);
  assert.deepEqual(setLocalFavoriteInList(['c2', 'c1', 'c3'], 'c2', false), ['c1', 'c3']);
  assert.deepEqual(setLocalFavoriteInList(['c1', 'c3'], 'c2', false), ['c1', 'c3']);
});

test('applyOptimisticFavoriteCache: 覆盖 (0,0)->true (+1), (1,1)->false (-1), (1,0)->false (保持0不变) 与计数下限0', () => {
  // (0,0) -> true (+1)
  const initial00 = makeCache({
    itemsById: { c1: makeComp('c1', { favoriteCount: 3 }) },
    favoritedIds: [],
  });
  const afterFav = applyOptimisticFavoriteCache(initial00, 'c1', true);
  assert.deepEqual(afterFav.favoritedIds, ['c1']);
  assert.equal(afterFav.itemsById.c1.favoriteCount, 4);

  // (1,1) -> false (-1)
  const initial11 = makeCache({
    itemsById: { c1: makeComp('c1', { favoriteCount: 4 }) },
    favoritedIds: ['c1'],
  });
  const afterUnfav = applyOptimisticFavoriteCache(initial11, 'c1', false);
  assert.deepEqual(afterUnfav.favoritedIds, []);
  assert.equal(afterUnfav.itemsById.c1.favoriteCount, 3);

  // (1,0) -> false (云端本就未收藏，保持 0 不变)
  const initial10 = makeCache({
    itemsById: { c1: makeComp('c1', { favoriteCount: 0 }) },
    favoritedIds: [],
  });
  const afterLocalOnlyUnfav = applyOptimisticFavoriteCache(initial10, 'c1', false);
  assert.deepEqual(afterLocalOnlyUnfav.favoritedIds, []);
  assert.equal(afterLocalOnlyUnfav.itemsById.c1.favoriteCount, 0);

  // 计数下限保护为 0（即使云端缓存处于已收藏但计数异常为 0 时减 1 也不得为负）
  const zeroFloor = makeCache({
    itemsById: { c1: makeComp('c1', { favoriteCount: 0 }) },
    favoritedIds: ['c1'],
  });
  const afterFloor = applyOptimisticFavoriteCache(zeroFloor, 'c1', false);
  assert.deepEqual(afterFloor.favoritedIds, []);
  assert.equal(afterFloor.itemsById.c1.favoriteCount, 0);
});

test('restoreFavoriteCacheSnapshot: 精确回滚 favoritedIds 与 favoriteCount', () => {
  const optimistic = makeCache({
    itemsById: { c1: makeComp('c1', { favoriteCount: 6 }) },
    favoritedIds: ['c1', 'c2'],
  });
  const restoredToFalse = restoreFavoriteCacheSnapshot(optimistic, 'c1', false, 5);
  assert.deepEqual(restoredToFalse.favoritedIds, ['c2']);
  assert.equal(restoredToFalse.itemsById.c1.favoriteCount, 5);

  const optimisticUnfav = makeCache({
    itemsById: { c1: makeComp('c1', { favoriteCount: 4 }) },
    favoritedIds: ['c2'],
  });
  const restoredToTrue = restoreFavoriteCacheSnapshot(optimisticUnfav, 'c1', true, 5);
  assert.deepEqual(restoredToTrue.favoritedIds, ['c2', 'c1']);
  assert.equal(restoredToTrue.itemsById.c1.favoriteCount, 5);
});

test('reconcileSyncedCacheWithFavoriteGuards: 保护在途与晚于同步起点的变更，清理过期守卫', () => {
  const syncStartedAt = 1_000;
  const syncedFromServer = makeCache({
    itemsById: {
      inFlightComp: makeComp('inFlightComp', { favoriteCount: 5, likeCount: 10 }),
      recentComp: makeComp('recentComp', { favoriteCount: 8, likeCount: 20 }),
      staleComp: makeComp('staleComp', { favoriteCount: 15, likeCount: 30 }),
    },
    favoritedIds: ['staleComp'],
  });

  const guards = new Map<string, FavoriteMutationGuard>([
    [
      'inFlightComp',
      {
        desired: true,
        seq: 1,
        inFlight: true,
        mutatedAt: 900, // 即使早于 syncStartedAt，只要仍在途就必须保护
        favoriteCount: 6,
      },
    ],
    [
      'recentComp',
      {
        desired: true,
        seq: 2,
        inFlight: false,
        mutatedAt: 1_000, // mutatedAt >= syncStartedAt 必须保护
        favoriteCount: 9,
        likeCount: 21,
      },
    ],
    [
      'staleComp',
      {
        desired: false,
        seq: 3,
        inFlight: false,
        mutatedAt: 999, // 早于 syncStartedAt 且非在途 -> 过期清理并采纳服务端最新快照
        favoriteCount: 14,
      },
    ],
  ]);

  const { cache, patched } = reconcileSyncedCacheWithFavoriteGuards(
    syncedFromServer,
    guards,
    syncStartedAt,
  );

  assert.equal(patched, true);
  assert.equal(cache.favoritedIds.includes('inFlightComp'), true);
  assert.equal(cache.itemsById.inFlightComp.favoriteCount, 6);
  assert.equal(cache.itemsById.inFlightComp.likeCount, 10);

  assert.equal(cache.favoritedIds.includes('recentComp'), true);
  assert.equal(cache.itemsById.recentComp.favoriteCount, 9);
  assert.equal(cache.itemsById.recentComp.likeCount, 21);

  assert.equal(cache.favoritedIds.includes('staleComp'), true);
  assert.equal(cache.itemsById.staleComp.favoriteCount, 15);
  assert.equal(guards.has('staleComp'), false);
  assert.equal(guards.has('inFlightComp'), true);
  assert.equal(guards.has('recentComp'), true);
});
