import test from 'node:test';
import assert from 'node:assert/strict';
import { META_COMPS } from '../data/strongholdData';
import { getActiveSeasonCatalog } from '../data/seasonCatalog';
import {
  sanitizeLegacyReferenceImageUrl,
  validLineup,
} from './lineupSchema';
import {
  decodeLineupShareCode,
  encodeLineupShareCode,
  formatShareCodeMessage,
} from './lineupShareCode';
import {
  addUnitToStage,
  createDefaultWorkshopLineup,
  metaCompGuideToWorkshopLineup,
  placeUnitOnMap,
  updateStageUnit,
  updateWorkshopRound,
  workshopLineupToMetaCompGuide,
} from '../desktop/lineupWorkshopModel';
import { extractPrepWarning } from '../desktop/lineupInfographic';
import {
  isIdbImageRef,
  migrateInlineLineupImages,
  peekResolvedLineupImageUrl,
  resolveLineupImageUrl,
  storeLineupImage,
} from '../desktop/lineupImageStore';
import {
  DEFAULT_SOURCE_FILTER,
  filterAndSortEvaluations,
  toggleCompSourceFilter,
} from '../desktop/compFavorites';
import type { CompBanEvaluation } from '../utils/tacticalLogic';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

test('lineupSchema validates module/elite/cloud fields and sanitizes legacy reference URLs', () => {
  const catalog = getActiveSeasonCatalog();
  let lineup = createDefaultWorkshopLineup(catalog);
  lineup = addUnitToStage(lineup, lineup.stages[0].id, '砾', catalog).lineup;
  lineup = updateStageUnit(lineup, lineup.stages[0].id, '砾', {
    skill: 1,
    module: 'none',
    elite: 1,
    isCore: true,
    equips: ['红色注射器'],
  }, catalog);
  lineup = {
    ...lineup,
    title: '测试模组与云端字段',
    cloudCompId: 'cloud-123',
    origin: 'local',
    likeCount: 18,
    commentCount: 4,
  };
  assert.equal(validLineup(lineup), true);

  const badModule = structuredClone(lineup) as unknown as Record<string, unknown>;
  ((badModule.stages as Array<Record<string, unknown>>)[0].units as Array<Record<string, unknown>>)[0].module = 'Z';
  assert.equal(validLineup(badModule), false);

  const badElite = structuredClone(lineup) as unknown as Record<string, unknown>;
  ((badElite.stages as Array<Record<string, unknown>>)[0].units as Array<Record<string, unknown>>)[0].elite = 3;
  assert.equal(validLineup(badElite), false);

  assert.equal(sanitizeLegacyReferenceImageUrl('/assets/community/foo.jpg'), '');
  assert.equal(sanitizeLegacyReferenceImageUrl('/assets/aegir-guide/s01.jpg'), '');
  assert.equal(sanitizeLegacyReferenceImageUrl('/assets/aistudio/foo.png'), '');
  assert.equal(sanitizeLegacyReferenceImageUrl('idb://lineup-img/abcdef0123456789abcdef01'), 'idb://lineup-img/abcdef0123456789abcdef01');
  assert.equal(sanitizeLegacyReferenceImageUrl('https://cdn.arknightsprts.ggff.net/media/abc.webp'), 'https://cdn.arknightsprts.ggff.net/media/abc.webp');
});

test('unit module and elite markers round-trip cleanly and auto-populate prep warnings', () => {
  const catalog = getActiveSeasonCatalog();
  let lineup = createDefaultWorkshopLineup(catalog);
  lineup = addUnitToStage(lineup, lineup.stages[0].id, '砾', catalog).lineup;
  lineup = updateStageUnit(lineup, lineup.stages[0].id, '砾', {
    skill: 1,
    module: 'none',
    elite: 1,
    equips: ['红色注射器'],
    note: '开局放右上',
  }, catalog);
  lineup = { ...lineup, title: '砾模组测试' };

  const warning = extractPrepWarning(lineup);
  assert.match(warning, /砾：卸模组、卡普通、带1技能/);

  const guide = workshopLineupToMetaCompGuide(lineup, catalog);
  assert.match(guide.phases[0].fieldOperators[0].note ?? '', /1技能 · 卸模组 · 卡普通 · 红色注射器/);

  const restored = metaCompGuideToWorkshopLineup(guide, catalog);
  const restoredUnit = restored.stages[0].units.find(u => u.opId === '砾');
  assert.ok(restoredUnit);
  assert.equal(restoredUnit.skill, 1);
  assert.equal(restoredUnit.module, 'none');
  assert.equal(restoredUnit.elite, 1);
  assert.deepEqual(restoredUnit.equips, ['红色注射器']);
  assert.equal(restoredUnit.note, '开局放右上');
});

test('lineupImageStore stores data URLs behind idb:// refs and migrates inline images out of localStorage', async () => {
  const sampleDataUrl = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
  const ref = await storeLineupImage(sampleDataUrl);
  assert.equal(isIdbImageRef(ref), true);
  assert.equal(peekResolvedLineupImageUrl(ref), sampleDataUrl);
  assert.equal(await resolveLineupImageUrl(ref), sampleDataUrl);

  const catalog = getActiveSeasonCatalog();
  const base = createDefaultWorkshopLineup(catalog);
  const withInline: ReturnType<typeof createDefaultWorkshopLineup> = {
    ...base,
    title: '含内联图',
    summary: { ...base.summary, referenceImageUrl: sampleDataUrl, referenceImageSource: 'custom' },
  };
  const withLegacy: ReturnType<typeof createDefaultWorkshopLineup> = {
    ...base,
    id: 'workshop-legacy',
    title: '含旧图',
    summary: { ...base.summary, referenceImageUrl: '/assets/community/old.png', referenceImageSource: 'custom' },
  };
  const storage = createMemoryStorage();
  storage.setItem('stronghold.workshop.lineups.v1', JSON.stringify([withInline, withLegacy]));
  storage.setItem('stronghold.workshop.draft.v1', JSON.stringify({ savedAt: '2026-12-01T00:00:00.000Z', lineup: withInline }));

  const migrated = await migrateInlineLineupImages(storage);
  assert.equal(migrated, 3);
  const savedAfter = JSON.parse(storage.getItem('stronghold.workshop.lineups.v1')!);
  assert.equal(isIdbImageRef(savedAfter[0].summary.referenceImageUrl), true);
  assert.equal(savedAfter[1].summary.referenceImageUrl, '');
  assert.equal(savedAfter[1].summary.referenceImageSource, undefined);
  const draftAfter = JSON.parse(storage.getItem('stronghold.workshop.draft.v1')!);
  assert.equal(isIdbImageRef(draftAfter.lineup.summary.referenceImageUrl), true);
});

test('PRTS1 share code round-trips cleanly from chat text and rejects tampered tokens', async () => {
  const catalog = getActiveSeasonCatalog();
  let lineup = createDefaultWorkshopLineup(catalog);
  lineup = addUnitToStage(lineup, lineup.stages[0].id, '砾', catalog).lineup;
  lineup = updateStageUnit(lineup, lineup.stages[0].id, '砾', {
    skill: 1,
    module: 'none',
    elite: 1,
    isCore: true,
    equips: ['红色注射器'],
  }, catalog);
  lineup = updateWorkshopRound(lineup, 2, { level: 2, instruction: 'R2 升二找砾' });
  const firstMap = catalog.maps[0];
  const deployCell = firstMap.tiles.flatMap((row, y) => row.map((kind, x) => ({ kind, x, y })))
    .find(c => c.kind === 'ground' || c.kind === 'high')!;
  lineup = placeUnitOnMap(lineup, firstMap.id, 'formation-1', '砾', deployCell.x, deployCell.y, catalog, 'down');
  lineup = {
    ...lineup,
    title: '沙砾测试分享码',
    strategist: '森蚺',
    summary: {
      build: '测试构筑',
      tempo: '二本循环',
      gear: '红色注射器',
      referenceImageUrl: 'data:image/png;base64,AAA=',
      referenceImageSource: 'custom',
    },
  };

  const code = await encodeLineupShareCode(lineup);
  assert.equal(code.startsWith('PRTS1-'), true);
  const chatMsg = `群友速抄 -> ${formatShareCodeMessage(lineup, code)} （亲测好用）`;
  const decoded = await decodeLineupShareCode(chatMsg, catalog.maps.map(m => m.id));
  assert.equal(decoded.title, '沙砾测试分享码');
  assert.equal(decoded.stages[0].units[0].module, 'none');
  assert.equal(decoded.stages[0].units[0].elite, 1);
  assert.equal(decoded.rounds[1].isManual, true);
  assert.equal(decoded.rounds[1].instruction, 'R2 升二找砾');
  assert.equal(decoded.mapPositions[firstMap.id][0].placements[0].dir, 'down');
  assert.equal(decoded.summary.referenceImageUrl, '');

  await assert.rejects(() => decodeLineupShareCode('PRTS1-invalid_corrupted_token_payload_123'), /分享码/);
});

test('compFavorites supports all/local/online/favorite multi-select toggles and 4-mode sorting', () => {
  let state = DEFAULT_SOURCE_FILTER;
  assert.deepEqual(state, { all: true, tags: [] });

  state = toggleCompSourceFilter(state, 'local');
  assert.deepEqual(state, { all: false, tags: ['local'] });

  state = toggleCompSourceFilter(state, 'favorite');
  assert.deepEqual(state, { all: false, tags: ['local', 'favorite'] });

  state = toggleCompSourceFilter(state, 'local');
  assert.deepEqual(state, { all: false, tags: ['favorite'] });

  state = toggleCompSourceFilter(state, 'favorite');
  assert.deepEqual(state, { all: true, tags: [] });

  state = toggleCompSourceFilter({ all: false, tags: ['online', 'favorite'] }, 'all');
  assert.deepEqual(state, { all: true, tags: [] });

  const makeEval = (overrides: Partial<CompBanEvaluation['comp']>, score = 100): CompBanEvaluation => ({
    comp: {
      ...META_COMPS[0],
      ...overrides,
    },
    status: score >= 100 ? 'optimal' : 'viable',
    score,
    statusLabel: `${score}`,
    blockedReasons: [],
    safeHighlights: [],
    pivotAdvice: '',
  });

  const evals: CompBanEvaluation[] = [
    makeEval({ id: 'builtin-1', title: '本地内置', sourceKind: 'builtin', likeCount: 10, commentCount: 2, updatedAt: '2026-11-30T10:00:00Z' }, 100),
    makeEval({ id: 'workshop-1', title: '本地自建', sourceKind: 'custom', likeCount: 5, commentCount: 9, updatedAt: '2026-12-01T10:00:00Z' }, 95),
    makeEval({ id: 'plaza-1', title: '线上广场', sourceKind: 'plaza', likeCount: 40, commentCount: 1, updatedAt: '2026-11-29T10:00:00Z' }, 80),
  ];

  assert.deepEqual(
    filterAndSortEvaluations(evals, {
      difficulty: '全部',
      sourceFilter: { all: false, tags: ['local'] },
      sortMode: 'fit',
      favoriteIds: new Set(),
    }).map(e => e.comp.id),
    ['builtin-1', 'workshop-1'],
  );

  assert.deepEqual(
    filterAndSortEvaluations(evals, {
      difficulty: '全部',
      sourceFilter: DEFAULT_SOURCE_FILTER,
      sortMode: 'likes',
      favoriteIds: new Set(),
    }).map(e => e.comp.id),
    ['plaza-1', 'builtin-1', 'workshop-1'],
  );

  assert.deepEqual(
    filterAndSortEvaluations(evals, {
      difficulty: '全部',
      sourceFilter: DEFAULT_SOURCE_FILTER,
      sortMode: 'comments',
      favoriteIds: new Set(),
    }).map(e => e.comp.id),
    ['workshop-1', 'builtin-1', 'plaza-1'],
  );

  assert.deepEqual(
    filterAndSortEvaluations(evals, {
      difficulty: '全部',
      sourceFilter: DEFAULT_SOURCE_FILTER,
      sortMode: 'date',
      favoriteIds: new Set(),
    }).map(e => e.comp.id),
    ['workshop-1', 'builtin-1', 'plaza-1'],
  );

  assert.deepEqual(
    filterAndSortEvaluations(evals, {
      difficulty: '全部',
      sourceFilter: { all: false, tags: ['favorite'] },
      sortMode: 'fit',
      favoriteIds: new Set(['plaza-1']),
    }).map(e => e.comp.id),
    ['plaza-1'],
  );
});
