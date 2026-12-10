// 青逝痕 Tenkinoko 制作
import { REPORT_SEATS, type BattleReport } from './battleReportData';
import { isArchivedBattleReport } from './battleReports';
import { normalizeOperatorName } from './covenantBonds';
import { computeOperatorOdds } from './deckPoolMath';

export type DeckPoolAlertSeverity = 'empty' | 'scarce';

export interface DeckPoolAlertPeer {
  seat: number;
  name: string;
  count: number;
}

export interface DeckPoolAlertItem {
  charId: string;
  name: string;
  tier: number;
  severity: DeckPoolAlertSeverity;
  remaining: number;
  totalCopies: number;
  perRollProb: number;
  fiveRollProb: number;
  expectedRolls: number | null;
  selfOwned: number;
  peers: DeckPoolAlertPeer[];
  reason: 'chase-gold' | 'target';
  ribbonLabel: string;
  detailLabel: string;
}

export interface ChaseGoldTargetsResult {
  chaseGold: Set<string>;
  ownedGolden: Set<string>;
}

function resolveSelfSeat(report: BattleReport | null): number | null {
  if (!report) return null;
  return report.self ?? (report.deckPool?.isSingle ? 1 : null);
}

function collectBoardNormalMaps(report: BattleReport | null): {
  byChar: Map<string, number>;
  byName: Map<string, number>;
  namesByChar: Map<string, string>;
  charsByName: Map<string, string>;
  ownedGolden: Set<string>;
} {
  const byChar = new Map<string, number>();
  const byName = new Map<string, number>();
  const namesByChar = new Map<string, string>();
  const charsByName = new Map<string, string>();
  const ownedGolden = new Set<string>();

  const selfSeat = resolveSelfSeat(report);
  const lineup = selfSeat !== null ? report?.lineups[selfSeat] : undefined;
  if (!lineup) {
    return { byChar, byName, namesByChar, charsByName, ownedGolden };
  }

  for (const unit of [...(lineup.deployed ?? []), ...(lineup.bench ?? [])]) {
    const cid = unit.charId?.trim() || '';
    const norm = normalizeOperatorName(unit.name);
    if (unit.isGolden) {
      if (cid) ownedGolden.add(cid);
      if (norm) ownedGolden.add(norm);
      continue;
    }
    if (cid) {
      byChar.set(cid, (byChar.get(cid) ?? 0) + 1);
      if (norm && !namesByChar.has(cid)) namesByChar.set(cid, norm);
    }
    if (norm) {
      byName.set(norm, (byName.get(norm) ?? 0) + 1);
      if (cid && !charsByName.has(norm)) charsByName.set(norm, cid);
    }
  }

  return { byChar, byName, namesByChar, charsByName, ownedGolden };
}

/**
 * 扫描本机席位场上/备战席的非金普通卡持有张数（>=2 纳入追金目标）与已合精锐金卡集合。
 */
export function collectChaseGoldTargets(report: BattleReport | null): ChaseGoldTargetsResult {
  const { byChar, byName, namesByChar, charsByName, ownedGolden } = collectBoardNormalMaps(report);
  const chaseGold = new Set<string>();

  for (const [cid, count] of byChar) {
    if (count >= 2) {
      chaseGold.add(cid);
      const norm = namesByChar.get(cid);
      if (norm) chaseGold.add(norm);
    }
  }
  for (const [norm, count] of byName) {
    if (count >= 2) {
      chaseGold.add(norm);
      const cid = charsByName.get(norm);
      if (cid) chaseGold.add(cid);
    }
  }

  return { chaseGold, ownedGolden };
}

/**
 * 单一真源公共牌库告警引擎：
 * 仅在实时对局备战期（prep / special_prep）且存在目标剩余 <= 1 时返回告警；
 * 牌池充裕（remaining >= 2）、非备战期或非实时回放一律返回空数组，保持零打扰。
 */
export function computeDeckPoolAlerts(input: {
  report: BattleReport | null;
  live?: boolean;
  targetKeys?: Iterable<string>;
  isLiteBrand?: boolean;
}): DeckPoolAlertItem[] {
  const { report, live, targetKeys, isLiteBrand = false } = input;
  if (!report || !report.deckPool || !live || isArchivedBattleReport(report)) {
    return [];
  }

  const latestRound = report.rounds.at(-1);
  const phase = (report.livePhase || latestRound?.phase || '').toLowerCase();
  if (phase !== 'prep' && phase !== 'special_prep') {
    return [];
  }

  const selfSeat = resolveSelfSeat(report);
  const selfLineup = selfSeat !== null ? report.lineups[selfSeat] : undefined;
  const liveShopLevel = (selfSeat !== null
    ? (Math.max(selfLineup?.shopLevel ?? 0, report.shopLevels?.[selfSeat] ?? 0) || undefined)
    : undefined)
    ?? Object.values(report.lineups ?? {}).find(l => l.shopLevel)?.shopLevel
    ?? 1;

  const { byChar, byName, ownedGolden } = collectBoardNormalMaps(report);
  const { chaseGold } = collectChaseGoldTargets(report);

  const normalizedTargets = new Set<string>();
  if (!isLiteBrand && targetKeys) {
    for (const raw of targetKeys) {
      if (typeof raw !== 'string') continue;
      const trimmed = raw.trim();
      if (!trimmed) continue;
      normalizedTargets.add(trimmed);
      const norm = normalizeOperatorName(trimmed);
      if (norm) normalizedTargets.add(norm);
    }
  }

  const alerts: DeckPoolAlertItem[] = [];

  for (const op of report.deckPool.operators) {
    const normName = normalizeOperatorName(op.name);
    const isChaseGold = chaseGold.has(op.charId) || (normName ? chaseGold.has(normName) : false);
    const isTarget = !isLiteBrand && (
      normalizedTargets.has(op.charId)
      || normalizedTargets.has(op.name)
      || (normName ? normalizedTargets.has(normName) : false)
    );

    if (!isChaseGold && !isTarget) continue;

    const isOwnedGolden = ownedGolden.has(op.charId) || (normName ? ownedGolden.has(normName) : false);
    if (!isChaseGold && isOwnedGolden) continue;

    const odds = computeOperatorOdds(report.deckPool, op, liveShopLevel);
    if (!odds.unlocked) continue;
    if (op.remaining >= 2) continue;

    const remaining = Math.max(0, op.remaining);
    const severity: DeckPoolAlertSeverity = remaining === 0 ? 'empty' : 'scarce';
    const peers: DeckPoolAlertPeer[] = REPORT_SEATS
      .filter(s => s !== selfSeat && (op.takenBy[s] ?? 0) > 0)
      .map(s => ({
        seat: s,
        name: report.names[s]?.trim() || `${s}席`,
        count: op.takenBy[s]!,
      }));

    const boardNormalCount = Math.max(
      byChar.get(op.charId) ?? 0,
      normName ? (byName.get(normName) ?? 0) : 0,
    );
    const selfOwned = Math.max(
      selfSeat !== null ? (op.takenBy[selfSeat] ?? 0) : 0,
      boardNormalCount,
    );

    const pct = (odds.perRollProb * 100).toFixed(1);
    const fivePct = (odds.fiveRollProb * 100).toFixed(1);
    const peersText = peers.map(p => `${p.name}×${p.count}`).join('、');

    const ribbonLabel = severity === 'empty'
      ? `✕ ${op.name} 库空(0/${op.totalCopies})`
      : `⚠ ${op.name} 告急(余1/${op.totalCopies} · ${pct}%)`;

    const detailLabel = severity === 'empty'
      ? `${op.name} 公共池已空 (0/${op.totalCopies})${peersText ? ` · 队友持有 ${peersText}` : ''} · 建议停 D`
      : `${op.name} 牌池告急 (余1/${op.totalCopies} · 单刷 ${pct}% / 5刷 ${fivePct}%)${peersText ? ` · 队友持有 ${peersText}` : ''} · 注意防抢完`;

    alerts.push({
      charId: op.charId,
      name: op.name,
      tier: op.tier,
      severity,
      remaining,
      totalCopies: op.totalCopies,
      perRollProb: odds.perRollProb,
      fiveRollProb: odds.fiveRollProb,
      expectedRolls: odds.expectedRolls,
      selfOwned,
      peers,
      reason: isChaseGold ? 'chase-gold' : 'target',
      ribbonLabel,
      detailLabel,
    });
  }

  alerts.sort((a, b) => {
    const sevDiff = (a.severity === 'empty' ? 0 : 1) - (b.severity === 'empty' ? 0 : 1);
    if (sevDiff !== 0) return sevDiff;
    if (b.tier !== a.tier) return b.tier - a.tier;
    const reasonDiff = (a.reason === 'chase-gold' ? 0 : 1) - (b.reason === 'chase-gold' ? 0 : 1);
    if (reasonDiff !== 0) return reasonDiff;
    return a.name.localeCompare(b.name, 'zh-Hans-CN');
  });

  return alerts;
}
