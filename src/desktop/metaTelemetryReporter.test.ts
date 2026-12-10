// 青逝痕 Tenkinoko 制作
import assert from 'node:assert/strict';
import test from 'node:test';
import { readBattleReport } from './battleReportData';
import type { ReportRecord } from './battleReports';
import {
  buildAnonymousMetaPayloadFromMobileCapture,
  buildAnonymousMetaPayloadFromRecord,
  hasMetaMatchSubmitted,
  isMetaTelemetryEnabled,
  isReportTerminalForMeta,
  markMetaMatchSubmitted,
  sendAnonymousMetaPayloadOnce,
  setMetaTelemetryEnabled,
  sha256Hex32,
} from './metaTelemetryReporter';

const SEQ1_TS = 1796800000000;

function makeMemoryLocalStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(k: string) { return map.has(k) ? map.get(k)! : null; },
    key(i: number) { return [...map.keys()][i] ?? null; },
    removeItem(k: string) { map.delete(k); },
    setItem(k: string, v: string) { map.set(k, String(v)); },
  };
}

function makeSampleRecord(overrides: {
  key?: string;
  modeId?: string;
  self?: number;
  seenAt?: number;
  defeatedBossRounds?: number[];
  eliminated?: Record<number, number>;
  names?: Record<number, string>;
  withBonds?: boolean;
} = {}): ReportRecord {
  const self = overrides.self ?? 1;
  const modeId = overrides.modeId ?? 'mode_multi_abyss';
  const defeated = overrides.defeatedBossRounds ?? [14, 15];
  const withBonds = overrides.withBonds ?? true;
  const raw = {
    capture: {
      match: 88,
      round: Math.max(14, ...(defeated.length ? defeated : [6])),
      self,
    },
    battle_config: {
      mode_id: modeId,
      stage_id: 'act3autochess_m03',
      catalog_version: 'V3_1_1',
      boss_id: '乌萨斯的怒火',
      banned_bonds: ['victoriaShip', 'kjeragShip'],
      banned_char_ids: ['char_002_amiya', 'char_1035_wisdel'],
    },
    boss_rounds: modeId === 'mode_single_funny' ? [9] : modeId === 'mode_multi_funny' ? [14] : [14, 15],
    defeated_boss_rounds: defeated,
    players: overrides.names ?? { 1: '敏感玩家A', 2: '敏感队友B', 3: '敏感队友C', 4: '敏感队友D' },
    eliminated: overrides.eliminated ?? {},
    rounds: {
      14: {
        phase: 'settle',
        boss_status: 'reported',
        boss_damage: { 1: 4200000, 2: 3800000, 3: 1000000, 4: 1000000 },
        boss_official: [
          { player: self, identifier: 29, char_id: 'char_4009_irene', operator_name: '艾丽妮', damage: 2800000 },
          { player: self, identifier: 96, char_id: 'char_4064_mlynar', operator_name: '玛恩纳', damage: 1400000 },
        ],
      },
      15: {
        phase: 'settle',
        boss_status: 'reported',
        boss_damage: { 1: 5000000, 2: 5000000 },
        boss_official: [
          { player: self, identifier: 29, char_id: 'char_4009_irene', operator_name: '艾丽妮', damage: 3500000 },
          { player: self, identifier: 96, char_id: 'char_4064_mlynar', operator_name: '玛恩纳', damage: 1500000 },
        ],
      },
    },
    lineups: {
      [self]: {
        seat: self,
        round: 15,
        shop_level: 6,
        skill_id: 'aceffect_band_01',
        strategist: '可露希尔',
        deployed: withBonds
          ? [
              {
                inst_id: 1,
                identifier: 29,
                chess_id: 'chess_char_5_03_b',
                char_id: 'char_4009_irene',
                name: '艾丽妮',
                tier: 5,
                is_golden: true,
                skill_index: 3,
                uniequip_id: 'uniequip_002_irene',
                equip_ids: [901, 902],
              },
              {
                inst_id: 2,
                identifier: 96,
                chess_id: 'chess_char_4_13_a',
                char_id: 'char_4064_mlynar',
                name: '玛恩纳',
                tier: 4,
                is_golden: false,
                skill_index: 3,
                equip_ids: [901],
              },
            ]
          : [],
        bench: [],
        equips: [
          { inst_id: 901, identifier: 901, chess_id: 'chess_equip_1', trap_id: 'trap_110_sword', name: '战术重刃', tier: 6, is_golden: false, item_type: 'EQUIP' },
          { inst_id: 902, identifier: 902, chess_id: 'chess_equip_2', trap_id: 'trap_111_crown', name: '战术冠冕', tier: 6, is_golden: false, item_type: 'EQUIP' },
        ],
        shop_goods: [],
        squad: [],
        active_bonds: withBonds
          ? [{ bond_id: 'yanShip', stacks: 48, op_count: 6, active: true }]
          : [],
      },
    },
  };
  const parsed = readBattleReport(raw)!;
  return {
    key: overrides.key ?? 'live:1:88',
    storageId: overrides.key ?? 'match-88',
    report: parsed,
    label: '终极模拟',
    seenAt: overrides.seenAt ?? SEQ1_TS,
  };
}

test('meta telemetry is enabled by default without checkbox opt-in and respects explicit disable', () => {
  const orig = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', { value: makeMemoryLocalStorage(), configurable: true });
  try {
    assert.equal(isMetaTelemetryEnabled(), true);
    setMetaTelemetryEnabled(false);
    assert.equal(isMetaTelemetryEnabled(), false);
    setMetaTelemetryEnabled(true);
    assert.equal(isMetaTelemetryEnabled(), true);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { value: orig, configurable: true });
  }
});

test('buildAnonymousMetaPayloadFromRecord matches cloudflare metaRoutes schema strictly with zero PII', async () => {
  const rec = makeSampleRecord();
  const payload = await buildAnonymousMetaPayloadFromRecord(rec);
  assert.ok(payload);

  const allowedTop = new Set([
    'matchDedupeHash',
    'seatDedupeHash',
    'catalogVersion',
    'playType',
    'modeId',
    'maxRound',
    'clearedR14',
    'clearedR15',
    'strategyBandId',
    'primaryArchetype',
    'coreOperators',
  ]);
  const allowedOp = new Set(['operatorId', 'skillIndex', 'moduleType', 'equips', 'bossDamageShare']);

  for (const k of Object.keys(payload)) {
    assert.ok(allowedTop.has(k), `unexpected top key: ${k}`);
  }
  assert.match(payload.matchDedupeHash, /^[0-9a-f]{32}$/);
  assert.match(payload.seatDedupeHash, /^[0-9a-f]{32}$/);
  assert.notEqual(payload.matchDedupeHash, payload.seatDedupeHash);
  assert.equal(payload.catalogVersion, 'seq1');
  assert.equal(payload.playType, 'ally');
  assert.equal(payload.modeId, 'mode_multi_abyss');
  assert.equal(payload.maxRound, 15);
  assert.equal(payload.clearedR14, true);
  assert.equal(payload.clearedR15, true);
  assert.equal(payload.strategyBandId, 'aceffect_band_01');
  assert.equal(payload.primaryArchetype, '炎');
  assert.ok(Array.isArray(payload.coreOperators) && payload.coreOperators.length === 2);

  let shareSum = 0;
  for (const op of payload.coreOperators!) {
    for (const ok of Object.keys(op)) {
      assert.ok(allowedOp.has(ok), `unexpected op key: ${ok}`);
    }
    if (op.skillIndex !== undefined) {
      assert.ok(Number.isInteger(op.skillIndex) && op.skillIndex >= 1 && op.skillIndex <= 3);
    }
    if (op.equips !== undefined) {
      assert.ok(op.equips.length <= 3);
    }
    if (op.bossDamageShare !== undefined) {
      assert.ok(op.bossDamageShare >= 0 && op.bossDamageShare <= 1);
      shareSum += op.bossDamageShare;
    }
  }
  assert.ok(shareSum <= 1.0001);
  assert.equal(payload.coreOperators![0].operatorId, 'char_4009_irene');
  assert.equal(payload.coreOperators![0].bossDamageShare, 0.35);
  assert.deepEqual(payload.coreOperators![0].equips, ['trap_110_sword', 'trap_111_crown']);

  // Strictly zero player names or nicknames anywhere in serialized payload
  const serialized = JSON.stringify(payload);
  assert.doesNotMatch(serialized, /敏感玩家|敏感队友/);
});

test('two teammates in same ally match share identical matchDedupeHash and distinct seatDedupeHash', async () => {
  const seat1 = await buildAnonymousMetaPayloadFromRecord(makeSampleRecord({ self: 1, seenAt: SEQ1_TS }));
  const seat2 = await buildAnonymousMetaPayloadFromRecord(makeSampleRecord({ self: 2, seenAt: SEQ1_TS + 25_000 }));
  assert.ok(seat1 && seat2);
  assert.equal(seat1.matchDedupeHash, seat2.matchDedupeHash);
  assert.notEqual(seat1.seatDedupeHash, seat2.seatDedupeHash);

  // Solo matches with different device salts never collide
  const soloA = await buildAnonymousMetaPayloadFromRecord(
    makeSampleRecord({ modeId: 'mode_single_15', self: 1 }),
    { soloSalt: 'aaaa1111bbbb2222' },
  );
  const soloB = await buildAnonymousMetaPayloadFromRecord(
    makeSampleRecord({ modeId: 'mode_single_15', self: 1 }),
    { soloSalt: 'cccc3333dddd4444' },
  );
  assert.ok(soloA && soloB);
  assert.equal(soloA.playType, 'solo');
  assert.notEqual(soloA.matchDedupeHash, soloB.matchDedupeHash);
});

test('excludes training, solo-stage, demo, and bondless incomplete matches', async () => {
  assert.equal(await buildAnonymousMetaPayloadFromRecord(makeSampleRecord({ modeId: 'mode_training_2' })), null);
  assert.equal(await buildAnonymousMetaPayloadFromRecord(makeSampleRecord({ modeId: 'mode_solo_stage' })), null);
  assert.equal(await buildAnonymousMetaPayloadFromRecord(makeSampleRecord({ key: 'demo:sample' })), null);
  assert.equal(await buildAnonymousMetaPayloadFromRecord(makeSampleRecord({ withBonds: false })), null);
});

test('isReportTerminalForMeta does not fire early at R14 on 15-round modes, but fires on R15, 14-round modes, quick R9, and elimination', () => {
  const r14OnlyAbyss = makeSampleRecord({ modeId: 'mode_multi_abyss', defeatedBossRounds: [14] });
  assert.equal(isReportTerminalForMeta(r14OnlyAbyss.report), false);

  const r15Abyss = makeSampleRecord({ modeId: 'mode_multi_abyss', defeatedBossRounds: [14, 15] });
  assert.equal(isReportTerminalForMeta(r15Abyss.report), true);

  const r14Standard = makeSampleRecord({ modeId: 'mode_multi_funny', defeatedBossRounds: [14] });
  assert.equal(isReportTerminalForMeta(r14Standard.report), true);

  const r9Quick = makeSampleRecord({ modeId: 'mode_single_funny', defeatedBossRounds: [9] });
  assert.equal(isReportTerminalForMeta(r9Quick.report), true);

  const elim = makeSampleRecord({ modeId: 'mode_multi_abyss', defeatedBossRounds: [], eliminated: { 1: 6 } });
  assert.equal(isReportTerminalForMeta(elim.report), true);
});

test('sendAnonymousMetaPayloadOnce deduplicates and silently drops errors without marking failed keys submitted', async () => {
  const orig = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', { value: makeMemoryLocalStorage(), configurable: true });
  try {
    const payload = (await buildAnonymousMetaPayloadFromRecord(makeSampleRecord()))!;
    let calls = 0;

    // Network failure -> returns false, does not throw, does not mark submitted
    const failed = await sendAnonymousMetaPayloadOnce('k-1', payload, async () => {
      calls += 1;
      throw new Error('offline');
    });
    assert.equal(failed, false);
    assert.equal(hasMetaMatchSubmitted('k-1'), false);

    // Success -> marks submitted and blocks subsequent duplicate calls
    const ok1 = await sendAnonymousMetaPayloadOnce('k-1', payload, async () => {
      calls += 1;
      return { ok: true, accepted: true };
    });
    assert.equal(ok1, true);
    assert.equal(hasMetaMatchSubmitted('k-1'), true);

    const ok2 = await sendAnonymousMetaPayloadOnce('k-1', payload, async () => {
      calls += 1;
      return { ok: true, accepted: true };
    });
    assert.equal(ok2, false);
    assert.equal(calls, 2);

    markMetaMatchSubmitted('k-2');
    assert.equal(hasMetaMatchSubmitted('k-2'), true);
    assert.match(await sha256Hex32('prts-test'), /^[0-9a-f]{32}$/);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { value: orig, configurable: true });
  }
});

test('mobile capture payload builder handles valid mode and gracefully skips missing mode', async () => {
  const baseCap = {
    running: true,
    status: 'running' as const,
    message: '',
    packets: 100,
    messages: 50,
    matchSerial: 3,
    round: 15,
    phase: 'settle',
    selfSeat: 1,
    selfHp: 20,
    bossHp: 0,
    bossTotalDamage: 5000000,
    bansConfirmed: true,
    bannedCovenants: ['谢拉格'],
    forecastRound: 15,
    forecastEnemies: [],
    forecastText: '',
    seats: [{
      seat: 1,
      name: 'P1',
      isSelf: true,
      hp: 20,
      shopLevel: 6,
      leaked: 0,
      assisted: 0,
      covered: 0,
      escaped: 0,
      bonds: [{ name: '炎', count: 6, stacks: 40, threshold: 3, active: true }],
    }],
    boss: { enemyId: 'boss1', name: 'Boss', hp: 0, maxHp: 5000000, hpPct: 0, teamDamage: 5000000, teamDps: 100000, elapsedSec: 50, players: [] },
    leak: { round: 15, totalLeaks: 0, assistKills: 0, uncoveredLeaks: 0, cumLeaks: 0, cumAssisted: 0, cumEscaped: 0, summary: '', enemies: [] },
    updatedAt: SEQ1_TS,
  };

  // Without mode -> gracefully skipped (null)
  assert.equal(await buildAnonymousMetaPayloadFromMobileCapture(baseCap, SEQ1_TS), null);

  // With valid mode -> valid payload
  const withMode = { ...baseCap, modeId: 'mode_multi_hard' };
  const payload = await buildAnonymousMetaPayloadFromMobileCapture(withMode, SEQ1_TS);
  assert.ok(payload);
  assert.equal(payload.modeId, 'mode_multi_hard');
  assert.equal(payload.playType, 'ally');
  assert.equal(payload.primaryArchetype, '炎');
  assert.equal(payload.clearedR14, true);
  assert.equal(payload.clearedR15, true);
});
