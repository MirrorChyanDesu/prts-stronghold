import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildArchetypePlazaTarget,
  buildMetaSummaryPath,
  buildOperatorPlazaTarget,
  buildStrategyPlazaTarget,
  canonicalizeStrategyBandId,
  fetchMetaSummary,
  getDefaultDifficulty,
  getDifficultyMeta,
  getMetaCacheSlot,
  getMetaKpiDisplay,
  isExcludedNonStandardMode,
  isLowSample,
  isOfficialDifficulty,
  META_DIFFICULTY_OPTIONS,
  META_WINDOW_OPTIONS,
  MetaApiError,
  parsePlazaFilterQuery,
  resolveStrategyMeta,
  sortMetaLeaderboardRows,
  sortMetaRows,
  type MetaSummaryResponse,
} from './metaApi';
import { REFERENCE_STRATEGIES } from '../data/operatorReferenceMeta';

test('official difficulty options cover ally and solo rules and exclude non-standard modes', () => {
  assert.equal(getDefaultDifficulty('ally'), 'mode_multi_abyss');
  assert.equal(getDefaultDifficulty('solo'), 'solo_15_20');

  assert.deepEqual(
    META_DIFFICULTY_OPTIONS.ally.map(o => o.id),
    ['mode_multi_abyss', 'mode_multi_hard', 'mode_multi_normal', 'mode_multi_funny', 'all'],
  );
  assert.deepEqual(
    META_DIFFICULTY_OPTIONS.solo.map(o => o.id),
    ['solo_15_20', 'solo_5_14', 'solo_1_4', 'mode_single_funny', 'all'],
  );

  const multiFunny = getDifficultyMeta('ally', 'mode_multi_funny');
  assert.equal(multiFunny.label, '标准模拟');
  assert.equal(multiFunny.maxRounds, 14);
  assert.equal(multiFunny.hasR14, true);
  assert.equal(multiFunny.hasR15, false);

  const solo14 = getDifficultyMeta('solo', 'solo_1_4');
  assert.equal(solo14.label, '规程等级1–4');
  assert.equal(solo14.maxRounds, 14);
  assert.equal(solo14.hasR14, true);
  assert.equal(solo14.hasR15, false);

  const singleFunny = getDifficultyMeta('solo', 'mode_single_funny');
  assert.equal(singleFunny.label, '极速模拟');
  assert.equal(singleFunny.maxRounds, 9);
  assert.equal(singleFunny.hasR14, false);
  assert.equal(singleFunny.hasR15, false);

  assert.deepEqual(
    META_WINDOW_OPTIONS.map(o => [o.id, o.label]),
    [['30d', '近 30 天'], ['all', '全部时间']],
  );
  assert.equal(isExcludedNonStandardMode('mode_training_2'), true);
  assert.equal(isExcludedNonStandardMode('mode_solo_stage'), true);
  assert.equal(isOfficialDifficulty('ally', 'mode_training_2'), false);
  assert.equal(isOfficialDifficulty('solo', 'mode_solo_stage'), false);
});

test('getMetaKpiDisplay adapts R14/R15/9-round and ally/solo KPI cards accurately', () => {
  const baseOverview = {
    totalMatches: 420,
    totalSeats: 1400,
    clearRate: 0.625,
    r14ClearRate: 0.625,
    r15ClearRate: 0.412,
    avgMaxRound: 13.6,
    avgBossDamageShare: 0.483,
    lowSample: false,
  };

  const ally15 = getMetaKpiDisplay({
    ok: true,
    season: 'seq1',
    playType: 'ally',
    difficulty: 'mode_multi_abyss',
    difficultyLabel: '终极模拟',
    hasR14: true,
    hasR15: true,
    maxRounds: 15,
    window: '30d',
    windowDays: 30,
    lowSampleThreshold: 30,
    generatedAt: '2026-12-10T07:00:00Z',
    overview: baseOverview,
    archetypes: [],
    operators: [],
    strategies: [],
  });
  assert.equal(ally15.clearTitle, 'R14 通关率');
  assert.equal(ally15.clearValue, '62.5%');
  assert.equal(ally15.r15Title, 'R15 通关率');
  assert.equal(ally15.r15Value, '41.2%');
  assert.equal(ally15.fourthTitle, '场均首领削血');
  assert.equal(ally15.fourthValue, '48.3%');

  const multiFunny = getMetaKpiDisplay({
    ok: true,
    season: 'seq1',
    playType: 'ally',
    difficulty: 'mode_multi_funny',
    difficultyLabel: '标准模拟',
    hasR14: true,
    hasR15: false,
    maxRounds: 14,
    window: '30d',
    windowDays: 30,
    lowSampleThreshold: 30,
    generatedAt: '2026-12-10T07:00:00Z',
    overview: { ...baseOverview, r15ClearRate: null },
    archetypes: [],
    operators: [],
    strategies: [],
  });
  assert.equal(multiFunny.clearTitle, 'R14 通关率');
  assert.equal(multiFunny.r15Title, '本模式满轮上限');
  assert.equal(multiFunny.r15Value, '14 轮（无 R15）');

  const soloSpeed = getMetaKpiDisplay({
    ok: true,
    season: 'seq1',
    playType: 'solo',
    difficulty: 'mode_single_funny',
    difficultyLabel: '极速模拟',
    hasR14: false,
    hasR15: false,
    maxRounds: 9,
    window: 'all',
    windowDays: null,
    lowSampleThreshold: 30,
    generatedAt: '2026-12-10T07:00:00Z',
    overview: {
      totalMatches: 180,
      totalSeats: 180,
      clearRate: 0.784,
      r14ClearRate: null,
      r15ClearRate: null,
      avgMaxRound: 8.4,
      avgBossDamageShare: 0.91,
      lowSample: false,
    },
    archetypes: [],
    operators: [],
    strategies: [],
  });
  assert.equal(soloSpeed.clearTitle, '9 轮通关率');
  assert.equal(soloSpeed.clearValue, '78.4%');
  assert.equal(soloSpeed.r15Title, '本模式满轮上限');
  assert.equal(soloSpeed.r15Value, '9 轮（极速）');
  assert.equal(soloSpeed.fourthTitle, '场均到达回合');
  assert.equal(soloSpeed.fourthValue, '8.4 轮');
});

test('sortMetaRows places <30 low-sample entries at the bottom and never truncates full list', () => {
  const rows = Array.from({ length: 12 }, (_, idx) => ({
    key: `row-${idx}`,
    sampleCount: idx === 0 ? 12 : idx === 1 ? 29 : 40 + idx,
    winRate: idx === 0 ? 0.99 : idx === 1 ? 0.95 : 0.4 + idx * 0.03,
    lowSample: idx < 2,
  }));

  const sorted = sortMetaRows(rows, r => r.winRate);
  assert.equal(sorted.length, 12);
  assert.equal(isLowSample(sorted[0]), false);
  assert.equal(sorted[0].key, 'row-11');
  assert.equal(sorted[10].key, 'row-0');
  assert.equal(sorted[11].key, 'row-1');
  assert.equal(isLowSample(sorted[10]), true);
  assert.equal(isLowSample(sorted[11]), true);
});

test('sortMetaLeaderboardRows sorts independently by pickRate, clearRate, and r15ClearRate in desc/asc', () => {
  const rows = [
    { key: 'a', sampleCount: 60, pickRate: 0.40, clearRate: 0.50, r14ClearRate: 0.50, r15ClearRate: 0.20, lowSample: false },
    { key: 'b', sampleCount: 45, pickRate: 0.25, clearRate: 0.80, r14ClearRate: 0.80, r15ClearRate: 0.35, lowSample: false },
    { key: 'c', sampleCount: 35, pickRate: 0.15, clearRate: 0.65, r14ClearRate: 0.65, r15ClearRate: 0.55, lowSample: false },
    { key: 'low', sampleCount: 5, pickRate: 0.05, clearRate: 1.00, r14ClearRate: 1.00, r15ClearRate: 1.00, lowSample: true },
  ];

  assert.deepEqual(
    sortMetaLeaderboardRows(rows, 'pickRate', { hasR14: true, hasR15: true }).map(r => r.key),
    ['a', 'b', 'c', 'low'],
  );
  assert.deepEqual(
    sortMetaLeaderboardRows(rows, 'clearRate', { hasR14: true, hasR15: true }).map(r => r.key),
    ['b', 'c', 'a', 'low'],
  );
  assert.deepEqual(
    sortMetaLeaderboardRows(rows, 'r15ClearRate', { hasR14: true, hasR15: true }).map(r => r.key),
    ['c', 'b', 'a', 'low'],
  );
  assert.deepEqual(
    sortMetaLeaderboardRows(rows, 'pickRate', { hasR14: true, hasR15: true, direction: 'asc' }).map(r => r.key),
    ['c', 'b', 'a', 'low'],
  );
  assert.deepEqual(
    sortMetaLeaderboardRows(rows, 'r15ClearRate', { hasR14: true, hasR15: false }).map(r => r.key),
    ['b', 'c', 'a', 'low'],
  );
});

test('jump-to-plaza target builders and URL query parser round-trip cleanly', () => {
  assert.deepEqual(buildArchetypePlazaTarget('炎'), { covenant: '炎' });
  assert.deepEqual(buildArchetypePlazaTarget('炎盟约'), { covenant: '炎' });
  assert.deepEqual(buildArchetypePlazaTarget('yanShip'), { covenant: '炎' });
  assert.deepEqual(buildArchetypePlazaTarget('精准'), { query: '精准' });

  assert.deepEqual(buildOperatorPlazaTarget('char_1035_wisdel'), { query: '维什戴尔' });
  assert.deepEqual(buildOperatorPlazaTarget('玛恩纳'), { query: '玛恩纳' });
  assert.deepEqual(buildStrategyPlazaTarget('band_amiya'), { query: '阿米娅' });
  assert.deepEqual(buildStrategyPlazaTarget('aceffect_band_76'), { query: '复奏' });
  assert.deepEqual(buildStrategyPlazaTarget('aceffect_band_13'), { query: '变形者集群' });
  assert.deepEqual(buildStrategyPlazaTarget('aceffect_band_33'), { query: '华法琳' });
  assert.deepEqual(buildStrategyPlazaTarget('aceffect_band_68'), { query: '歌蕾蒂娅' });

  assert.deepEqual(
    parsePlazaFilterQuery('?covenant=%E7%82%8E&q=%E7%8E%9B%E6%81%A9%E7%BA%B3'),
    { covenant: '炎', query: '玛恩纳' },
  );
  assert.deepEqual(parsePlazaFilterQuery(''), { covenant: '', query: '' });

  assert.equal(
    buildMetaSummaryPath({
      season: 'seq1',
      playType: 'ally',
      difficulty: 'mode_multi_abyss',
    }),
    '/api/v1/meta/summary?season=seq1&playType=ally&difficulty=mode_multi_abyss&window=30d',
  );
  assert.equal(
    buildMetaSummaryPath({
      season: 'seq1',
      playType: 'ally',
      difficulty: 'mode_multi_abyss',
      window: 'all',
    }),
    '/api/v1/meta/summary?season=seq1&playType=ally&difficulty=mode_multi_abyss&window=all',
  );
  assert.equal(
    getMetaCacheSlot(Date.UTC(2026, 11, 10, 12, 55, 42)),
    '202612101230',
  );
  assert.equal(
    getMetaCacheSlot(Date.UTC(2026, 11, 10, 13, 0, 0)),
    '202612101300',
  );
  assert.equal(
    buildMetaSummaryPath({
      season: 'seq1',
      playType: 'ally',
      difficulty: 'mode_multi_abyss',
      window: '30d',
      slot: '202612101230',
    }),
    '/api/v1/meta/summary?season=seq1&playType=ally&difficulty=mode_multi_abyss&window=30d&slot=202612101230',
  );
});

test('fetchMetaSummary falls back to secondary host when primary fails and fails fast on 400', async () => {
  const samplePayload: MetaSummaryResponse = {
    ok: true,
    season: 'seq1',
    playType: 'ally',
    difficulty: 'mode_multi_abyss',
    difficultyLabel: '终极模拟',
    hasR14: true,
    hasR15: true,
    maxRounds: 15,
    window: '30d',
    windowDays: 30,
    lowSampleThreshold: 30,
    generatedAt: '2026-12-10T07:00:00Z',
    overview: {
      totalMatches: 50,
      totalSeats: 160,
      clearRate: 0.52,
      r14ClearRate: 0.52,
      r15ClearRate: 0.34,
      avgMaxRound: 13.8,
      avgBossDamageShare: 0.41,
      lowSample: false,
    },
    archetypes: [],
    operators: [],
    strategies: [],
  };

  const calls: { url: string; cache?: RequestCache }[] = [];
  const res = await fetchMetaSummary({
    season: 'seq1',
    playType: 'ally',
    difficulty: 'mode_multi_abyss',
    window: '30d',
    nowMs: Date.UTC(2026, 11, 10, 12, 55, 42),
    bypassBrowserCache: true,
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, cache: init?.cache });
      if (calls.length === 1) {
        return new Response('bad gateway', { status: 502 });
      }
      return new Response(JSON.stringify(samplePayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  });

  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /^https:\/\/api\.prts325\.top\/api\/v1\/meta\/summary\?.*slot=202612101230$/);
  assert.match(calls[1].url, /^https:\/\/api\.arknightsprts\.ggff\.net\/api\/v1\/meta\/summary\?.*slot=202612101230$/);
  assert.equal(calls[0].cache, 'reload');
  assert.equal(calls[1].cache, 'reload');
  assert.equal(res.overview.totalMatches, 50);

  let badReqCalls = 0;
  await assert.rejects(
    () => fetchMetaSummary({
      season: 'seq1',
      playType: 'ally',
      difficulty: 'mode_multi_abyss',
      window: 'all',
      fetchImpl: (async () => {
        badReqCalls += 1;
        return new Response(JSON.stringify({ ok: false, error: 'invalid_difficulty', message: '无效难度参数' }), { status: 400 });
      }) as typeof fetch,
    }),
    (err: unknown) => err instanceof MetaApiError && err.status === 400 && err.message === '无效难度参数',
  );
  assert.equal(badReqCalls, 1);
});

test('meta frontend files contain zero internal technical jargon and zero static heavy JSON imports', () => {
  const viewSource = fs.readFileSync(path.resolve(process.cwd(), 'src/plaza/PlazaMetaView.tsx'), 'utf8');
  const apiSource = fs.readFileSync(path.resolve(process.cwd(), 'src/plaza/metaApi.ts'), 'utf8');
  const combined = `${viewSource}\n${apiSource}`;

  const forbiddenTerms = [
    'D1',
    '预聚合',
    '零扫表',
    'EdgeOne',
    'EO_ORIGIN_SECRET',
    'Worker',
    'Durable Object',
    '3.1.2',
  ];
  for (const term of forbiddenTerms) {
    assert.equal(combined.includes(term), false, `Forbidden internal term found: ${term}`);
  }

  assert.equal(combined.includes('operatorReference.json'), false);
  assert.equal(combined.includes('pactEncyclopediaData.json'), false);
});

test('all official aceffect_band_* and band_* IDs resolve to real strategist names and portraits', () => {
  const catalogJson = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'electron/prts_battle_core/stronghold_catalog.json'), 'utf8'),
  ) as { strategists: Record<string, string> };
  const pactJson = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'src/data/pactEncyclopediaData.json'), 'utf8'),
  ) as { strategies: { id: string; name: string; title: string; image: string }[] };

  const validBandIds = new Set(pactJson.strategies.map(s => s.id));
  const effectIds = Object.keys(catalogJson.strategists).filter(k => k.startsWith('aceffect_band_'));
  assert.ok(effectIds.length >= 73);

  for (const effectId of effectIds) {
    const canonical = canonicalizeStrategyBandId(effectId);
    assert.ok(validBandIds.has(canonical), `${effectId} canonicalized to unknown band ${canonical}`);
    const resolved = resolveStrategyMeta(effectId, null, REFERENCE_STRATEGIES);
    assert.equal(resolved.name.startsWith('策略分队 #'), false, `${effectId} fell back to numeric label`);
    assert.ok(resolved.title.length > 0, `${effectId} missing strategy title`);
    assert.match(resolved.image ?? '', /^\/assets\/strategies\/\d+\.png$/, `${effectId} missing portrait image`);
  }

  // Upgraded R4/R8/R12 effect IDs unify under the same canonical band ID
  assert.equal(canonicalizeStrategyBandId('aceffect_band_31'), 'band_takecare');
  assert.equal(canonicalizeStrategyBandId('aceffect_band_33'), 'band_takecare');
  assert.equal(canonicalizeStrategyBandId('aceffect_band_67'), 'band_egir');
  assert.equal(canonicalizeStrategyBandId('aceffect_band_68'), 'band_egir');
  assert.equal(canonicalizeStrategyBandId('aceffect_band_107'), 'band_dance');
  assert.equal(canonicalizeStrategyBandId('aceffect_band_110'), 'band_dance');
  assert.equal(canonicalizeStrategyBandId('aceffect_band_85'), 'band_iberia');

  // Quoted strategist names & middle-dot text fallbacks resolve cleanly with portrait and no skill suffix in displayName
  const damaztic = resolveStrategyMeta('aceffect_band_13', null, REFERENCE_STRATEGIES);
  assert.equal(damaztic.name, '“变形者集群”');
  assert.equal(damaztic.title, '变形同构');
  assert.equal(damaztic.displayName, '“变形者集群”');
  assert.equal(damaztic.image, '/assets/strategies/24.png');

  const ioletaText = resolveStrategyMeta('伊奥莱塔·罗素·统御号令', null, REFERENCE_STRATEGIES);
  assert.equal(ioletaText.name, '伊奥莱塔·罗素');
  assert.equal(ioletaText.image, '/assets/strategies/04.png');
});
