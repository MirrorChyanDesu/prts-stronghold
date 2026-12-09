import { TRANSFER_ITEM_RECIPES, ALL_CORE_COVENANT_NAMES, type MetaCompGuide } from '../data/strongholdData';
import { getActiveSeasonCatalog, type SeasonCatalog } from '../data/seasonCatalog';
import { computeLineupAlliances, metaCompGuideToWorkshopLineup } from './lineupWorkshopModel';
import { loadoutSummary } from '../components/guidePresentation';
import { isCorrection } from '../mobile/guideContent';
import type { BanPickState, CompBanEvaluation } from '../utils/tacticalLogic';
import type { BattleReport } from './battleReportData';

export interface GuideStageCovenantChip {
  name: string;
  count: number;
  threshold: number;
  active: boolean;
  isCore: boolean;
  isBanned: boolean;
}

export interface GuideIncomingOpChip {
  name: string;
  tier?: string;
  isCore: boolean;
  poolRemaining: number | null;
  inShop: boolean;
}

export type GuideTransitionCard =
  | {
      kind: 'next-phase';
      nextPhaseIndex: number;
      nextPhaseLabel: string;
      nextPhaseName: string;
      nextShopTier: string;
      nextCovenantTarget: string;
      incomingOps: GuideIncomingOpChip[];
      overflowIncomingCount: number;
      outgoingOps: string[];
    }
  | {
      kind: 'endgame';
      pivotAdvice: string;
      benchFlexOps: Array<{ name: string; tier?: string; role: string }>;
      livePoolWatch: Array<{ name: string; tier?: string; remaining: number; total: number; inShop: boolean }>;
      bossRoundTip: string;
    };

export type GuideFeaturedLoadoutItem =
  | {
      kind: 'transfer';
      id: string;
      baseEquipName: string;
      baseTrapId: string;
      equipTier: string;
      targetCovenant: string;
      freeSources: string[];
      recipients: string[];
      stageBound: boolean;
    }
  | {
      kind: 'equip';
      trapId: string;
      name: string;
      tier: number;
      category: string;
      covenant: string;
      holderOp?: string;
      summary: string;
      stageBound: boolean;
    };

export interface CompGuideTacticalBrief {
  covenantChips: GuideStageCovenantChip[];
  bannedStageOperators: string[];
  bannedStageOperatorsSummary: string;
  actionBullets: string[];
  allActionBullets: string[];
  hasMoreActions: boolean;
  transitionCard: GuideTransitionCard;
  featuredLoadouts: GuideFeaturedLoadoutItem[];
  allFeaturedLoadouts: GuideFeaturedLoadoutItem[];
  equipmentBullets: string[];
  totalEquipmentTipsCount: number;
  isSynthesizedEquipmentFallback: boolean;
  prepWarnings: string[];
  matchedTransferRecipeIds: string[];
}

export type StaticCompGuideTacticalBrief = Omit<CompGuideTacticalBrief, 'transitionCard'>;

const STAGE_TIP_PREFIX_RE = /^\s*(?:阶段\s*([1-9])|第\s*([1-9])\s*阶段|([1-9])\s*·\s*(?:\d+\s*[-~～至]\s*\d+\s*回合|R\d+|前|中|后|终|过渡|成型|启动|决战))/i;
const PREP_WARNING_ANY_RE = /【错题本】|错题本|卸模组|下掉模组|拆模组|进图前|带[123]技能|切[123]技能|卡普通|切忌|千万别|千万不|千万|避坑|否则|严禁|翻车|禁给|不要把|不要给|别急着/;
const PREP_WARNING_CORE_RE = /【错题本】|错题本|切忌|千万|避坑|否则|严禁|翻车|禁给|不要把|不要给|别急着|纠错/;
const WARNING_MARKER_RE = /【(?:错题本|避坑|纠错)】/;

function extractFocusedWarning(rawLine: string): string | null {
  const line = rawLine.trim();
  if (!line) return null;
  if (!isCorrection(line) && !PREP_WARNING_ANY_RE.test(line)) return null;

  const sentences = line
    .split(/(?<=[。！？!；;\n])\s*|\n+/)
    .map(s => s.trim())
    .filter(Boolean);

  let chosen = line;
  if (sentences.length > 1) {
    let idx = sentences.findIndex(s => PREP_WARNING_CORE_RE.test(s));
    if (idx < 0) {
      idx = sentences.findIndex(s => isCorrection(s) || PREP_WARNING_ANY_RE.test(s));
    }
    if (idx >= 0) {
      chosen = /^否则/.test(sentences[idx]) && idx > 0
        ? `${sentences[idx - 1]}${sentences[idx]}`
        : sentences[idx];
    }
  }

  const markerIdx = chosen.search(WARNING_MARKER_RE);
  if (markerIdx > 0) {
    chosen = chosen.slice(markerIdx).trim();
  }
  return chosen || null;
}

export interface BuildCompGuideBriefInput {
  comp: MetaCompGuide;
  phaseIndex: number;
  round: number;
  bans: BanPickState;
  evaluation: CompBanEvaluation;
  liveReport?: BattleReport | null;
  catalog?: SeasonCatalog;
}

type Phase = MetaCompGuide['phases'][number];
const coreCovenants = new Set<string>(ALL_CORE_COVENANT_NAMES);
const normalizeName = (name: string) => name.replace(/["'“”「」\s]/g, '');
const uniqueLines = (lines: string[]) => [...new Set(lines.map(line => line.trim()).filter(Boolean))];
const romanTiers = ['I', 'II', 'III', 'IV', 'V', 'VI'];
const tierRank = (tier?: string) => /^[1-6]$/.test(tier ?? '') ? Number(tier) : romanTiers.indexOf(tier ?? '') + 1;
const coreFirst = (a: GuideIncomingOpChip, b: GuideIncomingOpChip) =>
  Number(b.isCore) - Number(a.isCore) || tierRank(b.tier) - tierRank(a.tier);

function stageCovenants(comp: MetaCompGuide, index: number, catalog: SeasonCatalog, bans: BanPickState) {
  const lineup = metaCompGuideToWorkshopLineup(comp, catalog);
  const stageId = lineup.stages[index]?.id ?? lineup.stages[0]?.id ?? 'early';
  const counts = new Map(computeLineupAlliances(lineup, stageId, catalog).map(a => [a.name, a.count]));
  const target = comp.phases[index].covenantTarget;
  for (const [, number, name] of target.matchAll(/(\d+)\s*([^\s/、，,+＋（(]+)/g)) {
    if (Object.hasOwn(catalog.covenantThresholds, name) || coreCovenants.has(name)) {
      counts.set(name, Math.max(counts.get(name) ?? 0, Number(number)));
    }
  }
  const chips = [...counts].filter(([, count]) => count > 0).map(([name, count]) => {
    const catalogCore = catalog.coreCovenants.includes(name);
    const threshold = catalog.covenantThresholds[name] ?? (catalogCore ? 3 : 2);
    return { name, count, threshold, active: count >= threshold, isCore: catalogCore || coreCovenants.has(name),
      isBanned: bans.bannedCovenants.includes(name) };
  }).sort((a, b) => Number(b.active) - Number(a.active) || Number(b.isCore) - Number(a.isCore)
    || b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'));
  const relevant = chips.filter(chip => chip.active || target.includes(chip.name) || comp.covenants.some(c => c.includes(chip.name)));
  return (relevant.length ? relevant : chips).slice(0, 6);
}

function stageActions(comp: MetaCompGuide, phase: Phase): string[] {
  const actions = uniqueLines(phase.keyActions);
  if (actions.length) return actions;
  const range = phase.rounds.match(/(\d+)\s*[~-]\s*(\d+)/) ?? phase.rounds.match(/(\d+)/);
  if (range) {
    const first = Number(range[1]);
    const last = Number(range[2] ?? first);
    const pace = comp.roundPace.filter(r => r.round >= first && r.round <= last && r.action.trim())
      .map(r => `R${r.round}（${r.tier}本）：${r.action.trim()}`);
    if (pace.length) return uniqueLines(pace).slice(0, 3);
  }
  return uniqueLines([comp.strategistTip]);
}

function transition(input: BuildCompGuideBriefInput, index: number): GuideTransitionCard {
  const { comp, liveReport, evaluation, round } = input;
  const phase = comp.phases[index];
  const last = comp.phases[comp.phases.length - 1];
  const coreNames = new Set([
    ...comp.coverOps ?? [], ...comp.banPolicy?.criticalOperators ?? [],
    ...[...phase.fieldOperators, ...last.fieldOperators].filter(o => /核心|主C/.test(o.role)).map(o => o.name),
  ].map(normalizeName));
  const self = liveReport?.self ?? null;
  const pool = new Map((liveReport?.deckPool?.operators ?? []).map(o => [normalizeName(o.name), {
    remaining: o.remaining, total: o.totalCopies,
    inShop: self === null ? o.inShopSeats.length > 0 : o.inShopSeats.includes(self),
  }]));
  const next = comp.phases[index + 1];
  if (next) {
    const currentNames = new Set(phase.fieldOperators.map(o => normalizeName(o.name)));
    const nextNames = new Set(next.fieldOperators.map(o => normalizeName(o.name)));
    const incoming = next.fieldOperators.filter(o => !currentNames.has(normalizeName(o.name))).map(o => {
      const entry = pool.get(normalizeName(o.name));
      return { name: o.name, tier: o.tier, isCore: coreNames.has(normalizeName(o.name)) || /核心|主C/.test(o.role),
        poolRemaining: entry?.remaining ?? null, inShop: entry?.inShop ?? false };
    }).sort(coreFirst);
    return {
      kind: 'next-phase', nextPhaseIndex: index + 1, nextPhaseLabel: `${index + 2} · ${next.rounds}`,
      nextPhaseName: next.phaseName, nextShopTier: next.shopTier, nextCovenantTarget: next.covenantTarget,
      incomingOps: incoming.slice(0, 6), overflowIncomingCount: Math.max(0, incoming.length - 6),
      outgoingOps: phase.fieldOperators.filter(o => !nextNames.has(normalizeName(o.name))).slice(0, 5).map(o => o.name),
    };
  }
  const flex = [
    ...phase.benchOperators.map(o => ({ name: o.name, tier: o.tier, role: o.note?.trim() || '整备挂件' })),
    ...phase.fieldOperators.filter(o => !coreNames.has(normalizeName(o.name)) && /灵动|摇摆|补位|替补|挂件|对策|过渡/.test(`${o.role} ${o.note ?? ''}`))
      .map(o => ({ name: o.name, tier: o.tier, role: o.role || '灵动位' })),
  ];
  const watch = phase.fieldOperators.flatMap(o => {
    const entry = pool.get(normalizeName(o.name));
    return entry ? [{ name: o.name, tier: o.tier, isCore: coreNames.has(normalizeName(o.name)), ...entry }] : [];
  }).sort((a, b) => Number(b.isCore) - Number(a.isCore) || tierRank(b.tier) - tierRank(a.tier));
  const bossTip = (bossRound: number) => comp.roundPace.find(r => r.round === bossRound)?.action.trim();
  return {
    kind: 'endgame',
    pivotAdvice: evaluation.pivotAdvice.trim() || comp.coreHighlight.split(/[（）()。；;，,\n]/)
      .find(clause => /灵动|补位|替补|外援|可选|按局势/.test(clause))?.trim() || '',
    benchFlexOps: flex.filter((o, i) => flex.findIndex(f => normalizeName(f.name) === normalizeName(o.name)) === i).slice(0, 5),
    livePoolWatch: watch.slice(0, 5).map(({ isCore, ...entry }) => entry),
    bossRoundTip: bossTip(round === 15 ? 15 : 14) || bossTip(14) || bossTip(15)
      || comp.roundPace.at(-1)?.action.trim() || comp.strategistTip.trim(),
  };
}

function loadouts(comp: MetaCompGuide, phase: Phase, catalog: SeasonCatalog) {
  const fields = comp.phases.flatMap(p => p.fieldOperators);
  const operators = comp.phases.flatMap(p => [...p.fieldOperators, ...p.benchOperators]);
  const names = [...new Set(operators.map(o => o.name))];
  const stageText = [phase.covenantTarget, ...phase.keyActions, ...phase.fieldOperators.map(o => `${o.name}：${o.note ?? ''}`)].join('\n');
  const compText = [loadoutSummary(comp), comp.coreHighlight, ...comp.equipmentTips, ...comp.covenants, ...fields.map(o => o.note ?? '')].join('\n');
  const cleanName = (name: string) => name.replace(/★$/, '').trim();
  const stageFirst = (a: { stageBound: boolean }, b: { stageBound: boolean }) => Number(b.stageBound) - Number(a.stageBound);
  const recipes = [...TRANSFER_ITEM_RECIPES].sort((a, b) => b.baseEquipmentName.length - a.baseEquipmentName.length);
  const transfers = recipes.flatMap(recipe => {
    const keywords = [recipe.baseEquipmentName, `${recipe.targetCovenant}转`, `转${recipe.targetCovenant}`];
    const matches = (text: string) => keywords.some(word => text.includes(word));
    const stageBound = matches(stageText);
    if (!stageBound && !matches(compText)) return [];
    const notes = operators.flatMap(o => (o.note ?? '').split('\n').filter(matches).map(text => ({ owner: o.name, text })));
    const tips = comp.equipmentTips.flatMap(tip => tip.split('\n')).filter(matches);
    const recipients = names.filter(name => {
      const owned = notes.some(note => note.owner === name);
      if (recipe.freeSourceOperators.includes(name)) {
        const equipped = (text: string) => ['给', '交给', '装给'].some(verb => text.includes(verb + name) || text.includes(verb + '【' + name + '】'))
          || ['装备', '携带', '佩戴'].some(verb => text.includes(name + verb));
        return tips.some(equipped) || notes.some(note => equipped(note.text)
          || (note.owner === name && /装备|携带|佩戴/.test(note.text)));
      }
      return owned || recipe.bestRecipients.includes(name) || tips.some(line => line.includes(name)) || notes.some(note => note.text.includes(name));
    });
    return [{
      kind: 'transfer' as const, id: recipe.id, baseEquipName: recipe.baseEquipmentName,
      baseTrapId: catalog.equips.find(eq => cleanName(eq.name) === recipe.baseEquipmentName)?.trapId ?? '',
      equipTier: recipe.equipmentTier, targetCovenant: recipe.targetCovenant, freeSources: recipe.freeSourceOperators,
      recipients: recipients.length ? recipients.slice(0, 3) : recipe.bestRecipients.slice(0, 2), stageBound,
    }];
  }).sort(stageFirst);

  const represented = new Set(transfers.map(t => t.baseEquipName));
  if (transfers.length) represented.add('变形同构体');
  const byName = new Map<string, SeasonCatalog['equips'][number]>();
  for (const eq of catalog.equips) {
    const name = cleanName(eq.name);
    if (name && (!byName.has(name) || byName.get(name)!.name.endsWith('★') && !eq.name.endsWith('★'))) byName.set(name, eq);
  }
  let remStage = stageText;
  let remComp = compText;
  const equips: GuideFeaturedLoadoutItem[] = [];
  for (const [name, eq] of [...byName].sort(([a], [b]) => b.length - a.length)) {
    const stageBound = remStage.includes(name);
    if (!stageBound && !remComp.includes(name)) continue;
    // 即使该装备已有转职卡，也先消耗完整词条，避免短词误命中。
    remStage = remStage.replaceAll(name, ' ');
    remComp = remComp.replaceAll(name, ' ');
    if (represented.has(name)) continue;
    const holds = (o: Phase['fieldOperators'][number]) => o.note?.includes(name);
    const holderOp = phase.fieldOperators.find(holds)?.name ?? fields.find(holds)?.name
      ?? names.find(op => comp.equipmentTips.some(line => line.includes(op) && line.includes(name)));
    equips.push({ kind: 'equip', trapId: eq.trapId, name, tier: eq.tier, category: eq.category,
      covenant: eq.covenant ?? '', holderOp, summary: eq.normalDesc.split(/[。；\n]/)[0].trim(), stageBound });
  }
  const allFeaturedLoadouts = [...transfers, ...equips].sort(stageFirst);
  return {
    featuredLoadouts: allFeaturedLoadouts.slice(0, 4),
    allFeaturedLoadouts,
    matchedTransferRecipeIds: transfers.map(t => t.id),
  };
}

/**
 * 判断一条出装说明是否仅在复述已可视化展示在 featuredLoadouts 中的转职/装备条目，
 * 以便主屏卡片区分开「重复公式复述」与「非合成公式类的特殊补充提示」。
 */
export function isRedundantEquipmentTip(
  tip: string,
  featuredLoadouts: readonly GuideFeaturedLoadoutItem[],
): boolean {
  const text = tip.trim();
  if (!text || featuredLoadouts.length === 0) return false;
  return featuredLoadouts.some(item => (
    item.kind === 'transfer'
      ? (
          text.includes(item.baseEquipName)
          || text.includes(`${item.targetCovenant}转`)
          || text.includes(`转${item.targetCovenant}`)
        )
      : text.includes(item.name)
  ));
}

export function filterSupplementalEquipmentTips(
  bullets: readonly string[],
  featuredLoadouts: readonly GuideFeaturedLoadoutItem[],
): string[] {
  return bullets.filter(tip => !isRedundantEquipmentTip(tip, featuredLoadouts));
}

function stageBannedOperators(
  comp: MetaCompGuide,
  phase: Phase,
  bans: BanPickState,
): { bannedStageOperators: string[]; bannedStageOperatorsSummary: string } {
  const bannedNormSet = new Set(bans.bannedOperators.map(normalizeName).filter(Boolean));
  if (bannedNormSet.size === 0) {
    return { bannedStageOperators: [], bannedStageOperatorsSummary: '' };
  }
  const candidates: string[] = [
    ...phase.fieldOperators.map(o => o.name),
    ...phase.benchOperators.map(o => o.name),
    ...(comp.banPolicy?.criticalOperators ?? []),
    ...(comp.coverOps ?? []),
  ];
  const matched: string[] = [];
  const seen = new Set<string>();
  for (const raw of candidates) {
    const parts = raw.split('/').map(s => s.trim()).filter(Boolean);
    for (const part of parts) {
      const clean = normalizeName(part);
      if (!clean || seen.has(clean) || !bannedNormSet.has(clean)) continue;
      seen.add(clean);
      matched.push(part);
    }
  }
  if (matched.length === 0) {
    return { bannedStageOperators: [], bannedStageOperatorsSummary: '' };
  }
  const summary = matched.length <= 4
    ? `禁选干员：${matched.join('、')}`
    : `禁选干员：${matched.slice(0, 4).join('、')}等${matched.length}人`;
  return { bannedStageOperators: matched, bannedStageOperatorsSummary: summary };
}

export function buildStaticCompGuideTacticalBrief(
  input: Omit<BuildCompGuideBriefInput, 'liveReport' | 'round'>,
): StaticCompGuideTacticalBrief {
  const { comp, phaseIndex, bans } = input;
  const catalog = input.catalog ?? getActiveSeasonCatalog();
  if (!comp.phases.length) {
    return {
      covenantChips: [], bannedStageOperators: [], bannedStageOperatorsSummary: '',
      actionBullets: [], allActionBullets: [], hasMoreActions: false,
      featuredLoadouts: [], allFeaturedLoadouts: [], equipmentBullets: [], totalEquipmentTipsCount: 0, isSynthesizedEquipmentFallback: false,
      prepWarnings: [], matchedTransferRecipeIds: [],
    };
  }
  const safeIdx = Math.max(0, Math.min(comp.phases.length - 1, phaseIndex));
  const phase = comp.phases[safeIdx];
  const actions = stageActions(comp, phase);
  const { bannedStageOperators, bannedStageOperatorsSummary } = stageBannedOperators(comp, phase, bans);
  const prepWarnings = uniqueLines(
    [comp.strategistTip, ...comp.equipmentTips, ...phase.keyActions]
      .map(extractFocusedWarning)
      .filter((w): w is string => Boolean(w)),
  ).slice(0, 3);
  const tips = comp.equipmentTips.map(t => t.trim()).filter(Boolean);
  const nonWarningTips = tips.filter(t => !prepWarnings.includes(t));
  const stageScopedTips = nonWarningTips.filter(t => {
    const m = STAGE_TIP_PREFIX_RE.exec(t);
    return !m || Number(m[1] || m[2] || m[3]) === safeIdx + 1;
  });
  const effectiveTips = stageScopedTips.length ? stageScopedTips : nonWarningTips;
  const equipmentBullets = effectiveTips.length ? effectiveTips.slice(0, 5) : phase.fieldOperators.filter(o => o.note?.trim())
    .slice(0, 4).map(o => `${o.name}：${o.note!.trim().replace(/\s*\n+\s*/g, ' · ')}`);
  return {
    covenantChips: stageCovenants(comp, safeIdx, catalog, bans),
    bannedStageOperators,
    bannedStageOperatorsSummary,
    actionBullets: actions.slice(0, 3), allActionBullets: actions, hasMoreActions: actions.length > 3,
    ...loadouts(comp, phase, catalog), equipmentBullets,
    totalEquipmentTipsCount: tips.length, isSynthesizedEquipmentFallback: !nonWarningTips.length, prepWarnings,
  };
}

export function buildCompGuideTransitionCard(input: BuildCompGuideBriefInput): GuideTransitionCard {
  const { comp, phaseIndex, evaluation } = input;
  if (!comp.phases.length) {
    return { kind: 'endgame', pivotAdvice: evaluation.pivotAdvice.trim(), benchFlexOps: [], livePoolWatch: [], bossRoundTip: comp.strategistTip.trim() };
  }
  const safeIdx = Math.max(0, Math.min(comp.phases.length - 1, phaseIndex));
  return transition(input, safeIdx);
}

export function buildCompGuideTacticalBrief(input: BuildCompGuideBriefInput): CompGuideTacticalBrief {
  return {
    ...buildStaticCompGuideTacticalBrief(input),
    transitionCard: buildCompGuideTransitionCard(input),
  };
}

/**
 * 计算在给定视口高度内能完整展示的核心配装条数：
 * - 全部条目都能完整放进视口时，返回 rowHeights.length（零隐藏、不显示「+其余 N 项」按钮）；
 * - 仅在真实超出一屏高度时预留底部按钮高度 footerReserve，至少保留 1 条并隐藏后续超出项。
 */
export function computeFittingLoadoutCount(
  rowHeights: readonly number[],
  viewportHeight: number,
  gapPx = 6,
  footerReservePx = 28,
): number {
  const total = rowHeights.length;
  if (total === 0 || !Number.isFinite(viewportHeight) || viewportHeight <= 0) return total;

  let usedAll = 0;
  for (let i = 0; i < total; i++) {
    usedAll += (i > 0 ? gapPx : 0) + Math.max(0, rowHeights[i]);
  }
  if (usedAll <= viewportHeight + 1) return total;

  const budget = Math.max(0, viewportHeight - Math.max(0, footerReservePx));
  let used = 0;
  let count = 0;
  for (let i = 0; i < total; i++) {
    const nextUsed = used + (i > 0 ? gapPx : 0) + Math.max(0, rowHeights[i]);
    if (i === 0 || nextUsed <= budget + 1) {
      used = nextUsed;
      count += 1;
    } else {
      break;
    }
  }
  return Math.max(1, count);
}
