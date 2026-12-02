import test from 'node:test';
import assert from 'node:assert/strict';
import { META_COMPS } from '../data/strongholdData';
import { getActiveSeasonCatalog } from '../data/seasonCatalog';
import { metaCompGuideToWorkshopLineup } from '../desktop/lineupWorkshopModel';
import {
  applyLocalPlazaCommentCount,
  applyLocalPlazaCompDelete,
  applyLocalPlazaVotePatch,
  buildPlazaGuidesAndMaps,
  EMPTY_PLAZA_CACHE,
  mergePlazaSyncDelta,
} from './plazaSyncStore';
import type { PlazaCompRecord } from './plazaApi';

function makeRecord(id: string, sourceKind: 'builtin' | 'plaza', overrides: Partial<PlazaCompRecord> = {}): PlazaCompRecord {
  const lineup = metaCompGuideToWorkshopLineup(META_COMPS[0]);
  return {
    id,
    authorId: sourceKind === 'plaza' ? 'u_1' : null,
    authorNickname: sourceKind === 'plaza' ? '博士甲' : 'PRTS 官方预设',
    sourceKind,
    seasonId: lineup.seasonId,
    title: sourceKind === 'plaza' ? '玩家原创阵' : META_COMPS[0].title,
    difficulty: '进阶公式',
    strategist: lineup.strategist,
    likeCount: 5,
    commentCount: 2,
    favoriteCount: 1,
    warningFlag: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T12:00:00.000Z',
    lineup: { ...lineup, id, title: sourceKind === 'plaza' ? '玩家原创阵' : META_COMPS[0].title },
    ...overrides,
  };
}

test('mergePlazaSyncDelta applies upserts, deletions, and viewerVotes cleanly', () => {
  const builtin = makeRecord(META_COMPS[0].id, 'builtin', { likeCount: 12, commentCount: 4 });
  const plaza1 = makeRecord('plaza-abc1', 'plaza', { likeCount: 7 });
  const initial = mergePlazaSyncDelta(
    EMPTY_PLAZA_CACHE,
    {
      ok: true,
      serverTime: '2026-12-01T12:00:00.000Z',
      items: [builtin, plaza1],
      deletedIds: [],
      viewerVotes: { likedIds: ['plaza-abc1'], favoritedIds: [builtin.id] },
    },
    { isFullRefresh: true, hasSession: true },
  );
  assert.equal(Object.keys(initial.itemsById).length, 2);
  assert.deepEqual(initial.likedIds, ['plaza-abc1']);
  assert.deepEqual(initial.favoritedIds, [builtin.id]);

  // Incremental delta removes plaza1 and adds plaza2
  const plaza2 = makeRecord('plaza-abc2', 'plaza', { likeCount: 20, title: '高赞新阵' });
  const next = mergePlazaSyncDelta(
    initial,
    {
      ok: true,
      serverTime: '2026-12-01T13:00:00.000Z',
      items: [plaza2],
      deletedIds: ['plaza-abc1'],
      viewerVotes: { likedIds: ['plaza-abc2'], favoritedIds: [] },
    },
    { isFullRefresh: false, hasSession: true },
  );
  assert.equal(next.lastSyncAt, '2026-12-01T13:00:00.000Z');
  assert.equal(next.itemsById['plaza-abc1'], undefined);
  assert.equal(next.itemsById['plaza-abc2']?.title, '高赞新阵');
  assert.equal(next.itemsById[builtin.id]?.likeCount, 12);

  // Local vote & comment patches update cached metadata cleanly
  const voted = applyLocalPlazaVotePatch(next, 'plaza-abc2', { kind: 'upvote', active: false, likeCount: 19 });
  assert.equal(voted.itemsById['plaza-abc2'].likeCount, 19);
  assert.deepEqual(voted.likedIds, []);

  const commented = applyLocalPlazaCommentCount(voted, 'plaza-abc2', 9);
  assert.equal(commented.itemsById['plaza-abc2'].commentCount, 9);

  // Build guides separates builtin stats from plaza guides
  const built = buildPlazaGuidesAndMaps(commented, getActiveSeasonCatalog());
  assert.equal(built.plazaGuides.length, 1);
  assert.equal(built.plazaGuides[0].id, 'plaza-abc2');
  assert.equal(built.plazaGuides[0].sourceKind, 'plaza');
  assert.equal(built.plazaGuides[0].authorNickname, '博士甲');
  assert.equal(built.builtinStatsById[builtin.id]?.likeCount, 12);

  const deleted = applyLocalPlazaCompDelete(commented, 'plaza-abc2');
  assert.equal(deleted.itemsById['plaza-abc2'], undefined);
});

test('mergePlazaSyncDelta and buildPlazaGuidesAndMaps preserve object references on 0-delta sync', () => {
  const catalog = getActiveSeasonCatalog();
  const plaza1 = makeRecord('plaza-ref1', 'plaza', { likeCount: 10 });
  const plaza2 = makeRecord('plaza-ref2', 'plaza', { likeCount: 3 });
  const initial = mergePlazaSyncDelta(
    EMPTY_PLAZA_CACHE,
    {
      ok: true,
      serverTime: '2026-12-02T12:00:00.000Z',
      items: [plaza1, plaza2],
      deletedIds: [],
      viewerVotes: { likedIds: ['plaza-ref1'], favoritedIds: [] },
    },
    { isFullRefresh: true, hasSession: true },
  );
  const built1 = buildPlazaGuidesAndMaps(initial, catalog);

  // Empty incremental sync must reuse itemsById and cached converted bundle
  const noOp = mergePlazaSyncDelta(
    initial,
    {
      ok: true,
      serverTime: '2026-12-02T12:05:00.000Z',
      items: [],
      deletedIds: [],
      viewerVotes: { likedIds: ['plaza-ref1'], favoritedIds: [] },
    },
    { isFullRefresh: false, hasSession: true },
  );
  assert.equal(noOp.itemsById, initial.itemsById);
  assert.equal(noOp.likedIds, initial.likedIds);
  const built2 = buildPlazaGuidesAndMaps(noOp, catalog);
  assert.equal(built2, built1);

  // Patching only plaza1 reuses plaza2's already-converted guide reference
  const patched = applyLocalPlazaCommentCount(noOp, 'plaza-ref1', 15);
  const built3 = buildPlazaGuidesAndMaps(patched, catalog);
  assert.notEqual(built3, built1);
  const oldRef2 = built1.plazaGuides.find(g => g.id === 'plaza-ref2');
  const newRef2 = built3.plazaGuides.find(g => g.id === 'plaza-ref2');
  assert.equal(newRef2, oldRef2);
  assert.equal(built3.plazaGuides.find(g => g.id === 'plaza-ref1')?.commentCount, 15);
});
