// 青逝痕 Tenkinoko 制作
import {
  REPORT_SEATS,
  groupEnemyOutcomes,
  ownLeakKinds,
  roundMetrics,
  type BattleReport,
  type BattleRound,
  type EnemyOutcome,
} from './battleReportData';
import type { LaneMetric } from './battleRoundOutcome';
import type { HudScale } from './battleReports';
import { isNonOperatorEnvRow, type CombatTelemetrySnapshot, type EnemyPoolTelemetry } from './combatTelemetry';
import { normalizeOperatorName, visibleSeatCovenants, type SeatCovenantStatus } from './covenantBonds';

type LaneQuality = NonNullable<LaneMetric>['quality'];

export const HUD_COLLAPSED_BAR_HEIGHT = 30;
export const HUD_COLLAPSED_WINDOW_HEIGHT = 36;

export const HUD_SCALE_SPECS: Record<HudScale, { label: string; width: number; height: number; ratio: number }> = {
  sm: { label: '小', width: 500, height: 248, ratio: 0.92 },
  md: { label: '中', width: 580, height: 280, ratio: 1.0 },
  lg: { label: '大', width: 660, height: 316, ratio: 1.12 },
};

export const HUD_WAVE_ROW_MAX_ITEMS: Readonly<Record<HudScale, number>> = {
  sm: 3,
  md: 4,
  lg: 5,
};

export type HudMiniTone = 'boss' | 'leak-alert' | 'leak-safe' | 'intel' | 'idle';

export interface HudMiniSummarySegment {
  key: string;
  prefix?: string;
  value: string;
  suffix?: string;
  tone: 'danger' | 'gold' | 'white' | 'cyan' | 'green' | 'muted' | 'brand';
  shrink?: boolean;
}

export interface HudMiniSummary {
  stage: 'boss' | 'leak' | 'intel' | 'idle';
  tone: HudMiniTone;
  segments: HudMiniSummarySegment[];
}

export function formatHudCnNumber(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 100_000_000) {
    const yi = Math.round((value / 100_000_000) * 10) / 10;
    return `${yi.toLocaleString('en-US', { maximumFractionDigits: 1 })}亿`;
  }
  if (value >= 10_000) {
    const wan = Math.round((value / 10_000) * 10) / 10;
    return `${wan.toLocaleString('en-US', { maximumFractionDigits: 1 })}万`;
  }
  return Math.round(value).toLocaleString('en-US');
}

function fmtMiniMmSs(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return '';
  const s = Math.round(seconds);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export interface SeatLeakCard {
  seat: number;
  label: string;
  isSelf: boolean;
  hp: number | undefined;
  shopLevel: number | null;
  elimRound: number | undefined;
  eliminated: boolean;
  leaked: number;
  leakQuality?: LaneQuality;
  assisted: number;
  covered: number;
  escaped: number;
  bonds: { shown: SeatCovenantStatus[]; hiddenCount: number; all: SeatCovenantStatus[] };
}

export interface BossTeamRow {
  rank: number;
  seat: number;
  label: string;
  isSelf: boolean;
  damage: number;
  dps: number | null;
  sharePct: number;
  bossHpPct: number | null;
  sourceKind: 'server' | 'uplink' | 'top3' | 'milestone' | 'none';
  eliminated?: boolean;
  elimRound?: number;
}

function seatLabel(seat: number, report?: BattleReport | null): string {
  const id = report?.names[seat]?.trim();
  return id || `${seat}号`;
}

export function collectRoundLeakedEnemies(row: BattleRound, report: BattleReport): EnemyOutcome[] {
  const list: EnemyOutcome[] = [];
  for (const e of row.uncoveredEnemies) list.push({ id: e.id, name: e.name, count: e.count, unitPower: e.unitPower });
  for (const e of row.assistEnemies) list.push({ id: e.id, name: e.name, count: e.count, unitPower: e.unitPower });
  if (list.length === 0) {
    for (const e of ownLeakKinds(row, report)) list.push(e);
  }
  if (list.length === 0 && !row.bossGroups) {
    for (const w of row.rows) {
      for (const e of w.enemies) {
        if (e.id && e.leaked && e.leaked > 0) {
          list.push({ id: e.id, name: e.name, count: e.leaked, unitPower: e.power });
        }
      }
    }
  }
  return groupEnemyOutcomes(list);
}

/**
 * 合并四席 Boss 实时总伤、官方干员榜与百分比反推估算，避免局部字段先行到达时把第 3/4 席屏蔽。
 */
export function buildHudBossTeamData({
  parsed,
  bossRound,
  bossPool,
  bossLeader,
  bossElapsedSec,
  soloMode,
  selfSeat,
}: {
  parsed: BattleReport | null;
  bossRound: BattleRound | undefined;
  bossPool: EnemyPoolTelemetry['boss'];
  bossLeader: { id: string; name: string } | null;
  bossElapsedSec: number | null;
  soloMode: boolean;
  selfSeat: number | null;
}) {
  const seats = soloMode ? ([1] as const) : REPORT_SEATS;
  const effectiveBossRound = bossRound?.number ?? (parsed?.current && parsed.current > 0 ? parsed.current : null);
  const elimRoundFor = (seat: number): number | undefined => {
    const elim = parsed?.eliminated[seat];
    return elim !== undefined && effectiveBossRound !== null && effectiveBossRound > elim ? elim : undefined;
  };
  const hasServerTotals = Boolean(
    bossRound && (
      bossRound.bossStatus === 'settlement'
      || Object.values(bossRound.bossDamage).some(v => v > 0)
    ),
  );
  const defeated = Boolean(
    parsed && bossRound && parsed.defeatedBossRounds.includes(bossRound.number),
  );
  const dmgBySeat: Record<number, number> = {};
  const sourceBySeat: Record<number, BossTeamRow['sourceKind']> = {};
  let selfUplinkTotal = 0;
  if (bossRound) {
    const officialSum: Record<number, number> = {};
    for (const h of bossRound.bossOfficial) {
      if (h.damage > 0) officialSum[h.seat] = (officialSum[h.seat] ?? 0) + h.damage;
    }
    const uplinkSum: Record<number, number> = {};
    const envUplinkSum: Record<number, number> = {};
    const positiveUplinkCount: Record<number, number> = {};
    for (const h of bossRound.bossUplinkRows) {
      if (h.damage <= 0) continue;
      uplinkSum[h.seat] = (uplinkSum[h.seat] ?? 0) + h.damage;
      if (h.identifier < 0 || h.charId === '__env__') {
        envUplinkSum[h.seat] = (envUplinkSum[h.seat] ?? 0) + h.damage;
      } else {
        positiveUplinkCount[h.seat] = (positiveUplinkCount[h.seat] ?? 0) + 1;
      }
    }
    const mergedOpRows = mergeProtocolBossOperatorRows({
      officialHits: bossRound.bossOfficial,
      uplinkHits: bossRound.bossUplinkRows,
      bossHp: bossRound.bossHp,
      normalizeName: raw => normalizeOperatorName(raw) || raw,
      resolveOwner: () => undefined,
      selfSeat,
    });
    const mergedOpSum: Record<number, number> = {};
    for (const op of mergedOpRows) {
      if (op.damage > 0) mergedOpSum[op.seat] = (mergedOpSum[op.seat] ?? 0) + op.damage;
    }
    for (const s of seats) {
      const serverDmg = bossRound.bossDamage[s] ?? 0;
      const up = Math.max(bossRound.bossUplink[s] ?? 0, uplinkSum[s] ?? 0);
      const off = officialSum[s] ?? 0;
      const seatMerged = (mergedOpSum[s] ?? 0) + ((positiveUplinkCount[s] ?? 0) > 0 ? (envUplinkSum[s] ?? 0) : 0);
      const observedBest = Math.max(off, up, seatMerged);
      if (s === selfSeat && up > 0) selfUplinkTotal = up;
      if (hasServerTotals && serverDmg > 0) {
        dmgBySeat[s] = serverDmg;
        sourceBySeat[s] = 'server';
      } else if (observedBest > 0) {
        dmgBySeat[s] = observedBest;
        sourceBySeat[s] = (up > 0 && (up >= off || seatMerged > off))
          ? 'uplink'
          : off > 0
            ? 'top3'
            : 'uplink';
      } else {
        sourceBySeat[s] = 'none';
      }
    }
    const knownTotal = seats.reduce((sum, s) => sum + (dmgBySeat[s] ?? 0), 0);
    const bossHpRaw = bossRound.bossHp ?? bossPool?.maxHp ?? bossPool?.hp ?? null;
    let estMaxHp = (bossRound.bossHp && bossRound.bossHp > 0 ? bossRound.bossHp : null)
      ?? (bossPool?.maxHp && bossPool.maxHp > 0 ? bossPool.maxHp : null);
    if (!estMaxHp) {
      for (const s of seats) {
        const d = dmgBySeat[s] ?? 0;
        const pct = bossRound.bossPercent[s] ?? 0;
        if (d > 0 && pct > 0) {
          estMaxHp = Math.round((d * 100) / pct);
          break;
        }
      }
    }
    if (!estMaxHp && bossHpRaw !== null) {
      estMaxHp = bossHpRaw + knownTotal;
    }
    if (estMaxHp && estMaxHp > 0) {
      for (const s of seats) {
        if (sourceBySeat[s] === 'server') continue;
        if (elimRoundFor(s) !== undefined && (dmgBySeat[s] ?? 0) <= 0) continue;
        const pct = bossRound.bossPercent[s] ?? 0;
        if (pct > 0) {
          const est = Math.round((estMaxHp * pct) / 100);
          if (est > (dmgBySeat[s] ?? 0)) {
            dmgBySeat[s] = est;
            sourceBySeat[s] = 'milestone';
          }
        }
      }
    }
  }
  const bossMaxHp = (bossRound?.bossHp && bossRound.bossHp > 0 ? bossRound.bossHp : null)
    ?? (bossPool?.maxHp && bossPool.maxHp > 0 ? bossPool.maxHp : null)
    ?? (bossPool?.hp !== undefined && bossPool.hp !== null ? Math.max(bossPool.hp, 0) : null);
  const teamTotal = seats.reduce((sum, s) => sum + (dmgBySeat[s] ?? 0), 0);
  const isDeadSeat = (s: number) => elimRoundFor(s) !== undefined && (dmgBySeat[s] ?? 0) <= 0;
  const ranked = [...seats].sort((a, b) =>
    Number(isDeadSeat(a)) - Number(isDeadSeat(b))
    || (dmgBySeat[b] ?? 0) - (dmgBySeat[a] ?? 0)
    || a - b,
  );
  const rows: BossTeamRow[] = ranked.map((seat, idx) => {
    const damage = dmgBySeat[seat] ?? 0;
    const elimRound = elimRoundFor(seat);
    const eliminated = elimRound !== undefined && damage <= 0;
    const pctFallback = eliminated ? undefined : bossRound?.bossPercent[seat];
    const sharePct = eliminated ? 0 : (teamTotal > 0 ? (damage * 100) / teamTotal : (pctFallback ?? 0));
    const bossHpPct = eliminated
      ? null
      : bossMaxHp && bossMaxHp > 0 && damage > 0
        ? Math.min(100, (damage * 100) / bossMaxHp)
        : (pctFallback ?? null);
    const dps = !eliminated && damage > 0 && bossElapsedSec && bossElapsedSec > 0 ? damage / bossElapsedSec : null;
    return {
      rank: idx + 1,
      seat,
      label: parsed ? seatLabel(seat, parsed) : `${seat}P`,
      isSelf: seat === selfSeat,
      damage,
      dps,
      sharePct,
      bossHpPct,
      sourceKind: eliminated ? 'none' : (sourceBySeat[seat] ?? 'none'),
      eliminated,
      elimRound,
    };
  });
  const teamDps = teamTotal > 0 && bossElapsedSec && bossElapsedSec > 0 ? teamTotal / bossElapsedSec : null;
  const hasRealBossHp = Boolean(defeated || hasServerTotals || (bossPool && parsed?.telemetry?.coverage && parsed.telemetry.coverage !== 'protocol'));
  const bossHp = defeated
    ? 0
    : hasServerTotals && bossMaxHp !== null
      ? Math.max(0, bossMaxHp - teamTotal)
      : hasRealBossHp
        ? (bossPool?.hp ?? bossMaxHp)
        : bossMaxHp;
  const hpPct = defeated
    ? 0
    : hasRealBossHp && bossHp !== null && bossMaxHp && bossMaxHp > 0
      ? Math.max(0, Math.min(100, Math.round((bossHp * 100) / bossMaxHp)))
      : null;
  const observedPct = bossMaxHp && bossMaxHp > 0 && teamTotal > 0
    ? Math.min(100, Math.round((teamTotal * 100) / bossMaxHp))
    : 0;
  const estRemainPct = defeated
    ? 0
    : hpPct !== null
      ? hpPct
      : bossMaxHp !== null && bossMaxHp > 0
        ? Math.max(4, 100 - observedPct)
        : null;
  const previewBoss = parsed?.preview.find(p => p.boss && (!bossRound || p.round === bossRound.number))
    ?? parsed?.preview.find(p => p.boss);
  const bossEnemyId = bossPool?.enemyId || bossLeader?.id || previewBoss?.id || '';
  const poolBossName = bossPool?.name && bossPool.name !== '本局首领' && bossPool.name !== '首领单位'
    ? bossPool.name
    : '';
  const parsedBossName = typeof parsed?.boss === 'string' && parsed.boss && !/^(?:enemy_|boss_)/i.test(parsed.boss)
    ? parsed.boss
    : '';
  const bossName = poolBossName || bossLeader?.name || parsedBossName || previewBoss?.name || '本局首领';
  return {
    rows,
    teamTotal,
    teamDps,
    bossHp,
    bossMaxHp,
    hpPct,
    observedPct,
    estRemainPct,
    defeated,
    hasServerTotals,
    selfUplinkTotal,
    bossEnemyId,
    bossName,
  };
}

/**
 * 与主站四席条严格同源：使用 roundMetrics 读取漏兜与 skippedCosts 估算，全员漏怪且未进协防时计为未兜住逃逸。
 */
export function buildHudLeakData({
  parsed,
  leakCumulative,
  leakSelectedRound,
  soloMode,
  selfSeat,
}: {
  parsed: BattleReport | null;
  leakCumulative: boolean;
  leakSelectedRound: number;
  soloMode: boolean;
  selfSeat: number | null;
}) {
  if (!parsed) {
    return { cards: [] as SeatLeakCard[], enemies: [] as EnemyOutcome[], totalLeaks: 0, totalAssisted: 0, totalEscaped: 0 };
  }
  const seats = soloMode ? ([1] as const) : REPORT_SEATS;
  const targetRounds = leakCumulative
    ? parsed.rounds
    : parsed.rounds.filter(r => r.number === leakSelectedRound);

  const leakedMap: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const assistedMap: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const coveredMap: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const escapedMap: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const qualitiesMap: Record<number, LaneQuality[]> = { 1: [], 2: [], 3: [], 4: [] };
  const rawEnemies: EnemyOutcome[] = [];

  for (const r of targetRounds) {
    const aliveSeats = seats.filter(id => {
      const el = parsed.eliminated[id];
      return el === undefined || r.number <= el;
    });
    const isAllLeakedSkipped = r.allPlayersLeaked || (
      r.assistsStatus === 'skipped'
      && aliveSeats.length > 0
      && aliveSeats.every(id => (roundMetrics(r, id, parsed.self)[0]?.value ?? 0) > 0)
    );
    for (const s of seats) {
      const elim = parsed.eliminated[s];
      if (elim !== undefined && r.number > elim) continue;
      const [lk, as] = roundMetrics(r, s, parsed.self);
      const l = lk?.value ?? 0;
      const a = as?.value ?? 0;
      if (lk?.quality) qualitiesMap[s].push(lk.quality);
      const pairCovered = r.assistPairs.reduce((sum, pair) => sum + (pair.owner === s ? pair.count : 0), 0);
      const rawEsc = r.uncoveredLeaks[s];
      // 与主站 SeatTelemetryStrip 及导出汇总严格同源：以 roundMetrics 本路真实漏怪数为准，
      // 严禁用多路 assistPairs 配对和二次抬高单回合漏怪数。
      const effLeak = l;
      const esc = isAllLeakedSkipped && rawEsc === undefined
        ? effLeak
        : Math.min(effLeak, rawEsc ?? 0);
      const maxCov = Math.max(0, effLeak - esc);
      const cov = isAllLeakedSkipped && rawEsc === undefined
        ? 0
        : r.uncoveredStatus && r.uncoveredStatus !== 'unknown'
          ? maxCov
          : Math.min(maxCov, pairCovered);
      leakedMap[s] += effLeak;
      assistedMap[s] += a;
      coveredMap[s] += cov;
      escapedMap[s] += esc;
    }
    rawEnemies.push(...collectRoundLeakedEnemies(r, parsed));
  }

  const cards: SeatLeakCard[] = seats.map(seat => {
    const qs = qualitiesMap[seat];
    const leakQuality: LaneQuality = qs.includes('estimated')
      ? 'estimated'
      : qs.includes('minimum')
        ? 'minimum'
        : qs.includes('partial')
          ? 'partial'
          : undefined;
    return {
      seat,
      label: seatLabel(seat, parsed),
      isSelf: seat === selfSeat,
      hp: parsed.hp[seat],
      shopLevel: parsed.lineups[seat]?.shopLevel ?? null,
      elimRound: parsed.eliminated[seat],
      eliminated: parsed.eliminated[seat] !== undefined,
      leaked: leakedMap[seat],
      leakQuality,
      assisted: assistedMap[seat],
      covered: coveredMap[seat],
      escaped: escapedMap[seat],
      bonds: visibleSeatCovenants(parsed.lineups[seat], parsed.deckPool, 3),
    };
  });

  return {
    cards,
    enemies: groupEnemyOutcomes(rawEnemies).slice(0, 6),
    totalLeaks: seats.reduce((sum, s) => sum + leakedMap[s], 0),
    totalAssisted: seats.reduce((sum, s) => sum + assistedMap[s], 0),
    totalEscaped: seats.reduce((sum, s) => sum + escapedMap[s], 0),
  };
}

export interface HudMiniTrackedOp {
  name: string;
  remaining: number;
  oddsText?: string;
}

export interface HudMiniNextWave {
  round: number;
  enemies: Array<{ name: string; count: number | null; boss?: boolean }>;
}

/**
 * 构建折叠态 30px 单行迷你条的核心摘要，完整覆盖 Boss 战、多人漏兜、常规牌池/出怪与待机全部阶段。
 */
export function buildHudMiniSummary({
  hasReport,
  effectiveTab,
  isBossContext,
  soloMode,
  isLiteBrand,
  roundNo,
  liveShopLevel,
  selfSeat,
  selfHp,
  compTitle,
  bossRoundNo,
  bossElapsedSec,
  bossTeamData,
  topOp,
  telemetry,
  telemetryTeamTotal,
  leakData,
  leakCumulative,
  leakSelectedRound,
  trackedOps,
  nextWave,
}: {
  hasReport: boolean;
  effectiveTab: 'intel' | 'leak' | 'dps';
  isBossContext: boolean;
  soloMode: boolean;
  isLiteBrand: boolean;
  roundNo: number;
  liveShopLevel: number | null;
  selfSeat: number | null;
  selfHp?: number;
  compTitle?: string;
  bossRoundNo: number;
  bossElapsedSec: number | null;
  bossTeamData: ReturnType<typeof buildHudBossTeamData>;
  topOp?: { name: string; damage: number; share: number } | null;
  telemetry?: CombatTelemetrySnapshot | null;
  telemetryTeamTotal?: number | null;
  leakData: ReturnType<typeof buildHudLeakData>;
  leakCumulative: boolean;
  leakSelectedRound: number;
  trackedOps: HudMiniTrackedOp[];
  nextWave?: HudMiniNextWave | null;
}): HudMiniSummary {
  if (!hasReport) {
    const segments: HudMiniSummarySegment[] = [
      { key: 'brand', value: isLiteBrand ? 'LITE HUD' : 'PRTS HUD', tone: 'brand' },
      { key: 'wait', value: '等待对局信号', tone: 'muted' },
    ];
    if (compTitle?.trim()) {
      segments.push({ key: 'comp', prefix: '跟打', value: compTitle.trim(), tone: 'gold', shrink: true });
    }
    return { stage: 'idle', tone: 'idle', segments };
  }

  // 1. Boss 阶段：精准对齐效果图「BOSS 1,620万 | 总伤害 704.3万 | 00:38 | #1 玩家名 (43.1%)」
  if (effectiveTab === 'dps' || (isBossContext && effectiveTab !== 'leak')) {
    const segments: HudMiniSummarySegment[] = [];
    if (bossTeamData.defeated) {
      segments.push({ key: 'boss', value: 'BOSS 已击破', tone: 'green' });
    } else {
      const hpVal = bossTeamData.bossHp !== null && bossTeamData.bossHp > 0
        ? bossTeamData.bossHp
        : (bossTeamData.bossMaxHp ?? 0);
      segments.push({
        key: 'boss',
        value: hpVal > 0 ? `BOSS ${formatHudCnNumber(hpVal)}` : `R${String(bossRoundNo).padStart(2, '0')} BOSS`,
        tone: 'danger',
      });
    }

    const teleOps = (telemetry?.operators ?? [])
      .filter(o => o.totalDamage > 0 && !isNonOperatorEnvRow(o.charId, o.name))
      .sort((a, b) => b.totalDamage - a.totalDamage);
    const teleOpsSum = teleOps.reduce((sum, o) => sum + o.totalDamage, 0);
    const explicitTeleTotal = telemetryTeamTotal !== undefined && telemetryTeamTotal !== null
      && Number.isFinite(telemetryTeamTotal) && telemetryTeamTotal > 0
      ? telemetryTeamTotal
      : 0;
    const snapTeleTotal = telemetry && Number.isFinite(telemetry.teamTotalDamage) && telemetry.teamTotalDamage > 0
      ? telemetry.teamTotalDamage
      : 0;
    const liveTelemetryTotal = Math.max(explicitTeleTotal, snapTeleTotal, teleOpsSum);

    // 优先读取回合 Boss 团队总伤，其次实时遥测团队总伤；严禁回退拿单干员 topOp.damage 冒充全队总伤。
    const totalDmg = bossTeamData.teamTotal > 0
      ? bossTeamData.teamTotal
      : liveTelemetryTotal;
    segments.push({
      key: 'total',
      prefix: soloMode ? '输出' : '总伤害',
      value: formatHudCnNumber(totalDmg),
      tone: 'gold',
    });

    const elapsedText = fmtMiniMmSs(bossElapsedSec);
    segments.push({
      key: 'clock',
      value: elapsedText || `R${String(bossRoundNo).padStart(2, '0')}`,
      tone: 'white',
    });

    const formatShareSuffix = (pct: number): string | undefined => {
      if (!Number.isFinite(pct) || pct <= 0) return undefined;
      const formatted = pct.toFixed(1);
      return formatted === '0.0' ? undefined : `(${formatted}%)`;
    };
    const resolvedTopOp = topOp && topOp.damage > 0
      ? topOp
      : teleOps[0]
        ? { name: teleOps[0].name, damage: teleOps[0].totalDamage, share: teleOps[0].shareRatio }
        : null;

    if (soloMode && resolvedTopOp) {
      const pctVal = totalDmg > 0 ? (resolvedTopOp.damage * 100) / totalDmg : 0;
      segments.push({
        key: 'self',
        value: `#1 ${resolvedTopOp.name}`,
        suffix: formatShareSuffix(pctVal),
        tone: 'gold',
        shrink: true,
      });
    } else {
      const activeSeatRow = bossTeamData.rows.find(r => !r.eliminated && r.isSelf && (r.damage > 0 || r.sharePct > 0))
        ?? bossTeamData.rows.find(r => !r.eliminated && (r.damage > 0 || r.sharePct > 0));
      if (activeSeatRow) {
        let pctVal = Number.isFinite(activeSeatRow.sharePct) ? activeSeatRow.sharePct : 0;
        if (pctVal <= 0 && activeSeatRow.damage > 0 && totalDmg > 0) {
          pctVal = (activeSeatRow.damage * 100) / totalDmg;
        }
        segments.push({
          key: 'self',
          value: `#${activeSeatRow.rank} ${activeSeatRow.label}`,
          suffix: formatShareSuffix(pctVal),
          tone: 'gold',
          shrink: true,
        });
      } else {
        const teleSeatDamage = new Map<number, number>();
        for (const op of teleOps) {
          if (op.seat !== null) {
            teleSeatDamage.set(op.seat, (teleSeatDamage.get(op.seat) ?? 0) + op.totalDamage);
          }
        }
        if (!soloMode && teleSeatDamage.size >= 2 && liveTelemetryTotal > 0) {
          const rankedSeats = [...teleSeatDamage.entries()]
            .sort((a, b) => b[1] - a[1] || a[0] - b[0])
            .map(([seat, damage], idx) => ({ seat, damage, rank: idx + 1 }));
          const chosen = (selfSeat !== null ? rankedSeats.find(s => s.seat === selfSeat) : undefined) ?? rankedSeats[0];
          const label = bossTeamData.rows.find(r => r.seat === chosen.seat)?.label ?? `${chosen.seat}号`;
          const pctVal = (chosen.damage * 100) / liveTelemetryTotal;
          segments.push({
            key: 'self',
            value: `#${chosen.rank} ${label}`,
            suffix: formatShareSuffix(pctVal),
            tone: 'gold',
            shrink: true,
          });
        } else if (resolvedTopOp) {
          const pctVal = liveTelemetryTotal > 0 ? (resolvedTopOp.damage * 100) / liveTelemetryTotal : 0;
          segments.push({
            key: 'self',
            value: `#1 ${resolvedTopOp.name}`,
            suffix: formatShareSuffix(pctVal),
            tone: 'gold',
            shrink: true,
          });
        } else {
          const fallbackRow = bossTeamData.rows.find(r => !r.eliminated && r.isSelf)
            ?? bossTeamData.rows.find(r => !r.eliminated)
            ?? bossTeamData.rows[0];
          if (fallbackRow) {
            segments.push({
              key: 'self',
              value: `#${fallbackRow.rank} ${fallbackRow.label}`,
              tone: 'gold',
              shrink: true,
            });
          }
        }
      }
    }

    return { stage: 'boss', tone: 'boss', segments };
  }

  // 2. 漏兜阶段（多人协作漏怪/协防/盟约监控）
  if (effectiveTab === 'leak' && !soloMode) {
    const hasAlert = leakData.totalEscaped > 0 || leakData.totalLeaks > 0;
    const roundBadge = leakCumulative
      ? `R1-${String(roundNo).padStart(2, '0')}`
      : `R${String(leakSelectedRound).padStart(2, '0')}`;
    const selfCard = leakData.cards.find(c => c.isSelf) ?? leakData.cards.find(c => c.seat === selfSeat) ?? leakData.cards[0];
    const segments: HudMiniSummarySegment[] = [
      {
        key: 'round',
        value: liveShopLevel ? `${roundBadge}·${liveShopLevel}本` : roundBadge,
        tone: hasAlert ? 'danger' : 'cyan',
      },
      leakData.totalEscaped > 0
        ? { key: 'leak', prefix: '逃', value: `${leakData.totalEscaped}`, suffix: `漏${leakData.totalLeaks}`, tone: 'danger' }
        : leakData.totalLeaks > 0
          ? { key: 'leak', prefix: '漏', value: `${leakData.totalLeaks}`, suffix: `兜${leakData.totalAssisted}`, tone: 'gold' }
          : { key: 'leak', value: leakData.totalAssisted > 0 ? `零逃·兜${leakData.totalAssisted}` : '全员零逃', tone: 'green' },
    ];
    if (selfCard) {
      const hpPart = selfCard.hp !== undefined ? `♥${selfCard.hp}` : '';
      const selfStatus = selfCard.leaked > 0
        ? `漏${selfCard.leaked}`
        : selfCard.assisted > 0
          ? `兜${selfCard.assisted}`
          : '零漏';
      segments.push({
        key: 'self',
        value: [hpPart, selfStatus].filter(Boolean).join(' '),
        tone: 'white',
      });
      const topBonds = selfCard.bonds.shown.slice(0, 2).map(b => `${b.shortName || b.name}${b.count}`).join(' · ');
      const topEnemy = leakData.enemies[0];
      if (topEnemy) {
        segments.push({
          key: 'focus',
          value: `${topEnemy.name}×${topEnemy.count}`,
          tone: 'gold',
          shrink: true,
        });
      } else if (topBonds) {
        segments.push({
          key: 'focus',
          value: topBonds,
          tone: 'gold',
          shrink: true,
        });
      }
    }
    return {
      stage: 'leak',
      tone: hasAlert ? 'leak-alert' : 'leak-safe',
      segments,
    };
  }

  // 3. 常规情报阶段（回合/本数 + 生命 + 关键牌池余量/池空告警 + 下波出怪）
  const stageBadge = soloMode
    ? `SOLO·R${String(roundNo).padStart(2, '0')}`
    : `R${String(roundNo).padStart(2, '0')}${liveShopLevel ? `·${liveShopLevel}本` : ''}`;
  const segments: HudMiniSummarySegment[] = [
    { key: 'round', value: stageBadge, tone: 'brand' },
  ];

  const emptyOp = trackedOps.find(op => op.remaining === 0);
  if (emptyOp) {
    segments.push({
      key: 'pool',
      prefix: '池空',
      value: emptyOp.name,
      tone: 'danger',
    });
  } else if (trackedOps.length > 0) {
    const primary = trackedOps[0];
    segments.push({
      key: 'pool',
      value: `${primary.name} 余${primary.remaining}`,
      suffix: primary.oddsText ? `(${primary.oddsText})` : undefined,
      tone: 'gold',
    });
  } else if (compTitle?.trim()) {
    segments.push({
      key: 'comp',
      value: compTitle.trim(),
      tone: 'gold',
      shrink: true,
    });
  }

  if (selfHp !== undefined && Number.isFinite(selfHp)) {
    segments.push({
      key: 'hp',
      value: `♥${selfHp}`,
      tone: 'white',
    });
  }

  if (nextWave && nextWave.enemies.length > 0) {
    const lead = nextWave.enemies[0];
    const isBossEnemy = Boolean(lead.boss);
    segments.push({
      key: 'wave',
      prefix: `R${String(nextWave.round).padStart(2, '0')}`,
      value: lead.count ? `${lead.name}×${lead.count}` : lead.name,
      tone: isBossEnemy ? 'danger' : 'muted',
      shrink: true,
    });
  } else if (trackedOps.length > 1) {
    const second = trackedOps[1];
    segments.push({
      key: 'pool2',
      value: `${second.name} 余${second.remaining}`,
      suffix: second.oddsText ? `(${second.oddsText})` : undefined,
      tone: 'muted',
      shrink: true,
    });
  }

  return { stage: 'intel', tone: 'intel', segments };
}

export interface HudWaveItem {
  id: string;
  name: string;
  count: number | null;
  boss?: true;
}

export interface HudWaveRound {
  round: number;
  enemies: HudWaveItem[];
}

export interface HudWaveDisplayRow {
  key: string;
  kind: 'near';
  round: number;
  badgeText: string;
  isBossWave: boolean;
  isCurrent: boolean;
  wrapAll: boolean;
  maxItems: number;
  enemies: HudWaveItem[];
}

export interface HudWaveBossLeader {
  round?: number;
  id: string;
  name: string;
  portraitId?: string;
}

export function resolveHudChosenWaveRound({
  waveRounds,
  currentRound,
  isSettled,
}: {
  waveRounds: readonly number[];
  currentRound: number;
  isSettled: boolean;
}): number {
  const roundSet = new Set(waveRounds);
  if (isSettled && roundSet.has(currentRound + 1)) return currentRound + 1;
  if (roundSet.has(currentRound)) return currentRound;
  return waveRounds.find(r => r >= currentRound) ?? currentRound;
}

export function buildHudWavePlan(params: {
  allWaveRounds: HudWaveRound[];
  chosenRound: number;
  roundNo: number;
  scale: HudScale;
  hasGuideBanner: boolean;
  trackedOpCount: number;
  bossRounds?: number[];
  primaryLeader?: HudWaveBossLeader | null;
  hiddenLeader?: HudWaveBossLeader | null;
  leader14?: { id: string; name: string } | null;
  leader15?: { id: string; name: string; portraitId?: string } | null;
}): {
  enrichedWaves: HudWaveRound[];
  displayRows: HudWaveDisplayRow[];
  isEndgameExpanded: boolean;
} {
  const {
    allWaveRounds,
    chosenRound,
    roundNo,
    scale,
    hasGuideBanner,
    trackedOpCount,
    bossRounds,
    primaryLeader,
    hiddenLeader,
    leader14,
    leader15,
  } = params;

  const resolvedBossRounds = bossRounds && bossRounds.length > 0 ? bossRounds : [14, 15];
  const primaryBossRound = primaryLeader?.round ?? resolvedBossRounds[0] ?? 14;
  const primaryBoss: HudWaveBossLeader | null = primaryLeader ?? leader14 ?? null;
  const hiddenBossRound = hiddenLeader?.round ?? (resolvedBossRounds.length > 1 ? resolvedBossRounds[1] : null);
  const hiddenBoss: HudWaveBossLeader | null = resolvedBossRounds.length > 1 ? (hiddenLeader ?? leader15 ?? null) : null;
  const bossRoundSet = new Set(resolvedBossRounds);

  if (allWaveRounds.length === 0 && !primaryBoss && !hiddenBoss) {
    return { enrichedWaves: [], displayRows: [], isEndgameExpanded: false };
  }

  const byRound = new Map<number, HudWaveItem[]>();
  for (const w of allWaveRounds) {
    byRound.set(w.round, w.enemies.map(e => ({ ...e })));
  }

  if (primaryBoss) {
    const pid = primaryBoss.portraitId || primaryBoss.id;
    const rows = byRound.get(primaryBossRound) ?? [];
    const hasBoss = rows.some(e => e.id === pid || e.id === primaryBoss.id || e.name === primaryBoss.name);
    if (!hasBoss) {
      rows.unshift({ id: pid, name: primaryBoss.name, count: 1, boss: true });
    } else {
      for (const e of rows) {
        if (e.id === pid || e.id === primaryBoss.id || e.name === primaryBoss.name) e.boss = true;
      }
    }
    byRound.set(primaryBossRound, rows);
  }

  if (hiddenBoss && hiddenBossRound !== null) {
    const pid = hiddenBoss.portraitId || hiddenBoss.id;
    const rows = byRound.get(hiddenBossRound) ?? [];
    const hasBoss = rows.some(e => e.id === pid || e.id === hiddenBoss.id || e.name === hiddenBoss.name);
    if (!hasBoss) {
      rows.unshift({ id: pid, name: hiddenBoss.name, count: 1, boss: true });
    } else {
      for (const e of rows) {
        if (e.id === pid || e.id === hiddenBoss.id || e.name === hiddenBoss.name) e.boss = true;
      }
    }
    byRound.set(hiddenBossRound, rows);
  }

  const enrichedWaves: HudWaveRound[] = [...byRound.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([round, enemies]) => ({
      round,
      enemies: [...enemies].sort(
        (a, b) => Number(Boolean(b.boss)) - Number(Boolean(a.boss)) || (b.count ?? 0) - (a.count ?? 0),
      ),
    }));

  const upcoming = enrichedWaves.filter(w => w.round >= chosenRound);
  const activeUpcoming = upcoming.length > 0 ? upcoming : enrichedWaves.slice(-2);

  const rowMaxItems = HUD_WAVE_ROW_MAX_ITEMS[scale] ?? HUD_WAVE_ROW_MAX_ITEMS.md;

  // 残局态（仅剩 ≤ 2 波）：仅当单波且上方有留白时允许适度折行（最多约 2 行），其余单行防滚轮
  if (activeUpcoming.length <= 2) {
    const allowWrap = activeUpcoming.length === 1 && (!hasGuideBanner || trackedOpCount <= 2);
    const wrapMaxItems = scale === 'sm' ? 6 : 8;
    const displayRows: HudWaveDisplayRow[] = activeUpcoming.map((w, idx) => {
      const isBossWave = bossRoundSet.has(w.round) || w.enemies.some(e => e.boss);
      const isCurrent = w.round === roundNo;
      const prefix = idx === 0 ? (w.round > roundNo ? '下R' : '本R') : '预R';
      return {
        key: `endgame-${w.round}`,
        kind: 'near',
        round: w.round,
        badgeText: `${prefix}${String(w.round).padStart(2, '0')}`,
        isBossWave,
        isCurrent,
        wrapAll: allowWrap,
        maxItems: allowWrap ? wrapMaxItems : rowMaxItems,
        enemies: w.enemies,
      };
    });
    return { enrichedWaves, displayRows, isEndgameExpanded: allowWrap };
  }

  // 常规道中态：上方存在跟打条+牌池，或小窗牌池满载(>2)时固定 2 近波；其余情况展示近 3 波
  const compactMidBudget = (hasGuideBanner && trackedOpCount > 0) || (scale === 'sm' && trackedOpCount > 2);
  const nearBudget = compactMidBudget ? 2 : 3;

  const nearWaves = activeUpcoming.slice(0, nearBudget);
  const displayRows: HudWaveDisplayRow[] = nearWaves.map((w, idx) => {
    const isBossWave = bossRoundSet.has(w.round) || w.enemies.some(e => e.boss);
    const isCurrent = w.round === roundNo;
    const prefix = idx === 0 ? (w.round > roundNo ? '下R' : '本R') : '预R';
    return {
      key: `near-${w.round}`,
      kind: 'near',
      round: w.round,
      badgeText: `${prefix}${String(w.round).padStart(2, '0')}`,
      isBossWave,
      isCurrent,
      wrapAll: false,
      maxItems: rowMaxItems,
      enemies: w.enemies,
    };
  });

  return { enrichedWaves, displayRows, isEndgameExpanded: false };
}

export interface RawOfficialOpHit {
  seat: number;
  identifier: number;
  charId?: string;
  operatorName?: string;
  damage: number;
}

export function mergeProtocolBossOperatorRows(params: {
  officialHits: RawOfficialOpHit[];
  uplinkHits: RawOfficialOpHit[];
  bossHp: number | null;
  normalizeName: (raw: string) => string;
  resolveOwner: (seat: number) => string | undefined;
  selfSeat: number | null;
}): Array<{
  key: string;
  seat: number;
  identifier: number;
  charId: string;
  name: string;
  owner?: string;
  isSelf: boolean;
  damage: number;
  dps: null;
  share: number;
  bossHpPct: number | null;
}> {
  const { officialHits, uplinkHits, bossHp, normalizeName, resolveOwner, selfSeat } = params;
  const merged: Array<{
    key: string;
    seat: number;
    identifier: number;
    charId: string;
    name: string;
    damage: number;
  }> = [];

  const isEnvHit = (h: RawOfficialOpHit) =>
    h.identifier < 0
    || h.charId === '__env__'
    || h.operatorName === '灼燃/策略效果'
    || h.operatorName === '非单卡/同步伤害';

  const sortedOfficial = [...officialHits]
    .filter(h => h.damage > 0 && !isEnvHit(h))
    .sort((a, b) => b.damage - a.damage);
  sortedOfficial.forEach((h, idx) => {
    const rawName = h.operatorName || `干员 #${h.identifier}`;
    const name = normalizeName(rawName) || rawName;
    merged.push({
      key: `official:${idx}:${h.seat}:${h.identifier}`,
      seat: h.seat,
      identifier: h.identifier,
      charId: h.charId || '',
      name,
      damage: h.damage,
    });
  });

  // 按棋盘实例粒度聚合上行伤害（h.identifier 为 instId；officialHits.identifier 为 chessId 模板编号，严禁跨命名空间判等）。
  // attacker < 0 / __env__ 既可能是本地场地策略伤，也可能是异侧分场队友整队同步扣血，绝不进入单卡排行（仍计入 4 人总伤）。
  const officialCount = merged.length;
  const isSlotPlaceholder = (s: string) => /^干员\s*#/.test(s);
  const isUnresolvedPlaceholder = (s: string) =>
    isSlotPlaceholder(s) || /^自选外援（\d+本#\d+）$/.test(s) || /^chess_char_\d+_diy\d+/i.test(s);
  const uplinkAgg = new Map<string, { seat: number; identifier: number; charId: string; name: string; damage: number }>();
  for (const h of uplinkHits) {
    if (h.damage <= 0 || isEnvHit(h)) continue;
    const rawName = h.operatorName || `干员 #${h.identifier}`;
    const name = normalizeName(rawName) || rawName;
    const charId = h.charId || '';
    const aggKey = h.identifier > 0
      ? `${h.seat}:inst:${h.identifier}`
      : `${h.seat}:char:${charId || name}`;
    const prev = uplinkAgg.get(aggKey);
    if (!prev) {
      uplinkAgg.set(aggKey, {
        seat: h.seat,
        identifier: h.identifier,
        charId,
        name,
        damage: h.damage,
      });
    } else {
      prev.damage += h.damage;
      if (!prev.charId && charId) prev.charId = charId;
      if (isSlotPlaceholder(prev.name) && !isSlotPlaceholder(name)) prev.name = name;
    }
  }

  const stripQuoteChars = (s: string) => s.replace(/[“”"]/g, '');
  const sortedUplink = [...uplinkAgg.entries()].sort((a, b) => b[1].damage - a[1].damage);
  const consumedOfficialIdx = new Set<number>();
  const matchedUplinkIdx = new Set<number>();

  // Pass 1: 精确按 charId 或非占位名称对齐官方前 3，防止未解析占位行抢占已具名干员的槽位
  for (let uIdx = 0; uIdx < sortedUplink.length; uIdx++) {
    const [, up] = sortedUplink[uIdx];
    const dupIdx = merged.findIndex((m, idx) => {
      if (idx >= officialCount || consumedOfficialIdx.has(idx)) return false;
      if (m.seat !== up.seat) return false;
      if (up.charId && m.charId) return m.charId === up.charId;
      return !isSlotPlaceholder(m.name) && !isSlotPlaceholder(up.name) && stripQuoteChars(m.name) === stripQuoteChars(up.name);
    });
    if (dupIdx >= 0) {
      consumedOfficialIdx.add(dupIdx);
      matchedUplinkIdx.add(uIdx);
      if (up.damage > merged[dupIdx].damage) {
        merged[dupIdx].damage = up.damage;
      }
    }
  }

  // Pass 2: 仅对缺少 charId 且为未解析占位名的上行行做兜底去重，避免同席位双计且绝不误并具名不同干员
  const officialCountBySeat = new Map<number, number>();
  for (let idx = 0; idx < officialCount; idx++) {
    const m = merged[idx];
    officialCountBySeat.set(m.seat, (officialCountBySeat.get(m.seat) ?? 0) + 1);
  }
  for (let uIdx = 0; uIdx < sortedUplink.length; uIdx++) {
    if (matchedUplinkIdx.has(uIdx)) continue;
    const [aggKey, up] = sortedUplink[uIdx];
    let dupIdx = -1;
    if (!up.charId && isUnresolvedPlaceholder(up.name)) {
      const unconsumedOnSeat: number[] = [];
      for (let idx = 0; idx < officialCount; idx++) {
        if (consumedOfficialIdx.has(idx)) continue;
        const m = merged[idx];
        if (m.seat !== up.seat) continue;
        unconsumedOnSeat.push(idx);
      }
      if (unconsumedOnSeat.length > 0) {
        const closeMatch = unconsumedOnSeat.find(idx =>
          Math.abs(up.damage - merged[idx].damage) <= Math.max(1000, merged[idx].damage * 0.05),
        );
        if (closeMatch !== undefined) {
          dupIdx = closeMatch;
        } else if (
          officialCountBySeat.get(up.seat) === 1
          && unconsumedOnSeat.length === 1
          && up.damage >= merged[unconsumedOnSeat[0]].damage * 0.5
        ) {
          dupIdx = unconsumedOnSeat[0];
        }
      }
    }
    if (dupIdx >= 0) {
      consumedOfficialIdx.add(dupIdx);
      if (up.damage > merged[dupIdx].damage) {
        merged[dupIdx].damage = up.damage;
      }
      continue;
    }
    merged.push({
      key: `uplink:${aggKey}`,
      seat: up.seat,
      identifier: up.identifier,
      charId: up.charId,
      name: up.name,
      damage: up.damage,
    });
  }

  merged.sort((a, b) => b.damage - a.damage);
  const total = merged.reduce((s, r) => s + r.damage, 0);
  const refHp = bossHp && bossHp > 0 ? bossHp : null;

  return merged.map(r => ({
    key: r.key,
    seat: r.seat,
    identifier: r.identifier,
    charId: r.charId,
    name: r.name,
    owner: resolveOwner(r.seat),
    isSelf: selfSeat !== null && r.seat === selfSeat,
    damage: r.damage,
    dps: null,
    share: total > 0 ? r.damage / total : 0,
    bossHpPct: refHp ? Math.min(100, (r.damage * 100) / refHp) : null,
  }));
}

export function isHudPointInsideRect(
  clientX: number,
  clientY: number,
  rect: { left: number; right: number; top: number; bottom: number; width: number; height: number } | null | undefined,
  pad = 1,
): boolean {
  if (!rect || rect.width <= 0 || rect.height <= 0 || !Number.isFinite(clientX) || !Number.isFinite(clientY)) {
    return false;
  }
  return clientX >= rect.left - pad
    && clientX <= rect.right + pad
    && clientY >= rect.top - pad
    && clientY <= rect.bottom + pad;
}

export function resolveHudLegacySyncLockTransition(params: {
  nextLocked: boolean;
  autoPassthrough: boolean;
  manualLocked: boolean;
  inFlightAutoLockCount: number;
  confirmedAutoLockOnMain?: boolean;
}): {
  action: 'keep' | 'reassert-auto-lock' | 'promote-manual-lock' | 'clear-manual-lock' | 'enter-manual-lock';
  manualLocked: boolean;
  autoPassthrough: boolean;
} {
  if (params.inFlightAutoLockCount > 0) {
    return { action: 'keep', manualLocked: params.manualLocked, autoPassthrough: params.autoPassthrough };
  }
  if (!params.nextLocked && params.autoPassthrough && !params.manualLocked) {
    if (params.confirmedAutoLockOnMain === false) {
      return { action: 'reassert-auto-lock', manualLocked: false, autoPassthrough: true };
    }
    return { action: 'promote-manual-lock', manualLocked: true, autoPassthrough: false };
  }
  if (!params.nextLocked && params.manualLocked) {
    return { action: 'clear-manual-lock', manualLocked: false, autoPassthrough: false };
  }
  if (params.nextLocked && !params.autoPassthrough && !params.manualLocked) {
    return { action: 'enter-manual-lock', manualLocked: true, autoPassthrough: false };
  }
  return { action: 'keep', manualLocked: params.manualLocked, autoPassthrough: params.autoPassthrough };
}
