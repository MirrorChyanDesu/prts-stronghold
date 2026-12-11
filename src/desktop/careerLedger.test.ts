// 青逝痕 Tenkinoko 制作
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readBattleReport } from './battleReportData';
import type { ReportRecord } from './battleReports';
import { CareerArchiveView } from './CareerArchiveView';
import { renderCareerCardHtml } from './careerCardExport';
import {
  computeCareerStats,
  countCareerEntriesForSequence,
  extractCareerEntryFromMobileCapture,
  extractCareerEntryFromRecord,
  isEligibleCareerReport,
  mergeCareerLedgerEntries,
  type CareerLedgerEntry,
} from './careerLedger';

const SEQ1_TS = 1796800000000; // >= v311StartMs (1796166000000)
const SEQ0_TS = 1732780100000; // < v311StartMs -> V3_1 (seq0)

const FORBIDDEN_TECH_TERMS = /(?:IndexedDB|career-ledger\.json|2×\s*HiDPI|HiDPI|\bIPC\b|3\.1\.2|\bseq1\b|\bseq0\b|localStorage)/i;

function makeRecord(overrides: {
  key?: string;
  storageId?: string;
  seenAt?: number;
  modeId?: string;
  catalogVersion?: string;
  self?: number;
  names?: Record<number, string>;
  manualNames?: Partial<Record<1 | 2 | 3 | 4, string>>;
  defeatedBossRounds?: number[];
  eliminated?: Record<number, number>;
  rounds?: Record<number, Record<string, unknown>>;
  selfOperatorPeaks?: unknown[];
  bondStackCurves?: unknown[];
  prepPace?: Record<string, unknown>;
  telemetry?: Record<string, unknown>;
  lineups?: Record<number, unknown>;
} = {}): ReportRecord {
  const seenAt = overrides.seenAt ?? SEQ1_TS;
  const self = overrides.self ?? 1;
  const rounds = overrides.rounds ?? {
    1: { phase: 'settle', self_leaks: 0, leaks: { 1: 0, 2: 0, 3: 0, 4: 0 }, leaks_status: 'reported' },
    14: {
      phase: 'end',
      boss_ended: true,
      self_leaks: 0,
      leaks: { 1: 0, 2: 0, 3: 0, 4: 0 },
      leaks_status: 'reported',
      boss_hp: 10_000_000,
      boss_damage: { 1: 4_000_000, 2: 3_000_000, 3: 2_000_000, 4: 1_000_000 },
      boss_percent: { 1: 40, 2: 30, 3: 20, 4: 10 },
      boss_status: 'settlement',
    },
  };
  const report = readBattleReport({
    capture: { match: 101, round: Math.max(...Object.keys(rounds).map(Number)), self },
    battle_config: {
      mode_id: overrides.modeId ?? 'mode_multi_abyss',
      ...(overrides.catalogVersion ? { catalog_version: overrides.catalogVersion } : {}),
    },
    players: overrides.names ?? { 1: '本机博士', 2: '队友甲', 3: '队友乙', 4: '队友丙' },
    eliminated: overrides.eliminated ?? {},
    defeated_boss_rounds: overrides.defeatedBossRounds ?? [14],
    rounds,
    ...(overrides.selfOperatorPeaks ? { self_operator_peaks: overrides.selfOperatorPeaks } : {}),
    ...(overrides.bondStackCurves ? { bond_stack_curves: overrides.bondStackCurves } : {}),
    ...(overrides.prepPace ? { prep_pace: overrides.prepPace } : {}),
    ...(overrides.telemetry ? { telemetry: overrides.telemetry } : {}),
    ...(overrides.lineups ? { lineups: overrides.lineups } : {}),
  }, { seenAt });

  return {
    key: overrides.key ?? `saved:report-${seenAt}-101`,
    storageId: overrides.storageId ?? `report-${seenAt}-101`,
    label: '测试对局',
    seenAt,
    report,
    ...(overrides.manualNames ? { manualNames: overrides.manualNames } : {}),
  };
}

test('excludes demo, mode_training_2 (入门协议), mode_solo_stage and non-combat prep-only matches', () => {
  const validRec = makeRecord();
  assert.equal(isEligibleCareerReport(validRec.report, validRec.key), true);
  assert.equal(isEligibleCareerReport(validRec.report, 'demo:mumu'), false);
  assert.equal(extractCareerEntryFromRecord({ ...validRec, key: 'demo:mumu' }), null);

  const trainingRec = makeRecord({ modeId: 'mode_training_2' });
  assert.equal(isEligibleCareerReport(trainingRec.report, trainingRec.key), false);
  assert.equal(extractCareerEntryFromRecord(trainingRec), null);

  const soloStageRec = makeRecord({ modeId: 'mode_solo_stage' });
  assert.equal(isEligibleCareerReport(soloStageRec.report, soloStageRec.key), false);
  assert.equal(extractCareerEntryFromRecord(soloStageRec), null);

  const prepOnlyRec = makeRecord({
    defeatedBossRounds: [],
    rounds: { 1: { phase: 'prep' } },
  });
  assert.equal(isEligibleCareerReport(prepOnlyRec.report, prepOnlyRec.key), false);
  assert.equal(extractCareerEntryFromRecord(prepOnlyRec), null);

  // Mobile capture filtering
  assert.equal(extractCareerEntryFromMobileCapture({
    mode_id: 'mode_training_2',
    round: 4,
    rounds: [{ round: 4, totalLeaks: 0, totalAssisted: 0, totalEscaped: 0, seats: [] }],
  }), null);
  assert.equal(extractCareerEntryFromMobileCapture({
    mode_id: 'mode_solo_stage',
    round: 1,
    rounds: [{ round: 1, totalLeaks: 0, totalAssisted: 0, totalEscaped: 0, seats: [] }],
  }), null);
  assert.equal(extractCareerEntryFromMobileCapture({
    mode_id: 'mode_multi_hard',
    round: 1,
    rounds: [],
  }), null);
});

test('isolates seq1 vs seq0 strictly without cross-pool contamination', () => {
  const seq1Rec = makeRecord({
    storageId: 'report-seq1-1',
    seenAt: SEQ1_TS,
    catalogVersion: 'V3_1_1',
    defeatedBossRounds: [14, 15],
  });
  const seq0Rec = makeRecord({
    storageId: 'report-seq0-1',
    seenAt: SEQ0_TS,
    defeatedBossRounds: [14],
    names: { 1: '本机博士', 2: '远古队友', 3: '旧期队友', 4: '四号' },
  });

  const e1 = extractCareerEntryFromRecord(seq1Rec)!;
  const e0 = extractCareerEntryFromRecord(seq0Rec)!;
  assert.equal(e1.catalogVersion, 'seq1');
  assert.equal(e0.catalogVersion, 'seq0');

  const merged = mergeCareerLedgerEntries([], [e0, e1]);
  const s1Stats = computeCareerStats(merged, { sequence: 'seq1', playType: 'all', difficulty: 'all' });
  const s0Stats = computeCareerStats(merged, { sequence: 'seq0', playType: 'all', difficulty: 'all' });

  assert.equal(s1Stats.matchCount, 1);
  assert.equal(s1Stats.r15ClearCount, 1);
  assert.equal(s0Stats.matchCount, 1);
  assert.equal(s0Stats.r15ClearCount, 0);
});

test('aligns official modes, difficulties and hides R15 caliber on 标准模拟 / 规程等级1~4 / 极速模拟', () => {
  const stdAlly = extractCareerEntryFromRecord(makeRecord({
    storageId: 'm-std',
    modeId: 'mode_multi_funny',
    defeatedBossRounds: [14],
  }))!;
  assert.equal(stdAlly.playType, 'ally');
  assert.equal(stdAlly.difficulty, '标准模拟');
  assert.equal(stdAlly.hasR15, false);
  assert.equal(stdAlly.clearedR14, true);
  assert.equal(stdAlly.clearedR15, false);
  assert.equal(stdAlly.clearedFinal, true);

  const single3 = extractCareerEntryFromRecord(makeRecord({
    storageId: 'm-s3',
    modeId: 'mode_single_3',
    names: { 1: '本机博士' },
    defeatedBossRounds: [14],
  }))!;
  assert.equal(single3.playType, 'solo');
  assert.equal(single3.difficulty, '规程等级3');
  assert.equal(single3.hasR15, false);
  assert.equal(single3.clearedFinal, true);

  const quick = extractCareerEntryFromRecord(makeRecord({
    storageId: 'm-quick',
    modeId: 'mode_single_funny',
    names: { 1: '本机博士' },
    defeatedBossRounds: [9],
    rounds: {
      1: { phase: 'settle', self_leaks: 0 },
      9: { phase: 'end', boss_ended: true, self_leaks: 0 },
    },
  }))!;
  assert.equal(quick.playType, 'solo');
  assert.equal(quick.difficulty, '极速模拟');
  assert.equal(quick.hasR15, false);
  assert.equal(quick.clearedFinal, true);

  const abyssClear14Only = extractCareerEntryFromRecord(makeRecord({
    storageId: 'm-abyss-1',
    modeId: 'mode_multi_abyss',
    defeatedBossRounds: [14],
  }))!;
  const abyssClear15 = extractCareerEntryFromRecord(makeRecord({
    storageId: 'm-abyss-2',
    modeId: 'mode_multi_abyss',
    defeatedBossRounds: [14, 15],
    rounds: {
      14: { phase: 'settle', self_leaks: 0, boss_ended: true, boss_percent: { 1: 42 } },
      15: { phase: 'end', self_leaks: 0, boss_ended: true, boss_percent: { 1: 38 } },
    },
  }))!;
  assert.equal(abyssClear15.hasR15, true);
  assert.equal(abyssClear15.clearedR14, true);
  assert.equal(abyssClear15.clearedR15, true);
  assert.equal(abyssClear15.bossDamageShare, 40);

  const pool = [stdAlly, single3, quick, abyssClear14Only, abyssClear15];

  const stdStats = computeCareerStats(pool, { sequence: 'seq1', playType: 'ally', difficulty: '标准模拟' });
  assert.equal(stdStats.showR15, false);
  assert.equal(stdStats.r14Rate, 100);

  const s3Stats = computeCareerStats(pool, { sequence: 'seq1', playType: 'solo', difficulty: '规程等级3' });
  assert.equal(s3Stats.showR15, false);
  assert.equal(s3Stats.r14Rate, 100);

  const quickStats = computeCareerStats(pool, { sequence: 'seq1', playType: 'solo', difficulty: '极速模拟' });
  assert.equal(quickStats.showR15, false);
  assert.equal(quickStats.isQuickOnly, true);
  assert.equal(quickStats.finalClearRate, 100);

  const abyssStats = computeCareerStats(pool, { sequence: 'seq1', playType: 'ally', difficulty: '终极模拟' });
  assert.equal(abyssStats.showR15, true);
  assert.equal(abyssStats.r14Rate, 100);
  assert.equal(abyssStats.r15Rate, 50);
});

test('merges 120 matches without 100-cap loss, deduplicates by matchKey, and distinguishes live vs rotated sourceReportId', () => {
  const existing: CareerLedgerEntry[] = [];
  for (let i = 1; i <= 115; i++) {
    const ts = SEQ1_TS + i * 60_000;
    existing.push(extractCareerEntryFromRecord(makeRecord({
      storageId: `report-${ts}-${i}`,
      seenAt: ts,
      defeatedBossRounds: i % 2 === 0 ? [14, 15] : [14],
    }))!);
  }
  const incoming: CareerLedgerEntry[] = [];
  // Overlap 5 items (idempotent dedupe) + 5 brand new items = 120 total unique entries
  for (let i = 111; i <= 120; i++) {
    const ts = SEQ1_TS + i * 60_000;
    incoming.push(extractCareerEntryFromRecord(makeRecord({
      storageId: `report-${ts}-${i}`,
      seenAt: ts,
      defeatedBossRounds: [14, 15],
      selfOperatorPeaks: i === 120
        ? [{ char_id: 'char_4009_irene', name: '艾丽妮', peak_atk: 9800, peak_atk_speed: 210, peak_round: 14 }]
        : undefined,
      rounds: i === 120
        ? {
            14: {
              phase: 'end',
              boss_ended: true,
              self_leaks: 0,
              boss_percent: { 1: 45 },
              boss_official: [{ player: 1, identifier: 28, damage: 2_850_000, char_id: 'char_4009_irene', operator_name: '艾丽妮' }],
            },
          }
        : undefined,
    }))!);
  }

  const merged = mergeCareerLedgerEntries(existing, incoming);
  assert.equal(merged.length, 120);
  assert.ok(merged[0].endedAt >= merged[119].endedAt);

  const stats = computeCareerStats(merged, { sequence: 'seq1', playType: 'all', difficulty: 'all' });
  assert.equal(stats.matchCount, 120);

  const dmgRecord = stats.recordsWall.find(r => r.id === 'maxSingleDamage')!;
  assert.equal(dmgRecord.hasData, true);
  assert.equal(dmgRecord.sourceReportId, `report-${SEQ1_TS + 120 * 60_000}-120`);

  // Simulate local 100-report rotation: report-120 still exists, report-1 rotated out
  const retainedIds = new Set(merged.slice(0, 100).map(e => e.sourceReportId!));
  const activeHtml = renderToStaticMarkup(createElement(CareerArchiveView, {
    entries: merged,
    availableReportIds: retainedIds,
    onJumpToReport: () => {},
  }));
  assert.match(activeHtml, /查看原战报/);

  // Only keep an empty retainedIds -> rotated out state
  const rotatedHtml = renderToStaticMarkup(createElement(CareerArchiveView, {
    entries: merged,
    availableReportIds: new Set<string>(),
    onJumpToReport: () => {},
  }));
  assert.match(rotatedHtml, /原战报已归档轮转/);
  assert.doesNotMatch(rotatedHtml, /查看原战报/);
});

test('extracts assistPairs, assistKillsByOperator victimSeats, prepPace soloWaitSec, squad >= 3 threshold and solo KPI switch', () => {
  const buildAllyMatch = (idx: number, peer2Name: string, peer3Name: string, won: boolean) => {
    const ts = SEQ1_TS + idx * 100_000;
    return extractCareerEntryFromRecord(makeRecord({
      storageId: `squad-${idx}`,
      seenAt: ts,
      modeId: 'mode_multi_hard',
      names: { 1: '我自己', 2: peer2Name, 3: peer3Name, 4: '路人丁' },
      defeatedBossRounds: won ? [14, 15] : [],
      bondStackCurves: [
        {
          bond_id: 'iberiaShip',
          name: '伊比利亚',
          seat: 1,
          current_base: 260 + idx * 20,
          current_temp: 40,
          current_total: 300 + idx * 20,
          series: [{ round: 12, base: 260, temp: 40, total: 300 + idx * 20, delta: 50 }],
        },
      ],
      prepPace: {
        total_solo_wait_sec: 55,
        valid_rounds: 10,
        seats: {
          1: { solo_wait_sec: 5, last_ready_count: 0, timeout_count: 0, cancel_count: 0, avg_ready_sec: 20, valid_rounds: 10 },
          2: { solo_wait_sec: 12.5, last_ready_count: 1, timeout_count: 0, cancel_count: 0, avg_ready_sec: 30, valid_rounds: 10 },
          3: { solo_wait_sec: 30, last_ready_count: 2, timeout_count: 0, cancel_count: 0, avg_ready_sec: 40, valid_rounds: 10 },
          4: { solo_wait_sec: 7.5, last_ready_count: 0, timeout_count: 0, cancel_count: 0, avg_ready_sec: 25, valid_rounds: 10 },
        },
      },
      rounds: {
        6: {
          phase: 'settle',
          self_leaks: 0,
          assists_others: { 1: 4, 2: 3 },
          assist_pairs: [
            { killer: 2, owner: 1, count: 3 },
            { killer: 1, owner: 3, count: 4 },
          ],
          assist_kills_by_operator: [
            { seat: 1, name: '艾丽妮', char_id: 'char_4009_irene', is_golden: true, kills: 4, elite_kills: 2, victim_seats: [3] },
            { seat: 2, name: '贝洛内', char_id: 'char_4145_belone', is_golden: true, kills: 3, elite_kills: 1, victim_seats: [1] },
          ],
        },
        14: {
          phase: 'end',
          boss_ended: true,
          self_leaks: 0,
          boss_percent: { 1: 35, 2: 40, 3: 15, 4: 10 },
          // Seat 3 also helped seat 1 via assistKillsByOperator only (no assist_pairs entry)
          assist_kills_by_operator: [
            { seat: 3, name: '维什戴尔', char_id: 'char_1035_wisdel', is_golden: false, kills: 2, elite_kills: 0, victim_seats: [1] },
          ],
        },
      },
    }))!;
  };

  // 常驻车友: 3 matches; 临时车友: 2 matches (filtered out by >= 3 threshold); 路人丁: 3 matches
  const ally1 = buildAllyMatch(1, '常驻车友', '临时车友', true);
  const ally2 = buildAllyMatch(2, '常驻车友', '临时车友', true);
  const ally3 = buildAllyMatch(3, '常驻车友', '其他队友', false);

  const soloClear = extractCareerEntryFromRecord(makeRecord({
    storageId: 'solo-clear-1',
    seenAt: SEQ1_TS + 900_000,
    modeId: 'mode_single_15',
    names: { 1: '我自己' },
    defeatedBossRounds: [14, 15],
    rounds: {
      1: { phase: 'settle', self_leaks: 0 },
      15: { phase: 'end', boss_ended: true, self_leaks: 0, boss_percent: { 1: 100 } },
    },
  }))!;

  const entries = [ally1, ally2, ally3, soloClear];
  const allyStats = computeCareerStats(entries, { sequence: 'seq1', playType: 'ally', difficulty: 'all' });

  assert.equal(allyStats.squad.isSoloEmptyGuide, false);
  assert.equal(allyStats.squad.candidateCount, 2); // 临时车友(2局) & 其他队友(1局)
  assert.equal(allyStats.squad.rows.length, 2); // 常驻车友 & 路人丁 (both 3 matches)

  const buddy = allyStats.squad.rows.find(r => r.name === '常驻车友')!;
  assert.equal(buddy.matches, 3);
  assert.equal(buddy.wins, 2);
  assert.equal(buddy.winRate, 66.7);
  assert.equal(buddy.helpedMeKills, 9); // 3 * 3
  assert.equal(buddy.avgBossDamageShare, 40);
  assert.equal(buddy.totalSoloWaitSec, 37.5); // 12.5 * 3

  // Verify assistKillsByOperator victimSeats fallback worked for 临时车友 (2 matches * 2 kills)
  const tempTm = ally1.teammates.find(t => t.name === '临时车友')!;
  assert.equal(tempTm.helpedMeKills, 2);
  assert.equal(tempTm.iHelpedKills, 4);

  assert.equal(allyStats.archetypes[0].archetype, '伊比利亚');
  assert.equal(allyStats.archetypes[0].maxStacks, 360);

  // Switch to solo -> KPI switches & squad becomes solo empty guide
  const soloStats = computeCareerStats(entries, { sequence: 'seq1', playType: 'solo', difficulty: 'all' });
  assert.equal(soloStats.matchCount, 1);
  assert.equal(soloStats.avgClearRound, 15);
  assert.equal(soloStats.zeroLeakCount, 1);
  assert.equal(soloStats.squad.isSoloEmptyGuide, true);
  assert.equal(soloStats.squad.rows.length, 0);
});

test('CareerArchiveView & career card export render cleanly with zero technical jargon across all 4 themes', () => {
  const sampleEntry: CareerLedgerEntry = {
    matchKey: 'smoke-1',
    endedAt: SEQ1_TS,
    catalogVersion: 'seq1',
    mode: 'mode_multi_abyss',
    playType: 'ally',
    difficulty: '终极模拟',
    maxRound: 15,
    hasR15: true,
    clearedR14: true,
    clearedR15: true,
    clearedFinal: true,
    zeroLeak: true,
    selfSeat: 1,
    selfLeaks: 0,
    activatedBonds: [{ name: '炎', peakStacks: 420, isPrimary: true }],
    bossDamageShare: 48.5,
    peakUnit: { charId: 'char_4009_irene', name: '艾丽妮', maxSingleDamage: 3_600_000, peakAtk: 7450, peakAtkSpeed: 195, round: 15 },
    assistKills: 14,
    assistEliteKills: 5,
    teammates: [
      { name: '阿米娅', seat: 2, won: true, helpedMeKills: 6, iHelpedKills: 5, bossDamageShare: 30, soloWaitSec: 8.2 },
    ],
    sourceReportId: 'smoke-1',
  };

  const html = renderToStaticMarkup(createElement(CareerArchiveView, {
    entries: [sampleEntry],
    availableReportIds: new Set(['smoke-1']),
    onJumpToReport: () => {},
  }));
  assert.match(html, /个人纪录墙/);
  assert.match(html, /艾丽妮/);
  assert.match(html, /查看原战报/);
  assert.match(html, /d-career-record-backdrop is-operator/);
  assert.match(html, /d-career-record-backdrop is-bond/);
  assert.match(html, /\/assets\/bonds\/yan\.png/);
  assert.doesNotMatch(html, FORBIDDEN_TECH_TERMS);

  const compactHtml = renderToStaticMarkup(createElement(CareerArchiveView, {
    entries: [sampleEntry],
    compact: true,
  }));
  assert.match(compactHtml, /is-compact/);
  assert.doesNotMatch(compactHtml, FORBIDDEN_TECH_TERMS);

  const stats = computeCareerStats([sampleEntry], { sequence: 'seq1', playType: 'all', difficulty: 'all' });
  for (const themeId of ['closure', 'protocol', 'ursus', 'endfield'] as const) {
    const cardHtml = renderCareerCardHtml({
      stats,
      filter: { sequence: 'seq1', playType: 'all', difficulty: 'all' },
      themeId,
    });
    assert.match(cardHtml, new RegExp(`data-theme="${themeId}"`));
    assert.match(cardHtml, /卫戍协议 · 个人生涯档案名片/);
    assert.match(cardHtml, /ca-wall-backdrop is-operator/);
    assert.match(cardHtml, /ca-wall-backdrop is-bond/);
    assert.doesNotMatch(cardHtml, FORBIDDEN_TECH_TERMS);
  }
});

test('countCareerEntriesForSequence isolates seq1/seq0 and excludes training & solo-stage entries', () => {
  const base: CareerLedgerEntry = {
    matchKey: 'm-1',
    endedAt: SEQ1_TS,
    catalogVersion: 'seq1',
    mode: 'mode_multi_abyss',
    playType: 'ally',
    difficulty: '终极模拟',
    maxRound: 15,
    hasR15: true,
    clearedR14: true,
    clearedR15: true,
    clearedFinal: true,
    zeroLeak: true,
    selfSeat: 1,
    selfLeaks: 0,
    activatedBonds: [],
    bossDamageShare: 30,
    peakUnit: null,
    assistKills: 0,
    assistEliteKills: 0,
    teammates: [],
  };
  const entries: CareerLedgerEntry[] = [
    base,
    { ...base, matchKey: 'm-2', catalogVersion: 'seq1', mode: 'mode_single_10', playType: 'solo', difficulty: '规程等级10' },
    { ...base, matchKey: 'm-seq0', catalogVersion: 'seq0', endedAt: SEQ0_TS },
    { ...base, matchKey: 'm-train', catalogVersion: 'seq1', mode: 'mode_training_2', difficulty: '入门协议' },
    { ...base, matchKey: 'm-stage', catalogVersion: 'seq1', mode: 'mode_solo_stage', difficulty: '单人作战关卡' },
  ];
  assert.equal(countCareerEntriesForSequence(entries, 'seq1'), 2);
  assert.equal(countCareerEntriesForSequence(entries, 'seq0'), 1);
});

test('extractCareerEntryFromRecord handles legacy pre-3.2 saved reports missing bondStackCurves/defeatedBossRounds/lineups/assistPairs', () => {
  // Simulate a real legacy report-*.json persisted by an older client before bondStackCurves/defeatedBossRounds existed
  const legacyReport = {
    match: 42,
    current: 14,
    self: 2,
    selfBySettlement: false,
    selfManual: false,
    mode: 'mode_multi_hard',
    difficulty: '绝境模拟',
    boss: 'boss_a',
    hiddenBoss: '',
    bossRounds: [14, 15],
    bannedCovenants: [],
    bannedOperators: [],
    bannedCharIds: [],
    names: { 1: '队友甲', 2: '博士', 3: '队友乙', 4: '队友丙' },
    hp: { 1: 20, 2: 22, 3: 18, 4: 24 },
    rounds: [
      {
        number: 8,
        phase: 'self',
        leaks: { 2: 0 },
        selfLeaks: 0,
        assists: { 2: 3 },
        rows: [],
      },
      {
        number: 14,
        phase: 'boss',
        bossEnded: true,
        bossDamage: { 1: 120000, 2: 200000 },
        bossPercent: { 1: 30, 2: 50 },
        rows: [],
      },
    ],
    preview: [],
  } as unknown as ReportRecord['report'];

  const rec: ReportRecord = {
    key: 'saved:report-legacy-42',
    storageId: 'report-legacy-42',
    label: '历史对局 42',
    seenAt: SEQ1_TS,
    report: legacyReport,
  };

  const entry = extractCareerEntryFromRecord(rec);
  assert.ok(entry, 'legacy saved report missing bondStackCurves must still extract cleanly');
  assert.equal(entry.catalogVersion, 'seq1');
  assert.equal(entry.difficulty, '绝境模拟');
  assert.equal(entry.maxRound, 14);
  assert.equal(entry.assistKills, 3);
  assert.equal(entry.bossDamageShare, 50);
  assert.equal(entry.teammates.length, 3);

  // Also test ultra-sparse legacy report missing bossDamage/bossPercent/bossUplink and partial lineup arrays
  const sparseLegacy = {
    ...legacyReport,
    lineups: {
      2: {
        skillId: 'chess_skill_w',
        deployed: [{ charId: 'char_1035_wisdel', name: '维什戴尔', tier: 6, isGolden: true }],
      },
    },
    rounds: [
      { number: 9, phase: 'self', leaks: { 2: 0 }, selfLeaks: 0, rows: [] },
      { number: 14, phase: 'boss', bossEnded: true, rows: [] },
    ],
  } as unknown as ReportRecord['report'];
  const sparseEntry = extractCareerEntryFromRecord({
    key: 'saved:report-legacy-sparse',
    storageId: 'report-legacy-sparse',
    label: '历史对局 43',
    seenAt: SEQ1_TS,
    report: sparseLegacy,
  });
  assert.ok(sparseEntry, 'sparse legacy report without bossDamage/bossPercent or lineup.equips must still extract cleanly');
  assert.equal(sparseEntry.bossDamageShare, 0);
  assert.equal(sparseEntry.maxRound, 14);
});
