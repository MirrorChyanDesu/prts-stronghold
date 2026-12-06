// 青逝痕 Tenkinoko 制作
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { formatTelemetryTotal } from './combatTelemetry';
import {
  HUD_WAVE_ROW_MAX_ITEMS,
  buildHudBossTeamData,
  buildHudLeakData,
  buildHudMiniSummary,
  buildHudWavePlan,
  formatHudCnNumber,
  isHudPointInsideRect,
  mergeProtocolBossOperatorRows,
  resolveHudChosenWaveRound,
  resolveHudLegacySyncLockTransition,
} from './hudTelemetryViewModel';

test('formatHudCnNumber formats 10M+ and 10K+ values cleanly matching HUD compact style', () => {
  assert.equal(formatHudCnNumber(16_200_000), '1,620万');
  assert.equal(formatHudCnNumber(20_075_000), '2,007.5万');
  assert.equal(formatHudCnNumber(20_075_000), formatTelemetryTotal(20_075_000));
  assert.equal(formatHudCnNumber(125_000_000), '1.3亿');
  assert.equal(formatHudCnNumber(125_000_000), formatTelemetryTotal(125_000_000));
  assert.equal(formatHudCnNumber(7_043_000), '704.3万');
  assert.equal(formatHudCnNumber(120_000), '12万');
  assert.equal(formatHudCnNumber(8_540), '8,540');
  assert.equal(formatHudCnNumber(0), '0');
});

test('buildHudMiniSummary covers Boss, Leak, Intel, and Idle stages with prioritized fields', () => {
  const emptyBoss = buildHudBossTeamData({
    parsed: null,
    bossRound: undefined,
    bossPool: null,
    bossLeader: null,
    bossElapsedSec: null,
    soloMode: false,
    selfSeat: 1,
  });
  const emptyLeak = buildHudLeakData({
    parsed: null,
    leakCumulative: true,
    leakSelectedRound: 1,
    soloMode: false,
    selfSeat: 1,
  });

  // 1. Idle stage
  const idle = buildHudMiniSummary({
    hasReport: false,
    effectiveTab: 'intel',
    isBossContext: false,
    soloMode: false,
    isLiteBrand: false,
    roundNo: 1,
    liveShopLevel: 1,
    selfSeat: 1,
    compTitle: '森蚺沙砾机',
    bossRoundNo: 14,
    bossElapsedSec: null,
    bossTeamData: emptyBoss,
    leakData: emptyLeak,
    leakCumulative: true,
    leakSelectedRound: 1,
    trackedOps: [],
  });
  assert.equal(idle.stage, 'idle');
  assert.equal(idle.segments[0].value, 'PRTS HUD');
  assert.equal(idle.segments[2].value, '森蚺沙砾机');

  // 2. Boss stage matching mockup layout (BOSS | 总伤害 | 时间 | #rank 玩家名 (占比))
  const boss = buildHudMiniSummary({
    hasReport: true,
    effectiveTab: 'dps',
    isBossContext: true,
    soloMode: false,
    isLiteBrand: false,
    roundNo: 14,
    liveShopLevel: 6,
    selfSeat: 1,
    bossRoundNo: 14,
    bossElapsedSec: 38,
    bossTeamData: {
      ...emptyBoss,
      bossHp: 16_200_000,
      bossMaxHp: 23_243_000,
      teamTotal: 7_043_000,
      rows: [
        { rank: 1, seat: 1, label: '乌尔比福的安水', isSelf: true, damage: 3_035_533, dps: 79882, sharePct: 43.1, bossHpPct: 13.1, sourceKind: 'server' },
        { rank: 2, seat: 2, label: '队友二号', isSelf: false, damage: 2_100_000, dps: 55263, sharePct: 29.8, bossHpPct: 9.0, sourceKind: 'server' },
      ],
    },
    leakData: emptyLeak,
    leakCumulative: true,
    leakSelectedRound: 14,
    trackedOps: [],
  });
  assert.equal(boss.stage, 'boss');
  assert.equal(boss.tone, 'boss');
  assert.deepEqual(
    boss.segments.map(s => `${s.prefix ?? ''}${s.prefix ? ' ' : ''}${s.value}${s.suffix ? ` ${s.suffix}` : ''}`),
    ['BOSS 1,620万', '总伤害 704.3万', '00:38', '#1 乌尔比福的安水 (43.1%)'],
  );

  // 2b. High-total Boss stage (> 10M) keeps 1-decimal precision matching expanded HUD (2,007.5万, not 2,008万)
  const boss20m = buildHudMiniSummary({
    hasReport: true,
    effectiveTab: 'dps',
    isBossContext: true,
    soloMode: false,
    isLiteBrand: false,
    roundNo: 14,
    liveShopLevel: 6,
    selfSeat: 1,
    bossRoundNo: 14,
    bossElapsedSec: 45,
    bossTeamData: {
      ...emptyBoss,
      bossHp: 0,
      bossMaxHp: 20_225_000,
      defeated: true,
      teamTotal: 20_075_000,
      rows: [
        { rank: 1, seat: 1, label: '乌尔比福的安水', isSelf: true, damage: 8_588_000, dps: 190_844, sharePct: 42.8, bossHpPct: 42.5, sourceKind: 'server' },
      ],
    },
    leakData: emptyLeak,
    leakCumulative: true,
    leakSelectedRound: 14,
    trackedOps: [],
  });
  assert.equal(boss20m.segments.find(s => s.key === 'total')?.value, '2,007.5万');

  // 3. Intel stage with empty-pool alert and next wave
  const intel = buildHudMiniSummary({
    hasReport: true,
    effectiveTab: 'intel',
    isBossContext: false,
    soloMode: false,
    isLiteBrand: true,
    roundNo: 4,
    liveShopLevel: 3,
    selfSeat: 1,
    selfHp: 20,
    bossRoundNo: 14,
    bossElapsedSec: null,
    bossTeamData: emptyBoss,
    leakData: emptyLeak,
    leakCumulative: true,
    leakSelectedRound: 4,
    trackedOps: [{ name: '黑键', remaining: 0, oddsText: '0%' }],
    nextWave: { round: 5, enemies: [{ name: '控潮术师', count: 2 }] },
  });
  assert.equal(intel.stage, 'intel');
  assert.equal(intel.segments[0].value, 'R04·3本');
  assert.equal(intel.segments[1].prefix, '池空');
  assert.equal(intel.segments[1].value, '黑键');
  assert.equal(intel.segments[2].value, '♥20');
  assert.equal(intel.segments[3].value, '控潮术师×2');

  // 4. Leak stage with active escapes
  const leak = buildHudMiniSummary({
    hasReport: true,
    effectiveTab: 'leak',
    isBossContext: false,
    soloMode: false,
    isLiteBrand: false,
    roundNo: 8,
    liveShopLevel: 4,
    selfSeat: 1,
    bossRoundNo: 14,
    bossElapsedSec: null,
    bossTeamData: emptyBoss,
    leakData: {
      cards: [{
        seat: 1,
        label: '1号',
        isSelf: true,
        hp: 14,
        shopLevel: 4,
        elimRound: undefined,
        eliminated: false,
        leaked: 6,
        assisted: 0,
        covered: 0,
        escaped: 6,
        bonds: { shown: [], hiddenCount: 0, all: [] },
      }],
      enemies: [{ id: 'enemy_1006_shield', name: '重装防御者', count: 3, unitPower: 450 }],
      totalLeaks: 18,
      totalAssisted: 0,
      totalEscaped: 18,
    },
    leakCumulative: false,
    leakSelectedRound: 8,
    trackedOps: [],
  });
  assert.equal(leak.stage, 'leak');
  assert.equal(leak.tone, 'leak-alert');
  assert.equal(leak.segments[0].value, 'R08·4本');
  assert.equal(leak.segments[1].value, '18');
  assert.equal(leak.segments[2].value, '♥14 漏6');
  assert.equal(leak.segments[3].value, '重装防御者×3');
});

test('buildHudWavePlan enforces 2-wave guide+pool budget, 3-wave pure-telemetry budget, zero terminal-anchor rows, and bounded endgame wrapping', () => {
  const waves = Array.from({ length: 15 }, (_, idx) => {
    const r = idx + 1;
    return {
      round: r,
      enemies: [
        { id: `e_a_${r}`, name: '潜伏者', count: 6 },
        { id: `e_b_${r}`, name: '控潮术师', count: 4 },
        { id: `e_c_${r}`, name: '隐形术师', count: 3 },
        { id: `e_d_${r}`, name: '重装防御者', count: 2 },
        { id: `e_e_${r}`, name: '宿主士兵', count: 5 },
        { id: `e_f_${r}`, name: '假想敌：影役', count: 2 },
        { id: `e_g_${r}`, name: '萨卡兹哨兵', count: 2 },
        { id: `e_h_${r}`, name: '帝国炮火先兆者', count: 1 },
        { id: `e_i_${r}`, name: '深池侦察兵', count: 3 },
      ],
    };
  });

  // 1. 有跟打条 + 牌池：固定 2 波零终局行
  const withGuideAndPool = buildHudWavePlan({
    allWaveRounds: waves,
    chosenRound: 6,
    roundNo: 6,
    scale: 'md',
    hasGuideBanner: true,
    trackedOpCount: 2,
    leader14: { id: 'enemy_9013_acstmk', name: '假想敌：胄' },
    leader15: { id: 'enemy_9018_actrpa', name: '假想敌：铳', portraitId: 'enemy_9018_actrpa_2' },
  });
  assert.equal(withGuideAndPool.isEndgameExpanded, false);
  assert.equal(withGuideAndPool.displayRows.length, 2);
  assert.deepEqual(withGuideAndPool.displayRows.map(r => r.badgeText), ['本R06', '预R07']);
  assert.equal(withGuideAndPool.displayRows.every(r => r.kind === 'near' && !r.wrapAll), true);
  assert.equal(withGuideAndPool.enrichedWaves.find(w => w.round === 14)?.enemies[0]?.boss, true);
  assert.equal(withGuideAndPool.enrichedWaves.find(w => w.round === 15)?.enemies[0]?.boss, true);

  // 2. 无跟打条（如纯净版/未选跟打阵容）且非 sm 满载牌池：展示近 3 波
  const pureTelemetryMd = buildHudWavePlan({
    allWaveRounds: waves,
    chosenRound: 6,
    roundNo: 6,
    scale: 'md',
    hasGuideBanner: false,
    trackedOpCount: 4,
    leader14: { id: 'enemy_9013_acstmk', name: '假想敌：胄' },
    leader15: { id: 'enemy_9018_actrpa', name: '假想敌：铳', portraitId: 'enemy_9018_actrpa_2' },
  });
  assert.equal(pureTelemetryMd.displayRows.length, 3);
  assert.deepEqual(pureTelemetryMd.displayRows.map(r => r.badgeText), ['本R06', '预R07', '预R08']);

  // sm 满载牌池 (>2) 即便无跟打条也缩至 2 波；sm 仅 2 卡无跟打条仍保留 3 波
  const smFullPool = buildHudWavePlan({
    allWaveRounds: waves,
    chosenRound: 6,
    roundNo: 6,
    scale: 'sm',
    hasGuideBanner: false,
    trackedOpCount: 3,
    leader14: { id: 'enemy_9013_acstmk', name: '假想敌：胄' },
    leader15: null,
  });
  assert.deepEqual(smFullPool.displayRows.map(r => r.badgeText), ['本R06', '预R07']);

  const smLightPool = buildHudWavePlan({
    allWaveRounds: waves,
    chosenRound: 6,
    roundNo: 6,
    scale: 'sm',
    hasGuideBanner: false,
    trackedOpCount: 2,
    leader14: { id: 'enemy_9013_acstmk', name: '假想敌：胄' },
    leader15: null,
  });
  assert.deepEqual(smLightPool.displayRows.map(r => r.badgeText), ['本R06', '预R07', '预R08']);

  // 3. R12 无跟打条时展示 R12/R13/R14，R14 首领标签与头像正常注入，无第 4 行终局R15
  const r12 = buildHudWavePlan({
    allWaveRounds: waves,
    chosenRound: 12,
    roundNo: 12,
    scale: 'md',
    hasGuideBanner: false,
    trackedOpCount: 0,
    leader14: { id: 'enemy_9013_acstmk', name: '假想敌：胄' },
    leader15: { id: 'enemy_9018_actrpa', name: '假想敌：铳', portraitId: 'enemy_9018_actrpa_2' },
  });
  assert.deepEqual(r12.displayRows.map(r => r.badgeText), ['本R12', '预R13', '预R14']);
  assert.equal(r12.displayRows[2].isBossWave, true);
  assert.equal(r12.displayRows[2].enemies[0].boss, true);

  // 4. R14 双波残局不无限折行防滚轮（R14 + R15 两波时 wrapAll=false，保持单行截断）
  const endgameR14 = buildHudWavePlan({
    allWaveRounds: waves,
    chosenRound: 14,
    roundNo: 14,
    scale: 'md',
    hasGuideBanner: true,
    trackedOpCount: 2,
    leader14: { id: 'enemy_9013_acstmk', name: '假想敌：胄' },
    leader15: { id: 'enemy_9018_actrpa', name: '假想敌：铳', portraitId: 'enemy_9018_actrpa_2' },
  });
  assert.equal(endgameR14.isEndgameExpanded, false);
  assert.equal(endgameR14.displayRows.length, 2);
  assert.equal(endgameR14.displayRows[0].wrapAll, false);
  assert.equal(endgameR14.displayRows[1].wrapAll, false);
  assert.equal(endgameR14.displayRows[0].maxItems, 4);
  assert.equal(endgameR14.displayRows[0].enemies[0].boss, true);

  // 5. R15 单波残局适度展开（sm 上限 6，md/lg 上限 8），若上方跟打+4卡满载仍单行防滚轮
  const endgameR15Sm = buildHudWavePlan({
    allWaveRounds: waves,
    chosenRound: 15,
    roundNo: 15,
    scale: 'sm',
    hasGuideBanner: true,
    trackedOpCount: 2,
    leader14: { id: 'enemy_9013_acstmk', name: '假想敌：胄' },
    leader15: { id: 'enemy_9018_actrpa', name: '假想敌：铳', portraitId: 'enemy_9018_actrpa_2' },
  });
  assert.equal(endgameR15Sm.isEndgameExpanded, true);
  assert.equal(endgameR15Sm.displayRows.length, 1);
  assert.equal(endgameR15Sm.displayRows[0].wrapAll, true);
  assert.equal(endgameR15Sm.displayRows[0].maxItems, 6);
  assert.equal(endgameR15Sm.displayRows[0].enemies[0].boss, true);

  const endgameR15Md = buildHudWavePlan({
    allWaveRounds: waves,
    chosenRound: 15,
    roundNo: 15,
    scale: 'md',
    hasGuideBanner: false,
    trackedOpCount: 4,
    leader14: { id: 'enemy_9013_acstmk', name: '假想敌：胄' },
    leader15: { id: 'enemy_9018_actrpa', name: '假想敌：铳', portraitId: 'enemy_9018_actrpa_2' },
  });
  assert.equal(endgameR15Md.isEndgameExpanded, true);
  assert.equal(endgameR15Md.displayRows[0].wrapAll, true);
  assert.equal(endgameR15Md.displayRows[0].maxItems, 8);

  const endgameR15Cramped = buildHudWavePlan({
    allWaveRounds: waves,
    chosenRound: 15,
    roundNo: 15,
    scale: 'lg',
    hasGuideBanner: true,
    trackedOpCount: 4,
    leader14: { id: 'enemy_9013_acstmk', name: '假想敌：胄' },
    leader15: { id: 'enemy_9018_actrpa', name: '假想敌：铳', portraitId: 'enemy_9018_actrpa_2' },
  });
  assert.equal(endgameR15Cramped.isEndgameExpanded, false);
  assert.equal(endgameR15Cramped.displayRows[0].wrapAll, false);
  assert.equal(endgameR15Cramped.displayRows[0].maxItems, 5);
});

test('mergeProtocolBossOperatorRows merges official Top-3 with self uplink operators up to 6+ sorted rows without duplicating top carry', () => {
  const rows = mergeProtocolBossOperatorRows({
    officialHits: [
      { seat: 2, identifier: 267, charId: 'char_618_acrbot', operatorName: '“暴躁铁皮”', damage: 3435000 },
      { seat: 4, identifier: 108, charId: 'char_180_amgoat', operatorName: '伺夜', damage: 496000 },
      { seat: 4, identifier: 61, charId: 'char_4119_wanqin', operatorName: '耶拉', damage: 368000 },
    ],
    uplinkHits: [
      { seat: 2, identifier: 267, charId: 'char_618_acrbot', operatorName: '暴躁铁皮', damage: 3435000 },
      { seat: 2, identifier: 22, charId: 'char_4064_mlynar', operatorName: '玛恩纳', damage: 620000 },
      { seat: 2, identifier: 23, charId: 'char_2025_shu', operatorName: '黍', damage: 245000 },
      { seat: 2, identifier: 24, charId: 'char_4046_ebnhlz', operatorName: '黑键', damage: 185000 },
      { seat: 2, identifier: 25, charId: 'char_237_gravel', operatorName: '砾', damage: 92000 },
    ],
    bossHp: 7437000,
    normalizeName: raw => raw.replace(/[“”"]/g, ''),
    resolveOwner: seat => (seat === 2 ? '我方' : `${seat}号`),
    selfSeat: 2,
  });

  assert.equal(rows.length, 7);
  assert.deepEqual(
    rows.slice(0, 6).map(r => r.name),
    ['暴躁铁皮', '玛恩纳', '伺夜', '耶拉', '黍', '黑键'],
  );
  assert.equal(rows[0].isSelf, true);
  assert.equal(rows[2].isSelf, false);
});

test('mergeProtocolBossOperatorRows avoids double counting duplicate same-name operators and cross-namespace ID collisions', () => {
  // (a) 同席位双暴躁铁皮均在官方榜时（含召唤物 source=1 累加）1对1消费不翻倍
  const bothOfficial = mergeProtocolBossOperatorRows({
    officialHits: [
      { seat: 2, identifier: 267, charId: 'char_618_acrbot', operatorName: '“暴躁铁皮”', damage: 3435000 },
      { seat: 2, identifier: 267, charId: 'char_618_acrbot', operatorName: '暴躁铁皮', damage: 1800000 },
    ],
    uplinkHits: [
      { seat: 2, identifier: 501, charId: 'char_618_acrbot', operatorName: '暴躁铁皮', damage: 3000000 },
      { seat: 2, identifier: 501, charId: 'char_618_acrbot', operatorName: '暴躁铁皮', damage: 435000 },
      { seat: 2, identifier: 502, charId: 'char_618_acrbot', operatorName: '暴躁铁皮', damage: 1800000 },
    ],
    bossHp: 8000000,
    normalizeName: raw => raw.replace(/[“”"]/g, ''),
    resolveOwner: seat => `${seat}号`,
    selfSeat: 2,
  });
  assert.equal(bothOfficial.length, 2);
  assert.deepEqual(bothOfficial.map(r => r.damage), [3435000, 1800000]);

  // (b) 同席位双暴躁铁皮一张在官方榜一张仅在上行时不吞卡不虚高
  const oneOfficialOneUplink = mergeProtocolBossOperatorRows({
    officialHits: [
      { seat: 2, identifier: 267, charId: 'char_618_acrbot', operatorName: '暴躁铁皮', damage: 3435000 },
    ],
    uplinkHits: [
      { seat: 2, identifier: 501, charId: 'char_618_acrbot', operatorName: '暴躁铁皮', damage: 3435000 },
      { seat: 2, identifier: 502, charId: 'char_618_acrbot', operatorName: '暴躁铁皮', damage: 1200000 },
    ],
    bossHp: 8000000,
    normalizeName: raw => raw.replace(/[“”"]/g, ''),
    resolveOwner: seat => `${seat}号`,
    selfSeat: 2,
  });
  assert.equal(oneOfficialOneUplink.length, 2);
  assert.deepEqual(oneOfficialOneUplink.map(r => [r.name, r.damage]), [
    ['暴躁铁皮', 3435000],
    ['暴躁铁皮', 1200000],
  ]);

  // (c) instId = 61（玛恩纳）与 chessId = 61（耶拉）同席位绝不跨命名空间误合并
  const namespaceIsolation = mergeProtocolBossOperatorRows({
    officialHits: [
      { seat: 2, identifier: 61, charId: 'char_4119_wanqin', operatorName: '耶拉', damage: 368000 },
    ],
    uplinkHits: [
      { seat: 2, identifier: 61, charId: 'char_4064_mlynar', operatorName: '玛恩纳', damage: 620000 },
    ],
    bossHp: 2000000,
    normalizeName: raw => raw.replace(/[“”"]/g, ''),
    resolveOwner: seat => `${seat}号`,
    selfSeat: 2,
  });
  assert.equal(namespaceIsolation.length, 2);
  assert.deepEqual(namespaceIsolation.map(r => [r.name, r.damage]), [
    ['玛恩纳', 620000],
    ['耶拉', 368000],
  ]);
});

test('buildHudWavePlan adapts dynamically to 9-round quick mode and 4-round training mode without fabricating R15', () => {
  // 极速模拟 9 回合模式：bossRounds = [9]
  const quickWaves = Array.from({ length: 9 }, (_, idx) => ({
    round: idx + 1,
    enemies: [{ id: `e_q_${idx + 1}`, name: '测试敌怪', count: 3 }],
  }));
  const quickPlan = buildHudWavePlan({
    allWaveRounds: quickWaves,
    chosenRound: 3,
    roundNo: 3,
    scale: 'md',
    hasGuideBanner: false,
    trackedOpCount: 0,
    bossRounds: [9],
    primaryLeader: { round: 9, id: 'enemy_9013_acstmk', name: '蒸汽骑士' },
    hiddenLeader: null,
    leader15: { id: 'enemy_9018_actrpa', name: '不应注入的R15' },
  });
  assert.equal(quickPlan.isEndgameExpanded, false);
  assert.deepEqual(quickPlan.displayRows.map(r => r.badgeText), ['本R03', '预R04', '预R05']);
  assert.equal(quickPlan.enrichedWaves.find(w => w.round === 9)?.enemies[0]?.name, '蒸汽骑士');
  assert.equal(quickPlan.enrichedWaves.find(w => w.round === 9)?.enemies[0]?.boss, true);
  assert.equal(quickPlan.enrichedWaves.some(w => w.round >= 14), false);

  // 入门协议 4 回合模式：bossRounds = [4]，仅注入首领到 R04 而不强塞终局行
  const trainingWaves = Array.from({ length: 4 }, (_, idx) => ({
    round: idx + 1,
    enemies: [{ id: `e_t_${idx + 1}`, name: '训练敌怪', count: 2 }],
  }));
  const trainingPlan = buildHudWavePlan({
    allWaveRounds: trainingWaves,
    chosenRound: 1,
    roundNo: 1,
    scale: 'sm',
    hasGuideBanner: true,
    trackedOpCount: 3,
    bossRounds: [4],
    primaryLeader: { round: 4, id: 'enemy_9021_acduml', name: '重装首领' },
    hiddenLeader: null,
  });
  assert.deepEqual(trainingPlan.displayRows.map(r => r.badgeText), ['本R01', '预R02']);
  assert.equal(trainingPlan.enrichedWaves.find(w => w.round === 4)?.enemies[0]?.boss, true);
  assert.equal(trainingPlan.enrichedWaves.some(w => w.round >= 14), false);
});

test('resolveHudChosenWaveRound preserves endgame Boss round instead of falling back to R1 when preview omits Boss wave', () => {
  for (const [bossRound, earlierWaves] of [
    [4, [1, 2, 3]],
    [9, [1, 2, 3, 4, 5, 6, 7, 8]],
    [14, [1, 2, 3, 12, 13]],
    [15, [1, 2, 3, 13, 14]],
  ] as const) {
    const chosen = resolveHudChosenWaveRound({
      waveRounds: earlierWaves,
      currentRound: bossRound,
      isSettled: false,
    });
    assert.equal(chosen, bossRound, `R${bossRound} should not fall back to R1`);

    const plan = buildHudWavePlan({
      allWaveRounds: earlierWaves.map(round => ({
        round,
        enemies: [{ id: `e_${round}`, name: '常规敌怪', count: 3 }],
      })),
      chosenRound: chosen,
      roundNo: bossRound,
      scale: 'md',
      hasGuideBanner: false,
      trackedOpCount: 0,
      bossRounds: [bossRound],
      primaryLeader: { round: bossRound, id: 'enemy_9013_acstmk', name: '蒸汽骑士' },
      hiddenLeader: null,
    });
    assert.equal(plan.isEndgameExpanded, true);
    assert.equal(plan.displayRows[0].round, bossRound);
    assert.equal(plan.displayRows[0].badgeText, `本R${String(bossRound).padStart(2, '0')}`);
    assert.equal(plan.displayRows[0].enemies[0].boss, true);
  }
});

test('isHudPointInsideRect checks hit bounds against shrunk HUD rect including padding and empty rects', () => {
  const shrunkPanelRect = { left: 4, top: 3, right: 496, bottom: 72, width: 492, height: 69 };

  // Inside shrunk 69px panel
  assert.equal(isHudPointInsideRect(120, 40, shrunkPanelRect), true);
  // Boundary with default pad=1
  assert.equal(isHudPointInsideRect(3, 2, shrunkPanelRect), true);
  // Below shrunk 69px panel inside 248px window -> outside
  assert.equal(isHudPointInsideRect(120, 74, shrunkPanelRect), false);
  assert.equal(isHudPointInsideRect(250, 180, shrunkPanelRect), false);
  // Side 4px transparent padding -> outside when pad=1
  assert.equal(isHudPointInsideRect(0, 35, shrunkPanelRect), false);
  assert.equal(isHudPointInsideRect(499, 35, shrunkPanelRect), false);
  // Zero-height / null / non-finite rects -> false
  assert.equal(isHudPointInsideRect(10, 10, { left: 0, top: 0, right: 100, bottom: 0, width: 100, height: 0 }), false);
  assert.equal(isHudPointInsideRect(10, 10, null), false);
  assert.equal(isHudPointInsideRect(Number.NaN, 10, shrunkPanelRect), false);
});

test('resolveHudLegacySyncLockTransition handles all 5 branches for 3.0.0 legacy setLocked multiplexing', () => {
  // 1. In-flight auto lock broadcasts are ignored ('keep')
  assert.deepEqual(
    resolveHudLegacySyncLockTransition({
      nextLocked: false,
      autoPassthrough: true,
      manualLocked: false,
      inFlightAutoLockCount: 1,
    }),
    { action: 'keep', manualLocked: false, autoPassthrough: true },
  );

  // 2. Stale pre-lock snapshot before main confirmed auto-lock -> reassert auto-lock without entering manual lock
  assert.deepEqual(
    resolveHudLegacySyncLockTransition({
      nextLocked: false,
      autoPassthrough: true,
      manualLocked: false,
      inFlightAutoLockCount: 0,
      confirmedAutoLockOnMain: false,
    }),
    { action: 'reassert-auto-lock', manualLocked: false, autoPassthrough: true },
  );

  // 2b. External Ctrl+Shift+F10 toggled locked=false after main confirmed autoPassthrough held locked=true -> promote to manual lock
  assert.deepEqual(
    resolveHudLegacySyncLockTransition({
      nextLocked: false,
      autoPassthrough: true,
      manualLocked: false,
      inFlightAutoLockCount: 0,
      confirmedAutoLockOnMain: true,
    }),
    { action: 'promote-manual-lock', manualLocked: true, autoPassthrough: false },
  );

  // 3. User unlocked manual lock (Ctrl+Shift+F10 or main window [解锁穿透]) -> clear manual lock
  assert.deepEqual(
    resolveHudLegacySyncLockTransition({
      nextLocked: false,
      autoPassthrough: false,
      manualLocked: true,
      inFlightAutoLockCount: 0,
    }),
    { action: 'clear-manual-lock', manualLocked: false, autoPassthrough: false },
  );

  // 4. External Ctrl+Shift+F10 locked while cursor was inside panel -> enter manual lock
  assert.deepEqual(
    resolveHudLegacySyncLockTransition({
      nextLocked: true,
      autoPassthrough: false,
      manualLocked: false,
      inFlightAutoLockCount: 0,
    }),
    { action: 'enter-manual-lock', manualLocked: true, autoPassthrough: false },
  );

  // 5. Steady-state autoPassthrough echo or already manual-locked echo -> keep
  assert.deepEqual(
    resolveHudLegacySyncLockTransition({
      nextLocked: true,
      autoPassthrough: true,
      manualLocked: false,
      inFlightAutoLockCount: 0,
    }),
    { action: 'keep', manualLocked: false, autoPassthrough: true },
  );
  assert.deepEqual(
    resolveHudLegacySyncLockTransition({
      nextLocked: true,
      autoPassthrough: false,
      manualLocked: true,
      inFlightAutoLockCount: 0,
    }),
    { action: 'keep', manualLocked: true, autoPassthrough: false },
  );
});

test('buildHudBossTeamData preserves 100% of attacker=-1 remote sub-room & local env damage in 4-seat totals and resolves bossName fallback', () => {
  const parsed = {
    match: 42,
    current: 14,
    self: 1,
    selfBySettlement: false,
    selfManual: false,
    mode: 'mode_multi_abyss',
    difficulty: '终极模拟',
    boss: '',
    hiddenBoss: '',
    bossRounds: [14, 15],
    bannedCovenants: [],
    bannedOperators: [],
    bannedCharIds: [],
    defeatedBossRounds: [],
    names: { 1: '席位一', 2: '席位二', 3: '席位三', 4: '席位四' },
    hp: {},
    eliminated: {},
    rounds: [],
    preview: [
      { round: 14, action: 0, kind: 'plan' as const, id: 'enemy_9013_acstmk', name: '假想敌：胄', count: 1, boss: true as const },
    ],
    lineups: {},
    deckPool: null,
    telemetry: null,
  };
  const bossRound = {
    number: 14,
    phase: 'boss',
    leaks: {},
    leaksStatus: 'unknown',
    leakMinimums: {},
    uncoveredLeaks: {},
    uncoveredStatus: 'unknown',
    unassignedSelfLeaks: null,
    selfLeaks: null,
    selfLeakEnemies: null,
    skippedCosts: {},
    assists: {},
    assistsStatus: 'unknown',
    assistsPartial: false,
    assistPairs: [],
    assistEnemies: [],
    uncoveredEnemies: [],
    unattributedAssists: 0,
    hpCosts: {},
    allPlayersLeaked: false,
    bossDamage: {},
    bossPercent: {},
    bossUplink: { 1: 1237000, 3: 1992000, 4: 610000 },
    bossUplinkRows: [
      { seat: 1, identifier: 501, source: 1, damage: 1100000, charId: 'char_4046_ebnhlz', operatorName: '黑键' },
      { seat: 1, identifier: -1, source: 3, damage: 137000, charId: '__env__', operatorName: '非单卡/同步伤害' },
      { seat: 3, identifier: -1, source: 3, damage: 1992000, charId: '__env__', operatorName: '非单卡/同步伤害' },
      { seat: 4, identifier: -1, source: 3, damage: 610000, charId: '__env__', operatorName: '非单卡/同步伤害' },
    ],
    bossOfficial: [
      { seat: 1, identifier: 4, source: 1, damage: 1100000, charId: 'char_4046_ebnhlz', operatorName: '黑键' },
    ],
    bossStatus: 'unknown',
    bossRoundInferred: false,
    bossEnded: false,
    bossHp: 10000000,
    bossPlanId: '',
    bossGroups: true,
    waveConfirmed: [],
    rows: [],
  };

  const opRows = mergeProtocolBossOperatorRows({
    officialHits: bossRound.bossOfficial,
    uplinkHits: bossRound.bossUplinkRows,
    bossHp: bossRound.bossHp,
    normalizeName: raw => raw,
    resolveOwner: seat => `${seat}号`,
    selfSeat: 1,
  });
  assert.deepEqual(opRows.map(r => [r.name, r.damage]), [['黑键', 1100000]]);

  const team = buildHudBossTeamData({
    parsed,
    bossRound,
    bossPool: { enemyId: '', name: '本局首领', hp: 10000000, maxHp: 10000000 },
    bossLeader: null,
    bossElapsedSec: 40,
    soloMode: false,
    selfSeat: 1,
  });
  assert.equal(team.bossName, '假想敌：胄', 'placeholder 本局首领 must fall through to preview boss name');
  assert.equal(team.bossEnemyId, 'enemy_9013_acstmk');
  assert.equal(team.selfUplinkTotal, 1237000);
  assert.equal(team.teamTotal, 1237000 + 1992000 + 610000);
  assert.equal(team.rows.find(r => r.seat === 3)?.damage, 1992000);
  assert.equal(team.rows.find(r => r.seat === 4)?.damage, 610000);
  assert.equal(team.rows.find(r => r.seat === 1)?.damage, 1237000);
  assert.equal(team.observedPct, 38);
});

test('buildHudLeakData stays 100% consistent with main window totals (46 leak / 32 assist / 14 escape) without multi-lane assistPair inflation', () => {
  const mkRound = (
    number: number,
    leaks: Record<number, number>,
    assists: Record<number, number>,
    uncoveredLeaks: Record<number, number>,
    assistPairs: Array<{ killer: number; owner: number; count: number }>,
  ) => ({
    number,
    phase: 'settle',
    leaks,
    leaksStatus: 'reported',
    leakMinimums: {},
    uncoveredLeaks,
    uncoveredStatus: 'reported',
    unassignedSelfLeaks: null,
    selfLeaks: leaks[1] ?? 0,
    selfLeakEnemies: null,
    skippedCosts: {},
    assists,
    assistsStatus: 'reported',
    assistsPartial: false,
    assistPairs,
    assistEnemies: [],
    uncoveredEnemies: [],
    unattributedAssists: 0,
    hpCosts: {},
    allPlayersLeaked: false,
    bossDamage: {},
    bossPercent: {},
    bossUplink: {},
    bossUplinkRows: [],
    bossOfficial: [],
    bossStatus: 'unknown',
    bossRoundInferred: false,
    bossEnded: false,
    bossHp: null,
    bossPlanId: '',
    bossGroups: false,
    waveConfirmed: [],
    rows: [],
  });

  // Main window totals: leaks = 21 + 25 = 46, assists = 14 + 18 = 32, escaped = 6 + 8 = 14.
  // Round 5 deliberately carries multi-lane assistPairs totaling 16 for owner 2 while real leaks[2] is 15,
  // and Round 6 carries assistPairs totaling 9 for owner 3 while real leaks[3] is 8 (+1 each = +2 historical inflation bug).
  const parsed = {
    match: 99,
    current: 6,
    self: 1,
    selfBySettlement: true,
    selfManual: false,
    mode: 'mode_multi_abyss',
    difficulty: '终极模拟',
    boss: '',
    hiddenBoss: '',
    bossRounds: [14, 15],
    bannedCovenants: [],
    bannedOperators: [],
    bannedCharIds: [],
    defeatedBossRounds: [],
    names: { 1: '席位一', 2: '席位二', 3: '席位三', 4: '席位四' },
    hp: { 1: 20, 2: 14, 3: 12, 4: 18 },
    eliminated: {},
    rounds: [
      mkRound(
        5,
        { 1: 0, 2: 15, 3: 6, 4: 0 },
        { 1: 10, 2: 0, 3: 0, 4: 4 },
        { 1: 0, 2: 4, 3: 2, 4: 0 },
        [
          { killer: 1, owner: 2, count: 10 },
          { killer: 4, owner: 2, count: 2 },
          { killer: 2, owner: 2, count: 1 }, // self-cleanup overlap would inflate pairCovered + rawEsc = 17 > 15
          { killer: 4, owner: 3, count: 4 },
        ],
      ),
      mkRound(
        6,
        { 1: 4, 2: 5, 3: 8, 4: 8 },
        { 1: 8, 2: 4, 3: 0, 4: 6 },
        { 1: 0, 2: 2, 3: 3, 4: 3 },
        [
          { killer: 1, owner: 3, count: 6 }, // pairCovered 6 + rawEsc 3 = 9 > real leak 8
          { killer: 2, owner: 1, count: 4 },
          { killer: 4, owner: 2, count: 3 },
          { killer: 1, owner: 4, count: 5 },
        ],
      ),
    ],
    preview: [],
    lineups: {},
    deckPool: null,
    telemetry: null,
  };

  const cum = buildHudLeakData({
    parsed,
    leakCumulative: true,
    leakSelectedRound: 6,
    soloMode: false,
    selfSeat: 1,
  });

  assert.equal(cum.totalLeaks, 46, 'HUD cumulative leaks must equal main window 46 (never inflated to 48)');
  assert.equal(cum.totalAssisted, 32, 'HUD cumulative assists must equal main window 32');
  assert.equal(cum.totalEscaped, 14, 'HUD cumulative escapes must equal main window 14');
  for (const card of cum.cards) {
    assert.equal(card.covered + card.escaped, card.leaked, `seat ${card.seat} covered + escaped must equal leaked`);
  }

  const r5 = buildHudLeakData({
    parsed,
    leakCumulative: false,
    leakSelectedRound: 5,
    soloMode: false,
    selfSeat: 1,
  });
  assert.equal(r5.totalLeaks, 21);
  assert.equal(r5.totalAssisted, 14);
  assert.equal(r5.totalEscaped, 6);
  assert.equal(r5.cards.find(c => c.seat === 2)?.leaked, 15);
  assert.equal(r5.cards.find(c => c.seat === 2)?.covered, 11);
  assert.equal(r5.cards.find(c => c.seat === 2)?.escaped, 4);
});

test('R4A-P0-2: buildHudMiniSummary uses live telemetry team total when bossTeamData.teamTotal is 0 and never fakes topOp.damage or (0.0%)', () => {
  const zeroBossTeam = {
    ...buildHudBossTeamData({
      parsed: null,
      bossRound: undefined,
      bossPool: { enemyId: 'enemy_9013_acstmk', name: '假想敌：胄', hp: 15_720_000, maxHp: 20_000_000 },
      bossLeader: null,
      bossElapsedSec: 32,
      soloMode: false,
      selfSeat: 1,
    }),
    bossHp: 15_720_000,
    bossMaxHp: 20_000_000,
    rows: [
      { rank: 1, seat: 1, label: '乌尔比福的安水', isSelf: true, damage: 0, dps: null, sharePct: 0, bossHpPct: null, sourceKind: 'none' as const },
      { rank: 2, seat: 2, label: '队友二号', isSelf: false, damage: 0, dps: null, sharePct: 0, bossHpPct: null, sourceKind: 'none' as const },
      { rank: 3, seat: 3, label: '冰凌', isSelf: false, damage: 0, dps: null, sharePct: 0, bossHpPct: null, sourceKind: 'none' as const },
      { rank: 4, seat: 4, label: '四号队员', isSelf: false, damage: 0, dps: null, sharePct: 0, bossHpPct: null, sourceKind: 'none' as const },
    ],
  };
  const emptyLeak = buildHudLeakData({
    parsed: null,
    leakCumulative: true,
    leakSelectedRound: 14,
    soloMode: false,
    selfSeat: 1,
  });

  // 1. Live telemetry arrives before round settlement (team_total_damage = 428万, topOp = 186万 -> share = 43.5%)
  const mkOp = (charId: string, name: string, seat: number | null, totalDamage: number) => ({
    charId, name, seat, onField: true, totalDamage, summonDamage: 0,
    physical: totalDamage, arts: 0, trueDamage: 0, elemental: 0, healing: 0,
    activeDps: null, pulseDps: null, spanDps: null, activeHps: null, pulseHps: null, spanHps: null,
    activeSeconds: null, presenceSeconds: null, shieldGuarded: null, overkillTrimmed: null,
    skillDamage: null, mitigationRatio: null, hits: null, shareRatio: 0, children: [],
  });
  const liveSingleSeat = buildHudMiniSummary({
    hasReport: true,
    effectiveTab: 'dps',
    isBossContext: true,
    soloMode: false,
    isLiteBrand: false,
    roundNo: 14,
    liveShopLevel: 6,
    selfSeat: 1,
    bossRoundNo: 14,
    bossElapsedSec: 32,
    bossTeamData: zeroBossTeam,
    topOp: { name: '维什戴尔', damage: 1_860_000, share: 0 },
    telemetry: {
      scope: 'coop_boss',
      source: 'memory_readonly',
      coverage: 'full',
      inspectorStatus: 'running',
      retainedRound: null,
      stageId: '',
      stageName: '',
      logicSeconds: 32,
      teamTotalDamage: 4_280_000,
      teamTotalHealing: null,
      operators: [
        mkOp('char_1035_wisdel', '维什戴尔', 1, 1_860_000),
        mkOp('char_4046_ebnhlz', '黑键', 1, 1_420_000),
        mkOp('char_4064_mlynar', '玛恩纳', 1, 1_000_000),
      ],
      stageDevices: [],
      enemyPool: { activeCount: 1, defeatedCount: 0, respawnResets: 0, liveHp: 15_720_000, liveMaxHp: 20_000_000, boss: { enemyId: 'enemy_9013_acstmk', name: '假想敌：胄', hp: 15_720_000, maxHp: 20_000_000 } },
      timeline: [],
      rounds: {},
    },
    leakData: emptyLeak,
    leakCumulative: true,
    leakSelectedRound: 14,
    trackedOps: [],
  });
  assert.equal(liveSingleSeat.segments.find(s => s.key === 'total')?.value, '428万');
  assert.equal(liveSingleSeat.segments.find(s => s.key === 'self')?.value, '#1 维什戴尔');
  assert.equal(liveSingleSeat.segments.find(s => s.key === 'self')?.suffix, '(43.5%)');

  // 2. Multi-seat live telemetry with teamTotalDamage = 0 falls back to sum of operators (428万) and ranks seats
  const liveMultiSeat = buildHudMiniSummary({
    hasReport: true,
    effectiveTab: 'dps',
    isBossContext: true,
    soloMode: false,
    isLiteBrand: false,
    roundNo: 14,
    liveShopLevel: 6,
    selfSeat: 1,
    bossRoundNo: 14,
    bossElapsedSec: 32,
    bossTeamData: zeroBossTeam,
    telemetry: {
      scope: 'coop_boss',
      source: 'memory_readonly',
      coverage: 'full',
      inspectorStatus: 'running',
      retainedRound: null,
      stageId: '',
      stageName: '',
      logicSeconds: 32,
      teamTotalDamage: 0,
      teamTotalHealing: null,
      operators: [
        mkOp('char_1035_wisdel', '维什戴尔', 1, 1_860_000),
        mkOp('char_4046_ebnhlz', '黑键', 2, 1_420_000),
        mkOp('char_4064_mlynar', '玛恩纳', 3, 1_000_000),
      ],
      stageDevices: [],
      enemyPool: null,
      timeline: [],
      rounds: {},
    },
    leakData: emptyLeak,
    leakCumulative: true,
    leakSelectedRound: 14,
    trackedOps: [],
  });
  assert.equal(liveMultiSeat.segments.find(s => s.key === 'total')?.value, '428万');
  assert.equal(liveMultiSeat.segments.find(s => s.key === 'self')?.value, '#1 乌尔比福的安水');
  assert.equal(liveMultiSeat.segments.find(s => s.key === 'self')?.suffix, '(43.5%)');

  // 3. Unknown team total denominator: NEVER falls back to topOp.damage and NEVER emits contradictory (0.0%)
  const unknownDenom = buildHudMiniSummary({
    hasReport: true,
    effectiveTab: 'dps',
    isBossContext: true,
    soloMode: false,
    isLiteBrand: false,
    roundNo: 14,
    liveShopLevel: 6,
    selfSeat: 1,
    bossRoundNo: 14,
    bossElapsedSec: null,
    bossTeamData: zeroBossTeam,
    topOp: { name: '维什戴尔', damage: 1_860_000, share: 0 },
    leakData: emptyLeak,
    leakCumulative: true,
    leakSelectedRound: 14,
    trackedOps: [],
  });
  assert.equal(unknownDenom.segments.find(s => s.key === 'total')?.value, '0');
  assert.equal(unknownDenom.segments.find(s => s.key === 'self')?.value, '#1 维什戴尔');
  assert.equal(unknownDenom.segments.find(s => s.key === 'self')?.suffix, undefined);

  // 4. Waiting zero state before any damage omits (0.0%)
  const waitingZero = buildHudMiniSummary({
    hasReport: true,
    effectiveTab: 'dps',
    isBossContext: true,
    soloMode: false,
    isLiteBrand: false,
    roundNo: 14,
    liveShopLevel: 6,
    selfSeat: 1,
    bossRoundNo: 14,
    bossElapsedSec: null,
    bossTeamData: zeroBossTeam,
    leakData: emptyLeak,
    leakCumulative: true,
    leakSelectedRound: 14,
    trackedOps: [],
  });
  assert.equal(waitingZero.segments.find(s => s.key === 'self')?.suffix, undefined);
});

test('R4A-P1-6b: buildHudBossTeamData marks pre-Boss eliminated seats and preserves top3 sourceKind for >= lower-bound prefix', () => {
  const parsed = {
    match: 77,
    current: 14,
    self: 1,
    selfBySettlement: true,
    selfManual: false,
    mode: 'mode_multi_hard',
    difficulty: '终极模拟',
    boss: '',
    hiddenBoss: '',
    bossRounds: [14, 15],
    bannedCovenants: [],
    bannedOperators: [],
    bannedCharIds: [],
    defeatedBossRounds: [],
    names: { 1: '乌尔比福的安水', 2: '阵亡二号', 3: '冰凌', 4: '四号队员' },
    hp: { 1: 15, 2: 0, 3: 10, 4: 0 },
    eliminated: { 2: 10, 4: 14 }, // Seat 2 died before R14; Seat 4 died ON R14 (participated!)
    rounds: [],
    preview: [],
    lineups: {},
    deckPool: null,
    telemetry: null,
  };
  const bossRound = {
    number: 14,
    phase: 'boss',
    leaks: {},
    leaksStatus: 'unknown',
    leakMinimums: {},
    uncoveredLeaks: {},
    uncoveredStatus: 'unknown',
    unassignedSelfLeaks: null,
    selfLeaks: null,
    selfLeakEnemies: null,
    skippedCosts: {},
    assists: {},
    assistsStatus: 'unknown',
    assistsPartial: false,
    assistPairs: [],
    assistEnemies: [],
    uncoveredEnemies: [],
    unattributedAssists: 0,
    hpCosts: {},
    allPlayersLeaked: false,
    bossDamage: { 1: 3_000_000, 2: 0, 4: 2_192_000 },
    bossPercent: { 1: 30, 2: 0, 3: 17, 4: 22 },
    bossUplink: {},
    bossUplinkRows: [],
    bossOfficial: [
      { seat: 3, identifier: 102, source: 1, damage: 1_747_000, charId: 'char_4116_blkkgt', operatorName: '锏' },
    ],
    bossStatus: 'settlement',
    bossRoundInferred: false,
    bossEnded: true,
    bossHp: 10_000_000,
    bossPlanId: '',
    bossGroups: true,
    waveConfirmed: [],
    rows: [],
  };

  const team = buildHudBossTeamData({
    parsed,
    bossRound,
    bossPool: null,
    bossLeader: null,
    bossElapsedSec: 50,
    soloMode: false,
    selfSeat: 1,
  });

  const seat2 = team.rows.find(r => r.seat === 2)!;
  assert.equal(seat2.eliminated, true);
  assert.equal(seat2.elimRound, 10);
  assert.equal(seat2.damage, 0);
  assert.equal(seat2.sharePct, 0);
  assert.equal(seat2.sourceKind, 'none');
  assert.equal(team.rows.at(-1)?.seat, 2, 'eliminated seat should sort after participating seats');

  const seat3 = team.rows.find(r => r.seat === 3)!;
  assert.equal(seat3.eliminated, false);
  assert.equal(seat3.sourceKind, 'top3');
  assert.equal(seat3.damage, 1_747_000);

  const seat4 = team.rows.find(r => r.seat === 4)!;
  assert.equal(seat4.eliminated, false, 'seat dying ON the Boss round participated and must not be marked pre-eliminated');
  assert.equal(seat4.damage, 2_192_000);
});

test('R5A-P0-5: buildHudLeakData counts all alive leaks as escaped on all-players-leaked & skipped-assist rounds even when uncoveredStatus=reported with empty uncoveredLeaks', () => {
  const parsed = {
    match: 88,
    current: 8,
    self: 1,
    selfBySettlement: true,
    selfManual: false,
    mode: 'mode_multi_abyss',
    difficulty: '终极模拟',
    boss: '',
    hiddenBoss: '',
    bossRounds: [14, 15],
    bannedCovenants: [],
    bannedOperators: [],
    bannedCharIds: [],
    defeatedBossRounds: [],
    names: { 1: '一号', 2: '二号', 3: '三号', 4: '四号' },
    hp: { 1: 12, 2: 0, 3: 8, 4: 10 },
    eliminated: { 2: 5 },
    rounds: [
      {
        number: 6,
        phase: 'settle',
        leaks: { 1: 3, 3: 4, 4: 2 },
        leaksStatus: 'reported',
        leakMinimums: {},
        uncoveredLeaks: {},
        uncoveredStatus: 'reported',
        unassignedSelfLeaks: null,
        selfLeaks: 3,
        selfLeakEnemies: null,
        skippedCosts: {},
        assists: { 1: 0, 3: 0, 4: 0 },
        assistsStatus: 'skipped',
        assistsPartial: false,
        assistPairs: [],
        assistEnemies: [],
        uncoveredEnemies: [],
        unattributedAssists: 0,
        hpCosts: { 1: 3, 3: 4, 4: 2 },
        allPlayersLeaked: true,
        bossDamage: {},
        bossPercent: {},
        bossUplink: {},
        bossUplinkRows: [],
        bossOfficial: [],
        bossStatus: 'unknown',
        bossRoundInferred: false,
        bossEnded: false,
        bossHp: null,
        bossPlanId: '',
        bossGroups: false,
        waveConfirmed: [],
        rows: [],
      },
      {
        number: 8,
        phase: 'settle',
        leaks: { 1: 2, 3: 1, 4: 3 },
        leaksStatus: 'reported',
        leakMinimums: {},
        uncoveredLeaks: {},
        uncoveredStatus: 'reported',
        unassignedSelfLeaks: null,
        selfLeaks: 2,
        selfLeakEnemies: null,
        skippedCosts: {},
        assists: { 1: 0, 3: 0, 4: 0 },
        assistsStatus: 'skipped',
        assistsPartial: false,
        assistPairs: [],
        assistEnemies: [],
        uncoveredEnemies: [],
        unattributedAssists: 0,
        hpCosts: { 1: 2, 3: 1, 4: 3 },
        allPlayersLeaked: false, // skipped assist where all alive seats (1,3,4) leaked
        bossDamage: {},
        bossPercent: {},
        bossUplink: {},
        bossUplinkRows: [],
        bossOfficial: [],
        bossStatus: 'unknown',
        bossRoundInferred: false,
        bossEnded: false,
        bossHp: null,
        bossPlanId: '',
        bossGroups: false,
        waveConfirmed: [],
        rows: [],
      },
    ],
    preview: [],
    lineups: {},
    deckPool: null,
    telemetry: null,
  };

  const leak = buildHudLeakData({
    parsed,
    leakCumulative: true,
    leakSelectedRound: 8,
    soloMode: false,
    selfSeat: 1,
  });
  assert.equal(leak.totalLeaks, 15);
  assert.equal(leak.totalEscaped, 15);
  assert.equal(leak.cards.find(c => c.seat === 1)?.escaped, 5);
  assert.equal(leak.cards.find(c => c.seat === 1)?.covered, 0);
  assert.equal(leak.cards.find(c => c.seat === 3)?.escaped, 5);
  assert.equal(leak.cards.find(c => c.seat === 4)?.escaped, 5);
  assert.equal(leak.cards.find(c => c.seat === 2)?.escaped, 0);
});

test('R5A-P1-2: buildHudWavePlan & HudStripApp cap single-line spawn capsules by scale (sm=3, md=4, lg=5) with ellipsis protection and +N overflow', async () => {
  assert.deepEqual(HUD_WAVE_ROW_MAX_ITEMS, { sm: 3, md: 4, lg: 5 });

  const enemies = [
    { id: 'enemy_1001_a', name: '帝国炮火先兆者', count: 6 },
    { id: 'enemy_1002_b', name: '深池逐火精锐战士', count: 5 },
    { id: 'enemy_1003_c', name: '萨卡兹穿刺手组长', count: 4 },
    { id: 'enemy_1004_d', name: '假想敌：影役', count: 3 },
    { id: 'enemy_1005_e', name: '重装防御者组长', count: 2 },
    { id: 'enemy_1006_f', name: '高能源石虫α', count: 1 },
  ];
  const allWaveRounds = [
    { round: 5, enemies },
    { round: 6, enemies },
    { round: 7, enemies },
  ];
  for (const [scale, expectedMax] of [['sm', 3], ['md', 4], ['lg', 5]] as const) {
    const plan = buildHudWavePlan({
      allWaveRounds,
      chosenRound: 5,
      roundNo: 5,
      scale,
      hasGuideBanner: false,
      trackedOpCount: 0,
    });
    assert.equal(plan.displayRows[0].maxItems, expectedMax);
  }

  const cssStub = `export async function load(url, context, nextLoad) {
    if (url.split('?')[0].endsWith('.css')) return { format: 'module', shortCircuit: true, source: 'export default {};' };
    return nextLoad(url, context);
  }`;
  register(`data:text/javascript;base64,${Buffer.from(cssStub).toString('base64')}`, import.meta.url);
  const { default: HudStripApp } = await import('./HudStripApp');
  const previewState = {
    open: true,
    locked: false,
    scale: 'sm' as const,
    shortcut: '',
    shortcutAvailable: false,
    status: 'listening' as const,
    guide: { round: 5, compTitle: '', paceTip: '', suggestedOperators: [] },
    report: {
      capture: { match: 1, round: 5, self: 1 },
      battle_config: { mode_id: 'mode_multi_hard' },
      players: { 1: '一号', 2: '二号', 3: '三号', 4: '四号' },
      rounds: { 5: { phase: 'prep' } },
      spawn_plan: [5, 6, 7].flatMap(round => enemies.map((e, idx) => ({
        round,
        action: idx,
        enemy_id: e.id,
        name: e.name,
        count: e.count,
      }))),
    },
  };

  const smHtml = renderToStaticMarkup(createElement(HudStripApp, { previewState, initialPage: 'intel', previewScale: 'sm' }));
  assert.match(smHtml, />\+3<\/span>/);
  assert.match(smHtml, /min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap[^>]*>帝国炮火先兆者<\/span>/);
  assert.match(smHtml, /flex-shrink:0[^>]*>×6<\/b>/);
  assert.doesNotMatch(smHtml, />假想敌：影役<\/span>/);

  const mdHtml = renderToStaticMarkup(createElement(HudStripApp, { previewState: { ...previewState, scale: 'md' }, initialPage: 'intel', previewScale: 'md' }));
  assert.match(mdHtml, />\+2<\/span>/);
  assert.match(mdHtml, />假想敌：影役<\/span>/);
  assert.doesNotMatch(mdHtml, />重装防御者组长<\/span>/);

  const lgHtml = renderToStaticMarkup(createElement(HudStripApp, { previewState: { ...previewState, scale: 'lg' }, initialPage: 'intel', previewScale: 'lg' }));
  assert.match(lgHtml, />\+1<\/span>/);
  assert.match(lgHtml, />重装防御者组长<\/span>/);
  assert.doesNotMatch(lgHtml, />高能源石虫α<\/span>/);
});
