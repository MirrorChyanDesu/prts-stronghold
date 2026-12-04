// 青逝痕 Tenkinoko 制作
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHudBossTeamData,
  buildHudLeakData,
  buildHudMiniSummary,
  buildHudWavePlan,
  formatHudCnNumber,
  mergeProtocolBossOperatorRows,
  resolveHudChosenWaveRound,
} from './hudTelemetryViewModel';

test('formatHudCnNumber formats 10M+ and 10K+ values cleanly matching HUD compact style', () => {
  assert.equal(formatHudCnNumber(16_200_000), '1,620万');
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

test('buildHudWavePlan handles mid-game 3+1 terminal boss anchor, cramped sm budget, R12 dedup, and R14 endgame full unfold', () => {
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
      ],
    };
  });

  // 1. Mid-game R06 on md: 3 near waves (R06, R07, R08) + 1 terminal boss anchor (R14 + R15)
  const mid = buildHudWavePlan({
    allWaveRounds: waves,
    chosenRound: 6,
    roundNo: 6,
    scale: 'md',
    hasGuideBanner: true,
    trackedOpCount: 2,
    leader14: { id: 'enemy_9013_acstmk', name: '假想敌：胄' },
    leader15: { id: 'enemy_9018_actrpa', name: '假想敌：铳', portraitId: 'enemy_9018_actrpa_2' },
  });
  assert.equal(mid.isEndgameExpanded, false);
  assert.equal(mid.displayRows.length, 4);
  assert.deepEqual(mid.displayRows.map(r => r.badgeText), ['本R06', '预R07', '预R08', '终局BOSS']);
  assert.equal(mid.displayRows[3].kind, 'terminal-anchor');
  assert.equal(mid.displayRows[3].enemies[0].name, 'R14 假想敌：胄');
  assert.equal(mid.displayRows[3].enemies[1].name, 'R15 假想敌：铳');

  // 2. Cramped sm window (guide banner + 4 tracked ops): shrinks near waves to 2 + 1 terminal anchor = 3 rows
  const cramped = buildHudWavePlan({
    allWaveRounds: waves,
    chosenRound: 6,
    roundNo: 6,
    scale: 'sm',
    hasGuideBanner: true,
    trackedOpCount: 4,
    leader14: { id: 'enemy_9013_acstmk', name: '假想敌：胄' },
    leader15: null,
  });
  assert.equal(cramped.displayRows.length, 3);
  assert.deepEqual(cramped.displayRows.map(r => r.badgeText), ['本R06', '预R07', '终局R14']);

  // 3. R12: near waves already include R14 (R12, R13, R14), so 4th anchor row only pins R15 without duplicating R14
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
  assert.deepEqual(r12.displayRows.map(r => r.badgeText), ['本R12', '预R13', '预R14', '终局R15']);

  // 4. Endgame R14 (only R14 + R15 left): automatically unfolds all enemies with wrapAll=true
  const endgame = buildHudWavePlan({
    allWaveRounds: waves,
    chosenRound: 14,
    roundNo: 14,
    scale: 'md',
    hasGuideBanner: true,
    trackedOpCount: 2,
    leader14: { id: 'enemy_9013_acstmk', name: '假想敌：胄' },
    leader15: { id: 'enemy_9018_actrpa', name: '假想敌：铳', portraitId: 'enemy_9018_actrpa_2' },
  });
  assert.equal(endgame.isEndgameExpanded, true);
  assert.equal(endgame.displayRows.length, 2);
  assert.equal(endgame.displayRows[0].wrapAll, true);
  assert.equal(endgame.displayRows[0].enemies.length, 7); // 1 boss + 6 attendants all shown!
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
  assert.deepEqual(quickPlan.displayRows.map(r => r.badgeText), ['本R03', '预R04', '预R05', '终局R09']);
  assert.equal(quickPlan.displayRows[3].kind, 'terminal-anchor');
  assert.equal(quickPlan.displayRows[3].enemies[0].name, '蒸汽骑士');
  assert.equal(quickPlan.enrichedWaves.some(w => w.round >= 14), false);

  // 入门协议 4 回合模式：bossRounds = [4]，在 R01 时定锚终局R04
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
  assert.deepEqual(trainingPlan.displayRows.map(r => r.badgeText), ['本R01', '预R02', '终局R04']);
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
