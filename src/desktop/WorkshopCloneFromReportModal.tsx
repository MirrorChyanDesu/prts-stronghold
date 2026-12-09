// 青逝痕 Tenkinoko 制作
import { useMemo, useState } from 'react';
import { ArrowRight, Check, MapPin, Save, ShieldCheck, Sparkles, Trophy, Users } from 'lucide-react';
import { getActiveSeasonCatalog, type SeasonCatalog } from '../data/seasonCatalog';
import { formatModuleBadgeLabel, resolveUniequipModule, toWorkshopModuleCode } from '../data/uniequipModuleMap';
import {
  decodePiecePosition,
  isHiddenBossRound,
  mapStageIdToBattlefieldId,
  reportBossRounds,
  REPORT_SEATS,
  type BattleReport,
  type CompactRoundDeployedUnit,
  type CompactRoundSeatLineup,
} from './battleReportData';
import { computeBossAttribution } from './bossAttribution';
import { seatDisplayText } from './BattleReportPanels';
import { CompactOperatorBadge } from './BattleReportTelemetry';
import { formatTelemetryTotal, isSoloMode, type PieceUnit, type SeatLineup } from './combatTelemetry';
import { formatCovenantChipLabel, normalizeOperatorName, visibleSeatCovenants } from './covenantBonds';
import { DesktopDialog } from './DesktopDialog';
import {
  computeLineupAlliances,
  isActivatedAlliance,
  isTileDeployable,
  resolveCatalogMap,
  validateWorkshopLineup,
  type WorkshopAlliance,
  type WorkshopDifficulty,
  type WorkshopFormation,
  type WorkshopLineup,
  type WorkshopPlacement,
  type WorkshopRound,
  type WorkshopStage,
  type WorkshopUnit,
  type WorkshopUnitElite,
} from './lineupWorkshopModel';
import { upsertSavedWorkshopLineup } from './lineupWorkshopStorage';

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CATEGORIES: readonly WorkshopDifficulty[] = ['新手轮椅', '进阶公式', '高难上限'];
const clampInt = (v: number, min: number, max: number) => Math.max(min, Math.min(max, Math.trunc(v)));

function sanitizeSafeKey(raw: string): string {
  const s = raw.trim();
  if (!s || UNSAFE_KEYS.has(s)) return '';
  return s;
}

function cleanEquipTitle(name: string): string {
  return name.replace(/[★☆]+$/g, '').trim();
}

function resolveCanonicalOpName(
  charId: string | undefined,
  rawName: string | undefined,
  catalog: SeasonCatalog,
): string {
  if (charId) {
    const byId = catalog.charIdToOperator[charId];
    if (byId) return byId;
  }
  const norm = normalizeOperatorName(rawName || '');
  if (norm) {
    const byNorm = catalog.operatorByName.get(norm)?.name;
    if (byNorm) return byNorm;
    return norm;
  }
  return sanitizeSafeKey(rawName || charId || '');
}

function collectSeatUniqueOpCount(report: BattleReport, seat: number, catalog: SeasonCatalog): number {
  const names = new Set<string>();
  const lu = report.lineups[seat];
  if (lu) {
    for (const u of lu.deployed) {
      const n = resolveCanonicalOpName(u.charId, u.name, catalog);
      if (n) names.add(n);
    }
    for (const u of lu.bench) {
      const n = resolveCanonicalOpName(u.charId, u.name, catalog);
      if (n) names.add(n);
    }
    if (names.size < 3) {
      for (const s of lu.squad) {
        if (s.isBanned) continue;
        const n = resolveCanonicalOpName(s.charId, s.name, catalog);
        if (n) names.add(n);
      }
    }
  }
  for (const perSeat of Object.values(report.roundLineups ?? {})) {
    const snap = perSeat[seat];
    if (!snap) continue;
    for (const u of snap.deployed) {
      const n = resolveCanonicalOpName(u.charId, u.name, catalog);
      if (n) names.add(n);
    }
  }
  return names.size;
}

export function hasCloneableSeat(report: BattleReport | null | undefined): boolean {
  if (!report) return false;
  const catalog = getActiveSeasonCatalog();
  return REPORT_SEATS.some(s => collectSeatUniqueOpCount(report, s, catalog) >= 3);
}

export interface CloneSeatOverview {
  seat: number;
  label: string;
  isSelf: boolean;
  opCount: number;
  deployedCount: number;
  bossDamage: number;
  bossHpPct: number | null;
  bossRound: number | null;
  bossIsHidden: boolean;
  bossDefeated: boolean;
  eliminated: boolean;
  elimRound?: number;
  strategist: string;
  topBonds: string[];
  proofBadge: string;
}

function computeSeatBossProof(report: BattleReport, seat: number): {
  damage: number;
  bossHpPct: number | null;
  bossRound: number | null;
  isHidden: boolean;
  defeated: boolean;
  proofBadge: string;
} {
  const solo = isSoloMode(report.mode);
  const bossRounds = [...reportBossRounds(report)].sort((a, b) => b - a);
  let chosenRound: number | null = null;
  let chosenDamage = 0;
  let chosenPct: number | null = null;
  let chosenDefeated = false;
  let chosenHidden = false;

  for (const rNo of bossRounds) {
    const r = report.rounds.find(item => item.number === rNo);
    const attr = computeBossAttribution({
      report,
      round: r,
      roundNo: rNo,
      solo,
      selfSeat: report.self ?? null,
      normalizeOpName: raw => normalizeOperatorName(raw) || raw,
      resolveOwner: s => seatDisplayText(s, report),
    });
    const row = attr.seats.find(s => s.seat === seat);
    const dmg = row?.effectiveDamage ?? 0;
    const pct = row?.flooredBossHpPct ?? (row?.bossHpPct !== null && row?.bossHpPct !== undefined ? Math.floor(row.bossHpPct) : null);
    if (dmg > 0 || attr.defeated || attr.recorded) {
      chosenRound = rNo;
      chosenDamage = dmg;
      chosenPct = pct;
      chosenDefeated = attr.defeated;
      chosenHidden = isHiddenBossRound(report, rNo);
      if (dmg > 0) break;
    }
  }

  const diff = report.difficulty || '卫戍协议';
  const latestRound = Math.max(report.current ?? 0, report.rounds.at(-1)?.number ?? 0, chosenRound ?? 0);
  if (chosenRound !== null && (chosenDamage > 0 || chosenDefeated)) {
    const bossKind = chosenHidden ? '隐藏首领' : '主首领';
    const defeatTag = chosenDefeated ? '已击破' : '首领战';
    const dmgPart = chosenDamage > 0
      ? (chosenPct !== null && chosenPct > 0
          ? `单人削血 ${chosenPct}% (${formatTelemetryTotal(chosenDamage)})`
          : `单人输出 ${formatTelemetryTotal(chosenDamage)}`)
      : defeatTag;
    return {
      damage: chosenDamage,
      bossHpPct: chosenPct,
      bossRound: chosenRound,
      isHidden: chosenHidden,
      defeated: chosenDefeated,
      proofBadge: `【PRTS实局认证】${diff} R${chosenRound} ${bossKind} · ${dmgPart}`,
    };
  }
  const rLabel = latestRound > 0 ? `R${latestRound}` : '实局';
  const elim = report.eliminated[seat];
  return {
    damage: 0,
    bossHpPct: null,
    bossRound: null,
    isHidden: false,
    defeated: false,
    proofBadge: elim
      ? `【PRTS实局认证】${diff} ${rLabel}（R${elim} 离场复盘）`
      : `【PRTS实局认证】${diff} ${rLabel} 实局复刻`,
  };
}

export function getCloneableSeats(report: BattleReport, catalog = getActiveSeasonCatalog()): CloneSeatOverview[] {
  const solo = isSoloMode(report.mode);
  const seats = solo ? ([1] as const) : REPORT_SEATS;
  const rows: CloneSeatOverview[] = [];
  for (const s of seats) {
    const opCount = collectSeatUniqueOpCount(report, s, catalog);
    if (opCount < 3) continue;
    const lu = report.lineups[s];
    const proof = computeSeatBossProof(report, s);
    const bonds = lu ? visibleSeatCovenants(lu, report.deckPool).all.slice(0, 3).map(b => formatCovenantChipLabel(b, 'full')) : [];
    const elimRound = report.eliminated[s];
    rows.push({
      seat: s,
      label: seatDisplayText(s, report),
      isSelf: report.self === s,
      opCount,
      deployedCount: lu?.deployed.length ?? 0,
      bossDamage: proof.damage,
      bossHpPct: proof.bossHpPct,
      bossRound: proof.bossRound,
      bossIsHidden: proof.isHidden,
      bossDefeated: proof.defeated,
      eliminated: elimRound !== undefined && elimRound > 0,
      elimRound,
      strategist: lu?.strategist ?? '',
      topBonds: bonds,
      proofBadge: proof.proofBadge,
    });
  }
  return rows;
}

export function pickDefaultCloneSeat(report: BattleReport, catalog = getActiveSeasonCatalog()): number {
  const candidates = getCloneableSeats(report, catalog);
  if (candidates.length === 0) return report.self ?? 1;
  const sorted = [...candidates].sort((a, b) =>
    b.bossDamage - a.bossDamage
    || Number(a.eliminated) - Number(b.eliminated)
    || (b.elimRound ?? 99) - (a.elimRound ?? 99)
    || Number(b.isSelf) - Number(a.isSelf)
    || b.deployedCount - a.deployedCount
    || a.seat - b.seat,
  );
  return sorted[0].seat;
}

interface RichOpMeta {
  opId: string;
  charId: string;
  tier: number;
  skill: 0 | 1 | 2 | 3;
  module: '' | 'none' | 'X' | 'Y' | 'Δ';
  elite: WorkshopUnitElite;
  equips: string[];
  position?: number;
  posMeta?: [number, number];
}

function resolveSeatEquipsForPiece(unit: PieceUnit, seatLineup?: SeatLineup): string[] {
  if (!unit.equipIds?.length || !seatLineup?.equips.length) return [];
  const byInstId = new Map(seatLineup.equips.map(eq => [eq.instId, eq]));
  const result: string[] = [];
  const seen = new Set<string>();
  for (const eid of unit.equipIds) {
    const eq = byInstId.get(eid);
    const name = eq ? cleanEquipTitle(eq.name) : '';
    if (name && !seen.has(name)) {
      seen.add(name);
      result.push(name);
    }
  }
  return result;
}

function buildRichOpLookup(
  seatLineup: SeatLineup | undefined,
  catalog: SeasonCatalog,
): Map<string, RichOpMeta> {
  const map = new Map<string, RichOpMeta>();
  if (!seatLineup) return map;

  const upsert = (
    charId: string,
    rawName: string,
    patch: {
      tier?: number;
      skillIndex?: number;
      uniequipId?: string;
      isGolden?: boolean;
      equips?: string[];
      position?: number | null;
      posMeta?: [number, number];
    },
  ) => {
    const opId = sanitizeSafeKey(resolveCanonicalOpName(charId, rawName, catalog));
    if (!opId) return;
    const catOp = catalog.operatorByName.get(opId);
    const prev = map.get(opId);
    const tier = clampInt(patch.tier || prev?.tier || catOp?.tier || 1, 1, 6);
    const rawSkill = patch.skillIndex ?? prev?.skill ?? 0;
    const skill: 0 | 1 | 2 | 3 = rawSkill === 1 || rawSkill === 2 || rawSkill === 3 ? rawSkill : 0;
    const parsedMod = patch.uniequipId ? toWorkshopModuleCode(resolveUniequipModule(patch.uniequipId)) : '';
    const mod = parsedMod || prev?.module || '';
    const elite: WorkshopUnitElite = patch.isGolden ? 2 : (prev?.elite ?? 0);
    const equips = patch.equips && patch.equips.length > 0 ? patch.equips : (prev?.equips ?? []);
    const nextPos = typeof patch.position === 'number' ? patch.position : prev?.position;
    map.set(opId, {
      opId,
      charId: charId || prev?.charId || catOp?.charId || '',
      tier,
      skill,
      module: mod,
      elite,
      equips,
      ...(nextPos !== undefined ? { position: nextPos } : {}),
      ...(patch.posMeta !== undefined ? { posMeta: patch.posMeta } : prev?.posMeta !== undefined ? { posMeta: prev.posMeta } : {}),
    });
  };

  for (const s of seatLineup.squad) {
    if (s.isBanned) continue;
    upsert(s.charId, s.name, {
      skillIndex: s.skillIndex,
      uniequipId: s.uniequipId,
    });
  }
  for (const u of seatLineup.bench) {
    upsert(u.charId, u.name, {
      tier: u.tier,
      skillIndex: u.skillIndex,
      uniequipId: u.uniequipId,
      isGolden: u.isGolden,
      equips: resolveSeatEquipsForPiece(u, seatLineup),
    });
  }
  for (const u of seatLineup.deployed) {
    upsert(u.charId, u.name, {
      tier: u.tier,
      skillIndex: u.skillIndex,
      uniequipId: u.uniequipId,
      isGolden: u.isGolden,
      equips: resolveSeatEquipsForPiece(u, seatLineup),
      position: u.position,
      posMeta: u.posMeta,
    });
  }

  return map;
}

function snapshotToUnits(
  units: readonly CompactRoundDeployedUnit[],
  richLookup: Map<string, RichOpMeta>,
  catalog: SeasonCatalog,
): WorkshopUnit[] {
  const result: WorkshopUnit[] = [];
  const seen = new Set<string>();
  for (const u of units) {
    const opId = sanitizeSafeKey(resolveCanonicalOpName(u.charId, u.name, catalog));
    if (!opId || seen.has(opId)) continue;
    seen.add(opId);
    const rich = richLookup.get(opId);
    const catOp = catalog.operatorByName.get(opId);
    const tier = clampInt(u.tier || rich?.tier || catOp?.tier || 1, 1, 6);
    const equipList = u.equipNames.length > 0
      ? [...new Set(u.equipNames.map(cleanEquipTitle).filter(Boolean))]
      : (rich?.equips ?? []);
    const elite: WorkshopUnitElite = u.isGolden || rich?.elite === 2 ? 2 : 0;
    result.push({
      opId,
      tier,
      skill: rich?.skill ?? 0,
      ...(rich?.module ? { module: rich.module } : {}),
      ...(elite ? { elite } : {}),
      isCore: elite === 2 || tier >= 5,
      equips: equipList,
      note: '',
    });
  }
  return result;
}

function pieceListToUnits(
  pieces: readonly PieceUnit[],
  richLookup: Map<string, RichOpMeta>,
  catalog: SeasonCatalog,
  seatLineup?: SeatLineup,
): WorkshopUnit[] {
  const result: WorkshopUnit[] = [];
  const seen = new Set<string>();
  for (const p of pieces) {
    const opId = sanitizeSafeKey(resolveCanonicalOpName(p.charId, p.name, catalog));
    if (!opId || seen.has(opId)) continue;
    seen.add(opId);
    const rich = richLookup.get(opId);
    const catOp = catalog.operatorByName.get(opId);
    const tier = clampInt(p.tier || rich?.tier || catOp?.tier || 1, 1, 6);
    const equips = resolveSeatEquipsForPiece(p, seatLineup);
    const finalEquips = equips.length > 0 ? equips : (rich?.equips ?? []);
    const elite: WorkshopUnitElite = p.isGolden || rich?.elite === 2 ? 2 : 0;
    result.push({
      opId,
      tier,
      skill: (p.skillIndex === 1 || p.skillIndex === 2 || p.skillIndex === 3 ? p.skillIndex : rich?.skill) ?? 0,
      ...(p.uniequipId
        ? (() => {
            const mod = toWorkshopModuleCode(resolveUniequipModule(p.uniequipId));
            return mod ? { module: mod } : rich?.module ? { module: rich.module } : {};
          })()
        : rich?.module ? { module: rich.module } : {}),
      ...(elite ? { elite } : {}),
      isCore: elite === 2 || tier >= 5,
      equips: finalEquips,
      note: '',
    });
  }
  return result;
}

function markBalancedCoreUnits(units: WorkshopUnit[]): WorkshopUnit[] {
  if (units.length === 0) return units;
  const alreadyCore = units.filter(u => u.isCore);
  if (alreadyCore.length > 0 && alreadyCore.length <= 4) return units;
  const ranked = [...units].sort(
    (a, b) =>
      Number((b.elite ?? 0) === 2) - Number((a.elite ?? 0) === 2)
      || b.equips.length - a.equips.length
      || b.tier - a.tier,
  );
  const coreIds = new Set(ranked.slice(0, Math.min(3, ranked.length)).map(u => u.opId));
  return units.map(u => ({ ...u, isCore: coreIds.has(u.opId) }));
}

function generateDefaultTitle(
  report: BattleReport,
  targetSeat: number,
  alliances: readonly WorkshopAlliance[],
  finalUnits: readonly WorkshopUnit[],
  catalog: SeasonCatalog,
): string {
  const activated = alliances.filter(a => isActivatedAlliance(a, catalog));
  const pool = activated.length > 0 ? activated : alliances.filter(a => a.count > 0);
  const topBonds = [...pool]
    .sort((a, b) => Number(b.required) - Number(a.required) || b.count - a.count)
    .slice(0, 2)
    .map(a => `${a.count}${a.name}`);
  const carry = finalUnits.find(u => u.isCore)?.opId ?? finalUnits[0]?.opId ?? '';
  const seatLabel = seatDisplayText(targetSeat, report);
  const base = topBonds.length > 0
    ? `${topBonds.join('')}·${carry || '实局复刻'}`
    : carry
      ? `${carry}实局复刻`
      : `${seatLabel}实局复刻`;
  const trimmed = base.trim().slice(0, 28);
  return trimmed.length >= 2 ? trimmed : '实局阵容复刻';
}

export interface BuildWorkshopCloneOptions {
  title?: string;
  category?: WorkshopDifficulty;
  catalog?: SeasonCatalog;
  now?: Date;
}

export function buildWorkshopLineupFromReport(
  report: BattleReport,
  targetSeat: number,
  options: BuildWorkshopCloneOptions = {},
): WorkshopLineup {
  const catalog = options.catalog ?? getActiveSeasonCatalog();
  const now = options.now ?? new Date();
  const seatLineup = report.lineups[targetSeat];
  const richLookup = buildRichOpLookup(seatLineup, catalog);

  // Gather per-round snapshots for targetSeat (sorted ascending by round)
  const roundEntries: Array<{ round: number; snap: CompactRoundSeatLineup }> = [];
  for (let r = 1; r <= 15; r++) {
    const snap = report.roundLineups?.[r]?.[targetSeat];
    if (snap && (snap.deployed.length > 0 || snap.bench.length > 0 || snap.shopLevel > 0)) {
      roundEntries.push({ round: r, snap });
    }
  }

  const pickStageSnap = (minR: number, maxR: number): CompactRoundSeatLineup | null => {
    const inRange = roundEntries.filter(e => e.round >= minR && e.round <= maxR && e.snap.deployed.length > 0);
    return inRange.length > 0 ? inRange[inRange.length - 1].snap : null;
  };
  const stageMaxShopLevel = (minR: number, maxR: number, fallback: number): number => {
    const levels = roundEntries
      .filter(e => e.round >= minR && e.round <= maxR && e.snap.shopLevel >= 1)
      .map(e => e.snap.shopLevel);
    if (levels.length === 0) return clampInt(fallback, 1, 6);
    return clampInt(Math.max(...levels), 1, 6);
  };

  // Fallback master list from final seatLineup
  const fallbackPool = seatLineup
    ? pieceListToUnits(
        [
          ...seatLineup.deployed,
          ...(seatLineup.deployed.length < 3 ? seatLineup.bench : []),
        ],
        richLookup,
        catalog,
        seatLineup,
      )
    : [];
  if (fallbackPool.length < 3 && seatLineup?.squad.length) {
    const existing = new Set(fallbackPool.map(u => u.opId));
    for (const s of seatLineup.squad) {
      if (s.isBanned) continue;
      const opId = sanitizeSafeKey(resolveCanonicalOpName(s.charId, s.name, catalog));
      if (!opId || existing.has(opId)) continue;
      existing.add(opId);
      const rich = richLookup.get(opId);
      const catOp = catalog.operatorByName.get(opId);
      fallbackPool.push({
        opId,
        tier: clampInt(rich?.tier || catOp?.tier || 1, 1, 6),
        skill: rich?.skill ?? 0,
        ...(rich?.module ? { module: rich.module } : {}),
        ...(rich?.elite ? { elite: rich.elite } : {}),
        isCore: false,
        equips: rich?.equips ?? [],
        note: '',
      });
    }
  }

  const snap1 = pickStageSnap(1, 4);
  const snap2 = pickStageSnap(5, 9);
  const snap3 = pickStageSnap(10, 15);

  // Stage 3 (终盘成型): prefer final seatLineup.deployed merged with snap3
  let stage3Units: WorkshopUnit[] = [];
  if (seatLineup && seatLineup.deployed.length >= 3) {
    stage3Units = pieceListToUnits(seatLineup.deployed, richLookup, catalog, seatLineup);
  } else if (snap3 && snap3.deployed.length > 0) {
    stage3Units = snapshotToUnits(snap3.deployed, richLookup, catalog);
  } else {
    stage3Units = fallbackPool.map(u => ({ ...u, equips: [...u.equips] }));
  }
  if (stage3Units.length < 3 && fallbackPool.length > stage3Units.length) {
    const seen = new Set(stage3Units.map(u => u.opId));
    for (const u of fallbackPool) {
      if (!seen.has(u.opId)) {
        seen.add(u.opId);
        stage3Units.push({ ...u, equips: [...u.equips] });
      }
    }
  }
  stage3Units = markBalancedCoreUnits(stage3Units);

  // Stage 1 (前期过渡 R1-R4)
  let stage1Units: WorkshopUnit[] = snap1
    ? snapshotToUnits(snap1.deployed, richLookup, catalog)
    : stage3Units.filter(u => u.tier <= 2).map(u => ({ ...u, equips: [...u.equips] }));
  if (stage1Units.length === 0) {
    stage1Units = [...stage3Units]
      .sort((a, b) => a.tier - b.tier)
      .slice(0, Math.min(3, stage3Units.length))
      .map(u => ({ ...u, equips: [...u.equips] }));
  }
  stage1Units = markBalancedCoreUnits(stage1Units);

  // Stage 2 (中期锁血 R5-R9)
  let stage2Units: WorkshopUnit[] = snap2
    ? snapshotToUnits(snap2.deployed, richLookup, catalog)
    : stage3Units.filter(u => u.tier <= 4).map(u => ({ ...u, equips: [...u.equips] }));
  if (stage2Units.length === 0) {
    stage2Units = [...stage3Units]
      .sort((a, b) => a.tier - b.tier)
      .slice(0, Math.min(5, stage3Units.length))
      .map(u => ({ ...u, equips: [...u.equips] }));
  }
  stage2Units = markBalancedCoreUnits(stage2Units);

  const finalShopFallback = clampInt(
    seatLineup?.shopLevel ?? report.shopLevels?.[targetSeat] ?? 5,
    1,
    6,
  );
  const lvl1 = stageMaxShopLevel(1, 4, Math.min(2, finalShopFallback));
  const lvl2 = stageMaxShopLevel(5, 9, Math.min(4, Math.max(lvl1, finalShopFallback)));
  const lvl3 = stageMaxShopLevel(10, 15, Math.max(lvl2, finalShopFallback));

  const formatStageGearNote = (units: readonly WorkshopUnit[]): string => {
    const items = units
      .filter(u => u.equips.length > 0)
      .slice(0, 4)
      .map(u => `${u.opId}：${u.equips.join('、')}`);
    return items.join('；');
  };

  const stages: WorkshopStage[] = [
    {
      id: 'stage-1',
      name: '前期过渡',
      startRound: 1,
      endRound: 4,
      recommendedLevel: lvl1,
      stageNote: snap1
        ? `实局 R1–R4 稳步运营至 ${lvl1} 本，铺开 ${stage1Units.length} 名过渡干员保血。`
        : `前期 ${lvl1} 本拿低费过渡干员保血，攒经济向中期成型过渡。`,
      gearNote: formatStageGearNote(stage1Units),
      units: stage1Units,
    },
    {
      id: 'stage-2',
      name: '中期锁血',
      startRound: 5,
      endRound: 9,
      recommendedLevel: lvl2,
      stageNote: snap2
        ? `实局 R5–R9 升至 ${lvl2} 本，场上扩编至 ${stage2Units.length} 人锁血过渡。`
        : `中期 ${lvl2} 本凑齐核心盟约并补齐中费核心战力。`,
      gearNote: formatStageGearNote(stage2Units),
      units: stage2Units,
    },
    {
      id: 'stage-3',
      name: '终盘成型',
      startRound: 10,
      endRound: 15,
      recommendedLevel: lvl3,
      stageNote: `终盘 ${lvl3} 本成型 ${stage3Units.length} 人体系，拉满主力精锐与核心装备冲击首领。`,
      gearNote: formatStageGearNote(stage3Units),
      units: stage3Units,
    },
  ];

  const rounds: WorkshopRound[] = Array.from({ length: 15 }, (_, idx) => {
    const rNo = idx + 1;
    const snap = report.roundLineups?.[rNo]?.[targetSeat];
    const stage = stages.find(s => s.startRound <= rNo && rNo <= s.endRound) ?? stages[stages.length - 1];
    if (snap) {
      const level = clampInt(snap.shopLevel || stage.recommendedLevel, 1, 6);
      const bondText = snap.activeBonds
        .filter(b => b.active && b.name)
        .slice(0, 2)
        .map(b => `${b.name}${b.count > 0 ? b.count : ''}`)
        .join('/');
      const instr = `实局 ${level}本 · 场上 ${snap.deployed.length} 人${bondText ? `（${bondText}）` : ''}`;
      return { round: rNo, level, instruction: instr, isManual: true };
    }
    return {
      round: rNo,
      level: stage.recommendedLevel,
      instruction: stage.stageNote.split(/\r?\n/, 1)[0] ?? '',
      isManual: false,
    };
  });

  // Prep zone from final bench (excluding ops already in stage-3 deployed)
  const stage3OpSet = new Set(stage3Units.map(u => u.opId));
  const prepZone: string[] = [];
  const prepSeen = new Set<string>();
  const rawBenchNames: Array<{ charId?: string; name: string }> = seatLineup
    ? seatLineup.bench.map(u => ({ charId: u.charId, name: u.name }))
    : (snap3?.bench.map(name => ({ name })) ?? []);
  for (const item of rawBenchNames) {
    const opId = sanitizeSafeKey(resolveCanonicalOpName(item.charId, item.name, catalog));
    if (!opId || stage3OpSet.has(opId) || prepSeen.has(opId)) continue;
    prepSeen.add(opId);
    prepZone.push(opId);
  }

  // Alliances: compute from stage-3 + prepZone, supplement with active observed bonds if missing
  const computedAlliances = computeLineupAlliances(
    { stages, prepZone, alliances: [], allianceRequirements: {} } as unknown as WorkshopLineup,
    'stage-3',
    catalog,
  );
  const allianceByName = new Map<string, WorkshopAlliance>(
    computedAlliances
      .filter(a => Boolean(sanitizeSafeKey(a.name)))
      .map(a => [a.name, { name: a.name, count: Math.max(0, Math.trunc(a.count)), required: Boolean(a.required) }]),
  );
  if (seatLineup) {
    for (const b of visibleSeatCovenants(seatLineup, report.deckPool).all) {
      const safeName = sanitizeSafeKey(b.name);
      if (!safeName) continue;
      if (!allianceByName.has(safeName)) {
        const cnt = Math.max(0, Math.trunc(b.opCount > 0 ? b.opCount : b.count));
        allianceByName.set(safeName, {
          name: safeName,
          count: cnt,
          required: b.active && catalog.coreCovenants.includes(safeName),
        });
      }
    }
  }
  const alliances = [...allianceByName.values()].sort(
    (a, b) => Number(b.required) - Number(a.required) || b.count - a.count,
  );

  // Map positions: auto-place terminal deployed units on mapped official battlefield
  const mapPositions: Record<string, WorkshopFormation[]> = Object.fromEntries(
    catalog.maps.map(m => [
      m.id,
      [{ formationId: 'formation-1', name: '阵型 1', condition: '', placements: [] }],
    ]),
  );
  const bfId = mapStageIdToBattlefieldId(report.stageId);
  const catalogMap = bfId ? resolveCatalogMap(catalog, bfId) : undefined;
  if (catalogMap) {
    const placements: WorkshopPlacement[] = [];
    const usedOps = new Set<string>();
    const usedCoords = new Set<string>();
    const deployablePool = new Set<string>([
      ...stages.flatMap(s => s.units.map(u => u.opId)),
      ...prepZone,
    ]);
    const posSource: Array<{ charId?: string; chessId?: string; name: string; position?: number | null; posMeta?: [number, number] }> =
      seatLineup && seatLineup.deployed.some(u => typeof u.position === 'number')
        ? seatLineup.deployed
        : (snap3?.deployed ?? []);

    for (const u of posSource) {
      if (typeof u.position !== 'number') continue;
      const decoded = decodePiecePosition(u.position, u.posMeta, {
        charId: u.charId,
        chessId: u.chessId,
      });
      if (!decoded || decoded.isDevice) continue;
      const opId = sanitizeSafeKey(resolveCanonicalOpName(u.charId, u.name, catalog));
      if (!opId || usedOps.has(opId) || !deployablePool.has(opId)) continue;
      if (
        !Number.isInteger(decoded.x) || !Number.isInteger(decoded.y)
        || decoded.x < 0 || decoded.x > 9
        || decoded.y < 0 || decoded.y > 5
      ) {
        continue;
      }
      const tile = catalogMap.tiles[decoded.y]?.[decoded.x];
      if (!isTileDeployable(tile)) continue;
      const coordKey = `${decoded.x},${decoded.y}`;
      if (usedCoords.has(coordKey)) continue;
      usedOps.add(opId);
      usedCoords.add(coordKey);
      placements.push({
        opId,
        x: decoded.x,
        y: decoded.y,
        dir: decoded.dir,
        order: placements.length + 1,
      });
    }

    if (placements.length > 0) {
      mapPositions[catalogMap.id] = [
        {
          formationId: 'formation-1',
          name: '实局终盘站位',
          condition: `${catalogMap.name} 实局复刻`,
          placements,
        },
      ];
    }
  }

  const proof = computeSeatBossProof(report, targetSeat);
  const rawTitle = (options.title ?? '').trim();
  const title = rawTitle.length >= 2
    ? rawTitle.slice(0, 28)
    : generateDefaultTitle(report, targetSeat, alliances, stage3Units, catalog);
  const category: WorkshopDifficulty = options.category && CATEGORIES.includes(options.category)
    ? options.category
    : (proof.isHidden || proof.bossRound === 15 ? '高难上限' : '进阶公式');

  const activatedForSummary = alliances.filter(a => isActivatedAlliance(a, catalog));
  const summaryAlliancePool = activatedForSummary.length > 0
    ? activatedForSummary
    : alliances.filter(a => a.count > 0);
  const topAlliancesSummary = summaryAlliancePool
    .slice(0, 4)
    .map(a => `${a.count}${a.name}`)
    .join(' / ');
  const gearSummary = stage3Units
    .filter(u => u.equips.length > 0)
    .slice(0, 5)
    .map(u => `${u.opId}：${u.equips.join('、')}`)
    .join('\n');

  const strategist = seatLineup?.strategist?.trim() ?? '';
  const idSuffix = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().slice(0, 12)
    : `${now.getTime().toString(36)}-${targetSeat}`;

  return {
    id: `workshop-clone-${idSuffix}`,
    schemaVersion: 1,
    seasonId: catalog.seasonId,
    title,
    category,
    strategist,
    strategistNote: `${proof.proofBadge}${strategist ? ` · 策略家：${strategist}` : ''}`,
    summary: {
      build: topAlliancesSummary
        ? `核心体系：${topAlliancesSummary}（终盘 ${stage3Units.length} 人）`
        : `终盘 ${stage3Units.length} 人实战阵容`,
      tempo: proof.proofBadge,
      gear: gearSummary,
      referenceImageUrl: '',
    },
    alliances,
    stages,
    prepZone,
    rounds,
    mapPositions,
    coverOps: stage3Units.filter(u => u.isCore).slice(0, 4).map(u => u.opId),
    source: 'local',
    origin: 'local',
    updatedAt: now.toISOString(),
  };
}

export function WorkshopCloneFromReportModal({
  report,
  onClose,
  onSaved,
  onSaveAndEdit,
}: {
  report: BattleReport;
  onClose: () => void;
  onSaved?: (lineup: WorkshopLineup) => void;
  onSaveAndEdit?: (lineup: WorkshopLineup) => void;
}) {
  const catalog = getActiveSeasonCatalog();
  const seats = useMemo(() => getCloneableSeats(report, catalog), [catalog, report]);
  const defaultSeat = useMemo(() => pickDefaultCloneSeat(report, catalog), [catalog, report]);
  const [selectedSeat, setSelectedSeat] = useState<number>(defaultSeat);
  const [customTitle, setCustomTitle] = useState<string>('');
  const [category, setCategory] = useState<WorkshopDifficulty>(() => {
    const active = seats.find(s => s.seat === defaultSeat);
    return active?.bossIsHidden || active?.bossRound === 15 ? '高难上限' : '进阶公式';
  });
  const [saveMessage, setSaveMessage] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  const previewLineup = useMemo(
    () => buildWorkshopLineupFromReport(report, selectedSeat, {
      title: customTitle.trim() || undefined,
      category,
      catalog,
    }),
    [catalog, category, customTitle, report, selectedSeat],
  );
  const validation = useMemo(() => validateWorkshopLineup(previewLineup), [previewLineup]);
  const activatedPreviewAlliances = useMemo(
    () => previewLineup.alliances.filter(a => isActivatedAlliance(a, catalog)),
    [catalog, previewLineup.alliances],
  );
  const activeSeatInfo = seats.find(s => s.seat === selectedSeat) ?? seats[0];
  const mappedBfId = mapStageIdToBattlefieldId(report.stageId);
  const mappedBf = mappedBfId ? resolveCatalogMap(catalog, mappedBfId) : undefined;
  const mappedPlacementCount = mappedBf
    ? (previewLineup.mapPositions[mappedBf.id]?.[0]?.placements.length ?? 0)
    : 0;

  const commitSave = (jumpToEdit: boolean) => {
    const finalLineup = buildWorkshopLineupFromReport(report, selectedSeat, {
      title: customTitle.trim() || previewLineup.title,
      category,
      catalog,
    });
    const check = validateWorkshopLineup(finalLineup);
    if (!check.valid) {
      setSaveMessage({ text: check.issues[0]?.message ?? '阵容校验未通过', tone: 'err' });
      return;
    }
    const ok = upsertSavedWorkshopLineup(finalLineup);
    if (!ok) {
      setSaveMessage({ text: '保存到本地阵容工坊失败，请检查存储空间', tone: 'err' });
      return;
    }
    if (jumpToEdit) {
      onSaveAndEdit?.(finalLineup);
      onClose();
    } else {
      onSaved?.(finalLineup);
      setSaveMessage({ text: `已存至本地工坊：「${finalLineup.title}」`, tone: 'ok' });
    }
  };

  return (
    <DesktopDialog
      title="复刻至阵容工坊 · 一键生成 15 回合带证攻略"
      onClose={onClose}
      dialogClassName="d-clone-modal-dialog"
      contentClassName="d-clone-modal-content"
    >
      <div className="d-clone-modal">
        {/* Seat Switcher */}
        <div className="d-clone-seat-bar" role="radiogroup" aria-label="选择要复刻的参战席位">
          {seats.map(item => {
            const active = item.seat === selectedSeat;
            return (
              <button
                key={item.seat}
                type="button"
                role="radio"
                aria-checked={active}
                className={`d-clone-seat-btn${active ? ' is-active' : ''}`}
                onClick={() => {
                  setSelectedSeat(item.seat);
                  setCustomTitle('');
                  setSaveMessage(null);
                }}
              >
                <span className="d-clone-seat-top">
                  <strong>
                    {item.label === `${item.seat}号` || item.label === `${item.seat}席`
                      ? `${item.seat}席`
                      : item.label.startsWith(`${item.seat}席`)
                        ? item.label
                        : `${item.seat}席 · ${item.label}`}
                  </strong>
                  {item.isSelf && <em className="d-clone-self-tag">我</em>}
                  {item.seat === defaultSeat && item.bossDamage > 0 && (
                    <em className="d-clone-mvp-tag"><Trophy size={10} />MVP</em>
                  )}
                </span>
                <span className="d-clone-seat-meta">
                  <span>{item.deployedCount || item.opCount}人</span>
                  {item.bossDamage > 0 && (
                    <b>{formatTelemetryTotal(item.bossDamage)}</b>
                  )}
                  {item.eliminated && <small>R{item.elimRound}出局</small>}
                </span>
              </button>
            );
          })}
        </div>

        {/* Certification Banner */}
        <div className="d-clone-proof-bar">
          <ShieldCheck size={14} aria-hidden="true" />
          <span>{activeSeatInfo?.proofBadge ?? previewLineup.summary.tempo}</span>
          {mappedBf && (
            <span className="d-clone-map-pill">
              <MapPin size={11} aria-hidden="true" />
              {mappedBf.name}
              {mappedPlacementCount > 0 ? ` · 已还原 ${mappedPlacementCount} 格站位` : ' · 已关联地图'}
            </span>
          )}
        </div>

        {/* Editable Title & Difficulty */}
        <div className="d-clone-meta-form">
          <label className="d-clone-field">
            <span>攻略标题（2–28 字）</span>
            <input
              type="text"
              maxLength={28}
              value={customTitle}
              placeholder={previewLineup.title}
              onChange={e => {
                setCustomTitle(e.target.value);
                setSaveMessage(null);
              }}
            />
          </label>
          <div className="d-clone-field is-cat">
            <span>推荐分级</span>
            <div className="d-clone-cat-group" role="group" aria-label="阵容分级">
              {CATEGORIES.map(cat => (
                <button
                  key={cat}
                  type="button"
                  className={`d-clone-cat-btn${category === cat ? ' is-active' : ''}`}
                  aria-pressed={category === cat}
                  onClick={() => setCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 3-Stage Preview */}
        <div className="d-clone-stages">
          {previewLineup.stages.map(stage => (
            <section key={stage.id} className="d-clone-stage-card">
              <header className="d-clone-stage-head">
                <strong>
                  <b className="d-prts-slash">//</b>
                  {stage.name}
                </strong>
                <span>
                  R{stage.startRound}–R{stage.endRound} · {stage.recommendedLevel}本 · {stage.units.length}人
                </span>
              </header>
              <div className="d-clone-stage-ops">
                {stage.units.map(u => {
                  const modText = u.module ? formatModuleBadgeLabel(u.module) : '';
                  const tag = [u.skill ? `S${u.skill}` : '', modText].filter(Boolean).join('·');
                  return (
                    <span key={`${stage.id}-${u.opId}`} className={`d-clone-op-chip${u.isCore ? ' is-core' : ''}`}>
                      <CompactOperatorBadge name={u.opId} size={20} />
                      <span className="d-clone-op-name">
                        {u.opId}{u.elite === 2 ? '★' : ''}
                      </span>
                      {tag && <small className="d-clone-op-tag">{tag}</small>}
                      {u.equips.length > 0 && (
                        <small className="d-clone-op-eq" title={u.equips.join('、')}>
                          [{u.equips[0]}{u.equips.length > 1 ? `+${u.equips.length - 1}` : ''}]
                        </small>
                      )}
                    </span>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        {/* Summary Tags (Alliances + PrepZone + Round Lineups Source) */}
        <div className="d-clone-summary-strip">
          <span>
            <Users size={12} aria-hidden="true" />
            激活盟约：{activatedPreviewAlliances.slice(0, 5).map(a => `${a.count}${a.name}`).join(' · ') || '自动推导'}
          </span>
          <span>
            <Sparkles size={12} aria-hidden="true" />
            {Object.keys(report.roundLineups ?? {}).length > 0
              ? `已按 ${Object.keys(report.roundLineups ?? {}).length} 个实局回合轨迹生成 15 回合节奏`
              : '历史战报已按费用曲线自动推导三阶段 15 回合节奏'}
          </span>
        </div>

        {saveMessage && (
          <div className={`d-clone-feedback is-${saveMessage.tone}`} role="status">
            {saveMessage.tone === 'ok' && <Check size={13} aria-hidden="true" />}
            <span>{saveMessage.text}</span>
          </div>
        )}

        {!validation.valid && (
          <div className="d-clone-feedback is-err" role="alert">
            {validation.issues[0]?.message}
          </div>
        )}

        {/* Sticky Industrial Footer */}
        <footer className="d-clone-footer">
          <button type="button" className="d-button" onClick={onClose}>
            取消
          </button>
          <div className="d-clone-footer-actions">
            <button
              type="button"
              className="d-button"
              disabled={!validation.valid}
              onClick={() => commitSave(false)}
            >
              <Save size={14} />仅存本地工坊
            </button>
            <button
              type="button"
              className="d-button d-primary"
              disabled={!validation.valid}
              onClick={() => commitSave(true)}
            >
              导入工坊并继续编辑 <ArrowRight size={14} />
            </button>
          </div>
        </footer>
      </div>
    </DesktopDialog>
  );
}
