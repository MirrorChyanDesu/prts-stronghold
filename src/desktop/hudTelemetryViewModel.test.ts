// 青逝痕 Tenkinoko 制作
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHudBossTeamData,
  buildHudLeakData,
  buildHudMiniSummary,
  formatHudCnNumber,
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
