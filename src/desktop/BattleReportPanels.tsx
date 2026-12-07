// 青逝痕 Tenkinoko 制作
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Flame, Skull, Trophy } from 'lucide-react';
import type { BossEncounter } from '../data/bossEncounterData';
import { ESCAPE_PRIORITY, useEscapeLayer } from '../shared/escapeStack';
import { REPORT_SEATS, hasBossDamage, isHiddenBossRound, reportBossRounds, type BattleReport, type BattleRound } from './battleReportData';
import { EnemyAvatar } from './BattleReportSpawns';
import { CompactOperatorBadge } from './BattleReportTelemetry';
import { formatTelemetryTotal, isSoloMode } from './combatTelemetry';
import { normalizeOperatorName } from './covenantBonds';
import { mergeProtocolBossOperatorRows } from './hudTelemetryViewModel';
import { useDesktopTheme } from './desktopTheme';
import {
  contrastInkForHex,
  formatAxisNumber,
  getThemeChartPalette,
  niceTicks,
  PRTS_FONT_NUM,
  PRTS_FONT_SANS,
  resolveSeatChartColor,
  type ThemeChartPalette,
} from './prtsChartKit';

const PHASES: Record<string, string> = {
  loading: '载入', special_prep: '特殊准备', prep: '准备', self: '防守', assist: '协防', boss: 'Boss 战',
  settle: '结算', end: '结束', pause: '暂停', battle_wait: '等待战斗', boss_wait: '等待 Boss 战',
};
const numbers = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const leaderDigits = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
export const formatReportNumber = (value: number | null | undefined) => value == null ? '—' : numbers.format(value);

export function reportPhase(data?: BattleRound) {
  if (data?.allPlayersLeaked) return '全员漏怪';
  if (data && ['settle', 'end', 'boss'].includes(data.phase)) return PHASES[data.phase];
  if (data?.assistsStatus === 'reported') return '协防已结算';
  if (data && data.phase !== 'assist' && (data.selfLeaks !== null || data.leaksStatus === 'observed')) return '本路已结算';
  if (data && Object.hasOwn(PHASES, data.phase)) return PHASES[data.phase];
  return '—';
}

export interface DarkSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

export function DarkSelectMenu({
  ariaLabel,
  value,
  options,
  onChange,
  className = '',
  compact = false,
}: {
  ariaLabel: string;
  value: string;
  options: readonly DarkSelectOption[];
  onChange: (value: string) => void;
  className?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const activeOption = options.find(opt => opt.value === value) ?? options[0];

  useEscapeLayer(open, ESCAPE_PRIORITY.POPOVER, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open]);

  return (
    <div
      ref={wrapRef}
      className={`d-dark-select${compact ? ' is-compact' : ''}${open ? ' is-open' : ''} ${className}`.trim()}
    >
      <button
        type="button"
        className="d-dark-select-trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={activeOption ? [activeOption.label, activeOption.sublabel].filter(Boolean).join(' · ') : ariaLabel}
        onClick={() => setOpen(v => !v)}
      >
        <span className="d-dark-select-value">{activeOption?.label ?? '—'}</span>
        <ChevronDown size={compact ? 13 : 14} className="d-dark-select-chev" aria-hidden="true" />
      </button>
      {open && (
        <div className="d-dark-select-menu" role="listbox" aria-label={ariaLabel}>
          {options.map(opt => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value || '__current__'}
                type="button"
                role="option"
                aria-selected={selected}
                className={`d-dark-select-option${selected ? ' is-selected' : ''}`}
                onClick={() => {
                  setOpen(false);
                  if (opt.value !== value) onChange(opt.value);
                }}
              >
                <span className="d-dark-select-opt-main">
                  <strong>{opt.label}</strong>
                  {opt.sublabel && <small>{opt.sublabel}</small>}
                </span>
                {selected && <Check size={13} className="d-dark-select-check" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function seatDisplayText(seat: number, report?: BattleReport) {
  const id = report?.names[seat]?.trim();
  return id || `${seat}号`;
}

export function seatName(seat: number, report?: BattleReport, selfOverride = report?.self) {
  const id = report?.names[seat]?.trim();
  // 只要已确认本机席位 report.self，「我」徽章永远只跟随真实本机席位，不随视角切换漂移
  const actualSelf = report?.self !== null && report?.self !== undefined ? report.self : selfOverride;
  const isSelf = actualSelf === seat;
  const fallback = `${seat}号`;
  const title = id ? `${id}（${fallback}${isSelf ? ' · 我' : ''}）` : `${fallback}${isSelf ? ' · 我' : ''}`;
  return <span className={`d-report-seat d-report-seat-${seat}`} data-self={isSelf || undefined} title={title}>
    {id ? <span className="d-report-seat-name" title={title}>{id}</span> : <bdi>{fallback}</bdi>}{isSelf && <small>我</small>}
  </span>;
}

export function LeaderInlineBar({ encounter, round, hidden = round === 15, liveHp }: {
  encounter: BossEncounter;
  round: number;
  hidden?: boolean;
  liveHp?: number | null;
}) {
  const wave = (hidden ? encounter.rounds[15] : undefined) ?? encounter.rounds[14];
  const [hp, atk, def, res, interval, speed] = wave.stats;
  const portraitId = hidden && encounter.rounds[15] ? `${encounter.id}_2` : encounter.id;
  const displayHp = liveHp && liveHp > 0 ? liveHp : hp;
  return (
    <div
      className="d-report-leader"
      aria-label={`${encounter.name} 参考属性`}
    >
      <EnemyAvatar id={portraitId} size={30} />
      <strong className="d-leader-name">{encounter.name}</strong>
      <span className="d-leader-stats">
        <span><small>{liveHp && liveHp > 0 ? '实局血量' : '参考生命'}</small><b>{leaderDigits.format(displayHp)}</b></span>
        <span><small>攻击</small><b>{leaderDigits.format(Math.round(atk))}</b></span>
        <span><small>防御</small><b>{leaderDigits.format(def)}</b></span>
        <span><small>法抗</small><b>{leaderDigits.format(res)}</b></span>
        <span><small>间隔</small><b>{leaderDigits.format(interval)}s</b></span>
        <span><small>移速</small><b>{leaderDigits.format(speed)}</b></span>
      </span>
    </div>
  );
}

function RoundPreviewLink({ report, number, open }: { report?: BattleReport; number: number; open(round: number): void }) {
  const count = report?.preview.filter(row => row.round === number && row.kind === 'plan').length;
  return count ? <button type="button" className="d-button d-small" onClick={() => open(number)}>查看 R{number} 出怪预告 · {count} 条</button> : null;
}

const bossSourceLabels: Record<number, string> = { 0: '未知', 1: '干员', 2: '法术／陷阱', 3: '无攻击实例' };

interface BossDonutSlice {
  key: string;
  label: string;
  value: number;
  color: string;
}

function BossContributionDonut({
  slices,
  centerValue,
  centerSub,
  chart,
}: {
  slices: BossDonutSlice[];
  centerValue: string;
  centerSub: string;
  chart: ThemeChartPalette;
}) {
  const total = slices.reduce((s, d) => s + d.value, 0);
  const r = 47;
  const strokeWidth = 9;
  const circ = 2 * Math.PI * r;
  const valueLen = centerValue.length;
  const centerFontSize = valueLen <= 5 ? 15 : valueLen <= 7 ? 13 : valueLen <= 8 ? 11.5 : 10.5;
  let offset = 0;

  return (
    <svg viewBox="0 0 120 120" className="d-boss-donut-svg" role="img" aria-label={`${centerSub} ${centerValue}`}>
      {/* Outer precision dashed reticle */}
      <circle cx="60" cy="60" r="56" fill="none" stroke={chart.ringReticle} strokeWidth="1" strokeDasharray="2 5" />
      <circle cx="60" cy="60" r={r} fill="none" stroke={chart.ringTrack} strokeWidth={strokeWidth} />
      {total > 0 && slices.map(slice => {
        const ratio = slice.value / total;
        const dash = Math.max(0, ratio * circ - (slices.length > 1 ? 1.5 : 0));
        const curOffset = offset;
        offset += ratio * circ;
        return (
          <circle
            key={slice.key}
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke={slice.color}
            strokeWidth={strokeWidth}
            strokeDasharray={`${dash} ${circ}`}
            strokeDashoffset={-curOffset}
            strokeLinecap="butt"
            transform="rotate(-90 60 60)"
          >
            <title>{`${slice.label}: ${formatTelemetryTotal(slice.value)} (${leaderDigits.format(ratio * 100)}%)`}</title>
          </circle>
        );
      })}
      <text x="60" y="57" textAnchor="middle" fill={chart.labelStrong} fontSize={centerFontSize} fontWeight="700" fontFamily={PRTS_FONT_NUM}>
        {centerValue}
      </text>
      <text x="60" y="71" textAnchor="middle" fill={chart.labelMuted} fontSize="9.5" fontFamily={PRTS_FONT_SANS}>
        {centerSub}
      </text>
    </svg>
  );
}

function BossSeatColumnSvg({
  rows,
  chart,
}: {
  rows: Array<{ seat: number; label: string; damage: number; color: string; eliminated: boolean }>;
  chart: ThemeChartPalette;
}) {
  const maxVal = Math.max(1, ...rows.map(r => r.damage));
  const scale = niceTicks(maxVal, 4);
  const w = 440;
  const h = 148;
  const padL = 50;
  const padR = 14;
  const padT = 18;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const slotW = plotW / Math.max(1, rows.length);
  const barW = Math.min(40, Math.max(16, slotW * 0.44));

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="d-prts-svg d-boss-col-svg" role="img" aria-label="各席位首领伤害柱状对比">
      {scale.ticks.map(t => {
        const y = padT + plotH - (t / scale.top) * plotH;
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke={t === 0 ? chart.axisLine : chart.gridLine} strokeWidth="1" strokeDasharray={t === 0 ? undefined : '2 3'} />
            <text x={padL - 6} y={y + 3.5} textAnchor="end" fill={chart.labelMuted} fontSize="9.5" fontFamily={PRTS_FONT_NUM}>
              {formatAxisNumber(t)}
            </text>
          </g>
        );
      })}
      {rows.map((row, idx) => {
        const cx = padL + slotW * (idx + 0.5);
        const bh = row.damage > 0 ? Math.max(3, (row.damage / scale.top) * plotH) : 0;
        const y = padT + plotH - bh;
        return (
          <g key={row.seat} opacity={row.eliminated && row.damage <= 0 ? 0.45 : 1}>
            {bh > 0 && (
              <>
                <rect x={cx - barW / 2} y={y} width={barW} height={bh} fill={row.color} rx="1.5" />
                <text x={cx} y={y - 4} textAnchor="middle" fill={chart.labelStrong} fontSize="10" fontWeight="700" fontFamily={PRTS_FONT_NUM}>
                  {formatTelemetryTotal(row.damage)}
                </text>
              </>
            )}
            <text x={cx} y={h - 9} textAnchor="middle" fill={chart.labelMuted} fontSize="10" fontFamily={PRTS_FONT_SANS}>
              {row.label.length > 7 ? `${row.label.slice(0, 6)}…` : row.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function isBossUplinkOnlyMissingDownlink(
  report: BattleReport | undefined,
  data: BattleReport['rounds'][number] | undefined,
): boolean {
  if (!report || report.current || !data) return false;
  const hasUplink = data.bossUplinkRows.length > 0 || Object.keys(data.bossUplink).length > 0;
  if (!hasUplink) return false;
  const hasDownlink = data.bossStatus === 'settlement'
    || data.bossStatus === 'reported'
    || data.bossOfficial.length > 0
    || Object.keys(data.bossDamage).length > 0;
  return !hasDownlink;
}

export function BossDamage({ report, seat: perspective = report?.self, number, onRound, reference, onPreview }: {
  report?: BattleReport; seat?: number | null; number: number; onRound(round: number): void; reference: ReactNode; onPreview(round: number): void;
}) {
  const desktopThemeId = useDesktopTheme();
  const [domThemeId, setDomThemeId] = useState<string>(() => (
    typeof document !== 'undefined' && document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme
      : desktopThemeId
  ));
  useEffect(() => {
    setDomThemeId(
      typeof document !== 'undefined' && document.documentElement.dataset.theme
        ? document.documentElement.dataset.theme
        : desktopThemeId,
    );
  }, [desktopThemeId]);
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const sync = () => {
      const next = document.documentElement.dataset.theme;
      if (next) setDomThemeId(next);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  const chart = getThemeChartPalette(domThemeId);
  const bossRoundList = reportBossRounds(report);
  const data = report?.rounds.find(row => row.number === number);
  const solo = isSoloMode(report?.mode);
  const seats = solo ? ([1] as const) : REPORT_SEATS;
  const roundTele = report?.telemetry?.rounds[number]
    ?? (report?.telemetry
        && ((report.telemetry.retainedRound ?? report.current) === number)
        && (report.telemetry.scope === 'coop_boss' || Boolean(report.telemetry.enemyPool?.boss))
      ? report.telemetry
      : undefined);
  const hasProtocolBreakdown = Boolean(data && (data.bossUplinkRows.length > 0 || data.bossOfficial.length > 0
    || Object.keys(data.bossUplink).length > 0));
  const teleFallbackRows: BattleRound['bossUplinkRows'] = !hasProtocolBreakdown && roundTele
    ? roundTele.operators
        .filter(op => op.totalDamage > 0)
        .map((op, idx) => ({
          seat: op.seat ?? report?.self ?? 1,
          identifier: idx + 1,
          charId: op.charId || undefined,
          operatorName: op.name,
          source: null,
          damage: op.totalDamage,
        }))
    : [];
  const hasTeleBossFallback = Boolean(
    !hasProtocolBreakdown
    && roundTele
    && (roundTele.teamTotalDamage > 0 || teleFallbackRows.length > 0 || Boolean(roundTele.enemyPool?.boss)),
  );
  const hasBreakdown = hasProtocolBreakdown || teleFallbackRows.length > 0;
  const recorded = hasBossDamage(data) || hasTeleBossFallback;
  const uplinkOnlyNoDownlink = isBossUplinkOnlyMissingDownlink(report, data);
  const defeated = Boolean(report?.defeatedBossRounds.includes(number));
  const teleBossPool = roundTele?.enemyPool?.boss ?? null;
  const bossMaxHp = (data?.bossHp && data.bossHp > 0 ? data.bossHp : null)
    ?? (teleBossPool && teleBossPool.maxHp > 0 ? teleBossPool.maxHp : null);

  const hasServerTotals = Boolean(
    data && (
      data.bossStatus === 'settlement'
      || Object.values(data.bossDamage).some(v => v > 0)
    ),
  );

  // Aggregate operator contributions uniformly with HUD via mergeProtocolBossOperatorRows before seat totals
  const opBars = (data || teleFallbackRows.length > 0)
    ? mergeProtocolBossOperatorRows({
        officialHits: data?.bossOfficial ?? [],
        uplinkHits: (data?.bossUplinkRows.length ? data.bossUplinkRows : teleFallbackRows),
        bossHp: bossMaxHp,
        normalizeName: raw => normalizeOperatorName(raw) || raw,
        resolveOwner: seat => (solo ? undefined : seatDisplayText(seat, report)),
        selfSeat: report?.self ?? null,
      })
    : [];
  const mergedOpSumBySeat: Record<number, number> = {};
  for (const op of opBars) {
    if (op.damage > 0) mergedOpSumBySeat[op.seat] = (mergedOpSumBySeat[op.seat] ?? 0) + op.damage;
  }

  // Aggregate per-seat damage (prefer server bossDamage, else max(official Top-3 sum, uplink sum, merged operator sum, 366 milestone floor))
  const baseSeatDamages = seats.map(s => {
    const rawServerDmg = data?.bossDamage[s];
    const seatUplinkRows = (data?.bossUplinkRows ?? []).filter(h => h.seat === s && h.damage > 0);
    const officialSum = (data?.bossOfficial ?? []).filter(h => h.seat === s).reduce((acc, h) => acc + h.damage, 0);
    const uplinkRowsSum = seatUplinkRows.reduce((acc, h) => acc + h.damage, 0);
    const hasPositiveUplink = seatUplinkRows.some(h => h.identifier >= 0 && h.charId !== '__env__');
    const envUplinkSum = seatUplinkRows
      .filter(h => h.identifier < 0 || h.charId === '__env__')
      .reduce((acc, h) => acc + h.damage, 0);
    const uplinkSum = Math.max(data?.bossUplink[s] ?? 0, uplinkRowsSum);
    const teleSelfDmg = !hasProtocolBreakdown
      && data?.bossDamage[s] === undefined
      && roundTele
      && roundTele.teamTotalDamage > 0
      && s === (report?.self ?? 1)
      ? roundTele.teamTotalDamage
      : 0;
    const seatMergedOpSum = (mergedOpSumBySeat[s] ?? 0) + (hasPositiveUplink ? envUplinkSum : 0);
    const observedBest = Math.max(officialSum, uplinkSum, seatMergedOpSum, teleSelfDmg);
    const rawPct = data?.bossPercent[s];
    const candidateMilestoneFloor = rawPct !== undefined && rawPct > 0 && bossMaxHp && bossMaxHp > 0
      ? Math.round((bossMaxHp * rawPct) / 100)
      : null;
    const serverDmg = rawServerDmg !== undefined && (rawServerDmg > 0 || (observedBest <= 0 && (candidateMilestoneFloor ?? 0) <= 0))
      ? rawServerDmg
      : undefined;
    const rawMilestoneFloor = serverDmg === undefined ? candidateMilestoneFloor : null;
    const useMilestone = rawMilestoneFloor !== null && rawMilestoneFloor > observedBest;
    const milestonePct = useMilestone ? rawPct! : null;
    const milestoneFloor = useMilestone ? rawMilestoneFloor : null;
    const damage = serverDmg !== undefined
      ? serverDmg
      : useMilestone
        ? null
        : (observedBest > 0 ? observedBest : null);
    const effectiveDamage = serverDmg !== undefined
      ? serverDmg
      : useMilestone
        ? rawMilestoneFloor!
        : observedBest;
    const sourceKind: 'server' | 'uplink' | 'top3' | 'milestone' | 'none' = serverDmg !== undefined
      ? 'server'
      : useMilestone
        ? 'milestone'
        : ((uplinkSum > 0 || teleSelfDmg > 0) && (Math.max(uplinkSum, teleSelfDmg) >= officialSum || seatMergedOpSum > officialSum))
          ? 'uplink'
          : officialSum > 0
            ? 'top3'
            : seatMergedOpSum > 0
              ? 'uplink'
              : 'none';
    // Avoid mixing stale boss_ratio (366) with newer official rank sum when server settlement hasn't arrived
    const hpPct = serverDmg !== undefined && rawPct !== undefined
      ? rawPct
      : (effectiveDamage > 0 && bossMaxHp && bossMaxHp > 0 ? (effectiveDamage / bossMaxHp) * 100 : (rawPct ?? null));
    const elimRound = report?.eliminated[s];
    const eliminated = elimRound !== undefined && number > elimRound;
    const isSelf = report?.self === s;
    return {
      seat: s,
      isSelf,
      color: resolveSeatChartColor(chart, s, isSelf),
      label: seatDisplayText(s, report),
      damage,
      effectiveDamage,
      sourceKind,
      hpPct,
      milestonePct,
      milestoneFloor,
      residualKind: null as 'exact' | 'cap' | null,
      residualValue: null as number | null,
      eliminated,
      elimRound,
    };
  });

  // 首领已击破但转阶段未下发全员总伤结算时，检查未归因余血：
  // 1) 其余参战席位均为全队口径且仅缺 1 席 -> 余血推算 (≈X万)
  // 2) 其余席位含单卡/达标局部口径且仅缺 1 席 -> 余血上限 (≤X万)，避免把队友非前3干员伤害误算进单人
  const observedTotalDamage = baseSeatDamages.reduce((acc, row) => acc + row.effectiveDamage, 0);
  const residualHp = defeated && !hasServerTotals && bossMaxHp && bossMaxHp > 0
    ? Math.max(0, bossMaxHp - observedTotalDamage)
    : 0;
  const missingActiveSeats = baseSeatDamages.filter(r => !r.eliminated && r.effectiveDamage <= 0);
  const knownActiveSeats = baseSeatDamages.filter(r => r.effectiveDamage > 0);
  const canExactResidualFill = residualHp > 0
    && missingActiveSeats.length === 1
    && knownActiveSeats.length > 0
    && knownActiveSeats.every(r => r.sourceKind === 'server' || (r.sourceKind === 'uplink' && r.isSelf));
  const canCapResidualFill = residualHp > 0 && missingActiveSeats.length === 1 && !canExactResidualFill;
  const residualSeat = (canExactResidualFill || canCapResidualFill) ? missingActiveSeats[0].seat : null;

  const seatDamages = baseSeatDamages.map(row => {
    if (row.seat !== residualSeat) return row;
    if (canExactResidualFill) {
      return {
        ...row,
        effectiveDamage: residualHp,
        hpPct: bossMaxHp && bossMaxHp > 0 ? (residualHp / bossMaxHp) * 100 : null,
        residualKind: 'exact' as const,
        residualValue: residualHp,
      };
    }
    return {
      ...row,
      residualKind: 'cap' as const,
      residualValue: residualHp,
    };
  });

  const teamTotalDamage = seatDamages.reduce((acc, row) => acc + row.effectiveDamage, 0);
  const unattributedHp = defeated && !hasServerTotals && bossMaxHp && bossMaxHp > 0 && !canExactResidualFill
    ? Math.max(0, bossMaxHp - teamTotalDamage)
    : 0;
  const rawRemainByDamage = bossMaxHp !== null ? Math.max(0, bossMaxHp - teamTotalDamage) : null;
  const useTeleLiveRemain = Boolean(!defeated && !hasServerTotals && teleBossPool && teleBossPool.maxHp > 0);
  const bossRemainHp = bossMaxHp !== null
    ? (defeated
        ? 0
        : useTeleLiveRemain
          ? Math.min(rawRemainByDamage ?? teleBossPool!.hp, Math.max(0, teleBossPool!.hp))
          : rawRemainByDamage)
    : null;
  const effectiveDepletedHp = useTeleLiveRemain && bossMaxHp !== null && bossRemainHp !== null
    ? Math.max(teamTotalDamage, Math.max(0, bossMaxHp - bossRemainHp))
    : teamTotalDamage;
  const bossDamagePct = bossMaxHp && bossMaxHp > 0 ? Math.min(100, (effectiveDepletedHp / bossMaxHp) * 100) : null;

  const opTotal = opBars.reduce((acc, item) => acc + item.damage, 0);
  const shareDenom = teamTotalDamage > 0 ? Math.max(teamTotalDamage, opTotal) : opTotal;
  const opMax = Math.max(1, ...opBars.map(item => item.damage));
  const opScale = niceTicks(opMax, 4);
  const mvpOp = opBars[0] ?? null;
  const hasLiveBossDamage = Boolean(
    data && (
      Object.values(data.bossDamage).some(v => v > 0)
      || Object.values(data.bossUplink).some(v => v > 0)
      || Object.values(data.bossPercent).some(v => v > 0)
    ),
  );

  // Segmented Boss HP Bar slices (proportional to Boss Max HP; normalized cleanly across 100% on overkill or defeated server settlement so no empty black gap remains)
  const rawSegTotalPct = bossMaxHp && bossMaxHp > 0
    ? seatDamages.reduce((sum, r) => sum + (r.effectiveDamage > 0 ? (r.effectiveDamage / bossMaxHp) * 100 : 0), 0)
    : 0;
  const normalizeDefeatedServer = Boolean(defeated && hasServerTotals && rawSegTotalPct > 0);
  const segScale = rawSegTotalPct > 100 || normalizeDefeatedServer ? 100 / rawSegTotalPct : 1;
  const hpSegments = bossMaxHp && bossMaxHp > 0
    ? seatDamages
        .filter(r => r.effectiveDamage > 0)
        .sort((a, b) => b.effectiveDamage - a.effectiveDamage)
        .map(r => {
          const truePct = (r.effectiveDamage / bossMaxHp) * 100;
          return { ...r, truePct, widthPct: truePct * segScale };
        })
    : [];
  const attributedWidthPct = Math.min(100, hpSegments.reduce((s, seg) => s + seg.widthPct, 0));
  const unattributedWidthPct = unattributedHp > 0
    ? Math.max(0, 100 - attributedWidthPct)
    : (defeated && attributedWidthPct < 99.9 ? Math.max(0, 100 - attributedWidthPct) : 0);
  const usedWidthPct = defeated ? 100 : attributedWidthPct;
  const remainPct = defeated ? 0 : Math.max(0, 100 - usedWidthPct);

  // Donut data: in solo mode with operator data -> operator share donut; in coop -> seat contribution donut
  const useSoloOpDonut = solo && opBars.length > 0;
  const donutSlices: BossDonutSlice[] = useSoloOpDonut
    ? (() => {
        const top: BossDonutSlice[] = opBars.slice(0, 4).map((op, i) => ({
          key: op.key,
          label: op.name,
          value: op.damage,
          color: chart.series[i % chart.series.length],
        }));
        const rest = opBars.slice(4).reduce((s, o) => s + o.damage, 0);
        if (rest > 0) top.push({ key: 'rest', label: `其余 ${opBars.length - 4} 人`, value: rest, color: chart.slate });
        return top;
      })()
    : seatDamages
        .filter(r => r.effectiveDamage > 0)
        .sort((a, b) => b.effectiveDamage - a.effectiveDamage)
        .map(r => ({
          key: `seat-${r.seat}`,
          label: r.label,
          value: r.effectiveDamage,
          color: r.color,
        }));

  const activeSeatRows = seatDamages.filter(r => !r.eliminated || r.effectiveDamage > 0);
  const deadSeatRows = seatDamages.filter(r => r.eliminated && r.effectiveDamage <= 0);
  const seatColorBySeat = new Map<number, string>(seatDamages.map(r => [r.seat, r.color]));

  return <div className="d-boss-shell">
    <div className="d-section-head">
      <h2>Boss 伤害剖析</h2>
      <div className="d-inline">
        {bossRoundList.map(round => {
          const isDefeated = report?.defeatedBossRounds.includes(round);
          const isHidden = isHiddenBossRound(report, round);
          return <button type="button" className="d-button d-small" key={round}
            aria-pressed={number === round} onClick={() => onRound(round)}>
            R{round}{isHidden ? ' · 隐藏' : ''}{isDefeated ? ' · 已击败' : ''}
          </button>;
        })}
      </div>
    </div>

    {reference}

    {(data || hasTeleBossFallback) && (recorded || bossMaxHp !== null || defeated) && (
      <>
        {/* Tier 1: Compact Hero KPI Strip + Multi-Seat Segmented Boss HP Bar */}
        <section className="d-boss-hero" aria-label={`R${number} 首领削血总览`}>
          <header className="d-boss-hero-head">
            <div className="d-boss-vis-title">
              {defeated ? <span className="d-boss-badge is-win"><Trophy size={12} />已击败首领</span>
                : <span className="d-boss-badge"><Flame size={12} />R{number} 首领战</span>}
              <span className="d-muted">
                {data?.bossStatus === 'settlement' ? '已取得服务器伤害结算'
                  : data?.bossEnded
                    ? (hasServerTotals ? '首领阶段已结束' : '首领已结束（转阶段未下发全员总伤结算，当前为前3干员与本端上报）')
                    : data?.bossStatus === 'reported'
                      ? (data.bossOfficial.length ? '已同步实时伤害与官方榜单' : '实时伤害快照')
                      : data?.bossOfficial.length
                        ? (hasLiveBossDamage ? '已同步实时伤害与官方榜单' : '已收到榜单，未取得服务器伤害结算（战斗中仅广播单干员 Top 3，4 人总伤在结算后同步）')
                        : hasTeleBossFallback && teamTotalDamage > 0 ? '实时遥测统计（待服务端首领结算同步）'
                          : hasBreakdown ? '实时统计' : '等待伤害入表'}
                {data?.bossRoundInferred ? ' · 回合按最近确认进度关联，等待场景校正' : ''}
              </span>
            </div>

            <div className="d-boss-kpi-strip">
              <div className="d-boss-kpi is-primary">
                <small>{solo ? '累计输出' : (hasServerTotals ? '全队输出' : '已观测输出')}</small>
                <b>{formatTelemetryTotal(teamTotalDamage)}</b>
              </div>
              {bossMaxHp !== null && (
                <div className="d-boss-kpi">
                  <small>首领血量</small>
                  <b>{formatTelemetryTotal(bossMaxHp)}</b>
                </div>
              )}
              {bossRemainHp !== null && (
                <div className="d-boss-kpi">
                  <small>首领剩余</small>
                  <b className={defeated ? 'is-win' : 'is-alert'}>
                    {defeated ? '已击破' : formatTelemetryTotal(bossRemainHp)}
                  </b>
                </div>
              )}
              {mvpOp && (
                <div className="d-boss-kpi is-mvp">
                  <small>主力输出</small>
                  <b>
                    {mvpOp.name}
                    <em>{shareDenom > 0 ? `${leaderDigits.format((mvpOp.damage / shareDenom) * 100)}%` : ''}</em>
                  </b>
                </div>
              )}
            </div>
          </header>

          {uplinkOnlyNoDownlink && (
            <div className="d-report-npcap-hint" role="note">
              暂未收到房间结算数据（仅实时统计），队友昵称/头像与部分队友首领伤害可能缺失。建议安装 Npcap 后以管理员身份重启应用，将自动切换驱动通道获取完整首领战报。
            </div>
          )}

          {bossDamagePct !== null && (
            <div className="d-boss-hp-segmented">
              <div className="d-boss-hp-labels">
                <small><b className="d-prts-slash">//</b>首领削血分布（按席位归因）</small>
                <b>
                  {defeated
                    ? (bossDamagePct >= 99.5
                        ? '100% · 已击破'
                        : `已记录 ${leaderDigits.format(bossDamagePct)}% · 已击破`)
                    : `已削血 ${leaderDigits.format(bossDamagePct)}% · 剩余 ${leaderDigits.format(remainPct)}%`}
                </b>
              </div>
              <div className="d-boss-seg-track" role="img" aria-label={`首领削血 ${leaderDigits.format(bossDamagePct)}%`}>
                {hpSegments.map(seg => {
                  const ink = contrastInkForHex(seg.color);
                  const normalizedForDefeat = normalizeDefeatedServer && rawSegTotalPct < 99.5;
                  const displayPct = normalizedForDefeat ? seg.widthPct : seg.truePct;
                  const pctText = `${leaderDigits.format(displayPct)}%`;
                  const segTitle = normalizedForDefeat
                    ? `${seg.label}: ${formatTelemetryTotal(seg.effectiveDamage)}（占已记录 ${leaderDigits.format(seg.widthPct)}% · 削血 ${leaderDigits.format(seg.truePct)}%）`
                    : `${seg.label}: ${seg.residualKind === 'exact' ? '≈' : seg.sourceKind === 'milestone' ? '≥' : ''}${formatTelemetryTotal(seg.effectiveDamage)}（削血 ${leaderDigits.format(seg.truePct)}%）`;
                  return (
                    <span
                      key={seg.seat}
                      className="d-boss-seg-fill"
                      style={{ width: `${seg.widthPct}%`, background: seg.color }}
                      title={segTitle}
                    >
                      {seg.widthPct >= 10 ? (
                        <em className="d-boss-seg-label" style={{ color: ink }}>
                          <span className="d-boss-seg-name">{seg.label}</span>
                          <b className="d-boss-seg-pct">{pctText}</b>
                        </em>
                      ) : seg.widthPct >= 4.5 ? (
                        <em className="d-boss-seg-label is-compact" style={{ color: ink }}>
                          <b className="d-boss-seg-pct">{pctText}</b>
                        </em>
                      ) : null}
                    </span>
                  );
                })}
                {unattributedWidthPct > 0 && (
                  <span
                    className="d-boss-seg-remain"
                    style={{ width: `${unattributedWidthPct}%` }}
                    title={`首领已击破，未归因余血 ${formatTelemetryTotal(unattributedHp > 0 ? unattributedHp : Math.max(0, (bossMaxHp ?? 0) - teamTotalDamage))}（含未入前3席位与其余席位非前3干员伤害）`}
                  >
                    {unattributedWidthPct >= 10 ? (
                      <em>未归因 {leaderDigits.format(unattributedWidthPct)}%</em>
                    ) : unattributedWidthPct >= 4.5 ? (
                      <em>{leaderDigits.format(unattributedWidthPct)}%</em>
                    ) : null}
                  </span>
                )}
                {remainPct > 0 && (
                  <span className="d-boss-seg-remain" style={{ width: `${remainPct}%` }}>
                    {remainPct >= 10 ? (
                      <em>剩余 {leaderDigits.format(remainPct)}%</em>
                    ) : remainPct >= 4.5 ? (
                      <em>{leaderDigits.format(remainPct)}%</em>
                    ) : null}
                  </span>
                )}
              </div>
              <div className="d-boss-seg-ruler" aria-hidden="true">
                <span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span>
              </div>
            </div>
          )}
        </section>

        {/* Tier 2: 2-Column Complementary Multi-Chart Matrix */}
        <div className="d-boss-charts-grid">
          {/* Left Panel: Precision Ring Donut + Active Breakdown + Compact Eliminated Footer */}
          <section className="d-boss-panel" aria-label={useSoloOpDonut ? '干员伤害占比环图' : '团队输出贡献环图'}>
            <header className="d-tele-subhead">
              <span><b className="d-prts-slash">//</b>{useSoloOpDonut ? '干员伤害占比' : '团队输出构成'}</span>
              <small>{useSoloOpDonut ? `${opBars.length} 名干员` : `${activeSeatRows.length} 席参战`}</small>
            </header>

            <div className="d-boss-donut-wrap">
              <BossContributionDonut
                slices={donutSlices}
                chart={chart}
                centerValue={
                  !useSoloOpDonut && teamTotalDamage > 0
                    ? formatTelemetryTotal(teamTotalDamage)
                    : defeated ? '100%'
                      : bossDamagePct !== null ? `${leaderDigits.format(bossDamagePct)}%`
                        : formatTelemetryTotal(teamTotalDamage)
                }
                centerSub={
                  !useSoloOpDonut && teamTotalDamage > 0
                    ? (hasServerTotals || canExactResidualFill ? '全队输出' : '已观测输出')
                    : bossDamagePct !== null ? '削血进度' : '累计输出'
                }
              />

              <div className="d-boss-contrib-list">
                {useSoloOpDonut ? (
                  donutSlices.map(s => {
                    const share = opTotal > 0 ? (s.value / opTotal) * 100 : 0;
                    return (
                      <div key={s.key} className="d-boss-contrib-item">
                        <i style={{ background: s.color }} />
                        <span className="d-boss-contrib-name">{s.label}</span>
                        <b>{formatTelemetryTotal(s.value)}</b>
                        <small>{leaderDigits.format(share)}%</small>
                      </div>
                    );
                  })
                ) : (
                  activeSeatRows.map(row => {
                    const teamShare = hasServerTotals && teamTotalDamage > 0 && row.effectiveDamage > 0
                      ? (row.effectiveDamage / teamTotalDamage) * 100
                      : null;
                    const belowThreshold = !row.eliminated
                      && teamTotalDamage > 0
                      && row.effectiveDamage === 0
                      && row.damage === 0
                      && row.milestoneFloor === null;
                    const missingBecauseTop3Only = row.damage === null && row.milestoneFloor === null && !hasServerTotals && ((data?.bossOfficial.length ?? 0) > 0 || hasBreakdown);
                    const partialTag = !hasServerTotals && row.damage !== null
                      ? (row.sourceKind === 'uplink' ? (row.isSelf ? '全队' : '上报') : row.sourceKind === 'top3' ? '单卡' : null)
                      : null;
                    const seatSourceTitle = belowThreshold
                      ? '伤害未能达到触发要求（存活但尚未触发首领伤害播报门槛）'
                      : row.residualKind === 'exact' && row.residualValue !== null
                        ? `首领已击破，其余席位均为全队口径，按剩余血量推算约为 ${formatTelemetryTotal(row.residualValue)}`
                        : row.residualKind === 'cap' && row.residualValue !== null
                          ? `首领已击破，未归因余血 ${formatTelemetryTotal(row.residualValue)} 同时包含该席位与其他席位未入前3的干员，故其伤害上限为 ≤${formatTelemetryTotal(row.residualValue)}`
                          : row.milestonePct !== null
                            ? `已触发服务端 ${row.milestonePct}% 削血达标信号${row.milestoneFloor ? `（下限 ≥ ${formatTelemetryTotal(row.milestoneFloor)}）` : ''}，精确总伤待首领结算同步`
                            : row.sourceKind === 'uplink'
                              ? (row.isSelf
                                ? '同屏首领房本地实测上行伤害（含本机全部干员及灼燃/策略效果；异侧队友未收到全员结算前仅显示单卡前3）'
                                : '同屏首领房本地实测上行伤害（同屏队友观测合计；最终以服务端全员结算为准）')
                              : row.sourceKind === 'top3'
                                ? '异侧首领房仅可见服务端单卡前3快照；隐藏关转场不发R14总伤结算，其余输出计入未归因'
                                : missingBecauseTop3Only
                                  ? '异侧首领房仅可见服务端单卡前3快照，该席位暂未进入前3且未收到全员总伤结算包'
                                  : undefined;
                    return (
                      <div
                        key={row.seat}
                        className="d-boss-contrib-item"
                        data-self={row.isSelf}
                        title={seatSourceTitle}
                      >
                        <i style={{ background: row.color }} />
                        <span className="d-boss-contrib-name">{seatName(row.seat, report, perspective)}</span>
                        <b title={row.damage !== null && row.damage >= 10_000 ? `${row.sourceKind === 'server' ? '精确伤害' : '已观测下限'} ${formatReportNumber(row.damage)}` : undefined}>
                          {row.damage !== null
                            ? `${row.sourceKind === 'top3' || (hasServerTotals && row.sourceKind !== 'server') ? '≥' : ''}${formatTelemetryTotal(row.damage)}`
                            : row.milestoneFloor !== null
                              ? `≥${formatTelemetryTotal(row.milestoneFloor)}`
                              : row.residualKind === 'exact' && row.residualValue !== null
                                ? `≈${formatTelemetryTotal(row.residualValue)}`
                                : row.residualKind === 'cap' && row.residualValue !== null
                                  ? `≤${formatTelemetryTotal(row.residualValue)}`
                                  : '—'}
                        </b>
                        <small title={seatSourceTitle}>
                          {belowThreshold
                            ? '未达触发门槛'
                            : teamShare !== null
                              ? `队 ${leaderDigits.format(teamShare)}%`
                            : row.residualKind === 'exact' && row.hpPct !== null
                              ? `余血推算 · 血${leaderDigits.format(row.hpPct)}%`
                              : row.residualKind === 'cap'
                                ? '未入前3 · 余血上限'
                                : partialTag && row.hpPct !== null
                                  ? `${partialTag} · 血${leaderDigits.format(row.hpPct)}%`
                                  : partialTag
                                    ? partialTag
                                    : row.milestonePct !== null
                                      ? `达 ${row.milestonePct}%`
                                      : row.hpPct !== null
                                        ? `血 ${leaderDigits.format(row.hpPct)}%`
                                        : missingBecauseTop3Only
                                          ? '未入前3'
                                          : '—'}
                        </small>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {!solo && deadSeatRows.length > 0 && (
              <div className="d-boss-dead-strip">
                <span className="d-boss-dead-label"><Skull size={11} />未参战</span>
                <div className="d-boss-dead-tags">
                  {deadSeatRows.map(row => (
                    <span key={row.seat} className="d-boss-dead-chip">
                      {row.label} <small>R{row.elimRound}阵亡</small>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Right Panel: Micro-Grid Ranked Operator Chart (or Seat Column Chart fallback) */}
          <section className="d-boss-panel" aria-label={opBars.length > 0 ? '参战干员首领输出排行' : '各席位首领伤害对比'}>
            {opBars.length > 0 ? (
              <>
                <header className="d-tele-subhead">
                  <span><b className="d-prts-slash">//</b>参战干员首领输出排行（Top {Math.min(10, opBars.length)}）</span>
                  <small>
                    {(data?.bossOfficial.length ?? 0) > 0 && (data?.bossUplinkRows.length ?? 0) > 0
                      ? (teamTotalDamage > opTotal * 1.01
                          ? `官方榜+本端共${opBars.length}干员合计 ${formatTelemetryTotal(opTotal)}`
                          : `源自官方榜单与本端上报 · 合计 ${formatTelemetryTotal(opTotal)}`)
                      : (data?.bossOfficial.length ?? 0) > 0
                        ? (teamTotalDamage > opTotal * 1.01
                            ? `官方前${opBars.length}干员合计 ${formatTelemetryTotal(opTotal)}（其余席位见左侧总览）`
                            : `源自官方榜单 · 合计 ${formatTelemetryTotal(opTotal)}`)
                        : hasTeleBossFallback
                          ? `源自实时遥测 · 合计 ${formatTelemetryTotal(opTotal)}`
                          : `源自本端上报 · 合计 ${formatTelemetryTotal(opTotal)}`}
                  </small>
                </header>

                <div className="d-boss-op-chart-body">
                  {opBars.slice(0, 10).map((op, idx) => {
                    const pct = shareDenom > 0 ? (op.damage / shareDenom) * 100 : 0;
                    const barW = Math.max(2.5, (op.damage / opScale.top) * 100);
                    const barColor = solo
                      ? chart.series[idx % chart.series.length]
                      : (seatColorBySeat.get(op.seat) ?? (idx === 0 ? chart.ochre : chart.blue));
                    return (
                      <div key={op.key} className="d-boss-op-row" data-top={idx === 0}>
                        <span className="d-tele-rank">#{String(idx + 1).padStart(2, '0')}</span>
                        <CompactOperatorBadge name={op.name} charId={op.charId} size={24} />
                        <span className="d-boss-op-name">
                          <strong title={op.name}>{op.name}</strong>
                          {!solo && (() => {
                            const ownerLabel = seatDisplayText(op.seat, report);
                            return (
                              <small title={ownerLabel}>
                                <em className="d-seat-dot" style={{ background: barColor }} />
                                <span className="d-boss-op-owner">{ownerLabel}</span>
                              </small>
                            );
                          })()}
                        </span>
                        <span className="d-boss-grid-track" aria-hidden="true">
                          {opScale.ticks.slice(1, -1).map(t => (
                            <s key={t} className="d-grid-vtick" style={{ left: `${(t / opScale.top) * 100}%` }} />
                          ))}
                          <i
                            className="d-boss-op-fill"
                            style={{
                              width: `${barW}%`,
                              background: `linear-gradient(90deg, color-mix(in srgb, ${barColor} 74%, transparent), ${barColor})`,
                            }}
                          />
                        </span>
                        <span className="d-boss-op-val">
                          <b>{formatTelemetryTotal(op.damage)}</b>
                          <small>{leaderDigits.format(pct)}%</small>
                        </span>
                      </div>
                    );
                  })}

                  <div className="d-boss-axis-scale" aria-hidden="true">
                    <span /><span /><span />
                    <div className="d-boss-axis-ticks">
                      {opScale.ticks.map(t => (
                        <small key={t}>{formatAxisNumber(t)}</small>
                      ))}
                    </div>
                    <span />
                  </div>
                </div>
              </>
            ) : (
              <>
                <header className="d-tele-subhead">
                  <span><b className="d-prts-slash">//</b>各席位首领伤害柱图</span>
                  <small>合计 {formatTelemetryTotal(teamTotalDamage)}</small>
                </header>
                <BossSeatColumnSvg
                  chart={chart}
                  rows={seatDamages.map(r => ({
                    seat: r.seat,
                    label: r.label,
                    damage: r.effectiveDamage,
                    color: r.color,
                    eliminated: r.eliminated,
                  }))}
                />
              </>
            )}
          </section>
        </div>
      </>
    )}

    {!recorded && (() => {
      const latestObservedRound = Math.max(report?.current ?? 0, report?.rounds.at(-1)?.number ?? 0);
      const firstBossRound = bossRoundList[0] ?? 14;
      const reachedBossRound = Boolean(
        data?.bossEnded
        || data?.phase === 'boss'
        || latestObservedRound >= firstBossRound,
      );
      return (
        <div className="d-report-empty">
          <span>
            {data?.bossEnded
              ? `R${number} Boss 战斗阶段已结束，但未采到伤害。`
              : data?.phase === 'boss'
                ? `已采到 R${number} Boss 开战阶段，尚未采到伤害。`
                : !reachedBossRound
                  ? (latestObservedRound > 0
                      ? `当前对局进行至 R${latestObservedRound}，到达 R${number} 首领战后将自动记录实时伤害与结算。`
                      : `进入卫戍协议并到达 R${number} 首领战后，将自动记录实时伤害与结算。`)
                  : `尚未记录到 R${number} 的 Boss 战伤害。`}
          </span>
          {report && !report.current && reachedBossRound && (
            <span className="d-report-npcap-hint">
              暂未收到房间结算数据（仅获取到实时统计，Windows 内置通道可能受防火墙拦截）。建议安装 Npcap 后以管理员身份重启应用，将自动切换驱动通道获取完整首领伤害与队友昵称。
            </span>
          )}
          <RoundPreviewLink report={report} number={number} open={onPreview} />
        </div>
      );
    })()}

    {data && hasBreakdown && (
      <details className="d-round-fold">
        <summary>原始 Boss 伤害明细表（{data.bossOfficial.length + data.bossUplinkRows.length} 条）</summary>
        <div className="d-report-table"><table>
          <thead><tr>{['来源', '座位', '参战干员 / 编号', '类型', '伤害'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>
            {seats.filter(seat => data.bossUplink[seat] !== undefined).map(seat => <tr key={`sum-${seat}`}>
              <th scope="row">实时统计合计</th><td>{seatName(seat, report, perspective)}</td><td>—</td><td>—</td><td>{formatReportNumber(data.bossUplink[seat])}</td>
            </tr>)}
            {[...data.bossOfficial, ...data.bossUplinkRows].map((hit, i) => {
              const isEnv = hit.identifier < 0 || hit.charId === '__env__';
              const isSelfHit = hit.seat === (report?.self ?? perspective);
              return (
                <tr key={i}>
                  <th scope="row">{i < data.bossOfficial.length ? '官方榜单' : '实时统计'}</th>
                  <td>{seatName(hit.seat, report, perspective)}</td>
                  <td>
                    {isEnv ? (
                      <span className="d-boss-op">
                        <span>{isSelfHit ? '场地/策略伤害' : '分场同步总伤'}</span>
                        <small className="d-muted">{isSelfHit ? '环境' : '同步'}</small>
                      </span>
                    ) : hit.operatorName || hit.charId ? (() => {
                      const clean = normalizeOperatorName(hit.operatorName || '') || hit.operatorName || hit.charId || `#${hit.identifier}`;
                      return (
                        <span className="d-boss-op">
                          <CompactOperatorBadge name={clean} charId={hit.charId} size={20} />
                          <span>{clean}</span>
                          <small className="d-muted">#{hit.identifier}</small>
                        </span>
                      );
                    })() : hit.identifier}
                  </td>
                  <td>{hit.source === null ? '—' : bossSourceLabels[hit.source] ?? '未知'}</td>
                  <td>{formatReportNumber(hit.damage)}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </details>
    )}
  </div>;
}
