// 青逝痕 Tenkinoko 制作
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, Crosshair, Lock, PanelRightOpen, Skull, Unlock, X } from 'lucide-react';
import { PRODUCT_BRAND } from '../brand/productBrand';
import { META_COMPS, type MetaCompGuide } from '../data/strongholdData';
import { getPrimaryOperatorAvatar, PRTS_OPERATOR_TIERS, resolveOperatorAvatars } from '../data/prtsAvatars';
import { CURRENT_SEQUENCE_ID, resolveCompSequence } from '../data/seasonMeta';
import { getActiveSeasonCatalog, subscribeSeasonCatalog } from '../data/seasonCatalog';
import { buildPlazaGuidesAndMaps, EMPTY_PLAZA_CACHE, loadCachedPlazaState, type PlazaCacheState } from '../shared/plazaSyncStore';
import { evaluateCompUnderBans, getRecommendedPaceForRound } from '../utils/tacticalLogic';
import {
  REPORT_SEATS,
  defaultBossRound,
  hasBossDamage,
  readBattleReport,
  reportBossRounds,
  reportLeader,
} from './battleReportData';
import { metricText } from './battleRoundOutcome';
import { buildDeckMatchKey, readPersistedWishlist, WISHLIST_STORAGE_PREFIX } from './BattleReportDeckPool';
import { seatDisplayText } from './BattleReportPanels';
import { EnemyAvatar } from './BattleReportSpawns';
import { CompactOperatorBadge } from './BattleReportTelemetry';
import { buildStaticCompGuideTacticalBrief } from './compGuideTacticalBrief';
import { EquipIcon } from './EquipIcon';
import { workshopLineupToMetaCompGuide, type WorkshopLineup } from './lineupWorkshopModel';
import { loadSavedWorkshopLineups } from './lineupWorkshopStorage';
import { formatTelemetryRate, formatTelemetryTotal, isNonOperatorEnvRow, isSoloMode, type DeckPoolOperator } from './combatTelemetry';
import { maxRoundForMode } from './battleBanSync';
import { formatCovenantsTooltip, normalizeOperatorName } from './covenantBonds';
import { computeOperatorOdds } from './deckPoolMath';
import {
  HUD_COLLAPSED_WINDOW_HEIGHT,
  HUD_SCALE_SPECS,
  buildHudBossTeamData,
  buildHudCompanionOverlayData,
  buildHudLeakData,
  buildHudMiniSummary,
  buildHudWavePlan,
  formatHudCnNumber,
  isHudPointInsideRect,
  mergeProtocolBossOperatorRows,
  resolveCovenantBondSlug,
  resolveHudChosenWaveRound,
  resolveHudLegacySyncLockTransition,
  type HudDockPosition,
  type HudLeftCompanionMode,
  type HudLeftCompanionStyle,
} from './hudTelemetryViewModel';
import { contrastInkForHex, getThemeChartPalette, resolveSeatChartColor } from './prtsChartKit';
import {
  emulatorShortLabel,
  isEmulatorClientSource,
  writeHudAutoPassthrough,
  type HudOverlayState,
  type HudScale,
} from './battleReports';
import { applyDesktopTheme, nextTerminalTheme, readDesktopTheme, subscribeDesktopTheme, type DesktopThemeId } from './desktopTheme';
import {
  deriveCompShopTargets,
  extractCanonicalEquipNamesFromTexts,
  mergeShopTargets,
  readShopTargetUserState,
  removeOrMuteShopTarget,
  SHOP_TARGETS_CHANGE_EVENT,
  SHOP_TARGETS_STORAGE_KEY,
  toggleShopTargetEntry,
  type GameOverlayBridgeState,
  type ShopTargetEntry,
} from './shopTargetStore';
import './desktop.css';
import './battleReports.css';
import './closureTheme.css';
import './terminalThemes.css';

export type HudNormalPage = 'intel' | 'peers' | 'leak' | 'dps';
export type HudRibbonTab = 'round' | 'roster' | 'equip' | 'board' | 'telem' | 'intel';
type HudTab = 'intel' | 'leak' | 'dps';
type HudDpsSub = 'team' | 'ops';
type HudOpCheckState = 'none' | 'owned' | 'elite';

const HUD_PAGE_STORAGE_KEY = 'prts:hud-normal-page:v2';
const HUD_COLLAPSED_STORAGE_KEY = 'prts:hud-collapsed:v1';
const HUD_V2_OP_CHECKS_STORAGE_KEY = 'prts:hud-v2-op-checks:v1';

const HUD_V2_LEFT_MODE_LABELS: Record<HudLeftCompanionMode, string> = {
  auto: '左标:自动 ▾',
  bonds: '左标:盟约 ▾',
  leak: '左标:漏兜 ▾',
  dps: '左标:DPS ▾',
  off: '左标:已关 ▾',
};

const HUD_V2_LEFT_MODE_OPTIONS: ReadonlyArray<{
  key: HudLeftCompanionMode;
  title: string;
  desc: string;
}> = [
  { key: 'auto', title: '自动跟随', desc: '随阶段切换' },
  { key: 'bonds', title: '锁定盟约', desc: '本数+盟约' },
  { key: 'leak', title: '锁定漏兜', desc: '漏怪+兜底' },
  { key: 'dps', title: '锁定 DPS', desc: '首领伤害条' },
  { key: 'off', title: '关闭左标', desc: '隐藏伴生条' },
];

const HUD_V2_DOCK_CYCLE: readonly HudDockPosition[] = ['center', 'right', 'left'];
const HUD_V2_DOCK_LABELS: Record<HudDockPosition, string> = {
  center: '顶中',
  right: '顶右',
  left: '顶左',
};
const HUD_V2_ALPHA_STEPS = [1, 0.86, 0.72] as const;
const ROMAN_TIER_TO_NUM: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };

function stripDerivedPrefix(raw: string): string {
  return String(raw || '').replace(/【推导】\s*/g, '').trim();
}

function readSavedOpChecks(): Record<string, HudOpCheckState> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(HUD_V2_OP_CHECKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, HudOpCheckState> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (v === 'none' || v === 'owned' || v === 'elite') out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function parseTierBadge(rawTier?: string, name?: string): { num: number; label: string } {
  const fromName = name ? PRTS_OPERATOR_TIERS[normalizeOpName(name)] : undefined;
  const token = String(rawTier || fromName || '').trim().toUpperCase();
  if (token in ROMAN_TIER_TO_NUM) {
    const num = ROMAN_TIER_TO_NUM[token];
    return { num, label: `${num}阶` };
  }
  const n = Number.parseInt(token.replace(/[^0-9]/g, ''), 10);
  if (Number.isFinite(n) && n >= 1 && n <= 6) {
    return { num: n, label: `${n}阶` };
  }
  return { num: 3, label: '' };
}

function readSavedHudCollapsed(): boolean {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(HUD_COLLAPSED_STORAGE_KEY) === '1';
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

function FoldTriangleIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <span className={`d-hud-fold-icon${collapsed ? ' is-collapsed' : ''}`} aria-hidden="true">
      <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
        <path d="M1.6 2.75h6.8L5 7.95 1.6 2.75z" />
      </svg>
    </span>
  );
}

const HUD_SCALE_CYCLE: readonly HudScale[] = ['sm', 'md', 'lg'];
function nextHudScale(current: HudScale): HudScale {
  const idx = HUD_SCALE_CYCLE.indexOf(current);
  return HUD_SCALE_CYCLE[(idx + 1) % HUD_SCALE_CYCLE.length];
}

function normalizeHudState(
  raw: Partial<HudOverlayState> | null | undefined,
  fallbackScale?: HudScale,
): HudOverlayState {
  const rawGuide = raw?.guide && typeof raw.guide === 'object' ? raw.guide : undefined;
  return {
    ...raw,
    open: raw?.open ?? true,
    locked: Boolean(raw?.locked),
    scale: raw?.scale ?? fallbackScale ?? 'md',
    dock: raw?.dock === 'right' || raw?.dock === 'left' || raw?.dock === 'center' ? raw.dock : undefined,
    leftMode: raw?.leftMode === 'auto' || raw?.leftMode === 'bonds' || raw?.leftMode === 'leak' || raw?.leftMode === 'dps' || raw?.leftMode === 'off'
      ? raw.leftMode
      : undefined,
    leftStyle: raw?.leftStyle === 'minimal' || raw?.leftStyle === 'frosted' ? raw.leftStyle : undefined,
    alphaIndex: typeof raw?.alphaIndex === 'number' && Number.isFinite(raw.alphaIndex)
      ? Math.max(0, Math.min(2, Math.trunc(raw.alphaIndex)))
      : undefined,
    shortcut: raw?.shortcut || '',
    shortcutAvailable: raw?.shortcutAvailable ?? false,
    status: raw?.status || 'starting',
    report: raw?.report ?? null,
    guide: {
      round: typeof rawGuide?.round === 'number' && Number.isFinite(rawGuide.round) ? rawGuide.round : 1,
      compTitle: typeof rawGuide?.compTitle === 'string' ? rawGuide.compTitle : '',
      paceTip: typeof rawGuide?.paceTip === 'string' ? rawGuide.paceTip : '',
      suggestedOperators: Array.isArray(rawGuide?.suggestedOperators) ? rawGuide.suggestedOperators : [],
      selectedCompId: typeof rawGuide?.selectedCompId === 'string' ? rawGuide.selectedCompId : undefined,
      bannedCovenants: Array.isArray(rawGuide?.bannedCovenants) ? rawGuide.bannedCovenants : undefined,
      bannedOperators: Array.isArray(rawGuide?.bannedOperators) ? rawGuide.bannedOperators : undefined,
    },
  };
}

interface HudOpRow {
  key: string;
  seat?: number;
  charId?: string;
  name: string;
  owner?: string;
  isSelf?: boolean;
  damage: number;
  dps: number | null;
  share: number;
  bossHpPct?: number | null;
}

interface HudThemeTokens {
  surfaceLocked: string;
  surfaceSolid: string;
  bossLocked: string;
  bossSolid: string;
  leakAlertLocked: string;
  leakAlertSolid: string;
  headerBg: string;
  headerBorder: string;
  cardBg: string;
  cardBorder: string;
  trackBg: string;
  trackBorder: string;
  controlBg: string;
  controlBorder: string;
  capsuleBg: string;
  capsuleBorder: string;
  text: string;
  textSec: string;
  textMuted: string;
  accent: string;
  accentFg: string;
  secondary: string;
  secondaryFg: string;
  warn: string;
  warnFg: string;
  danger: string;
  safeBg: string;
}

function resolveHudThemeTokens(themeId: DesktopThemeId, isLiteBrand: boolean): HudThemeTokens {
  const chart = getThemeChartPalette(themeId);
  if (themeId === 'protocol') {
    return {
      surfaceLocked: 'rgba(9, 20, 23, 0.86)',
      surfaceSolid: 'rgba(11, 24, 27, 0.96)',
      bossLocked: 'rgba(28, 13, 17, 0.86)',
      bossSolid: 'rgba(24, 14, 18, 0.96)',
      leakAlertLocked: 'rgba(25, 19, 12, 0.86)',
      leakAlertSolid: 'rgba(22, 18, 13, 0.96)',
      headerBg: 'rgba(14, 30, 34, 0.96)',
      headerBorder: 'rgba(36, 71, 77, 0.88)',
      cardBg: '#102227',
      cardBorder: '#24474d',
      trackBg: '#081316',
      trackBorder: '#1b373e',
      controlBg: '#142a30',
      controlBorder: '#274f56',
      capsuleBg: '#091518',
      capsuleBorder: '#24474d',
      text: '#eafaf5',
      textSec: '#bde4dc',
      textMuted: '#88b3aa',
      accent: '#1de2b0',
      accentFg: '#061512',
      secondary: '#38bdf8',
      secondaryFg: '#061318',
      warn: '#fb923c',
      warnFg: '#140c06',
      danger: chart.crimson,
      safeBg: '#091214',
    };
  }
  if (themeId === 'ursus') {
    return {
      surfaceLocked: 'rgba(22, 16, 13, 0.87)',
      surfaceSolid: 'rgba(26, 19, 15, 0.96)',
      bossLocked: 'rgba(38, 15, 11, 0.88)',
      bossSolid: 'rgba(34, 14, 11, 0.96)',
      leakAlertLocked: 'rgba(36, 20, 11, 0.88)',
      leakAlertSolid: 'rgba(32, 18, 11, 0.96)',
      headerBg: 'rgba(34, 24, 19, 0.96)',
      headerBorder: 'rgba(84, 57, 46, 0.90)',
      cardBg: '#231915',
      cardBorder: '#52372c',
      trackBg: '#130e0b',
      trackBorder: '#3c2820',
      controlBg: '#2b1e19',
      controlBorder: '#5b3d31',
      capsuleBg: '#16100d',
      capsuleBorder: '#4f352a',
      text: '#fff4e8',
      textSec: '#e6d2c1',
      textMuted: '#b59a86',
      accent: '#f29b24',
      accentFg: '#180f0a',
      secondary: '#2dd4bf',
      secondaryFg: '#081a18',
      warn: '#ff9f1c',
      warnFg: '#180f0a',
      danger: chart.crimson,
      safeBg: '#130f0d',
    };
  }
  if (themeId === 'closure') {
    const accent = isLiteBrand ? '#1cf2ff' : '#ffd83d';
    return {
      surfaceLocked: 'rgba(11, 14, 42, 0.86)',
      surfaceSolid: 'rgba(14, 17, 50, 0.96)',
      bossLocked: 'rgba(36, 11, 34, 0.88)',
      bossSolid: 'rgba(30, 11, 34, 0.96)',
      leakAlertLocked: 'rgba(30, 14, 38, 0.87)',
      leakAlertSolid: 'rgba(26, 14, 38, 0.96)',
      headerBg: 'rgba(17, 22, 62, 0.96)',
      headerBorder: 'rgba(57, 75, 192, 0.90)',
      cardBg: '#14194a',
      cardBorder: '#394bc0',
      trackBg: '#090c28',
      trackBorder: '#273594',
      controlBg: '#1a205c',
      controlBorder: '#4559d6',
      capsuleBg: '#0a0d2a',
      capsuleBorder: '#394bc0',
      text: '#f2f6ff',
      textSec: '#cdd8fc',
      textMuted: '#92a5e8',
      accent,
      accentFg: '#080a20',
      secondary: '#1cf2ff',
      secondaryFg: '#080a20',
      warn: '#ff9f1c',
      warnFg: '#120c05',
      danger: chart.crimson,
      safeBg: '#080a20',
    };
  }
  const accent = isLiteBrand ? '#22d3ee' : '#ffe600';
  return {
    surfaceLocked: 'rgba(11, 14, 20, 0.84)',
    surfaceSolid: 'rgba(12, 16, 23, 0.96)',
    bossLocked: 'rgba(24, 10, 13, 0.84)',
    bossSolid: 'rgba(20, 10, 14, 0.96)',
    leakAlertLocked: 'rgba(24, 15, 8, 0.84)',
    leakAlertSolid: 'rgba(22, 14, 9, 0.96)',
    headerBg: 'rgba(15, 20, 29, 0.94)',
    headerBorder: 'rgba(45, 54, 68, 0.82)',
    cardBg: '#131a24',
    cardBorder: '#263142',
    trackBg: '#0b0f16',
    trackBorder: '#1f2a3a',
    controlBg: '#161c26',
    controlBorder: '#334155',
    capsuleBg: '#0c1017',
    capsuleBorder: '#2a3444',
    text: '#f1f5f9',
    textSec: '#cbd5e1',
    textMuted: '#94a3b8',
    accent,
    accentFg: isLiteBrand ? '#061318' : '#0b0d11',
    secondary: isLiteBrand ? '#22d3ee' : '#00e5ff',
    secondaryFg: '#061318',
    warn: '#ff7a00',
    warnFg: '#0b0d11',
    danger: chart.crimson,
    safeBg: '#0b0e14',
  };
}

function hudBarFill(hex: string, trackBg: string): string {
  return `linear-gradient(90deg, color-mix(in srgb, ${hex} 22%, ${trackBg}), color-mix(in srgb, ${hex} 34%, ${trackBg}))`;
}

const HUD_BAR_TEXT_SHADOW = '0 1px 2px rgba(0, 0, 0, 0.92), 0 0 3px rgba(0, 0, 0, 0.68)';

const hudPctFmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
function fmtHudPct(prob: number): string {
  if (prob <= 0) return '0%';
  if (prob < 0.001) return '<0.1%';
  return `${hudPctFmt.format(prob * 100)}%`;
}

function fmtMmSs(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return '';
  const s = Math.round(seconds);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function normalizeOpName(raw: string): string {
  const clean = normalizeOperatorName(raw);
  if (clean) return clean;
  const resolved = resolveOperatorAvatars(raw);
  if (resolved[0]?.cleanName) return resolved[0].cleanName;
  return raw.replace(/["“”'‘’「」『』]/g, '').trim();
}

function toHudTab(page: HudNormalPage): HudTab {
  if (page === 'peers' || page === 'leak') return 'leak';
  if (page === 'dps') return 'dps';
  return 'intel';
}

function readSavedHudTab(fallback: HudTab): HudTab {
  try {
    if (typeof localStorage !== 'undefined') {
      const v = localStorage.getItem(HUD_PAGE_STORAGE_KEY);
      if (v === 'intel' || v === 'leak' || v === 'dps') return v;
      if (v === 'peers') return 'leak';
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export default function HudStripApp({
  previewState,
  initialPage = 'intel',
  previewScale,
  ribbonV2,
  initialExpanded = false,
  initialRibbonTab,
}: {
  previewState?: HudOverlayState;
  initialPage?: HudNormalPage;
  previewScale?: HudScale;
  ribbonV2?: boolean;
  initialExpanded?: boolean;
  initialRibbonTab?: HudRibbonTab;
}) {
  const isLiteBrand = PRODUCT_BRAND.mode === 'telemetry';
  const [themeId, setThemeId] = useState<DesktopThemeId>(readDesktopTheme);
  const chart = useMemo(() => getThemeChartPalette(themeId), [themeId]);
  const hudTheme = useMemo(() => resolveHudThemeTokens(themeId, isLiteBrand), [themeId, isLiteBrand]);
  const brandAccent = hudTheme.accent;
  const brandFg = hudTheme.accentFg;

  const hudApi = previewState ? undefined : window.electronAPI?.hud;
  const hasRibbonV2Native = typeof hudApi?.setDock === 'function';
  const isRibbonV2 = Boolean(
    ribbonV2
    || previewState?.dock !== undefined
    || previewState?.leftMode !== undefined
    || (!previewState && hasRibbonV2Native)
    || (!previewState && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('hud-v2') === '1'),
  );
  const gameOverlayApi = typeof window !== 'undefined' ? window.electronAPI?.gameOverlay : undefined;
  const [gameOverlayState, setGameOverlayState] = useState<GameOverlayBridgeState | null>(null);
  const [state, setState] = useState<HudOverlayState>(() =>
    normalizeHudState(previewState, previewScale),
  );
  const [localScale, setLocalScale] = useState<HudScale>(previewScale ?? previewState?.scale ?? 'md');
  const activeScale: HudScale = previewScale ?? state.scale ?? localScale ?? 'md';
  const scaleSpec = HUD_SCALE_SPECS[activeScale] ?? HUD_SCALE_SPECS.md;
  // 按 2K 基准缩放字号，sm 档下限 10.5px，彻底消灭蚂蚁字
  const fs = (baseMdPx: number) => `${Math.max(10.5, Math.round(baseMdPx * scaleSpec.ratio * 10) / 10)}px`;
  const [activeTab, setActiveTab] = useState<HudTab>(() =>
    previewState ? toHudTab(initialPage) : readSavedHudTab(toHudTab(initialPage)),
  );
  const [leakCumulative, setLeakCumulative] = useState(true);
  const [leakSelectedRound, setLeakSelectedRound] = useState<number>(1);
  const [dpsSub, setDpsSub] = useState<HudDpsSub>('team');
  const [showAllWaves, setShowAllWaves] = useState(false);
  const [paceTipExpanded, setPaceTipExpanded] = useState(false);
  const [expandedBondSeat, setExpandedBondSeat] = useState<number | null>(null);
  const [storageTick, setStorageTick] = useState(0);
  const [localCollapsed, setLocalCollapsed] = useState<boolean>(() =>
    previewState ? Boolean(previewState.collapsed) : readSavedHudCollapsed(),
  );
  const [localPeeking, setLocalPeeking] = useState(false);
  const [hoverBright, setHoverBright] = useState(false);
  const [autoPassthrough, setAutoPassthrough] = useState(false);
  const [manualLocked, setManualLocked] = useState(false);
  const autoPassthroughRef = useRef(false);
  const manualLockedRef = useRef(false);
  const panelRef = useRef<HTMLElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const lastMouseClientRef = useRef<{ x: number; y: number } | null>(null);
  const inFlightAutoLockCountRef = useRef(0);
  const confirmedAutoLockOnMainRef = useRef(false);
  const lastSentContentHeightRef = useRef(0);
  const hoverTimerRef = useRef<number | null>(null);
  const autoSwitchedBossRoundRef = useRef(0);

  const isPreview = Boolean(previewState);
  const isSafeGpu = !isPreview && Boolean(state.safeGpu);
  const isSafeGpuRef = useRef(isSafeGpu);
  isSafeGpuRef.current = isSafeGpu;
  const isOverlaySafeGpu = Boolean(isSafeGpu || gameOverlayState?.safeGpu);
  const shopOverlayEnabled = gameOverlayState
    ? Boolean(gameOverlayState.prefs?.enabled ?? gameOverlayState.enabled)
    : true;

  useEffect(() => {
    if (!gameOverlayApi) return;
    let mounted = true;
    const apply = (next: GameOverlayBridgeState | null | undefined) => {
      if (mounted && next) setGameOverlayState(next);
    };
    const off = gameOverlayApi.onState(apply);
    void gameOverlayApi.getState().then(apply).catch(() => {});
    return () => {
      mounted = false;
      off();
    };
  }, [gameOverlayApi]);

  const hasNativeCollapse = Boolean(hudApi?.setCollapsed);
  const hasNativePassthrough = typeof hudApi?.setPassthrough === 'function';
  const hasNativeContentHeight = typeof hudApi?.setContentHeight === 'function';
  const isCollapsed = hasNativeCollapse ? Boolean(state.collapsed) : localCollapsed;
  const isPeeking = isCollapsed && Boolean(state.peeking || localPeeking);
  const effectivelyCollapsed = isCollapsed && !isPeeking;
  const isUiLocked = previewState
    ? Boolean(state.locked)
    : Boolean(manualLocked || (!hasNativePassthrough && state.locked && !autoPassthrough && inFlightAutoLockCountRef.current === 0));

  const isCurrentPointInsidePanel = (pt: { x: number; y: number } | null): boolean => {
    if (!pt) return false;
    const rect = panelRef.current?.getBoundingClientRect();
    return isHudPointInsideRect(pt.x, pt.y, rect, 1);
  };

  const engageAutoPassthrough = (next: boolean) => {
    if (previewState || isSafeGpuRef.current || !hudApi || manualLockedRef.current) return;
    if (autoPassthroughRef.current === next) return;
    autoPassthroughRef.current = next;
    setAutoPassthrough(next);
    if (hasNativePassthrough) {
      writeHudAutoPassthrough(false);
      void hudApi.setPassthrough!(next);
    } else {
      confirmedAutoLockOnMainRef.current = false;
      writeHudAutoPassthrough(next);
      inFlightAutoLockCountRef.current += 1;
      void hudApi.setLocked(next)
        .then((res) => {
          if (next && autoPassthroughRef.current && res?.locked) {
            confirmedAutoLockOnMainRef.current = true;
          }
        })
        .finally(() => {
          inFlightAutoLockCountRef.current = Math.max(0, inFlightAutoLockCountRef.current - 1);
        });
    }
  };

  const handleRequestManualLock = () => {
    if (!hudApi || isUiLocked) return;
    manualLockedRef.current = true;
    setManualLocked(true);
    autoPassthroughRef.current = false;
    confirmedAutoLockOnMainRef.current = false;
    setAutoPassthrough(false);
    writeHudAutoPassthrough(false);
    if (hasNativePassthrough) void hudApi.setPassthrough!(false);
    void hudApi.setLocked(true);
  };

  const setCollapsedState = (nextCollapsed: boolean) => {
    setLocalPeeking(false);
    setHoverBright(false);
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (hasNativeCollapse && hudApi?.setCollapsed) {
      void hudApi.setCollapsed?.(nextCollapsed);
      return;
    }
    setLocalCollapsed(nextCollapsed);
    if (!previewState) {
      try {
        localStorage.setItem(HUD_COLLAPSED_STORAGE_KEY, nextCollapsed ? '1' : '0');
      } catch {
        // ignore storage errors
      }
    }
  };

  const handleToggleCollapsed = () => {
    if (isUiLocked) return;
    setCollapsedState(!isCollapsed);
  };

  const handleMiniMouseEnter = () => {
    if (isUiLocked) return;
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      setHoverBright(true);
    }, 500);
  };

  const handleMiniMouseLeave = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoverBright(false);
  };

  useEffect(() => () => {
    if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
  }, []);

  useEffect(() => {
    const unsubTheme = subscribeDesktopTheme(setThemeId);
    if (isPreview) {
      return () => unsubTheme();
    }
    document.documentElement.dataset.theme = themeId;
    if (isSafeGpu) {
      document.documentElement.classList.remove('prts-hud-transparent');
      document.documentElement.classList.add('prts-hud-safe-gpu');
      document.documentElement.style.background = hudTheme.safeBg;
      document.body.style.background = hudTheme.safeBg;
      return () => {
        unsubTheme();
        document.documentElement.classList.remove('prts-hud-safe-gpu');
        document.documentElement.style.background = '';
        document.body.style.background = '';
      };
    }
    document.documentElement.classList.remove('prts-hud-safe-gpu');
    document.documentElement.classList.add('prts-hud-transparent');
    document.documentElement.style.background = 'transparent';
    document.body.classList.remove('bg-[#0B0E14]');
    document.body.style.background = 'transparent';
    return () => {
      unsubTheme();
      document.documentElement.classList.remove('prts-hud-transparent');
      document.documentElement.style.background = '';
      document.body.style.background = '';
    };
  }, [hudTheme.safeBg, isPreview, isSafeGpu, themeId]);

  useEffect(() => {
    if (previewState) {
      setLocalCollapsed(Boolean(previewState.collapsed));
      setLocalPeeking(Boolean(previewState.peeking));
    }
  }, [previewState]);

  // 停用旧版 PC 自定义全局快捷键与按键窥视（兼容 3.1.2 / 3.0.1 现存原生壳，挂载时主动注销）
  useEffect(() => {
    if (previewState || !hudApi) return;
    void hudApi.setCollapseShortcut?.('');
    void hudApi.setPeekKey?.('off');
  }, [hudApi, previewState]);

  // 盟约展开弹层支持 Esc 与外部点击关闭
  useEffect(() => {
    if (expandedBondSeat === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setExpandedBondSeat(null);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest('[data-bond-popover="true"]')) {
        setExpandedBondSeat(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [expandedBondSeat]);

  useEffect(() => {
    if (previewState) {
      setState(normalizeHudState(previewState, previewScale));
      return;
    }
    if (!hudApi) return;
    let mounted = true;
    const syncState = (incoming: HudOverlayState | null | undefined) => {
      if (!mounted) return;
      const next = normalizeHudState(incoming, previewScale);
      isSafeGpuRef.current = Boolean(next.safeGpu);
      if (next.open === false) {
        manualLockedRef.current = false;
        setManualLocked(false);
        autoPassthroughRef.current = false;
        confirmedAutoLockOnMainRef.current = false;
        setAutoPassthrough(false);
        writeHudAutoPassthrough(false);
        lastSentContentHeightRef.current = 0;
        lastMouseClientRef.current = null;
        setState(next);
        return;
      }
      if (hasNativePassthrough) {
        const nextManual = Boolean(next.locked);
        const wasManual = manualLockedRef.current;
        manualLockedRef.current = nextManual;
        setManualLocked(nextManual);
        if (nextManual) {
          autoPassthroughRef.current = false;
          setAutoPassthrough(false);
        }
        writeHudAutoPassthrough(false);
        setState(next);
        if (wasManual && !nextManual) {
          engageAutoPassthrough(!isCurrentPointInsidePanel(lastMouseClientRef.current));
        }
        return;
      }
      if (next.locked && autoPassthroughRef.current) {
        confirmedAutoLockOnMainRef.current = true;
      }
      const transition = resolveHudLegacySyncLockTransition({
        nextLocked: Boolean(next.locked),
        autoPassthrough: autoPassthroughRef.current,
        manualLocked: manualLockedRef.current,
        inFlightAutoLockCount: inFlightAutoLockCountRef.current,
        confirmedAutoLockOnMain: confirmedAutoLockOnMainRef.current,
      });
      if (transition.action === 'reassert-auto-lock') {
        inFlightAutoLockCountRef.current += 1;
        void hudApi.setLocked(true)
          .then((res) => {
            if (autoPassthroughRef.current && res?.locked) {
              confirmedAutoLockOnMainRef.current = true;
            }
          })
          .finally(() => {
            inFlightAutoLockCountRef.current = Math.max(0, inFlightAutoLockCountRef.current - 1);
          });
        setState({ ...next, locked: true });
        return;
      }
      if (transition.action === 'promote-manual-lock') {
        manualLockedRef.current = true;
        setManualLocked(true);
        autoPassthroughRef.current = false;
        confirmedAutoLockOnMainRef.current = false;
        setAutoPassthrough(false);
        writeHudAutoPassthrough(false);
        void hudApi.setLocked(true);
        setState({ ...next, locked: true });
        return;
      }
      if (transition.action === 'clear-manual-lock') {
        manualLockedRef.current = false;
        setManualLocked(false);
        autoPassthroughRef.current = false;
        confirmedAutoLockOnMainRef.current = false;
        setAutoPassthrough(false);
        writeHudAutoPassthrough(false);
        setState(next);
        if (!isCurrentPointInsidePanel(lastMouseClientRef.current)) {
          engageAutoPassthrough(true);
        }
        return;
      }
      if (transition.action === 'enter-manual-lock') {
        manualLockedRef.current = true;
        setManualLocked(true);
        confirmedAutoLockOnMainRef.current = false;
        writeHudAutoPassthrough(false);
        setState(next);
        return;
      }
      setState(next);
    };
    const remove = hudApi.onState(syncState);
    void hudApi.getState().then(syncState).catch(() => {});
    return () => {
      mounted = false;
      remove();
    };
  }, [hasNativePassthrough, hudApi, previewState]);

  useEffect(() => () => {
    writeHudAutoPassthrough(false);
  }, []);

  // 全模式自动透明穿透与动态窗口高度同步（兼容 3.0.0 旧底壳与 3.0.1 原生底壳）
  useEffect(() => {
    if (isRibbonV2) return;
    if (previewState || isSafeGpu || !hudApi || !state.open) {
      if (!previewState && isSafeGpu) {
        writeHudAutoPassthrough(false);
      }
      return;
    }
    lastSentContentHeightRef.current = 0;

    const syncLayoutAndHitTest = () => {
      const el = panelRef.current;
      const rect = el?.getBoundingClientRect();
      if (hasNativeContentHeight && !effectivelyCollapsed && rect && rect.height > 0) {
        const totalH = Math.ceil(rect.height + 6);
        if (totalH !== lastSentContentHeightRef.current) {
          lastSentContentHeightRef.current = totalH;
          void hudApi.setContentHeight!(totalH);
        }
      }
      if (!manualLockedRef.current) {
        const inside = isCurrentPointInsidePanel(lastMouseClientRef.current);
        engageAutoPassthrough(!inside);
      }
    };

    syncLayoutAndHitTest();

    const onMouseMove = (event: MouseEvent) => {
      lastMouseClientRef.current = { x: event.clientX, y: event.clientY };
      if (manualLockedRef.current) return;
      engageAutoPassthrough(!isCurrentPointInsidePanel(lastMouseClientRef.current));
    };

    const onMouseLeave = (event: MouseEvent) => {
      if (manualLockedRef.current || effectivelyCollapsed) return;
      const headerBottom = headerRef.current?.getBoundingClientRect().bottom ?? 34;
      const pt = { x: event.clientX, y: event.clientY };
      if (event.clientY > headerBottom + 4 && !isCurrentPointInsidePanel(pt)) {
        lastMouseClientRef.current = pt;
        engageAutoPassthrough(true);
      }
    };

    window.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('mouseleave', onMouseLeave);

    const observedEl = panelRef.current;
    const ro = typeof ResizeObserver !== 'undefined' && observedEl
      ? new ResizeObserver(() => {
          syncLayoutAndHitTest();
        })
      : null;
    if (ro && observedEl) {
      ro.observe(observedEl);
    }

    return () => {
      window.removeEventListener('mousemove', onMouseMove, true);
      document.removeEventListener('mouseleave', onMouseLeave);
      ro?.disconnect();
    };
  }, [activeScale, effectivelyCollapsed, hasNativeContentHeight, hudApi, isSafeGpu, previewState, state.open, state.scale]);

  useEffect(() => {
    if (previewState) setActiveTab(toHudTab(initialPage));
  }, [initialPage, previewState]);

  useEffect(() => {
    if (previewState) return;
    const bump = () => setStorageTick(t => t + 1);
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key.startsWith(WISHLIST_STORAGE_PREFIX) || event.key === SHOP_TARGETS_STORAGE_KEY) {
        bump();
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(SHOP_TARGETS_CHANGE_EVENT, bump);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(SHOP_TARGETS_CHANGE_EVENT, bump);
    };
  }, [previewState]);

  const handleSelectTab = (tab: HudTab) => {
    if (isUiLocked) return;
    setActiveTab(tab);
    setExpandedBondSeat(null);
    if (!previewState) {
      try {
        localStorage.setItem(HUD_PAGE_STORAGE_KEY, tab);
      } catch {
        // ignore storage errors
      }
    }
  };

  const parsed = useMemo(() => {
    try {
      return state.report ? readBattleReport(state.report, { assumeCurrentSeason: true }) : null;
    } catch {
      return null;
    }
  }, [state.report]);

  const latestReportRound = parsed?.rounds.at(-1);
  const latestRoundSettled = Boolean(
    latestReportRound
    && latestReportRound.phase !== 'end'
    && latestReportRound.phase !== 'settle'
    && (
      (latestReportRound.selfLeaks !== null && latestReportRound.selfLeaks >= 0)
      || (latestReportRound.unassignedSelfLeaks !== null && latestReportRound.unassignedSelfLeaks >= 0)
      || latestReportRound.assistsStatus === 'reported'
    )
  );
  const modeMax = maxRoundForMode(parsed?.mode ?? '');
  const fallbackReportRound = latestReportRound
    ? (latestRoundSettled && latestReportRound.number < modeMax
        ? (state.guide.round > latestReportRound.number ? state.guide.round : latestReportRound.number + 1)
        : latestReportRound.number)
    : (state.guide.round || 1);
  const roundNo = parsed?.current || fallbackReportRound || 1;
  const activeRound = parsed?.rounds.find(r => r.number === roundNo) ?? latestReportRound;
  const soloMode = isSoloMode(parsed?.mode);
  const selfSeat = parsed?.self ?? (soloMode ? 1 : null);
  const selfLineup = selfSeat !== null ? parsed?.lineups[selfSeat] : undefined;
  const liveShopLevel = selfLineup?.shopLevel
    ?? Object.values(parsed?.lineups ?? {}).find(l => l.shopLevel)?.shopLevel
    ?? 1;

  // 1. Per-operator DPS / damage rows (PC exclusive)
  const roundTele = parsed?.telemetry?.rounds[roundNo] ?? parsed?.telemetry ?? null;
  const bossRounds = useMemo(() => reportBossRounds(parsed ?? undefined), [parsed]);
  const primaryBossRound = bossRounds[0] ?? 14;
  const bossRoundSet = useMemo(() => new Set(bossRounds), [bossRounds]);
  const bossRoundNo = useMemo(() => (parsed ? defaultBossRound(parsed) : primaryBossRound), [parsed, primaryBossRound]);
  const bossRound = useMemo(
    () => parsed?.rounds.find(r => r.number === bossRoundNo) ?? (activeRound?.phase === 'boss' ? activeRound : undefined),
    [activeRound, bossRoundNo, parsed],
  );
  const bossTele = (bossRound ? parsed?.telemetry?.rounds[bossRound.number] : parsed?.telemetry?.rounds[bossRoundNo])
    ?? roundTele;
  const liveTelemetryTotal = useMemo(() => {
    if (!bossTele) return 0;
    const opsSum = bossTele.operators
      .filter(o => o.totalDamage > 0 && !isNonOperatorEnvRow(o.charId, o.name))
      .reduce((s, o) => s + o.totalDamage, 0);
    return Math.max(bossTele.teamTotalDamage > 0 ? bossTele.teamTotalDamage : 0, opsSum);
  }, [bossTele]);
  const opRows = useMemo<HudOpRow[]>(() => {
    const buildFromTele = (snap: typeof bossTele): HudOpRow[] => {
      if (!snap || snap.operators.length === 0) return [];
      const valid = [...snap.operators]
        .filter(o => o.totalDamage > 0 && !isNonOperatorEnvRow(o.charId, o.name))
        .sort((a, b) => b.totalDamage - a.totalDamage);
      const opsSum = valid.reduce((s, o) => s + o.totalDamage, 0);
      const total = Math.max(snap.teamTotalDamage > 0 ? snap.teamTotalDamage : 0, opsSum);
      return valid.map(op => ({
        key: `${op.seat ?? 0}:${op.charId}`,
        seat: op.seat ?? undefined,
        charId: op.charId,
        name: op.name,
        owner: !soloMode && op.seat && parsed ? seatDisplayText(op.seat, parsed) : undefined,
        isSelf: op.seat !== null && op.seat === selfSeat,
        damage: op.totalDamage,
        dps: op.activeDps ?? op.spanDps,
        share: total > 0 ? op.totalDamage / total : 0,
      }));
    };
    const isProtocolOnly = !bossTele || bossTele.coverage === 'protocol';
    if (!isProtocolOnly) {
      const rows = buildFromTele(bossTele);
      if (rows.length > 0) return rows;
    }
    if (parsed) {
      const candidateRounds = [bossRound, activeRound, ...bossRounds.map(n => parsed.rounds.find(r => r.number === n)).reverse()];
      const targetRound = candidateRounds.find(r => r && (r.bossOfficial.length > 0 || r.bossUplinkRows.length > 0));
      if (targetRound) {
        return mergeProtocolBossOperatorRows({
          officialHits: targetRound.bossOfficial,
          uplinkHits: targetRound.bossUplinkRows,
          bossHp: targetRound.bossHp && targetRound.bossHp > 0 ? targetRound.bossHp : null,
          normalizeName: normalizeOpName,
          resolveOwner: seat => (soloMode ? undefined : seatDisplayText(seat, parsed)),
          selfSeat,
        });
      }
    }
    return buildFromTele(bossTele);
  }, [activeRound, bossRound, bossRounds, bossTele, parsed, selfSeat, soloMode]);

  // 2. Boss 4-player MMO ranking + Boss HP bar
  const bossPool = parsed?.telemetry?.enemyPool?.boss ?? bossTele?.enemyPool?.boss ?? null;
  const bossLeader = useMemo(() => (parsed ? reportLeader(parsed, bossRound?.number ?? bossRoundNo) : null), [bossRound?.number, bossRoundNo, parsed]);

  const bossElapsedSec = useMemo<number | null>(() => {
    if (bossTele?.logicSeconds && bossTele.logicSeconds > 0) return bossTele.logicSeconds;
    const tl = bossTele?.timeline;
    if (tl && tl.length >= 2) {
      const span = tl[tl.length - 1].t - tl[0].t;
      if (span > 0) return span;
    }
    return null;
  }, [bossTele]);

  const bossTeamData = useMemo(
    () => buildHudBossTeamData({ parsed, bossRound, bossPool, bossLeader, bossElapsedSec, soloMode, selfSeat }),
    [bossElapsedSec, bossLeader, bossPool, bossRound, parsed, selfSeat, soloMode],
  );

  const isBossContext = Boolean(
    activeRound?.phase === 'boss'
    || (parsed && bossRounds.includes(roundNo) && (hasBossDamage(activeRound) || activeRound?.bossEnded || Boolean(bossPool)))
    || hasBossDamage(bossRound)
    || Boolean(bossPool)
    || opRows.length > 0,
  );

  // Auto-switch to DPS once per Boss round (never overrides user's subsequent clicks!)
  // In 4-player mode, prefer `team` (4人战况) whenever >=2 rooms/seats have live damage or server totals arrived.
  const activeBossSeatCount = bossTeamData.rows.filter(r => r.damage > 0).length;
  useEffect(() => {
    if (previewState) return;
    const activeBossActive = Boolean(
      activeRound?.phase === 'boss'
      || (parsed && bossRounds.includes(roundNo) && (hasBossDamage(activeRound) || Boolean(bossPool))),
    );
    if (activeBossActive && autoSwitchedBossRoundRef.current !== roundNo) {
      autoSwitchedBossRoundRef.current = roundNo;
      setActiveTab('dps');
      setDpsSub(
        !soloMode && (activeBossSeatCount >= 2 || (bossTeamData.hasServerTotals && bossTeamData.teamTotal > 0))
          ? 'team'
          : (opRows.length > 0 ? 'ops' : 'team'),
      );
    } else if (!activeBossActive && autoSwitchedBossRoundRef.current !== 0 && roundNo < primaryBossRound) {
      autoSwitchedBossRoundRef.current = 0;
    }
  }, [activeBossSeatCount, activeRound, bossPool, bossRounds, bossTeamData.hasServerTotals, bossTeamData.teamTotal, opRows.length, parsed, previewState, primaryBossRound, roundNo, soloMode]);

  // Keep leakSelectedRound synced to latest round when viewing cumulative
  useEffect(() => {
    if (leakCumulative) {
      setLeakSelectedRound(roundNo);
    }
  }, [leakCumulative, roundNo]);

  // 锁定鼠标穿透时自动收起全波次展开态与节奏提示展开态，防止锁定状态下卡在长视图
  useEffect(() => {
    if (isUiLocked) {
      if (showAllWaves) setShowAllWaves(false);
      if (paceTipExpanded) setPaceTipExpanded(false);
      if (expandedBondSeat !== null) setExpandedBondSeat(null);
    }
  }, [expandedBondSeat, isUiLocked, paceTipExpanded, showAllWaves]);

  useEffect(() => {
    setPaceTipExpanded(false);
  }, [state.guide.paceTip]);

  // 3. Intel Tab: Deck Pool tracked operators
  const matchKey = buildDeckMatchKey(parsed);
  const hasActiveCompGuide = !isLiteBrand && Boolean(state.guide.compTitle);
  const { trackedOps, trackedSource } = useMemo<{
    trackedOps: DeckPoolOperator[];
    trackedSource: 'wishlist' | 'comp' | 'hot';
  }>(() => {
    const pool = parsed?.deckPool;
    if (!pool || pool.operators.length === 0) return { trackedOps: [], trackedSource: 'hot' };
    const suggested = state.guide.suggestedOperators ?? [];
    if (hasActiveCompGuide) {
      if (suggested.length > 0) {
        const wanted = new Set(suggested.map(normalizeOpName).filter(Boolean));
        const matched: DeckPoolOperator[] = [];
        const seen = new Set<string>();
        for (const raw of suggested) {
          const clean = normalizeOpName(raw);
          if (!clean || !wanted.has(clean)) continue;
          const found = pool.operators.find(o => !seen.has(`${o.charId}:${o.tier}`) && (o.name === raw || normalizeOpName(o.name) === clean));
          if (found) {
            seen.add(`${found.charId}:${found.tier}`);
            matched.push(found);
          }
        }
        if (matched.length > 0) return { trackedOps: matched.slice(0, 4), trackedSource: 'comp' };
      }
    } else {
      const userState = previewState ? null : readShopTargetUserState();
      const saved = previewState ? { chars: [], traps: [] } : readPersistedWishlist(matchKey, storageTick >= 0);
      const freestyleTargets = userState
        ? mergeShopTargets([], userState, saved, parsed, { hasExplicitComp: false }).filter(t => t.kind === 'operator')
        : [];
      if (freestyleTargets.length > 0) {
        const matched: DeckPoolOperator[] = [];
        const seen = new Set<string>();
        for (const target of freestyleTargets) {
          const clean = normalizeOpName(target.name);
          const found = pool.operators.find(o => {
            const key = `${o.charId}:${o.tier}`;
            if (seen.has(key)) return false;
            return o.charId === target.id || (clean && normalizeOpName(o.name) === clean);
          });
          if (found) {
            seen.add(`${found.charId}:${found.tier}`);
            matched.push(found);
          }
        }
        if (matched.length > 0) return { trackedOps: matched.slice(0, 4), trackedSource: 'wishlist' };
      }
      if (saved.chars.length > 0) {
        const idSet = new Set(saved.chars);
        const matched = pool.operators.filter(o => idSet.has(o.charId));
        if (matched.length > 0) return { trackedOps: matched.slice(0, 4), trackedSource: 'wishlist' };
      }
      if (suggested.length > 0) {
        const wanted = new Set(suggested.map(normalizeOpName).filter(Boolean));
        const matched: DeckPoolOperator[] = [];
        const seen = new Set<string>();
        for (const raw of suggested) {
          const clean = normalizeOpName(raw);
          if (!clean || !wanted.has(clean)) continue;
          const found = pool.operators.find(o => !seen.has(`${o.charId}:${o.tier}`) && (o.name === raw || normalizeOpName(o.name) === clean));
          if (found) {
            seen.add(`${found.charId}:${found.tier}`);
            matched.push(found);
          }
        }
        if (matched.length > 0) return { trackedOps: matched.slice(0, 4), trackedSource: 'comp' };
      }
    }
    const ownDeployed = selfLineup?.deployed ?? [];
    if (ownDeployed.length > 0) {
      const preferredNames = [...ownDeployed]
        .sort((a, b) => Number(a.isGolden) - Number(b.isGolden) || b.tier - a.tier)
        .map(u => u.name);
      const boardMatched: DeckPoolOperator[] = [];
      const seen = new Set<string>();
      for (const name of preferredNames) {
        const hit = pool.operators.find(o => !seen.has(`${o.charId}:${o.tier}`) && o.name === name);
        if (hit) {
          seen.add(`${hit.charId}:${hit.tier}`);
          boardMatched.push(hit);
        }
      }
      if (boardMatched.length > 0) return { trackedOps: boardMatched.slice(0, 4), trackedSource: 'comp' };
    }
    const ranked = [...pool.operators].sort((a, b) => {
      const aShop = selfSeat !== null && a.inShopSeats.includes(selfSeat) ? 1 : 0;
      const bShop = selfSeat !== null && b.inShopSeats.includes(selfSeat) ? 1 : 0;
      if (aShop !== bShop) return bShop - aShop;
      const aUnlocked = a.tier <= liveShopLevel ? 1 : 0;
      const bUnlocked = b.tier <= liveShopLevel ? 1 : 0;
      if (aUnlocked !== bUnlocked) return bUnlocked - aUnlocked;
      if (a.remaining === 0 && b.remaining > 0) return -1;
      if (b.remaining === 0 && a.remaining > 0) return 1;
      return b.tier - a.tier || b.takenTotal - a.takenTotal;
    });
    return { trackedOps: ranked.slice(0, 4), trackedSource: 'hot' };
  }, [hasActiveCompGuide, liveShopLevel, matchKey, parsed, previewState, selfLineup?.deployed, selfSeat, state.guide.suggestedOperators, storageTick]);

  // 4. Intel Tab: Multi-Wave Full-Width Forecast (无终局锚点常驻，近2~3波防溢出)
  const fullGuideText = !isLiteBrand && state.guide.paceTip ? state.guide.paceTip : '';
  const { waveDisplayRows, spawnRound, spawnIsNext, allWaveRounds, firstUpcomingWave } = useMemo(() => {
    type WaveItem = { id: string; name: string; count: number | null; boss?: true };
    if (!parsed || (parsed.preview.length === 0 && !parsed.boss && !(bossRounds.length > 1 && parsed.hiddenBoss))) {
      return {
        waveDisplayRows: [] as ReturnType<typeof buildHudWavePlan>['displayRows'],
        spawnRound: roundNo,
        spawnIsNext: false,
        allWaveRounds: [] as Array<{ round: number; enemies: WaveItem[] }>,
        firstUpcomingWave: null as { round: number; enemies: WaveItem[] } | null,
      };
    }
    const planRows = parsed.preview.filter(p => p.kind === 'plan');
    const sourceRows = planRows.length > 0 ? planRows : parsed.preview;
    const byRound = new Map<number, Map<string, WaveItem>>();
    for (const sp of sourceRows) {
      const bucket = byRound.get(sp.round) ?? new Map<string, WaveItem>();
      const key = `${sp.boss ? '1' : '0'}:${sp.id}:${sp.name}`;
      const prev = bucket.get(key);
      if (!prev) bucket.set(key, { id: sp.id, name: sp.name, count: sp.count, boss: sp.boss });
      else if (sp.count !== null) prev.count = (prev.count ?? 0) + sp.count;
      byRound.set(sp.round, bucket);
    }
    const rawWaves = [...byRound.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([r, m]) => ({
        round: r,
        enemies: [...m.values()].sort((a, b) => Number(Boolean(b.boss)) - Number(Boolean(a.boss)) || (b.count ?? 0) - (a.count ?? 0)),
      }));
    const isSettled = activeRound?.phase === 'settle' || activeRound?.phase === 'end';
    const chosenRound = resolveHudChosenWaveRound({
      waveRounds: rawWaves.map(w => w.round),
      currentRound: roundNo,
      isSettled,
    });
    const primaryLeader = reportLeader(parsed, primaryBossRound);
    const hiddenBossRound = bossRounds.length > 1 ? bossRounds[1] : null;
    const secondaryLeader = hiddenBossRound !== null ? reportLeader(parsed, hiddenBossRound) : null;
    const plan = buildHudWavePlan({
      allWaveRounds: rawWaves,
      chosenRound,
      roundNo,
      scale: activeScale,
      hasGuideBanner: Boolean(fullGuideText),
      trackedOpCount: trackedOps.length,
      bossRounds,
      primaryLeader: primaryLeader
        ? { round: primaryBossRound, id: primaryLeader.id, name: primaryLeader.name }
        : null,
      hiddenLeader: secondaryLeader && hiddenBossRound !== null
        ? {
            round: hiddenBossRound,
            id: secondaryLeader.id,
            name: secondaryLeader.name,
            portraitId: hiddenBossRound === 15 && secondaryLeader.rounds[15]
              ? `${secondaryLeader.id}_2`
              : secondaryLeader.id,
          }
        : null,
    });
    const upcoming = plan.enrichedWaves.filter(w => w.round >= chosenRound);
    return {
      waveDisplayRows: plan.displayRows,
      spawnRound: chosenRound,
      spawnIsNext: chosenRound > roundNo,
      allWaveRounds: plan.enrichedWaves,
      firstUpcomingWave: upcoming[0] ?? plan.enrichedWaves.at(-1) ?? null,
    };
  }, [activeRound?.phase, activeScale, bossRounds, fullGuideText, parsed, primaryBossRound, roundNo, trackedOps.length]);

  // 5. Leak/Assist Tab (漏兜): 2×2 wide cards + active covenants + auto-collapsed zero-leak footer
  const leakData = useMemo(
    () => buildHudLeakData({ parsed, leakCumulative, leakSelectedRound, soloMode, selfSeat }),
    [leakCumulative, leakSelectedRound, parsed, selfSeat, soloMode],
  );

  const currentRoundLeakCount = useMemo(() => {
    if (!activeRound) return 0;
    return REPORT_SEATS.reduce((sum, s) => sum + (activeRound.leaks[s] ?? 0), 0) || (activeRound.selfLeaks ?? 0);
  }, [activeRound]);

  // Effective tab & DPS sub-mode
  const effectiveTab: HudTab = !parsed
    ? 'intel'
    : (activeTab === 'leak' && soloMode)
      ? 'intel'
      : (activeTab === 'dps' && !isBossContext)
        ? 'intel'
        : activeTab;
  const effectiveDpsSub: HudDpsSub = (dpsSub === 'team' && (soloMode || bossTeamData.teamTotal === 0) && opRows.length > 0)
    ? 'ops'
    : (dpsSub === 'ops' && opRows.length === 0 && bossTeamData.teamTotal > 0)
      ? 'team'
      : dpsSub;

  // Theme-synchronized accents & panel backgrounds across all 4 desktop themes
  const isLeakAlert = effectiveTab === 'leak' && (!leakCumulative || leakData.totalEscaped > 0);
  const themeAccent = effectiveTab === 'dps'
    ? hudTheme.danger
    : effectiveTab === 'leak'
      ? (isLeakAlert ? hudTheme.warn : hudTheme.secondary)
      : brandAccent;
  const themeAccentFg = effectiveTab === 'dps'
    ? contrastInkForHex(hudTheme.danger)
    : effectiveTab === 'leak'
      ? (isLeakAlert ? hudTheme.warnFg : hudTheme.secondaryFg)
      : brandFg;
  const baseThemeBg = isUiLocked ? hudTheme.surfaceLocked : hudTheme.surfaceSolid;
  const shellBg = effectiveTab === 'dps'
    ? (isUiLocked ? hudTheme.bossLocked : hudTheme.bossSolid)
    : isLeakAlert
      ? (isUiLocked ? hudTheme.leakAlertLocked : hudTheme.leakAlertSolid)
      : baseThemeBg;

  const maxOpDisplay = activeScale === 'sm' ? 5 : 6;
  const displayedOpRows = useMemo(() => opRows.slice(0, maxOpDisplay), [maxOpDisplay, opRows]);
  const maxOpDamage = Math.max(1, ...displayedOpRows.map(o => o.damage));
  const maxTeamDamage = Math.max(1, ...bossTeamData.rows.map(r => r.damage));
  const emptyAlertCount = parsed?.deckPool ? trackedOps.filter(o => o.remaining === 0).length : 0;
  const isManualGuidePreview = Boolean(state.guide.round && state.guide.round !== roundNo);
  const shortcutBlocked = state.shortcutAvailable === false;
  const lockDisabled = Boolean(!state.canFocusMain && !hasNativePassthrough && shortcutBlocked);

  const maxSelectableRound = Math.max(1, Math.min(15, parsed?.current || parsed?.rounds.at(-1)?.number || roundNo || 15));
  const stepLeakRound = (delta: number) => {
    if (isUiLocked) return;
    if (leakCumulative) {
      setLeakCumulative(false);
      setLeakSelectedRound(maxSelectableRound);
      return;
    }
    setLeakSelectedRound(prev => Math.max(1, Math.min(maxSelectableRound, prev + delta)));
  };

  const badgeLabel = !parsed
    ? '待机'
    : effectiveTab === 'dps'
      ? `R${String(bossRound?.number ?? roundNo).padStart(2, '0')}·BOSS`
      : effectiveTab === 'leak'
        ? (leakCumulative ? `R1-${String(roundNo).padStart(2, '0')}` : `R${String(leakSelectedRound).padStart(2, '0')}`)
        : parsed.mode === 'mode_solo_stage'
          ? 'SOLO'
          : `R${String(roundNo).padStart(2, '0')}${liveShopLevel ? `·${liveShopLevel}本` : ''}`;

  const isAsciiBadge = /^[A-Z0-9·-]+$/.test(badgeLabel);
  const handleCycleScale = () => {
    if (isUiLocked) return;
    const next = nextHudScale(activeScale);
    setLocalScale(next);
    if (hudApi?.setScale) {
      void hudApi.setScale(next);
    }
  };
  const miniSummary = useMemo(() => {
    const miniOps = trackedOps.slice(0, 2).map(op => {
      const odds = parsed?.deckPool ? computeOperatorOdds(parsed.deckPool, op, liveShopLevel) : null;
      return {
        name: op.name,
        remaining: op.remaining,
        oddsText: odds && odds.status !== 'locked' && odds.status !== 'empty' && odds.perRollProb > 0
          ? fmtHudPct(odds.perRollProb)
          : undefined,
      };
    });
    const firstWave = firstUpcomingWave
      ? {
          round: firstUpcomingWave.round,
          enemies: firstUpcomingWave.enemies.map(e => ({ name: e.name, count: e.count, boss: e.boss })),
        }
      : null;
    const topOp = opRows[0] ? { name: opRows[0].name, damage: opRows[0].damage, share: opRows[0].share } : null;
    const selfHp = selfSeat !== null ? parsed?.hp[selfSeat] : undefined;
    return buildHudMiniSummary({
      hasReport: Boolean(parsed),
      effectiveTab,
      isBossContext,
      soloMode,
      isLiteBrand,
      roundNo,
      liveShopLevel,
      selfSeat,
      selfHp,
      compTitle: state.guide.compTitle,
      bossRoundNo: bossRound?.number ?? bossRoundNo,
      bossElapsedSec,
      bossTeamData,
      topOp,
      telemetry: bossTele,
      telemetryTeamTotal: liveTelemetryTotal > 0 ? liveTelemetryTotal : null,
      leakData,
      leakCumulative,
      leakSelectedRound,
      trackedOps: miniOps,
      nextWave: firstWave,
    });
  }, [
    bossElapsedSec,
    bossRound?.number,
    bossRoundNo,
    bossTeamData,
    bossTele,
    effectiveTab,
    isBossContext,
    isLiteBrand,
    leakCumulative,
    leakData,
    leakSelectedRound,
    liveShopLevel,
    liveTelemetryTotal,
    firstUpcomingWave,
    opRows,
    parsed,
    roundNo,
    selfSeat,
    soloMode,
    state.guide.compTitle,
    trackedOps,
  ]);
  const avatarOpSize = Math.round(18 * scaleSpec.ratio);
  const avatarEnemySize = Math.round(15 * scaleSpec.ratio);

  // ==================== PC HUD 2.0 (v9 Final · 3.1.2 Native Shell) ====================
  const [ribbonExpanded, setRibbonExpanded] = useState<boolean>(initialExpanded);
  const [leftMenuOpen, setLeftMenuOpen] = useState<boolean>(false);
  const [pickerOpen, setPickerOpen] = useState<boolean>(false);
  const [pickerQuery, setPickerQuery] = useState<string>('');
  const [ribbonTab, setRibbonTab] = useState<HudRibbonTab>(() =>
    initialRibbonTab ?? (isLiteBrand ? 'intel' : 'round'),
  );
  const [localDock, setLocalDock] = useState<HudDockPosition>(() => state.dock ?? 'center');
  const [localLeftMode, setLocalLeftMode] = useState<HudLeftCompanionMode>(() => state.leftMode ?? 'auto');
  const [localLeftStyle, setLocalLeftStyle] = useState<HudLeftCompanionStyle>(() => state.leftStyle ?? 'minimal');
  const [localAlphaIndex, setLocalAlphaIndex] = useState<number>(() => state.alphaIndex ?? 0);
  const [manualRibbonRound, setManualRibbonRound] = useState<number | null>(null);
  const [localSelectedCompId, setLocalSelectedCompId] = useState<string>(() => state.guide.selectedCompId ?? '');
  const [opChecks, setOpChecks] = useState<Record<string, HudOpCheckState>>(() => (
    previewState ? {} : readSavedOpChecks()
  ));
  const [seasonCatalog, setSeasonCatalog] = useState(() => getActiveSeasonCatalog());
  const [savedWorkshopLineups, setSavedWorkshopLineups] = useState<WorkshopLineup[]>(() => (
    !isLiteBrand && isRibbonV2 ? loadSavedWorkshopLineups() : []
  ));
  const [plazaCache, setPlazaCache] = useState<PlazaCacheState>(EMPTY_PLAZA_CACHE);

  const ribbonRef = useRef<HTMLDivElement | null>(null);
  const leftPopoverRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const lastRibbonSizeKeyRef = useRef('');
  const lastRibbonCompanionSigRef = useRef('');

  const dock: HudDockPosition = state.dock ?? localDock;
  const leftMode: HudLeftCompanionMode = state.leftMode ?? localLeftMode;
  const leftStyle: HudLeftCompanionStyle = state.leftStyle ?? localLeftStyle;
  const alphaIndex: number = typeof state.alphaIndex === 'number' ? state.alphaIndex : localAlphaIndex;
  const isGhostDrag = Boolean(gameOverlayState?.dragging);

  useEffect(() => {
    if (state.dock) setLocalDock(state.dock);
    if (state.leftMode) setLocalLeftMode(state.leftMode);
    if (state.leftStyle) setLocalLeftStyle(state.leftStyle);
    if (typeof state.alphaIndex === 'number') setLocalAlphaIndex(state.alphaIndex);
  }, [state.alphaIndex, state.dock, state.leftMode, state.leftStyle]);

  useEffect(() => {
    if (typeof state.guide.selectedCompId === 'string') {
      setLocalSelectedCompId(state.guide.selectedCompId);
    }
  }, [state.guide.selectedCompId]);

  useEffect(() => {
    setManualRibbonRound(null);
  }, [parsed?.current, state.guide.round]);

  useEffect(() => {
    if (!isRibbonV2 || isLiteBrand) return;
    const unsub = subscribeSeasonCatalog(() => setSeasonCatalog(getActiveSeasonCatalog()));
    setSavedWorkshopLineups(loadSavedWorkshopLineups());
    let alive = true;
    void loadCachedPlazaState().then((cached) => {
      if (alive && cached) setPlazaCache(cached);
    }).catch(() => {});
    return () => {
      alive = false;
      unsub();
    };
  }, [isLiteBrand, isRibbonV2]);

  const { seq1Comps, workshopByCompId } = useMemo(() => {
    if (!isRibbonV2 || isLiteBrand) {
      return { seq1Comps: [] as MetaCompGuide[], workshopByCompId: new Map<string, WorkshopLineup>() };
    }
    const wsMap = new Map<string, WorkshopLineup>();
    const customGuides: MetaCompGuide[] = [];
    for (const lineup of savedWorkshopLineups) {
      const g = workshopLineupToMetaCompGuide(lineup, seasonCatalog);
      if (resolveCompSequence(g.seasonId) !== CURRENT_SEQUENCE_ID) continue;
      customGuides.push(g);
      wsMap.set(g.id, lineup);
      if (lineup.id) wsMap.set(lineup.id, lineup);
      if (lineup.cloudCompId) wsMap.set(lineup.cloudCompId, lineup);
    }
    const builtinGuides = META_COMPS.filter(c => resolveCompSequence(c.seasonId) === CURRENT_SEQUENCE_ID);
    const { plazaGuides } = buildPlazaGuidesAndMaps(plazaCache, seasonCatalog);
    const activePlazaGuides = plazaGuides.filter(c => resolveCompSequence(c.seasonId) === CURRENT_SEQUENCE_ID);
    for (const item of Object.values(plazaCache.itemsById)) {
      if (item?.id && item.lineup) wsMap.set(item.id, item.lineup);
    }
    const merged: MetaCompGuide[] = [];
    const seen = new Set<string>();
    for (const comp of [...customGuides, ...builtinGuides, ...activePlazaGuides]) {
      if (!comp.id || seen.has(comp.id)) continue;
      seen.add(comp.id);
      merged.push(comp);
    }
    return { seq1Comps: merged, workshopByCompId: wsMap };
  }, [isLiteBrand, isRibbonV2, plazaCache, savedWorkshopLineups, seasonCatalog]);

  const activeRibbonComp = useMemo<MetaCompGuide | null>(() => {
    if (isLiteBrand) return null;
    if (localSelectedCompId) {
      const exactSeq1 = seq1Comps.find(c => c.id === localSelectedCompId);
      if (exactSeq1) return exactSeq1;
      const exactLegacy = META_COMPS.find(c => c.id === localSelectedCompId);
      if (exactLegacy) return exactLegacy;
    }
    if (state.guide.compTitle) {
      const byTitleSeq1 = seq1Comps.find(c => c.title === state.guide.compTitle);
      if (byTitleSeq1) return byTitleSeq1;
      const byTitleLegacy = META_COMPS.find(c => c.title === state.guide.compTitle);
      if (byTitleLegacy) return byTitleLegacy;
    }
    return null;
  }, [isLiteBrand, localSelectedCompId, seq1Comps, state.guide.compTitle]);

  const activeRibbonWorkshop = useMemo<WorkshopLineup | null>(
    () => (activeRibbonComp ? (workshopByCompId.get(activeRibbonComp.id) ?? null) : null),
    [activeRibbonComp, workshopByCompId],
  );

  const effectiveRibbonRound = Math.max(1, Math.min(15, manualRibbonRound ?? roundNo));
  const isRibbonBossRound = effectiveRibbonRound >= 14 || activeRound?.phase === 'boss' || bossRoundSet.has(effectiveRibbonRound);

  const activeCompPace = useMemo(
    () => (activeRibbonComp ? getRecommendedPaceForRound(activeRibbonComp, effectiveRibbonRound) : null),
    [activeRibbonComp, effectiveRibbonRound],
  );

  const activeCompPhaseIndex = useMemo(() => {
    if (!activeRibbonComp || activeRibbonComp.phases.length === 0) return 0;
    const matched = activeCompPace?.activePhaseName
      ? activeRibbonComp.phases.findIndex(p => p.phaseName === activeCompPace.activePhaseName)
      : -1;
    return matched >= 0 ? matched : 0;
  }, [activeCompPace?.activePhaseName, activeRibbonComp]);

  const activeCompPhase = activeRibbonComp?.phases[activeCompPhaseIndex] ?? activeRibbonComp?.phases[0] ?? null;

  const ribbonBans = useMemo(
    () => ({
      bannedCovenants: state.guide.bannedCovenants ?? [],
      bannedOperators: state.guide.bannedOperators ?? [],
    }),
    [state.guide.bannedCovenants, state.guide.bannedOperators],
  );

  const activeCompBrief = useMemo(
    () => (activeRibbonComp
      ? buildStaticCompGuideTacticalBrief({
          comp: activeRibbonComp,
          phaseIndex: activeCompPhaseIndex,
          bans: ribbonBans,
          evaluation: evaluateCompUnderBans(activeRibbonComp, ribbonBans),
          catalog: seasonCatalog,
        })
      : null),
    [activeCompPhaseIndex, activeRibbonComp, ribbonBans, seasonCatalog],
  );

  const { coreCompOps, transCompOps, roundPickOps } = useMemo(() => {
    type RibbonOpItem = { name: string; tier: string; role?: string; note?: string; isCore: boolean };
    if (!activeRibbonComp) {
      return { coreCompOps: [] as RibbonOpItem[], transCompOps: [] as RibbonOpItem[], roundPickOps: [] as RibbonOpItem[] };
    }
    const finalPhase = activeRibbonComp.phases[activeRibbonComp.phases.length - 1] ?? activeCompPhase;
    const curPhase = activeCompPhase ?? finalPhase;
    const seenCore = new Set<string>();
    const core: RibbonOpItem[] = [];
    for (const op of finalPhase?.fieldOperators ?? []) {
      const clean = normalizeOpName(op.name);
      if (!clean || seenCore.has(clean)) continue;
      seenCore.add(clean);
      core.push({ name: clean, tier: op.tier, role: op.role, note: op.note, isCore: true });
    }
    for (const rawName of activeRibbonComp.coverOps ?? []) {
      const clean = normalizeOpName(rawName);
      if (!clean || seenCore.has(clean)) continue;
      seenCore.add(clean);
      core.push({ name: clean, tier: PRTS_OPERATOR_TIERS[clean] ?? '', isCore: true });
    }
    const seenTrans = new Set<string>(seenCore);
    const trans: RibbonOpItem[] = [];
    for (const phase of activeRibbonComp.phases) {
      for (const op of [...phase.fieldOperators, ...phase.benchOperators]) {
        const clean = normalizeOpName(op.name);
        if (!clean || seenTrans.has(clean)) continue;
        seenTrans.add(clean);
        trans.push({ name: clean, tier: op.tier, note: op.note, isCore: false });
      }
    }
    const seenPick = new Set<string>();
    const picks: RibbonOpItem[] = [];
    for (const op of curPhase?.fieldOperators ?? []) {
      const clean = normalizeOpName(op.name);
      if (!clean || seenPick.has(clean)) continue;
      seenPick.add(clean);
      picks.push({ name: clean, tier: op.tier, role: op.role, note: op.note, isCore: seenCore.has(clean) });
    }
    for (const op of curPhase?.benchOperators ?? []) {
      const clean = normalizeOpName(op.name);
      if (!clean || seenPick.has(clean)) continue;
      seenPick.add(clean);
      picks.push({ name: clean, tier: op.tier, note: op.note, isCore: seenCore.has(clean) });
    }
    return {
      coreCompOps: core,
      transCompOps: trans.slice(0, 10),
      roundPickOps: picks.length > 0 ? picks : core,
    };
  }, [activeCompPhase, activeRibbonComp]);

  const compDerivedTargetMap = useMemo(() => {
    const map = new Map<string, ShopTargetEntry>();
    if (!activeRibbonComp) return map;
    const derived = deriveCompShopTargets({
      comp: activeRibbonComp,
      round: effectiveRibbonRound,
      workshopLineup: activeRibbonWorkshop,
      bannedCovenants: ribbonBans.bannedCovenants,
      bannedOperators: ribbonBans.bannedOperators,
    });
    for (const entry of derived) {
      if (entry.kind !== 'operator') continue;
      const clean = normalizeOpName(entry.name);
      if (clean && !map.has(clean)) map.set(clean, entry);
    }
    return map;
  }, [activeRibbonComp, activeRibbonWorkshop, effectiveRibbonRound, ribbonBans]);

  const compDerivedIdSet = useMemo(
    () => new Set([...compDerivedTargetMap.values()].map(e => e.id)),
    [compDerivedTargetMap],
  );

  const liveOwnedStateByOp = useMemo(() => {
    const map = new Map<string, HudOpCheckState>();
    for (const unit of [...(selfLineup?.deployed ?? []), ...(selfLineup?.bench ?? [])]) {
      const clean = normalizeOpName(unit.name);
      if (!clean) continue;
      const prev = map.get(clean);
      if (unit.isGolden) {
        map.set(clean, 'elite');
      } else if (prev !== 'elite') {
        map.set(clean, 'owned');
      }
    }
    return map;
  }, [selfLineup?.bench, selfLineup?.deployed]);

  const getRibbonOpCheckState = (opName: string): HudOpCheckState => {
    const clean = normalizeOpName(opName);
    const key = `${activeRibbonComp?.id || 'global'}:${clean}`;
    return opChecks[key] ?? liveOwnedStateByOp.get(clean) ?? 'none';
  };

  const handleCycleRibbonOpCheck = (opName: string, tierHint?: string, isCore = true) => {
    const clean = normalizeOpName(opName);
    if (!clean) return;
    const key = `${activeRibbonComp?.id || 'global'}:${clean}`;
    const cur = getRibbonOpCheckState(clean);
    const next: HudOpCheckState = cur === 'none' ? 'owned' : cur === 'owned' ? 'elite' : 'none';
    setOpChecks((prev) => {
      const updated = { ...prev, [key]: next };
      if (!previewState) {
        try {
          localStorage.setItem(HUD_V2_OP_CHECKS_STORAGE_KEY, JSON.stringify(updated));
        } catch {
          // ignore storage errors
        }
      }
      return updated;
    });
    if (!previewState) {
      const derived = compDerivedTargetMap.get(clean);
      const catalogOp = seasonCatalog.operatorByName.get(clean);
      const tierInfo = parseTierBadge(tierHint, clean);
      const candidate: ShopTargetEntry = derived ?? {
        id: catalogOp?.charId || `op:${clean}`,
        kind: 'operator',
        name: clean,
        tier: catalogOp?.tier ?? tierInfo.num,
        mode: isCore ? 'key' : 'track',
      };
      if (next === 'elite') {
        removeOrMuteShopTarget(candidate, {
          matchKey,
          isCompDerived: compDerivedIdSet.has(candidate.id),
          compId: activeRibbonComp?.id,
        });
      } else {
        toggleShopTargetEntry(candidate, {
          matchKey,
          compDerivedIds: compDerivedIdSet,
          isCurrentlyActive: false,
          compId: activeRibbonComp?.id,
        });
      }
      setStorageTick(t => t + 1);
    }
  };

  // Ghost drag: close left popover and force passthrough immediately when dragging operator
  useEffect(() => {
    if (!isRibbonV2) return;
    if (isGhostDrag && leftMenuOpen) {
      setLeftMenuOpen(false);
    }
    if (!previewState && !isSafeGpu && hudApi?.setPassthrough && isGhostDrag) {
      void hudApi.setPassthrough(true);
    }
  }, [hudApi, isGhostDrag, isRibbonV2, isSafeGpu, leftMenuOpen, previewState]);

  // Esc closes popover or expanded card in HUD 2.0
  useEffect(() => {
    if (!isRibbonV2 || (!leftMenuOpen && !ribbonExpanded)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (leftMenuOpen) {
          setLeftMenuOpen(false);
        } else if (pickerOpen) {
          setPickerOpen(false);
        } else if (ribbonExpanded) {
          setRibbonExpanded(false);
        }
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!leftMenuOpen) return;
      const target = event.target as HTMLElement | null;
      if (!target?.closest('.d-hud-v2-pop-anchor')) {
        setLeftMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [isRibbonV2, leftMenuOpen, pickerOpen, ribbonExpanded]);

  // HUD 2.0 dynamic window height/width sync + hit-tested passthrough
  useEffect(() => {
    if (!isRibbonV2 || previewState || isSafeGpu || !hudApi || !state.open) return;
    lastRibbonSizeKeyRef.current = '';

    const isInsideInteractive = (pt: { x: number; y: number } | null): boolean => {
      if (!pt || isGhostDrag) return false;
      if (isHudPointInsideRect(pt.x, pt.y, ribbonRef.current?.getBoundingClientRect(), 2)) return true;
      if (leftMenuOpen && isHudPointInsideRect(pt.x, pt.y, leftPopoverRef.current?.getBoundingClientRect(), 2)) return true;
      if (ribbonExpanded && isHudPointInsideRect(pt.x, pt.y, cardRef.current?.getBoundingClientRect(), 2)) return true;
      return false;
    };

    const syncRibbonBoundsAndHit = () => {
      const rRect = ribbonRef.current?.getBoundingClientRect();
      const pRect = leftMenuOpen ? leftPopoverRef.current?.getBoundingClientRect() : null;
      const cRect = ribbonExpanded ? cardRef.current?.getBoundingClientRect() : null;
      if (hasNativeContentHeight && rRect && rRect.height > 0) {
        let targetH = Math.max(32, Math.ceil(rRect.height + 6));
        let targetW = Math.max(340, Math.ceil(rRect.width + 16));
        if (leftMenuOpen) {
          targetH = Math.max(targetH, Math.ceil(Math.max(rRect.bottom, pRect?.bottom ?? 202) + 12), 204);
          targetW = Math.max(targetW, Math.ceil(Math.max(rRect.width, pRect?.width ?? 180) + 20), 360);
        }
        if (ribbonExpanded) {
          targetH = Math.max(targetH, Math.ceil(Math.max(rRect.bottom, cRect?.bottom ?? 438) + 10), 420);
          targetW = Math.max(targetW, Math.ceil(Math.max(rRect.width, cRect?.width ?? 396) + 20), 416);
        }
        const clampedW = Math.max(320, Math.min(760, targetW));
        const clampedH = Math.max(28, Math.min(490, targetH));
        const key = `${clampedW}x${clampedH}`;
        if (key !== lastRibbonSizeKeyRef.current) {
          lastRibbonSizeKeyRef.current = key;
          void hudApi.setContentHeight!({ height: clampedH, width: clampedW, ribbon: true });
        }
      }
      if (!manualLockedRef.current && hasNativePassthrough) {
        const pass = isGhostDrag || !isInsideInteractive(lastMouseClientRef.current);
        engageAutoPassthrough(pass);
      }
    };

    syncRibbonBoundsAndHit();
    const rafId = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(() => syncRibbonBoundsAndHit())
      : 0;

    const onMouseMove = (event: MouseEvent) => {
      lastMouseClientRef.current = { x: event.clientX, y: event.clientY };
      if (manualLockedRef.current) return;
      engageAutoPassthrough(isGhostDrag || !isInsideInteractive(lastMouseClientRef.current));
    };

    const onMouseLeave = () => {
      if (manualLockedRef.current) return;
      lastMouseClientRef.current = null;
      engageAutoPassthrough(true);
    };

    window.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('mouseleave', onMouseLeave);

    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => syncRibbonBoundsAndHit())
      : null;
    if (ro) {
      if (ribbonRef.current) ro.observe(ribbonRef.current);
      if (cardRef.current) ro.observe(cardRef.current);
      if (leftPopoverRef.current) ro.observe(leftPopoverRef.current);
    }

    return () => {
      if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', onMouseMove, true);
      document.removeEventListener('mouseleave', onMouseLeave);
      ro?.disconnect();
    };
  }, [
    dock,
    hasNativeContentHeight,
    hasNativePassthrough,
    hudApi,
    isGhostDrag,
    isRibbonV2,
    isSafeGpu,
    leftMenuOpen,
    pickerOpen,
    previewState,
    ribbonExpanded,
    ribbonTab,
    state.open,
  ]);

  // Sync left 4-teammate companion bars directly from HUD 2.0 (keeps Lite & live pref switches instant)
  useEffect(() => {
    if (!isRibbonV2 || previewState || !gameOverlayApi?.syncCompanions) return;
    const companionPayload = buildHudCompanionOverlayData({
      parsed,
      mode: leftMode,
      style: leftStyle,
      themeId,
    });
    const sig = JSON.stringify(companionPayload);
    if (sig === lastRibbonCompanionSigRef.current) return;
    lastRibbonCompanionSigRef.current = sig;
    void gameOverlayApi.syncCompanions(companionPayload)?.catch(() => {});
  }, [gameOverlayApi, isRibbonV2, leftMode, leftStyle, parsed, previewState, themeId]);

  const handleSelectDock = (nextDock: HudDockPosition) => {
    setLocalDock(nextDock);
    void hudApi?.setDock?.(nextDock);
  };

  const handleSelectLeftMode = (nextMode: HudLeftCompanionMode) => {
    setLocalLeftMode(nextMode);
    setLeftMenuOpen(false);
    void hudApi?.setCompanionPrefs?.({ leftMode: nextMode });
  };

  const handleToggleLeftStyle = () => {
    const nextStyle: HudLeftCompanionStyle = leftStyle === 'minimal' ? 'frosted' : 'minimal';
    setLocalLeftStyle(nextStyle);
    void hudApi?.setCompanionPrefs?.({ leftStyle: nextStyle });
  };

  const handleCycleAlpha = () => {
    const nextIdx = (alphaIndex + 1) % HUD_V2_ALPHA_STEPS.length;
    setLocalAlphaIndex(nextIdx);
    void hudApi?.setCompanionPrefs?.({ alphaIndex: nextIdx });
  };

  const handleStepRibbonRound = (delta: number) => {
    const nextRound = Math.max(1, Math.min(15, effectiveRibbonRound + delta));
    setManualRibbonRound(nextRound);
    void hudApi?.dispatchAction?.({ type: 'set-round', round: nextRound });
  };

  const handleJumpRibbonRound = (targetRound: number) => {
    const nextRound = Math.max(1, Math.min(15, targetRound));
    setManualRibbonRound(nextRound);
    void hudApi?.dispatchAction?.({ type: 'set-round', round: nextRound });
  };

  const handlePickRibbonComp = (comp: MetaCompGuide) => {
    setLocalSelectedCompId(comp.id);
    setPickerOpen(false);
    setPickerQuery('');
    void hudApi?.dispatchAction?.({ type: 'select-comp', compId: comp.id });
  };

  const ribbonOpChips = useMemo(() => {
    if (isLiteBrand) return [];
    const fromRound = roundPickOps.slice(0, 3).map(o => o.name);
    if (fromRound.length > 0) return fromRound;
    const fromGuide = (state.guide.suggestedOperators ?? []).map(normalizeOpName).filter(Boolean).slice(0, 3);
    if (fromGuide.length > 0) return fromGuide;
    return trackedOps.slice(0, 3).map(o => o.name);
  }, [isLiteBrand, roundPickOps, state.guide.suggestedOperators, trackedOps]);

  const filteredPickerComps = useMemo(() => {
    if (!pickerOpen) return [];
    const q = pickerQuery.trim().toLowerCase();
    if (!q) return seq1Comps.slice(0, 40);
    return seq1Comps.filter(c => {
      if (c.title.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q)) return true;
      if (c.covenants.some(cv => cv.toLowerCase().includes(q))) return true;
      return c.phases.some(p =>
        p.fieldOperators.some(o => o.name.toLowerCase().includes(q))
        || p.benchOperators.some(o => o.name.toLowerCase().includes(q)),
      );
    }).slice(0, 40);
  }, [pickerOpen, pickerQuery, seq1Comps]);

  const ribbonBoardCells = useMemo(() => {
    if (!activeRibbonComp) return [] as Array<{ key: string; op: string | null; high: boolean; pos: string }>;
    const highOps: string[] = [];
    const groundOps: string[] = [];
    const seen = new Set<string>();
    const addOp = (rawName: string) => {
      const clean = normalizeOpName(rawName);
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      const entry = seasonCatalog.operatorByName.get(clean);
      if (entry?.elevation === 'high') highOps.push(clean);
      else groundOps.push(clean);
    };
    const firstForm = activeRibbonWorkshop
      ? Object.values(activeRibbonWorkshop.mapPositions ?? {}).flat()[0]
      : null;
    if (firstForm && firstForm.placements.length > 0) {
      for (const pl of [...firstForm.placements].sort((a, b) => a.order - b.order)) {
        addOp(pl.opId);
      }
    }
    const finalPhase = activeRibbonComp.phases[activeRibbonComp.phases.length - 1] ?? activeCompPhase;
    for (const op of finalPhase?.fieldOperators ?? []) addOp(op.name);
    for (const op of finalPhase?.benchOperators ?? []) addOp(op.name);

    return [
      ...Array.from({ length: 4 }, (_, i) => ({
        key: `H${i + 1}`,
        op: highOps[i] ?? null,
        high: true,
        pos: `高台 ${i + 1}`,
      })),
      ...Array.from({ length: 4 }, (_, i) => ({
        key: `G${i + 1}`,
        op: groundOps[i] ?? null,
        high: false,
        pos: `地面 ${i + 1}`,
      })),
    ];
  }, [activeCompPhase, activeRibbonComp, activeRibbonWorkshop, seasonCatalog]);

  const ribbonRoundTimeline = useMemo(() => {
    if (!activeRibbonComp) return [] as Array<{ round: number; text: string }>;
    if (activeRibbonComp.roundPace.length > 0) {
      const compact: Array<{ round: number; text: string }> = [];
      let prevAction = '';
      for (const step of activeRibbonComp.roundPace) {
        const clean = stripDerivedPrefix(step.action);
        if (!clean || clean === prevAction) continue;
        prevAction = clean;
        compact.push({ round: step.round, text: `${step.tier}本 · ${clean}` });
      }
      if (compact.length > 0) return compact.slice(0, 8);
    }
    return activeRibbonComp.phases.map((p, idx) => ({
      round: idx === 0 ? 1 : idx === 1 ? 6 : idx === 2 ? 10 : 14,
      text: `${p.phaseName} (${p.shopTier})：${stripDerivedPrefix(p.keyActions[0] || p.covenantTarget)}`,
    }));
  }, [activeRibbonComp]);

  const ribbonEquipItems = useMemo(() => {
    if (!activeRibbonComp) return [] as Array<{ key: string; opName: string; eqName: string; trapId?: string; tip: string }>;
    const out: Array<{ key: string; opName: string; eqName: string; trapId?: string; tip: string }> = [];
    const seen = new Set<string>();
    for (const item of activeCompBrief?.featuredLoadouts ?? []) {
      if (item.kind === 'equip') {
        const k = `eq:${item.name}:${item.holderOp || ''}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({
          key: k,
          opName: item.holderOp ? normalizeOpName(item.holderOp) : '',
          eqName: item.name,
          trapId: item.trapId,
          tip: stripDerivedPrefix(item.summary || `${item.covenant || item.category}`),
        });
      } else {
        const k = `tr:${item.id}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({
          key: k,
          opName: item.recipients[0] ? normalizeOpName(item.recipients[0]) : '',
          eqName: `${item.baseEquipName}→${item.targetCovenant}`,
          trapId: item.baseTrapId,
          tip: item.freeSources.length > 0 ? `免费源：${item.freeSources.slice(0, 2).join('/')}` : '转职合成',
        });
      }
    }
    if (out.length === 0) {
      const names = extractCanonicalEquipNamesFromTexts(activeRibbonComp.equipmentTips);
      for (const eqName of names.slice(0, 6)) {
        out.push({
          key: `fb:${eqName}`,
          opName: coreCompOps[0]?.name ?? '',
          eqName,
          tip: '阵容核心推荐装备',
        });
      }
    }
    return out.slice(0, 8);
  }, [activeCompBrief?.featuredLoadouts, activeRibbonComp, coreCompOps]);

  if (isRibbonV2) {
    const ribbonLevelNum = parsed ? liveShopLevel : (activeCompPace?.recommendedTier ?? (effectiveRibbonRound >= 13 ? 6 : effectiveRibbonRound >= 10 ? 5 : 4));
    const ribbonRoundLabel = isRibbonBossRound
      ? `R${String(effectiveRibbonRound).padStart(2, '0')}·BOSS`
      : `R${String(effectiveRibbonRound).padStart(2, '0')}·${ribbonLevelNum}本`;
    const coreOwnedCount = coreCompOps.filter(o => getRibbonOpCheckState(o.name) !== 'none').length;
    const missingCoreNames = coreCompOps
      .filter(o => getRibbonOpCheckState(o.name) === 'none')
      .map(o => o.name);
    const effectiveTabV2: HudRibbonTab = isLiteBrand
      ? (ribbonTab === 'telem' ? 'telem' : 'intel')
      : (ribbonTab === 'intel' ? 'round' : ribbonTab);

    const renderOpSquareCard = (op: { name: string; tier: string; isCore: boolean }) => {
      const checkState = getRibbonOpCheckState(op.name);
      const checkSym = checkState === 'elite' ? '★' : checkState === 'owned' ? '✓' : '+';
      const avatar = getPrimaryOperatorAvatar(op.name);
      const tierInfo = parseTierBadge(op.tier, op.name);
      return (
        <button
          key={`hud2-op-${op.name}`}
          type="button"
          className="d-hud-v2-op-card"
          data-state={checkState}
          onClick={() => handleCycleRibbonOpCheck(op.name, op.tier, op.isCore)}
          title={`${op.name}：点击打卡 未拿(+) → 已拿(✓) → 精锐(★)，联动商店描框`}
        >
          <div className="d-hud-v2-op-imgwrap">
            {avatar ? (
              <img src={avatar} alt={op.name} loading="lazy" decoding="async" />
            ) : (
              <span style={{ fontSize: '10px', fontWeight: 800 }}>{op.name.slice(0, 2)}</span>
            )}
            <span className="d-hud-v2-op-check">{checkSym}</span>
            {tierInfo.label && <span className="d-hud-v2-op-tier">{tierInfo.label}</span>}
          </div>
          <span className="d-hud-v2-op-name">{op.name}</span>
        </button>
      );
    };

    const renderTelemSection = () => {
      const bossBySeat = new Map(bossTeamData.rows.map(r => [r.seat, r]));
      const seatsToRender = leakData.cards.length > 0
        ? leakData.cards.map(r => r.seat)
        : bossTeamData.rows.map(r => r.seat);
      const leakBySeat = new Map(leakData.cards.map(r => [r.seat, r]));
      return (
        <>
          <div className="d-hud-v2-sec-head">
            <span>{soloMode ? '单人战况 & 首领 DPS' : '四席漏兜 & 首领 DPS（同源口径）'}</span>
            <button
              type="button"
              className="d-hud-v2-tool-btn"
              onClick={() => setLeakCumulative(v => !v)}
            >
              {leakCumulative ? '口径:累计' : `口径:R${String(leakSelectedRound).padStart(2, '0')}`}
            </button>
          </div>
          {seatsToRender.length > 0 ? (
            seatsToRender.map((seat) => {
              const lk = leakBySeat.get(seat);
              const bs = bossBySeat.get(seat);
              const isSelf = seat === selfSeat;
              const seatColor = resolveSeatChartColor(chart, seat, isSelf);
              const isKo = Boolean(
                bs?.eliminated
                || (parsed && (parsed.eliminated[seat] !== undefined || (parsed.hp[seat] !== undefined && parsed.hp[seat] <= 0))),
              );
              const dmg = bs?.damage ?? 0;
              const hasTeamBossDps = bossTeamData.teamTotal > 0;
              const sharePct = bs && hasTeamBossDps ? Math.round(bs.sharePct) : 0;
              const barPct = hasTeamBossDps
                ? (dmg > 0 ? Math.min(100, Math.max(6, sharePct * 2.1)) : 0)
                : lk && lk.leaked > 0
                  ? Math.min(100, lk.leaked * 22)
                  : lk && lk.assisted > 0
                    ? Math.min(100, Math.max(14, lk.assisted * 18))
                    : 0;
              const displayName = parsed ? seatDisplayText(seat, parsed) : `${seat}席`;
              return (
                <div key={`v2-telem-${seat}`} className={`d-hud-v2-telem-row${isKo ? ' is-ko' : ''}`}>
                  <div className="d-hud-v2-telem-top">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', minWidth: 0 }}>
                      <span>{seat}席{isSelf ? ' ★' : ''} · {displayName}</span>
                      {isKo && (
                        <span style={{ flex: 'none', fontSize: '9px', padding: '0 4px', borderRadius: '3px', background: 'rgba(148, 163, 184, 0.2)', color: 'var(--hud2-muted)' }}>
                          已淘汰
                        </span>
                      )}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      {lk && (!isKo || lk.leaked > 0 || lk.assisted > 0) && (
                        <span style={{ color: lk.leaked > 0 ? '#fda4af' : lk.assisted > 0 ? '#6ee7b7' : 'var(--hud2-muted)' }}>
                          {lk.leaked > 0 ? `漏-${lk.leaked}` : lk.assisted > 0 ? `兜+${lk.assisted}` : '稳守'}
                        </span>
                      )}
                      {hasTeamBossDps && (
                        <span style={{ fontFamily: 'var(--font-mono)', color: dmg > 0 ? seatColor : 'var(--hud2-muted)' }}>
                          {dmg > 0 ? `${formatHudCnNumber(dmg)} (${sharePct}%)` : '0 (0%)'}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="d-hud-v2-meter">
                    <div
                      className="d-hud-v2-fill"
                      style={{
                        width: `${barPct}%`,
                        background: hasTeamBossDps ? seatColor : (lk && lk.leaked > 0 ? 'var(--hud2-danger)' : 'var(--hud2-ok)'),
                      }}
                    />
                  </div>
                </div>
              );
            })
          ) : (
            <div className="d-hud-v2-empty">等待实时战报接入 · 开局后自动同步 4 席漏兜与首领 DPS</div>
          )}
          {opRows.length > 0 && (
            <>
              <div className="d-hud-v2-sec-head" style={{ marginTop: '2px' }}>
                <span>首领干员输出排行（前 6）</span>
                <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--hud2-accent)' }}>
                  总伤 {formatTelemetryTotal(liveTelemetryTotal || bossTeamData.teamTotal)}
                </span>
              </div>
              {opRows.slice(0, 6).map((op) => (
                <div key={`v2-opdps-${op.key}`} className="d-hud-v2-telem-row">
                  <div className="d-hud-v2-telem-top">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', minWidth: 0 }}>
                      <CompactOperatorBadge charId={op.charId} name={op.name} />
                      {op.owner && <span style={{ fontSize: '9px', color: 'var(--hud2-muted)' }}>{op.owner}</span>}
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--hud2-accent)' }}>
                      {formatTelemetryTotal(op.damage)}
                      {op.dps ? ` · ${formatTelemetryRate(op.dps)}` : ''}
                    </span>
                  </div>
                  <div className="d-hud-v2-meter">
                    <div
                      className="d-hud-v2-fill"
                      style={{
                        width: `${Math.min(100, Math.max(6, (op.damage / maxOpDamage) * 100))}%`,
                        background: op.seat ? resolveSeatChartColor(chart, op.seat, Boolean(op.isSelf)) : 'var(--hud2-accent)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </>
          )}
        </>
      );
    };

    const renderWaveForecast = () => {
      if (waveDisplayRows.length === 0) return null;
      return (
        <>
          <div className="d-hud-v2-sec-head" style={{ marginTop: '2px' }}>
            <span>下两波敌情预警</span>
            <span>{spawnIsNext ? `下波 R${String(spawnRound).padStart(2, '0')}` : `本波 R${String(spawnRound).padStart(2, '0')}`}</span>
          </div>
          <div className="d-hud-v2-wave-list">
            {waveDisplayRows.slice(0, 2).map((w) => (
              <div key={w.key} className="d-hud-v2-wave-row">
                <span className={`d-hud-v2-wave-badge${w.isBossWave ? ' is-boss' : ''}`}>{w.badgeText}</span>
                <div className="d-hud-v2-wave-enemies">
                  {w.enemies.slice(0, 4).map((sp) => (
                    <span key={`${w.key}-${sp.id}-${sp.name}`} className="d-hud-v2-enemy-chip">
                      <EnemyAvatar id={sp.id} size={14} />
                      <span>{sp.name}</span>
                      {sp.count !== null && <b style={{ color: 'var(--hud2-accent)' }}>×{sp.count}</b>}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      );
    };

    return (
      <div
        className="d-hud-v2-root"
        data-hud-version="v2"
        data-theme={themeId}
        data-brand={isLiteBrand ? 'lite' : 'full'}
        data-dock={dock}
      >
        {/* Layer 1: Ultra-Thin Top Edge Ribbon (28px, flush top, zero hover auto-expand) */}
        <div
          ref={ribbonRef}
          className={`d-hud-v2-ribbon${isGhostDrag ? ' is-ghost-drag' : ''}`}
          data-testid="hud-v2-ribbon"
          data-dock={dock}
        >
          <span className="d-hud-v2-brand">{isLiteBrand ? 'LITE' : 'PRTS'}</span>
          <span className="d-hud-v2-round-step">
            {!isLiteBrand && (
              <button
                type="button"
                className="d-hud-v2-mini-arrow"
                aria-label="上一回合"
                onClick={() => handleStepRibbonRound(-1)}
              >
                ◀
              </button>
            )}
            <span>{ribbonRoundLabel}</span>
            {!isLiteBrand && (
              <button
                type="button"
                className="d-hud-v2-mini-arrow"
                aria-label="下一回合"
                onClick={() => handleStepRibbonRound(1)}
              >
                ▶
              </button>
            )}
          </span>

          {!isLiteBrand && (
            <button
              type="button"
              className={`d-hud-v2-comp-name${activeRibbonComp ? '' : ' is-unpicked'}`}
              title={activeRibbonComp ? `${activeRibbonComp.title}（点击换阵）` : '尚未锁定阵容，点击选择序列 I 阵容'}
              onClick={() => {
                setLeftMenuOpen(false);
                setRibbonExpanded(true);
                setPickerOpen(true);
              }}
            >
              {activeRibbonComp ? activeRibbonComp.title : '未锁阵·点右选阵'}
            </button>
          )}

          {!isLiteBrand && ribbonOpChips.length > 0 && (
            <span className="d-hud-v2-op-chips">
              {ribbonOpChips.map((opName, idx) => {
                const avatar = getPrimaryOperatorAvatar(opName);
                return (
                  <span
                    key={`rib-op-${opName}`}
                    className={`d-hud-v2-op-chip${idx === 0 ? ' is-key' : ''}`}
                    title={`本回合优先拿牌：${opName}`}
                  >
                    {avatar && <img src={avatar} alt="" />}
                    <span>{opName}</span>
                  </span>
                );
              })}
            </span>
          )}

          {/* Anchored [左标:... ▾] 5-Option Popover */}
          <span className="d-hud-v2-pop-anchor">
            <button
              type="button"
              className={`d-hud-v2-btn${leftMode !== 'off' ? ' is-on' : ''}${leftMenuOpen ? ' is-menu-open' : ''}`}
              data-testid="hud-v2-left-mode-btn"
              aria-expanded={leftMenuOpen}
              onClick={() => setLeftMenuOpen(v => !v)}
            >
              {HUD_V2_LEFT_MODE_LABELS[leftMode]}
            </button>
            {leftMenuOpen && (
              <div
                ref={leftPopoverRef}
                className="d-hud-v2-left-popover"
                data-testid="hud-v2-left-mode-popover"
                role="menu"
              >
                {HUD_V2_LEFT_MODE_OPTIONS.map((opt) => {
                  const isCur = opt.key === leftMode;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isCur}
                      className={`d-hud-v2-lmp-opt${isCur ? ' is-cur' : ''}`}
                      onClick={() => handleSelectLeftMode(opt.key)}
                    >
                      <span>{isCur ? '● ' : ''}{opt.title}</span>
                      <span className="d-hud-v2-lmp-sub">{opt.desc}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </span>

          {gameOverlayApi && !isOverlaySafeGpu && (
            <button
              type="button"
              className={`d-hud-v2-btn${shopOverlayEnabled ? ' is-on' : ''}`}
              title={shopOverlayEnabled ? '商店描框已开启（点击关闭）' : '商店描框已关闭（点击开启）'}
              onClick={() => void gameOverlayApi.updatePrefs({ enabled: !shopOverlayEnabled })}
            >
              {shopOverlayEnabled ? '⊕描框' : '描框关'}
            </button>
          )}

          <button
            type="button"
            className={`d-hud-v2-expand-btn${ribbonExpanded ? ' is-open' : ''}`}
            data-testid="hud-v2-expand-btn"
            aria-expanded={ribbonExpanded}
            onClick={() => {
              setLeftMenuOpen(false);
              setRibbonExpanded(v => !v);
            }}
          >
            {ribbonExpanded ? '收起面板 ▴' : (isLiteBrand ? '战报/详情 ▾' : '阵容/详情 ▾')}
          </button>

          {!previewState && hudApi && (
            <button
              type="button"
              className="d-hud-v2-close-btn"
              title="关闭顶边悬浮丝带"
              aria-label="关闭悬浮窗"
              onClick={() => void hudApi.setOpen(false)}
            >
              <X size={11} />
            </button>
          )}
        </div>

        {/* Layer 3: ~396px Expanded Tactical Card */}
        {ribbonExpanded && (
          <section
            ref={cardRef}
            className={`d-hud-v2-card${isGhostDrag ? ' is-ghost-drag' : ''}`}
            data-testid="hud-v2-card"
            data-dock={dock}
            style={{ opacity: HUD_V2_ALPHA_STEPS[alphaIndex] ?? 1 }}
          >
            <div className="d-hud-v2-card-topbar">
              {!isLiteBrand ? (
                <button
                  type="button"
                  className="d-hud-v2-comp-switch"
                  data-testid="hud-v2-comp-switch"
                  onClick={() => setPickerOpen(v => !v)}
                  title="点击搜索或切换序列 I 阵容"
                >
                  <span className="d-hud-v2-comp-switch-title">
                    {activeRibbonComp ? activeRibbonComp.title : '选择序列 I 阵容'}
                  </span>
                  <span>⇄ 换阵</span>
                </button>
              ) : (
                <span className="d-hud-v2-lite-head">卫戍战报仪 · 实时态势</span>
              )}

              <div className="d-hud-v2-tools">
                <button
                  type="button"
                  className="d-hud-v2-tool-btn"
                  title="切换顶边丝带停靠位置（顶中 / 顶右 / 顶左）"
                  onClick={() => {
                    const nextIdx = (HUD_V2_DOCK_CYCLE.indexOf(dock) + 1) % HUD_V2_DOCK_CYCLE.length;
                    handleSelectDock(HUD_V2_DOCK_CYCLE[nextIdx]);
                  }}
                >
                  {HUD_V2_DOCK_LABELS[dock]}
                </button>
                <button
                  type="button"
                  className={`d-hud-v2-tool-btn${leftStyle === 'frosted' ? ' is-active' : ''}`}
                  title="切换左侧 4 队友伴生条样式（极简半透 / 磨砂卡片）"
                  onClick={handleToggleLeftStyle}
                >
                  {leftStyle === 'frosted' ? '磨砂' : '半透'}
                </button>
                <button
                  type="button"
                  className="d-hud-v2-tool-btn"
                  title="切换展开卡不透明度（100% / 86% / 72%）"
                  onClick={handleCycleAlpha}
                >
                  {Math.round((HUD_V2_ALPHA_STEPS[alphaIndex] ?? 1) * 100)}%
                </button>
                <button
                  type="button"
                  className="d-hud-v2-tool-btn"
                  title="切换四套终端主题"
                  onClick={() => {
                    const next = nextTerminalTheme(themeId);
                    setThemeId(next);
                    if (!previewState) applyDesktopTheme(next);
                  }}
                >
                  主题
                </button>
                {hudApi?.expandDrawer && (
                  <button
                    type="button"
                    className="d-hud-v2-tool-btn"
                    title="切回主窗查看完整攻略与战报"
                    onClick={() => void hudApi.expandDrawer!()}
                  >
                    主窗
                  </button>
                )}
                <button
                  type="button"
                  className="d-hud-v2-tool-btn"
                  onClick={() => setRibbonExpanded(false)}
                >
                  ▴ 收起
                </button>
              </div>
            </div>

            {/* Inline Comp Switcher Sheet (Full Mode Only) */}
            {!isLiteBrand && pickerOpen && (
              <div className="d-hud-v2-picker" data-testid="hud-v2-comp-picker">
                <div className="d-hud-v2-picker-row">
                  <input
                    type="text"
                    className="d-hud-v2-picker-input"
                    value={pickerQuery}
                    onChange={(e) => setPickerQuery(e.target.value)}
                    placeholder="搜索序列 I 阵容 / 盟约 / 核心干员…"
                  />
                  <button
                    type="button"
                    className="d-hud-v2-picker-ocr"
                    onClick={() => void hudApi?.dispatchAction?.({ type: 'scan-covenant' })}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    <Camera size={11} /> 扫盟约
                  </button>
                </div>
                {(ribbonBans.bannedCovenants.length > 0 || ribbonBans.bannedOperators.length > 0) && (
                  <div className="d-hud-v2-picker-bans">
                    <span>已禁：</span>
                    {ribbonBans.bannedCovenants.slice(0, 4).map(c => <span key={`bc-${c}`}>{c}</span>)}
                    {ribbonBans.bannedOperators.slice(0, 3).map(o => <span key={`bo-${o}`}>{o}</span>)}
                  </div>
                )}
                <div className="d-hud-v2-picker-list">
                  {filteredPickerComps.map((comp) => {
                    const isCur = activeRibbonComp?.id === comp.id;
                    const finalOps = comp.phases[comp.phases.length - 1]?.fieldOperators.slice(0, 4).map(o => o.name).join('/') || '';
                    return (
                      <button
                        key={comp.id}
                        type="button"
                        className={`d-hud-v2-picker-item${isCur ? ' is-cur' : ''}`}
                        onClick={() => handlePickRibbonComp(comp)}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div className="d-hud-v2-picker-title">{comp.title}</div>
                          <div className="d-hud-v2-picker-meta">
                            {comp.strategist} · {comp.covenants.slice(0, 2).join('/')}
                            {finalOps ? ` · ${finalOps}` : ''}
                          </div>
                        </div>
                        <span className="d-hud-v2-picker-badge">{isCur ? '当前' : '切换'}</span>
                      </button>
                    );
                  })}
                  {filteredPickerComps.length === 0 && (
                    <div className="d-hud-v2-empty">未匹配到序列 I 阵容，请更换关键词</div>
                  )}
                </div>
              </div>
            )}

            {/* Direct Tabs */}
            <div className={`d-hud-v2-tabs${isLiteBrand ? ' is-lite' : ''}`} role="tablist">
              {isLiteBrand ? (
                <>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveTabV2 === 'intel'}
                    className={`d-hud-v2-tab${effectiveTabV2 === 'intel' ? ' is-active' : ''}`}
                    onClick={() => setRibbonTab('intel')}
                  >
                    牌池·出怪
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveTabV2 === 'telem'}
                    className={`d-hud-v2-tab${effectiveTabV2 === 'telem' ? ' is-active' : ''}`}
                    onClick={() => setRibbonTab('telem')}
                  >
                    漏兜·DPS
                  </button>
                </>
              ) : (
                ([
                  ['round', '本回合跟打'],
                  ['roster', '完整阵容'],
                  ['equip', '出装'],
                  ['board', '站位·全程'],
                  ['telem', '漏兜·DPS'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={effectiveTabV2 === key}
                    className={`d-hud-v2-tab${effectiveTabV2 === key ? ' is-active' : ''}`}
                    onClick={() => setRibbonTab(key)}
                  >
                    {label}
                  </button>
                ))
              )}
            </div>

            {/* Tab Content Body */}
            <div className="d-hud-v2-body">
              {effectiveTabV2 === 'intel' && isLiteBrand && (
                <>
                  {trackedOps.length > 0 ? (
                    <>
                      <div className="d-hud-v2-sec-head">
                        <span>牌池追踪干员（{liveShopLevel}本）</span>
                        <span>实时余量 / 单刷概率</span>
                      </div>
                      {trackedOps.map((op) => {
                        const odds = parsed?.deckPool ? computeOperatorOdds(parsed.deckPool, op, liveShopLevel) : null;
                        return (
                          <div key={`lite-op-${op.charId}-${op.tier}`} className="d-hud-v2-telem-row">
                            <div className="d-hud-v2-telem-top">
                              <CompactOperatorBadge charId={op.charId} name={op.name} />
                              <span style={{ fontFamily: 'var(--font-mono)', color: op.remaining === 0 ? 'var(--hud2-danger)' : 'var(--hud2-accent)' }}>
                                余 {op.remaining}/{op.totalCopies}
                                {odds && odds.perRollProb > 0 ? ` · ${fmtHudPct(odds.perRollProb)}` : ''}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </>
                  ) : (
                    <div className="d-hud-v2-empty">
                      {waveDisplayRows.length > 0 ? '等待对局牌池余量快照接入…' : '等待对局牌池与出怪预告接入…'}
                    </div>
                  )}
                  {renderWaveForecast()}
                </>
              )}

              {effectiveTabV2 === 'round' && !isLiteBrand && (
                activeRibbonComp ? (
                  <>
                    <div className="d-hud-v2-pace">
                      <b>R{String(effectiveRibbonRound).padStart(2, '0')} 节奏要点：</b>
                      {stripDerivedPrefix(
                        activeCompPace?.currentAction
                        || state.guide.paceTip
                        || activeRibbonComp.strategistTip
                        || '按当前商店等级稳步搜核心牌',
                      )}
                    </div>
                    <div className="d-hud-v2-sec-head">
                      <span>本回合重点搜牌（点头像打卡联动商店描框）</span>
                      <span style={{ color: 'var(--hud2-accent)' }}>
                        核心进度 {coreOwnedCount}/{coreCompOps.length}
                      </span>
                    </div>
                    <div className="d-hud-v2-op-grid">
                      {roundPickOps.slice(0, 8).map(renderOpSquareCard)}
                    </div>
                    {renderWaveForecast()}
                    {waveDisplayRows.length === 0 && activeCompPhase?.keyActions[0] && (
                      <div className="d-hud-v2-pace is-sec">
                        <b>阶段动作：</b>{stripDerivedPrefix(activeCompPhase.keyActions[0])}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="d-hud-v2-empty">
                      尚未锁定序列 I 阵容
                      <div style={{ marginTop: '6px' }}>
                        <button type="button" className="d-hud-v2-comp-switch" onClick={() => setPickerOpen(true)}>
                          打开选阵面板 ⇄
                        </button>
                      </div>
                    </div>
                    {renderWaveForecast()}
                  </>
                )
              )}

              {effectiveTabV2 === 'roster' && !isLiteBrand && (
                activeRibbonComp ? (
                  <>
                    <div className="d-hud-v2-bond-row">
                      {activeRibbonComp.covenants.map((cov) => {
                        const slug = resolveCovenantBondSlug(cov);
                        return (
                          <span key={`cov-${cov}`} className="d-hud-v2-bond-pill">
                            {slug && <img src={`/assets/bonds/${slug}.png`} alt="" />}
                            <span>{cov}</span>
                          </span>
                        );
                      })}
                    </div>
                    <div className="d-hud-v2-sec-head">
                      <span>核心干员 ({coreOwnedCount}/{coreCompOps.length})</span>
                      <span style={{ color: missingCoreNames.length > 0 ? 'var(--hud2-warn)' : 'var(--hud2-ok)' }}>
                        {missingCoreNames.length > 0 ? `缺 ${missingCoreNames.slice(0, 3).join(' / ')}` : '核心已齐！'}
                      </span>
                    </div>
                    <div className="d-hud-v2-op-grid">
                      {coreCompOps.map(renderOpSquareCard)}
                    </div>
                    {transCompOps.length > 0 && (
                      <>
                        <div className="d-hud-v2-sec-head">
                          <span>过渡与留牌干员</span>
                          <span>勿盲合精锐</span>
                        </div>
                        <div className="d-hud-v2-op-grid">
                          {transCompOps.map(renderOpSquareCard)}
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <div className="d-hud-v2-empty">请先点击左上角「换阵」锁定一套序列 I 阵容</div>
                )
              )}

              {effectiveTabV2 === 'equip' && !isLiteBrand && (
                activeRibbonComp ? (
                  <>
                    <div className="d-hud-v2-sec-head">
                      <span>核心干员出装优先级（真实装备图鉴）</span>
                      <span>按优先级降序</span>
                    </div>
                    {ribbonEquipItems.length > 0 ? (
                      ribbonEquipItems.map((item) => {
                        const opAvatar = item.opName ? getPrimaryOperatorAvatar(item.opName) : null;
                        return (
                          <div key={item.key} className="d-hud-v2-loadout">
                            <div className="d-hud-v2-loadout-left">
                              {opAvatar && <img src={opAvatar} alt="" />}
                              <div style={{ minWidth: 0 }}>
                                <div className="d-hud-v2-loadout-title">{item.opName || '推荐装备'}</div>
                                <div className="d-hud-v2-loadout-sub">{item.tip}</div>
                              </div>
                            </div>
                            <div className="d-hud-v2-loadout-eq">
                              <EquipIcon trapId={item.trapId} name={item.eqName} size={24} />
                              <span>{item.eqName}</span>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="d-hud-v2-empty">该阵容暂未配置具体装备建议</div>
                    )}
                    {(activeCompBrief?.equipmentBullets ?? []).slice(0, 2).map((tip, idx) => (
                      <div key={`eq-tip-${idx}`} className="d-hud-v2-pace is-sec">
                        {stripDerivedPrefix(tip)}
                      </div>
                    ))}
                  </>
                ) : (
                  <div className="d-hud-v2-empty">请先锁定阵容以查看核心装备推荐</div>
                )
              )}

              {effectiveTabV2 === 'board' && !isLiteBrand && (
                activeRibbonComp ? (
                  <>
                    <div className="d-hud-v2-sec-head">
                      <span>推荐高台 / 地面落位示意</span>
                      <span style={{ color: 'var(--hud2-sec)' }}>蓝底=高台</span>
                    </div>
                    <div className="d-hud-v2-board-grid">
                      {ribbonBoardCells.map((cell) => {
                        const avatar = cell.op ? getPrimaryOperatorAvatar(cell.op) : null;
                        return (
                          <div key={cell.key} className={`d-hud-v2-board-cell${cell.high ? ' is-high' : ''}`}>
                            {cell.op ? (
                              <>
                                {avatar && <img src={avatar} alt="" />}
                                <span>{cell.op.slice(0, 3)}</span>
                              </>
                            ) : (
                              <span style={{ color: 'var(--hud2-muted)' }}>{cell.pos}</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <div className="d-hud-v2-sec-head">
                      <span>R01~R15 全程节奏轴（点击切回合预演）</span>
                    </div>
                    <div className="d-hud-v2-timeline">
                      {ribbonRoundTimeline.map((row) => (
                        <button
                          key={`tl-${row.round}`}
                          type="button"
                          className={`d-hud-v2-tl-row${effectiveRibbonRound === row.round ? ' is-now' : ''}`}
                          onClick={() => handleJumpRibbonRound(row.round)}
                        >
                          <span className="d-hud-v2-tl-r">R{String(row.round).padStart(2, '0')}</span>
                          <span>{row.text}</span>
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="d-hud-v2-empty">请先锁定阵容以查看站位与全程节奏轴</div>
                )
              )}

              {effectiveTabV2 === 'telem' && renderTelemSection()}
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <div
      data-theme={themeId}
      style={{
        width: previewState ? `${scaleSpec.width}px` : '100vw',
        height: previewState ? `${effectivelyCollapsed ? HUD_COLLAPSED_WINDOW_HEIGHT : scaleSpec.height}px` : (isSafeGpu ? '100vh' : 'auto'),
        maxHeight: previewState ? undefined : `${effectivelyCollapsed ? HUD_COLLAPSED_WINDOW_HEIGHT : scaleSpec.height}px`,
        boxSizing: 'border-box',
        padding: '3px 4px',
        background: isSafeGpu ? hudTheme.safeBg : 'transparent',
        userSelect: 'none',
        overflow: 'hidden',
        fontFamily: 'var(--font-sans)',
        fontVariantNumeric: 'tabular-nums',
        WebkitFontSmoothing: 'antialiased',
        ['--hud-brand-accent' as string]: brandAccent,
      }}
    >
      {effectivelyCollapsed ? (
        <div
          ref={(el) => { panelRef.current = el; }}
          className={`d-hud-mini-bar${isUiLocked ? ' is-locked' : ''}${hoverBright && !isUiLocked ? ' is-hover-bright' : ''}`}
          data-tone={miniSummary.tone}
          data-brand={isLiteBrand ? 'lite' : 'full'}
          data-stage={miniSummary.stage}
          onDoubleClick={handleToggleCollapsed}
          onMouseEnter={handleMiniMouseEnter}
          onMouseLeave={handleMiniMouseLeave}
          style={{ fontSize: fs(12), WebkitAppRegion: isUiLocked ? 'no-drag' : 'drag' } as React.CSSProperties}
        >
          <button
            type="button"
            className={`d-hud-fold-btn${isUiLocked ? ' is-locked' : ''}`}
            data-hud-fold-btn="true"
            aria-expanded="false"
            aria-label="展开悬浮窗"
            title={isUiLocked ? '已穿透 · 回主窗解锁' : '展开完整面板（或双击迷你条）'}
            onClick={(e) => {
              e.stopPropagation();
              handleToggleCollapsed();
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <FoldTriangleIcon collapsed={true} />
          </button>

          <div className="d-hud-mini-metrics">
            {miniSummary.segments.map((seg, idx) => (
              <React.Fragment key={seg.key}>
                {idx > 0 && <span className="d-hud-mini-sep" aria-hidden="true" />}
                <span
                  className={`d-hud-mini-seg${seg.shrink ? ' is-shrink' : ''}`}
                  data-tone={seg.tone}
                >
                  {seg.prefix && <span className="d-hud-mini-prefix">{seg.prefix}</span>}
                  <span className="d-hud-mini-val">{seg.value}</span>
                  {seg.suffix && <span className="d-hud-mini-suffix">{seg.suffix}</span>}
                </span>
              </React.Fragment>
            ))}
          </div>

          <div className="d-hud-mini-actions" onDoubleClick={(e) => e.stopPropagation()}>
            {isUiLocked ? (
              <span
                className="d-hud-mini-locked-badge"
                title="回主窗口或贴边抽屉点「解锁穿透」恢复"
                style={{
                  fontSize: fs(10.5),
                  fontWeight: 700,
                  color: themeAccent,
                  padding: '0 6px',
                  borderRadius: '2px',
                  border: `1px solid color-mix(in srgb, ${brandAccent} 45%, transparent)`,
                  background: `color-mix(in srgb, ${brandAccent} 12%, transparent)`,
                  whiteSpace: 'nowrap',
                  lineHeight: 1.4,
                }}
              >
                已穿透 · 回主窗解锁
              </span>
            ) : (
              <button
                type="button"
                className="d-hud-mini-action-btn"
                aria-label="关闭悬浮条"
                title="关闭悬浮条"
                onClick={(e) => {
                  e.stopPropagation();
                  void hudApi?.setOpen(false);
                }}
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      ) : (
      <section
        ref={(el) => { panelRef.current = el; }}
        className="d-hud-panel"
        data-theme={themeId}
        data-tab={effectiveTab}
        style={{
          height: isSafeGpu ? '100%' : 'auto',
          maxHeight: isSafeGpu ? '100%' : `${scaleSpec.height - 6}px`,
          display: 'flex',
          flexDirection: 'column',
          background: shellBg,
          border: `1px solid ${isUiLocked ? `${themeAccent}66` : `${themeAccent}99`}`,
          borderLeft: `3px solid ${themeAccent}`,
          borderRadius: '2px',
          color: hudTheme.text,
          overflow: 'hidden',
        }}
      >
        {/* Top Compact Header (Left toggle anchor strictly aligned with collapsed mini-bar at Δx=0, Δy=0) */}
        <header
          ref={headerRef}
          onDoubleClick={handleToggleCollapsed}
          style={{
            flex: 'none',
            height: '29px',
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            padding: '0 8px 0 6px',
            background: hudTheme.headerBg,
            borderBottom: `1px solid ${hudTheme.headerBorder}`,
            WebkitAppRegion: isUiLocked ? 'no-drag' : 'drag',
            fontFamily: 'var(--font-sans)',
            fontSize: fs(12),
          } as React.CSSProperties}
        >
          <button
            type="button"
            className={`d-hud-fold-btn${isUiLocked ? ' is-locked' : ''}`}
            data-hud-fold-btn="true"
            aria-expanded="true"
            aria-label="折叠为迷你条"
            title="折叠为单行迷你条（或双击标题栏）"
            onClick={(e) => {
              e.stopPropagation();
              handleToggleCollapsed();
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <FoldTriangleIcon collapsed={false} />
          </button>

          <span
            style={{
              padding: '1px 6px',
              background: themeAccent,
              color: themeAccentFg,
              fontFamily: isAsciiBadge ? 'var(--font-mono)' : 'var(--font-sans)',
              fontWeight: 800,
              fontSize: fs(11.5),
              lineHeight: 1.25,
              borderRadius: '2px',
              flexShrink: 0,
            }}
          >
            {badgeLabel}
          </span>

          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: hudTheme.textSec, fontFamily: 'var(--font-sans)', fontSize: fs(12), fontWeight: 600 }}>
            {effectiveTab === 'dps'
              ? bossTeamData.bossName
              : [state.guide.compTitle, parsed?.difficulty].filter(Boolean).join(' · ') || `${PRODUCT_BRAND.shortName} 战术悬浮条`}
          </span>

          {isPeeking && (
            <span style={{ color: chart.ochreBright, fontSize: fs(10.5), fontWeight: 700, padding: '1px 5px', border: `1px solid color-mix(in srgb, ${chart.ochre} 45%, transparent)`, borderRadius: '2px', background: `color-mix(in srgb, ${chart.ochre} 12%, transparent)`, flexShrink: 0, whiteSpace: 'nowrap' }}>
              窥视
            </span>
          )}

          {/* Unified Mode Capsule */}
          {parsed && !isUiLocked && (
            <div
              role="tablist"
              aria-label="悬浮条视图切换"
              onDoubleClick={(e) => e.stopPropagation()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                background: hudTheme.capsuleBg,
                border: `1px solid ${hudTheme.capsuleBorder}`,
                borderRadius: '2px',
                padding: '1px',
                gap: '1px',
                flexShrink: 0,
                WebkitAppRegion: 'no-drag',
              } as React.CSSProperties}
            >
              {([
                ['intel', '情报', brandAccent, brandFg],
                ...(!soloMode ? [['leak', currentRoundLeakCount > 0 ? `漏兜·${currentRoundLeakCount}` : '漏兜', currentRoundLeakCount > 0 ? hudTheme.warn : hudTheme.secondary, currentRoundLeakCount > 0 ? hudTheme.warnFg : hudTheme.secondaryFg] as const] : []),
                ...(isBossContext ? [['dps', 'DPS', hudTheme.danger, contrastInkForHex(hudTheme.danger)] as const] : []),
              ] as ReadonlyArray<readonly [HudTab, string, string, string]>).map(([id, label, activeBg, activeFg]) => {
                const active = effectiveTab === id;
                const isAsciiTab = id === 'dps';
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectTab(id)}
                    style={{
                      padding: '2px 7px',
                      fontFamily: isAsciiTab ? 'var(--font-mono)' : 'var(--font-sans)',
                      fontSize: fs(11.5),
                      fontWeight: 700,
                      border: 'none',
                      borderRadius: '1px',
                      cursor: 'pointer',
                      lineHeight: 1.25,
                      color: active ? activeFg : hudTheme.textMuted,
                      background: active ? activeBg : 'transparent',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {isUiLocked ? (
            <span
              title="回主窗口或贴边抽屉点「解锁穿透」恢复"
              style={{ color: themeAccent, fontSize: fs(11), fontFamily: 'var(--font-sans)', flexShrink: 0, whiteSpace: 'nowrap' }}
            >
              已穿透
            </span>
          ) : (
            <div
              onDoubleClick={(e) => e.stopPropagation()}
              style={{ display: 'inline-flex', gap: '3px', flexShrink: 0, WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            >
              {gameOverlayApi && !isOverlaySafeGpu && (
                <button
                  type="button"
                  aria-pressed={shopOverlayEnabled}
                  onClick={() => {
                    void gameOverlayApi.updatePrefs({ enabled: !shopOverlayEnabled })
                      .then(next => { if (next) setGameOverlayState(next); })
                      .catch(() => {});
                  }}
                  title={shopOverlayEnabled
                    ? '商店描框已开启（点击关闭）'
                    : '商店描框已关闭（点击开启）'}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    padding: activeScale === 'sm' ? '2px 5px' : '2px 6px',
                    fontFamily: 'var(--font-sans)',
                    fontSize: fs(11),
                    fontWeight: 700,
                    lineHeight: 1.25,
                    color: shopOverlayEnabled ? chart.sage : hudTheme.textMuted,
                    border: `1px solid ${shopOverlayEnabled ? `color-mix(in srgb, ${chart.sage} 58%, transparent)` : hudTheme.controlBorder}`,
                    background: shopOverlayEnabled ? `color-mix(in srgb, ${chart.sage} 16%, transparent)` : hudTheme.controlBg,
                    borderRadius: '2px',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Crosshair size={11} />
                  <span>{shopOverlayEnabled ? '描框' : '描框关'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleCycleScale}
                title={`切换尺寸：小 / 中 / 大（当前：${scaleSpec.label} ${scaleSpec.width}×${scaleSpec.height}）`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '2px 6px',
                  fontFamily: 'var(--font-sans)',
                  fontSize: fs(11),
                  fontWeight: 700,
                  lineHeight: 1.25,
                  color: hudTheme.textSec,
                  border: `1px solid ${hudTheme.controlBorder}`,
                  background: hudTheme.controlBg,
                  borderRadius: '2px',
                  cursor: 'pointer',
                }}
              >
                {scaleSpec.label}
              </button>
              {Boolean(hudApi?.expandDrawer) && (isEmulatorClientSource(state.clientSource) || Boolean(state.drawerCollapsed) || Boolean(state.canFocusMain)) && (() => {
                const isDrawerContext = isEmulatorClientSource(state.clientSource) || Boolean(state.drawerCollapsed);
                const expandLabel = isDrawerContext ? (isLiteBrand ? '侧栏' : '抽屉') : '主窗';
                const expandTitle = isDrawerContext
                  ? (isLiteBrand ? `展开右侧 ${emulatorShortLabel(state.clientSource)} 战报窄栏` : `展开右侧 ${emulatorShortLabel(state.clientSource)} 战术抽屉`)
                  : '展开 / 聚焦主控制台窗口';
                return (
                  <button
                    type="button"
                    onClick={() => void hudApi?.expandDrawer?.()}
                    title={expandTitle}
                    aria-label={expandTitle}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      padding: activeScale === 'sm' ? '2px 5px' : '2px 6px',
                      fontFamily: 'var(--font-sans)',
                      fontSize: fs(11.5),
                      fontWeight: 600,
                      lineHeight: 1.25,
                      color: hudTheme.secondary,
                      border: `1px solid color-mix(in srgb, ${hudTheme.secondary} 52%, transparent)`,
                      background: `color-mix(in srgb, ${hudTheme.secondary} 14%, transparent)`,
                      borderRadius: '2px',
                      cursor: 'pointer',
                    }}
                  >
                    <PanelRightOpen size={11} />
                    {activeScale !== 'sm' && <span>{expandLabel}</span>}
                  </button>
                );
              })()}
              <button
                type="button"
                disabled={lockDisabled}
                onClick={() => {
                  if (!lockDisabled) handleRequestManualLock();
                }}
                title="锁定鼠标穿透（回主窗口或贴边抽屉点「解锁穿透」恢复）"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                  padding: '2px 6px',
                  fontFamily: 'var(--font-sans)',
                  fontSize: fs(11.5),
                  fontWeight: 600,
                  lineHeight: 1.25,
                  color: brandAccent,
                  border: `1px solid color-mix(in srgb, ${brandAccent} 48%, transparent)`,
                  background: `color-mix(in srgb, ${brandAccent} 12%, transparent)`,
                  borderRadius: '2px',
                  cursor: lockDisabled ? 'not-allowed' : 'pointer',
                  opacity: lockDisabled ? 0.45 : 1,
                }}
              >
                <Lock size={11} />穿透
              </button>
              <button
                type="button"
                onClick={() => void hudApi?.setOpen(false)}
                title="关闭悬浮条"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '2px 5px',
                  color: hudTheme.textMuted,
                  border: `1px solid ${hudTheme.controlBorder}`,
                  background: hudTheme.controlBg,
                  borderRadius: '2px',
                  cursor: 'pointer',
                }}
              >
                <X size={12} />
              </button>
            </div>
          )}
        </header>

        {/* Scrollable Tactical Body */}
        <div
          className="d-hud-scroll"
          style={{
            flex: isSafeGpu ? '1 1 auto' : '0 1 auto',
            minHeight: 0,
            overflowY: Boolean(parsed) && effectiveTab === 'intel' && showAllWaves && !isUiLocked ? 'auto' : 'hidden',
            overflowX: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            fontFamily: 'var(--font-sans)',
          }}
        >
          {!parsed ? (
            !isLiteBrand && state.guide?.compTitle ? (
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  padding: '7px 10px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '6px',
                  overflow: 'hidden',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', minHeight: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                    <span
                      style={{
                        padding: '1px 6px',
                        borderRadius: '2px',
                        background: `color-mix(in srgb, ${brandAccent} 16%, transparent)`,
                        border: `1px solid color-mix(in srgb, ${brandAccent} 48%, transparent)`,
                        color: brandAccent,
                        fontFamily: 'var(--font-mono)',
                        fontSize: fs(11),
                        fontWeight: 800,
                        flexShrink: 0,
                      }}
                    >
                      R{String(state.guide.round || 1).padStart(2, '0')} 跟打
                    </span>
                    <strong
                      style={{
                        fontSize: fs(12.5),
                        color: hudTheme.text,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        minWidth: 0,
                      }}
                    >
                      {state.guide.compTitle}
                    </strong>
                  </div>

                  {state.guide.paceTip && (
                    <p
                      style={{
                        margin: 0,
                        fontSize: fs(12),
                        lineHeight: 1.42,
                        color: hudTheme.textSec,
                        display: '-webkit-box',
                        WebkitLineClamp: 3,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                      title={state.guide.paceTip}
                    >
                      {state.guide.paceTip}
                    </p>
                  )}

                  {(state.guide.suggestedOperators?.length ?? 0) > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap', paddingTop: '2px' }}>
                      {(state.guide.suggestedOperators ?? []).slice(0, 6).map(opName => (
                        <span
                          key={opName}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '2px 6px 2px 3px',
                            borderRadius: '2px',
                            background: hudTheme.cardBg,
                            border: `1px solid ${hudTheme.cardBorder}`,
                            fontSize: fs(11),
                            color: hudTheme.textSec,
                          }}
                        >
                          <CompactOperatorBadge name={opName} size={avatarOpSize} />
                          <span>{opName}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', color: hudTheme.textMuted, fontSize: fs(11), borderTop: `1px solid ${hudTheme.headerBorder}`, paddingTop: '4px' }}>
                  <Unlock size={11} />
                  <span>等待对局实时信号…（进局自动同步牌池、出怪与 4 人漏兜）</span>
                </div>
              </div>
            ) : (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '10px', color: hudTheme.textMuted, fontFamily: 'var(--font-sans)', fontSize: fs(12), gap: '6px' }}>
                <Unlock size={13} />
                等待对局实时信号 · 自动同步牌池、双波出怪、4 人漏兜盟约与 Boss DPS
              </div>
            )
          ) : effectiveTab === 'dps' ? (
            /* ===== TAB 3: Boss MMO Damage Meter & Live DPS ([4人榜 | 干员DPS]) ===== */
            <div style={{ flex: '1 0 auto', padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: `${Math.round(24 * scaleSpec.ratio)}px` }}>
                {bossTeamData.bossEnemyId && <EnemyAvatar id={bossTeamData.bossEnemyId} size={Math.round(22 * scaleSpec.ratio)} />}
                <div
                  style={{
                    flex: 1,
                    minWidth: 0,
                    position: 'relative',
                    height: `${Math.round(22 * scaleSpec.ratio)}px`,
                    background: `color-mix(in srgb, ${hudTheme.danger} 14%, ${hudTheme.trackBg})`,
                    border: `1px solid color-mix(in srgb, ${hudTheme.danger} 55%, transparent)`,
                    borderRadius: '2px',
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '6px',
                    padding: '0 8px',
                    fontFamily: 'var(--font-sans)',
                    fontSize: fs(11.5),
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {bossTeamData.hpPct !== null && bossTeamData.hpPct > 0 ? (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        width: `${bossTeamData.hpPct}%`,
                        background: `linear-gradient(90deg, color-mix(in srgb, ${hudTheme.danger} 78%, #000000), color-mix(in srgb, ${hudTheme.warn} 72%, #000000))`,
                        opacity: 0.52,
                      }}
                    />
                  ) : !bossTeamData.defeated && bossTeamData.estRemainPct !== null && bossTeamData.estRemainPct > 0 ? (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        width: `${bossTeamData.estRemainPct}%`,
                        background: `linear-gradient(90deg, color-mix(in srgb, ${hudTheme.danger} 58%, transparent), color-mix(in srgb, ${hudTheme.warn} 38%, transparent))`,
                        transition: 'width 0.35s ease',
                      }}
                    />
                  ) : null}
                  <span style={{ position: 'relative', color: bossTeamData.defeated ? chart.sage : '#f8fafc', fontWeight: 700, whiteSpace: 'nowrap', textShadow: HUD_BAR_TEXT_SHADOW }}>
                    {bossTeamData.defeated
                      ? 'BOSS 已击破 · 0%'
                      : bossTeamData.hpPct !== null
                        ? `BOSS HP ${bossTeamData.hpPct}% · 余 ${formatTelemetryTotal(bossTeamData.bossHp ?? 0)}`
                        : bossTeamData.bossMaxHp !== null
                          ? `BOSS 总血 ${formatTelemetryTotal(bossTeamData.bossMaxHp)}${bossTeamData.observedPct > 0 ? ` · 已打${bossTeamData.observedPct}%` : ''}`
                          : 'BOSS 伤害统计'}
                  </span>
                  <span style={{ position: 'relative', color: '#e0f2fe', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textShadow: HUD_BAR_TEXT_SHADOW }}>
                    {(() => {
                      const elapsedSuffix = fmtMmSs(bossElapsedSec) ? ` · ${fmtMmSs(bossElapsedSec)}` : '';
                      if (bossTeamData.hasServerTotals && bossTeamData.teamTotal > 0) {
                        return `${soloMode ? '总伤' : '4人总伤'} ${formatTelemetryTotal(bossTeamData.teamTotal)}${bossTeamData.teamDps ? ` · ${formatTelemetryRate(bossTeamData.teamDps)}` : ''}${elapsedSuffix}`;
                      }
                      if (!soloMode && bossTeamData.teamTotal > 0) {
                        if (bossTeamData.selfUplinkTotal > 0 && bossTeamData.teamTotal > bossTeamData.selfUplinkTotal) {
                          return `4人已计 ${formatTelemetryTotal(bossTeamData.teamTotal)}（我 ${formatTelemetryTotal(bossTeamData.selfUplinkTotal)}）${elapsedSuffix}`;
                        }
                        if (bossTeamData.selfUplinkTotal > 0) {
                          return `本家 ${formatTelemetryTotal(bossTeamData.selfUplinkTotal)}${elapsedSuffix}`;
                        }
                        return `4人已计 ${formatTelemetryTotal(bossTeamData.teamTotal)}${elapsedSuffix}`;
                      }
                      if (soloMode && bossTeamData.selfUplinkTotal > 0) {
                        return `总伤 ${formatTelemetryTotal(bossTeamData.selfUplinkTotal)}${elapsedSuffix}`;
                      }
                      if (liveTelemetryTotal > 0) {
                        return `${soloMode ? '总伤' : '实时总伤'} ${formatTelemetryTotal(liveTelemetryTotal)}${elapsedSuffix}`;
                      }
                      if (opRows.length > 0) {
                        return `单卡 ${formatTelemetryTotal(opRows.reduce((s, o) => s + o.damage, 0))}`;
                      }
                      return '等待伤害';
                    })()}
                  </span>
                </div>

                {!soloMode && opRows.length > 0 && bossTeamData.teamTotal > 0 && !isUiLocked && (
                  <div
                    style={{
                      display: 'inline-flex',
                      background: hudTheme.capsuleBg,
                      border: `1px solid color-mix(in srgb, ${hudTheme.danger} 45%, ${hudTheme.capsuleBorder})`,
                      borderRadius: '2px',
                      padding: '1px',
                      gap: '1px',
                      flexShrink: 0,
                    }}
                  >
                    {([
                      ['team', bossTeamData.hasServerTotals ? '4人结算' : '4人战况'],
                      ['ops', '单卡榜'],
                    ] as const).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setDpsSub(id)}
                        style={{
                          padding: '2px 6px',
                          fontFamily: 'var(--font-sans)',
                          fontSize: fs(11.5),
                          fontWeight: 700,
                          lineHeight: 1.25,
                          border: 'none',
                          borderRadius: '1px',
                          cursor: 'pointer',
                          color: effectiveDpsSub === id ? contrastInkForHex(hudTheme.danger) : chart.crimsonBright,
                          background: effectiveDpsSub === id ? hudTheme.danger : 'transparent',
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {effectiveDpsSub === 'team' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {(() => {
                    const rowH = Math.round(30 * scaleSpec.ratio);
                    return bossTeamData.rows.map(row => {
                      const isElim = Boolean(row.eliminated);
                      const pct = !isElim && row.damage > 0 ? Math.max(4, (row.damage / maxTeamDamage) * 100) : 0;
                      const seatHex = resolveSeatChartColor(chart, row.seat, row.isSelf);
                      const barBg = hudBarFill(seatHex, hudTheme.trackBg);
                      const isLowerBound = row.sourceKind === 'milestone' || row.sourceKind === 'top3';
                      return (
                        <div
                          key={row.seat}
                          data-eliminated={isElim ? 'true' : undefined}
                          style={{
                            position: 'relative',
                            height: `${rowH}px`,
                            background: isElim ? `color-mix(in srgb, ${hudTheme.cardBg} 60%, transparent)` : hudTheme.cardBg,
                            border: `1px solid ${!isElim && row.isSelf ? `${brandAccent}aa` : hudTheme.cardBorder}`,
                            borderRadius: '2px',
                            overflow: 'hidden',
                            display: 'flex',
                            alignItems: 'center',
                            padding: '0 8px',
                            gap: '6px',
                            opacity: isElim ? 0.58 : 1,
                            fontFamily: 'var(--font-sans)',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {pct > 0 && (
                            <div
                              style={{
                                position: 'absolute',
                                left: 0,
                                top: 0,
                                bottom: 0,
                                width: `${pct}%`,
                                background: barBg,
                                boxShadow: `inset 0 -2px 0 color-mix(in srgb, ${seatHex} 88%, transparent)`,
                                pointerEvents: 'none',
                              }}
                            >
                              <span
                                aria-hidden="true"
                                style={{
                                  position: 'absolute',
                                  right: 0,
                                  bottom: 0,
                                  width: '2px',
                                  height: '4px',
                                  background: seatHex,
                                }}
                              />
                            </div>
                          )}
                          <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', fontFamily: 'var(--font-mono)', fontSize: fs(11.5), fontWeight: 800, color: isElim ? hudTheme.textMuted : (row.rank === 1 || row.isSelf ? '#f8fafc' : '#cbd5e1'), textShadow: HUD_BAR_TEXT_SHADOW, minWidth: '22px' }}>
                            {isElim ? <Skull size={12} aria-hidden="true" /> : `#${row.rank}`}
                          </span>
                          {row.isSelf && (
                            <small style={{ position: 'relative', padding: '1px 4px', fontFamily: 'var(--font-sans)', fontSize: fs(11), lineHeight: 1.15, fontWeight: 800, background: brandAccent, color: brandFg, borderRadius: '2px', boxShadow: '0 1px 2px rgba(0, 0, 0, 0.48)' }}>
                              我
                            </small>
                          )}
                          <strong style={{ position: 'relative', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'var(--font-sans)', fontSize: fs(12.5), fontWeight: row.isSelf ? 700 : 600, color: isElim ? hudTheme.textMuted : '#f8fafc', textDecoration: isElim ? 'line-through' : undefined, textShadow: HUD_BAR_TEXT_SHADOW }}>
                            {row.label}
                          </strong>
                          {isElim ? (
                            <span
                              style={{
                                position: 'relative',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                padding: '1px 6px',
                                borderRadius: '2px',
                                border: `1px dashed ${hudTheme.cardBorder}`,
                                background: 'rgba(6, 10, 16, 0.56)',
                                fontFamily: 'var(--font-sans)',
                                fontSize: fs(11),
                                fontWeight: 600,
                                color: hudTheme.textMuted,
                                whiteSpace: 'nowrap',
                                flexShrink: 0,
                              }}
                            >
                              R{row.elimRound}阵亡
                            </span>
                          ) : (
                            <>
                              {!bossTeamData.hasServerTotals && row.sourceKind !== 'none' && (
                                <span style={{ position: 'relative', fontFamily: 'var(--font-sans)', fontSize: fs(10.5), color: row.sourceKind === 'uplink' && row.isSelf ? '#f8fafc' : row.sourceKind === 'milestone' ? '#bae6fd' : '#e2e8f0', textShadow: HUD_BAR_TEXT_SHADOW, padding: '0 4px', borderRadius: '2px', border: `1px solid ${hudTheme.cardBorder}`, background: 'rgba(6, 10, 16, 0.78)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                                  {row.sourceKind === 'uplink' ? (row.isSelf ? '本家' : '实时') : row.sourceKind === 'top3' ? '前3单卡' : '达标'}
                                </span>
                              )}
                              <b style={{ position: 'relative', fontFamily: 'var(--font-sans)', fontSize: fs(12.5), fontWeight: 800, color: row.damage > 0 ? '#f8fafc' : hudTheme.textMuted, textShadow: HUD_BAR_TEXT_SHADOW, minWidth: '54px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                {row.damage > 0 ? `${isLowerBound ? '≥' : ''}${formatTelemetryTotal(row.damage)}` : (bossTeamData.hasServerTotals ? '0' : '待结算')}
                              </b>
                              {row.dps !== null && (
                                <span style={{ position: 'relative', fontFamily: 'var(--font-sans)', fontSize: fs(11.5), fontWeight: row.isSelf ? 700 : 600, color: row.isSelf ? '#bae6fd' : '#e2e8f0', textShadow: HUD_BAR_TEXT_SHADOW, minWidth: '58px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                  {formatTelemetryRate(row.dps)}
                                </span>
                              )}
                              <span style={{ position: 'relative', fontFamily: 'var(--font-mono)', fontSize: fs(12), fontWeight: 700, color: '#f8fafc', textShadow: HUD_BAR_TEXT_SHADOW, minWidth: '48px', textAlign: 'right' }}>
                                {bossTeamData.hasServerTotals
                                  ? `${row.sharePct.toFixed(1)}%`
                                  : row.bossHpPct !== null
                                    ? `血${isLowerBound ? '≥' : ''}${row.bossHpPct.toFixed(0)}%`
                                    : '—'}
                              </span>
                            </>
                          )}
                        </div>
                      );
                    });
                  })()}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: displayedOpRows.length >= 5 ? '3px' : '4px' }}>
                  {displayedOpRows.map((op, i) => {
                    const pct = Math.max(4, (op.damage / maxOpDamage) * 100);
                    const rowH = Math.round((displayedOpRows.length >= 5 ? 26 : 29) * scaleSpec.ratio);
                    const barHex = !soloMode && op.seat !== undefined
                      ? resolveSeatChartColor(chart, op.seat, Boolean(op.isSelf))
                      : chart.series[i % chart.series.length];
                    const barBg = hudBarFill(barHex, hudTheme.trackBg);
                    return (
                      <div
                        key={op.key}
                        style={{
                          position: 'relative',
                          height: `${rowH}px`,
                          background: hudTheme.cardBg,
                          border: `1px solid ${i === 0 ? `color-mix(in srgb, ${barHex} 68%, transparent)` : hudTheme.cardBorder}`,
                          borderRadius: '2px',
                          overflow: 'hidden',
                          display: 'flex',
                          alignItems: 'center',
                          padding: '0 8px',
                          gap: '6px',
                          fontFamily: 'var(--font-sans)',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        <div
                          style={{
                            position: 'absolute',
                            left: 0,
                            top: 0,
                            bottom: 0,
                            width: `${pct}%`,
                            background: barBg,
                            boxShadow: `inset 0 -2px 0 color-mix(in srgb, ${barHex} 88%, transparent)`,
                            pointerEvents: 'none',
                          }}
                        >
                          <span
                            aria-hidden="true"
                            style={{
                              position: 'absolute',
                              right: 0,
                              bottom: 0,
                              width: '2px',
                              height: '4px',
                              background: barHex,
                            }}
                          />
                        </div>
                        <span style={{ position: 'relative', fontFamily: 'var(--font-mono)', fontSize: fs(11.5), fontWeight: 800, color: i === 0 ? '#f8fafc' : '#cbd5e1', textShadow: HUD_BAR_TEXT_SHADOW, minWidth: '22px' }}>
                          #{i + 1}
                        </span>
                        <span style={{ position: 'relative', display: 'inline-flex' }}>
                          <CompactOperatorBadge name={op.name} charId={op.charId} size={avatarOpSize} />
                        </span>
                        <strong style={{ position: 'relative', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'var(--font-sans)', fontSize: fs(12.5), fontWeight: 700, color: '#f8fafc', textShadow: HUD_BAR_TEXT_SHADOW }}>
                          {op.name}
                          {op.owner && (
                            <span style={{ marginLeft: '5px', fontSize: fs(10.5), fontWeight: op.isSelf ? 650 : 500, color: op.isSelf ? '#bae6fd' : '#e2e8f0', textShadow: HUD_BAR_TEXT_SHADOW }}>
                              · {op.owner}
                            </span>
                          )}
                        </strong>
                        <b style={{ position: 'relative', fontFamily: 'var(--font-sans)', fontSize: fs(12.5), fontWeight: 800, color: '#f8fafc', textShadow: HUD_BAR_TEXT_SHADOW, minWidth: '54px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {formatTelemetryTotal(op.damage)}
                        </b>
                        <span style={{ position: 'relative', fontFamily: op.dps !== null ? 'var(--font-sans)' : 'var(--font-mono)', fontSize: fs(11.5), fontWeight: i === 0 ? 700 : 600, color: i === 0 ? '#bae6fd' : '#e2e8f0', textShadow: HUD_BAR_TEXT_SHADOW, minWidth: '58px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {op.dps !== null
                            ? formatTelemetryRate(op.dps)
                            : op.bossHpPct !== null && op.bossHpPct !== undefined
                              ? `血${op.bossHpPct.toFixed(0)}%`
                              : `${(op.share * 100).toFixed(1)}%`}
                        </span>
                        {op.dps !== null && (
                          <span style={{ position: 'relative', fontFamily: 'var(--font-mono)', fontSize: fs(12), fontWeight: 700, color: '#f8fafc', textShadow: HUD_BAR_TEXT_SHADOW, minWidth: '42px', textAlign: 'right' }}>
                            {(op.share * 100).toFixed(1)}%
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : effectiveTab === 'leak' ? (() => {
            const leakCompactSm = activeScale === 'sm' && leakData.enemies.length > 0;
            return (
            /* ===== TAB 2: 漏兜 2×2 紧凑宽卡（含 4 人已激活盟约）+ 零漏自动折叠底栏 ===== */
            <div style={{ flex: '1 0 auto', padding: leakCompactSm ? '3px 8px' : '4px 8px', display: 'flex', flexDirection: 'column', gap: leakCompactSm ? '2px' : '3px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: `${Math.round(20 * scaleSpec.ratio)}px` }}>
                <div
                  style={{
                    display: 'inline-flex',
                    background: hudTheme.capsuleBg,
                    border: `1px solid ${hudTheme.capsuleBorder}`,
                    borderRadius: '2px',
                    padding: '1px',
                    gap: '1px',
                  }}
                >
                  <button
                    type="button"
                    disabled={isUiLocked}
                    onClick={() => setLeakCumulative(true)}
                    style={{
                      padding: '1px 7px',
                      fontFamily: 'var(--font-sans)',
                      fontSize: fs(11.5),
                      fontWeight: 700,
                      lineHeight: 1.2,
                      border: 'none',
                      borderRadius: '1px',
                      cursor: isUiLocked ? 'default' : 'pointer',
                      background: leakCumulative ? hudTheme.secondary : 'transparent',
                      color: leakCumulative ? hudTheme.secondaryFg : hudTheme.textMuted,
                    }}
                  >
                    累计
                  </button>
                  <button
                    type="button"
                    disabled={isUiLocked}
                    onClick={() => { setLeakCumulative(false); setLeakSelectedRound(roundNo); }}
                    style={{
                      padding: '1px 7px',
                      fontFamily: 'var(--font-sans)',
                      fontSize: fs(11.5),
                      fontWeight: 700,
                      lineHeight: 1.2,
                      border: 'none',
                      borderRadius: '1px',
                      cursor: isUiLocked ? 'default' : 'pointer',
                      background: !leakCumulative ? hudTheme.warn : 'transparent',
                      color: !leakCumulative ? hudTheme.warnFg : hudTheme.textMuted,
                    }}
                  >
                    单回合
                  </button>
                </div>

                {!isUiLocked && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                    <button
                      type="button"
                      onClick={() => stepLeakRound(-1)}
                      title="上一回合"
                      style={{ display: 'inline-grid', placeItems: 'center', width: '18px', height: '18px', padding: 0, background: hudTheme.controlBg, border: `1px solid ${hudTheme.controlBorder}`, color: brandAccent, borderRadius: '2px', cursor: 'pointer' }}
                    >
                      <ChevronLeft size={12} />
                    </button>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: fs(11.5), fontWeight: 700, color: hudTheme.text, minWidth: '40px', textAlign: 'center', lineHeight: 1.2 }}>
                      {leakCumulative ? `R1-${roundNo}` : `R${String(leakSelectedRound).padStart(2, '0')}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepLeakRound(1)}
                      title="下一回合"
                      style={{ display: 'inline-grid', placeItems: 'center', width: '18px', height: '18px', padding: 0, background: hudTheme.controlBg, border: `1px solid ${hudTheme.controlBorder}`, color: brandAccent, borderRadius: '2px', cursor: 'pointer' }}
                    >
                      <ChevronRight size={12} />
                    </button>
                  </div>
                )}

                <div style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: '5px', fontFamily: 'var(--font-sans)', fontSize: fs(11.5), lineHeight: 1.3, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                  <span
                    style={{
                      padding: '0 6px',
                      borderRadius: '2px',
                      background: leakData.totalLeaks > 0 ? `color-mix(in srgb, ${chart.ochre} 20%, transparent)` : hudTheme.cardBg,
                      border: `1px solid ${leakData.totalLeaks > 0 ? `color-mix(in srgb, ${chart.ochre} 78%, transparent)` : hudTheme.cardBorder}`,
                      color: leakData.totalLeaks > 0 ? chart.ochreBright : hudTheme.textMuted,
                    }}
                  >
                    漏 {leakData.totalLeaks}
                  </span>
                  <span
                    style={{
                      padding: '0 6px',
                      borderRadius: '2px',
                      background: leakData.totalAssisted > 0 ? `color-mix(in srgb, ${chart.blue} 18%, transparent)` : hudTheme.cardBg,
                      border: `1px solid ${leakData.totalAssisted > 0 ? `color-mix(in srgb, ${chart.blue} 78%, transparent)` : hudTheme.cardBorder}`,
                      color: leakData.totalAssisted > 0 ? chart.blue : hudTheme.textMuted,
                    }}
                  >
                    兜 {leakData.totalAssisted}
                  </span>
                  <span
                    style={{
                      padding: '0 6px',
                      borderRadius: '2px',
                      background: leakData.totalEscaped > 0 ? `color-mix(in srgb, ${chart.crimson} 24%, transparent)` : hudTheme.cardBg,
                      border: `1px solid ${leakData.totalEscaped > 0 ? `color-mix(in srgb, ${chart.crimson} 85%, transparent)` : hudTheme.cardBorder}`,
                      color: leakData.totalEscaped > 0 ? chart.crimsonBright : hudTheme.textMuted,
                    }}
                  >
                    {leakData.totalEscaped > 0 ? `逃 ${leakData.totalEscaped}` : '零逃'}
                  </span>
                </div>
              </div>

              {/* 2×2 Wide Player Cards (昵称 + ♥HP + 本数 + 实时盟约 + 双轨 兜/漏) */}
              <div style={{ display: 'grid', gridTemplateColumns: soloMode ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', gap: leakCompactSm ? '2px 4px' : '3px 4px' }}>
                {(() => {
                  const maxMetric = Math.max(1, ...leakData.cards.map(c => Math.max(c.leaked, c.assisted)));
                  const bondPad = activeScale === 'sm' ? '0 3px' : '0 4px';
                  const bondGap = activeScale === 'sm' ? '2px' : '3px';
                  return leakData.cards.map((card, cardIdx) => {
                    const assistPct = (card.assisted / maxMetric) * 100;
                    const coveredPct = (card.covered / maxMetric) * 100;
                    const escapedPct = (card.escaped / maxMetric) * 100;
                    const leakDisplay = card.leaked === 0
                      ? '0'
                      : metricText({ value: card.leaked, quality: card.leakQuality });
                    const allBondsTitle = formatCovenantsTooltip(card.bonds.all);
                    const bondsExpanded = !isUiLocked && expandedBondSeat === card.seat && card.bonds.all.length > 0;
                    return (
                      <div
                        key={card.seat}
                        style={{
                          position: 'relative',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: leakCompactSm ? '1px' : '1.5px',
                          padding: leakCompactSm ? '2px 6px' : '3px 6px',
                          lineHeight: leakCompactSm ? 1.18 : 1.25,
                          background: card.eliminated
                            ? `color-mix(in srgb, ${hudTheme.cardBg} 58%, transparent)`
                            : card.isSelf
                              ? `color-mix(in srgb, ${brandAccent} 10%, ${hudTheme.cardBg})`
                              : card.escaped > 0
                                ? `color-mix(in srgb, ${chart.crimson} 12%, ${hudTheme.cardBg})`
                                : hudTheme.cardBg,
                          border: `1px solid ${card.isSelf ? `${brandAccent}99` : card.escaped > 0 ? `color-mix(in srgb, ${chart.crimson} 55%, transparent)` : hudTheme.cardBorder}`,
                          borderRadius: '2px',
                          opacity: card.eliminated ? 0.58 : 1,
                          fontFamily: 'var(--font-sans)',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px', minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0, flex: 1 }}>
                            {card.isSelf && (
                              <small style={{ padding: '0 4px', fontFamily: 'var(--font-sans)', fontSize: fs(11), lineHeight: 1.2, fontWeight: 800, background: brandAccent, color: brandFg, borderRadius: '2px', flexShrink: 0 }}>
                                我
                              </small>
                            )}
                            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'var(--font-sans)', fontSize: fs(12.5), fontWeight: card.isSelf ? 700 : 600, color: card.isSelf ? brandAccent : hudTheme.text }}>
                              {card.label}
                            </span>
                          </div>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0, fontFamily: 'var(--font-sans)', fontSize: fs(11.5) }}>
                            {card.eliminated ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', color: chart.crimsonBright, fontWeight: 700, fontSize: fs(11) }}>
                                <Skull size={11} />R{card.elimRound}出局
                              </span>
                            ) : (
                              <>
                                <b style={{ fontFamily: 'var(--font-mono)', fontSize: fs(11.5), color: (card.hp ?? 99) <= 5 ? chart.crimsonBright : (card.hp ?? 0) >= 15 ? chart.sage : hudTheme.textSec }}>
                                  ♥{card.hp ?? '—'}
                                </b>
                                {card.shopLevel && (
                                  <span style={{ padding: '0 4px', borderRadius: '2px', background: `color-mix(in srgb, ${hudTheme.secondary} 14%, transparent)`, border: `1px solid color-mix(in srgb, ${hudTheme.secondary} 45%, transparent)`, color: hudTheme.secondary, fontFamily: 'var(--font-sans)', fontWeight: 700, fontSize: fs(11), lineHeight: 1.2 }}>
                                    {card.shopLevel}本
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        {!card.eliminated && card.bonds.shown.length > 0 && (
                          <div
                            title={allBondsTitle}
                            style={{ display: 'flex', alignItems: 'center', gap: bondGap, overflow: 'hidden', flexWrap: 'nowrap', minWidth: 0 }}
                          >
                            {card.bonds.shown.map(b => {
                              const isMax = b.tierTone === 'max';
                              const isHigh = b.tierTone === 'high';
                              return (
                                <span
                                  key={b.name}
                                  data-tier={b.tierTone ?? 'normal'}
                                  title={`${b.name} ${b.count}/${b.threshold}${b.active ? '（已激活）' : ''}`}
                                  style={{
                                    padding: bondPad,
                                    fontFamily: 'var(--font-sans)',
                                    fontSize: fs(10.5),
                                    lineHeight: 1.22,
                                    fontWeight: 700,
                                    fontVariantNumeric: 'tabular-nums',
                                    borderRadius: '2px',
                                    whiteSpace: 'nowrap',
                                    flexShrink: 0,
                                    background: isMax
                                      ? `linear-gradient(90deg, color-mix(in srgb, ${chart.ochre} 32%, transparent), color-mix(in srgb, ${brandAccent} 22%, transparent))`
                                      : isHigh
                                        ? `color-mix(in srgb, ${chart.ochre} 18%, transparent)`
                                        : b.active
                                          ? `color-mix(in srgb, ${hudTheme.secondary} 16%, transparent)`
                                          : `color-mix(in srgb, ${hudTheme.textMuted} 16%, transparent)`,
                                    border: `1px solid ${isMax
                                      ? chart.ochre
                                      : isHigh
                                        ? `color-mix(in srgb, ${chart.ochre} 72%, transparent)`
                                        : b.active
                                          ? `color-mix(in srgb, ${hudTheme.secondary} 48%, transparent)`
                                          : `color-mix(in srgb, ${hudTheme.textMuted} 34%, transparent)`}`,
                                    color: isMax ? chart.ochreBright : isHigh ? chart.ochre : b.active ? hudTheme.secondary : hudTheme.textSec,
                                  }}
                                >
                                  {b.shortName}{b.count}
                                </span>
                              );
                            })}
                            {card.bonds.hiddenCount > 0 && (
                              isUiLocked ? (
                                <span
                                  title={allBondsTitle}
                                  style={{
                                    padding: bondPad,
                                    fontSize: fs(10.5),
                                    lineHeight: 1.22,
                                    fontWeight: 800,
                                    borderRadius: '2px',
                                    whiteSpace: 'nowrap',
                                    flexShrink: 0,
                                    color: hudTheme.secondary,
                                    background: `color-mix(in srgb, ${hudTheme.secondary} 14%, transparent)`,
                                    border: `1px solid color-mix(in srgb, ${hudTheme.secondary} 45%, transparent)`,
                                    fontFamily: 'var(--font-mono)',
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  +{card.bonds.hiddenCount}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  data-bond-popover="true"
                                  title={allBondsTitle}
                                  onClick={() => setExpandedBondSeat(prev => (prev === card.seat ? null : card.seat))}
                                  style={{
                                    padding: bondPad,
                                    fontSize: fs(10.5),
                                    lineHeight: 1.22,
                                    fontWeight: 800,
                                    borderRadius: '2px',
                                    whiteSpace: 'nowrap',
                                    flexShrink: 0,
                                    cursor: 'pointer',
                                    color: bondsExpanded ? contrastInkForHex(hudTheme.secondary) : hudTheme.secondary,
                                    background: bondsExpanded ? hudTheme.secondary : `color-mix(in srgb, ${hudTheme.secondary} 16%, transparent)`,
                                    border: `1px solid color-mix(in srgb, ${hudTheme.secondary} 55%, transparent)`,
                                    fontFamily: 'var(--font-mono)',
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  +{card.bonds.hiddenCount}
                                </button>
                              )
                            )}
                          </div>
                        )}

                        {bondsExpanded && (
                          <div
                            role="dialog"
                            data-bond-popover="true"
                            aria-label={`${card.label} 全部盟约`}
                            onClick={() => setExpandedBondSeat(null)}
                            style={{
                              position: 'absolute',
                              ...(cardIdx < 2 ? { top: '20px' } : { bottom: '20px' }),
                              left: '4px',
                              right: '4px',
                              zIndex: 20,
                              padding: '4px 6px',
                              background: hudTheme.surfaceSolid,
                              border: `1px solid color-mix(in srgb, ${chart.ochre} 68%, transparent)`,
                              borderRadius: '2px',
                              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.72)',
                              display: 'flex',
                              flexWrap: 'wrap',
                              gap: '3px',
                              cursor: 'pointer',
                            }}
                          >
                            {card.bonds.all.map(b => (
                              <span
                                key={b.name}
                                style={{
                                  padding: '0 4px',
                                  borderRadius: '2px',
                                  fontSize: fs(10.5),
                                  lineHeight: 1.25,
                                  fontWeight: 700,
                                  whiteSpace: 'nowrap',
                                  fontVariantNumeric: 'tabular-nums',
                                  background: b.tierTone === 'max'
                                    ? `color-mix(in srgb, ${chart.ochre} 28%, transparent)`
                                    : b.tierTone === 'high'
                                      ? `color-mix(in srgb, ${chart.ochre} 16%, transparent)`
                                      : `color-mix(in srgb, ${hudTheme.secondary} 14%, transparent)`,
                                  border: `1px solid ${b.tierTone === 'max' || b.tierTone === 'high' ? `color-mix(in srgb, ${chart.ochre} 68%, transparent)` : `color-mix(in srgb, ${hudTheme.secondary} 45%, transparent)`}`,
                                  color: b.tierTone === 'max' ? chart.ochreBright : b.tierTone === 'high' ? chart.ochre : hudTheme.secondary,
                                }}
                              >
                                {b.name}{b.count}
                              </span>
                            ))}
                          </div>
                        )}

                        {!card.eliminated && (
                          <>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontFamily: 'var(--font-sans)', fontSize: fs(11.5), lineHeight: 1.2, fontWeight: 700 }}>
                              <span style={{ color: card.assisted > 0 ? chart.blue : hudTheme.textMuted, flexShrink: 0 }}>兜</span>
                              <div style={{ flex: 1, height: '5px', background: hudTheme.trackBg, border: `1px solid ${hudTheme.trackBorder}`, borderRadius: '2px', overflow: 'hidden', display: 'flex' }}>
                                {assistPct > 0 && <span style={{ width: `${assistPct}%`, background: chart.blue }} />}
                              </div>
                              <span style={{ fontFamily: 'var(--font-mono)', color: card.assisted > 0 ? chart.blue : hudTheme.textMuted, flexShrink: 0, minWidth: '22px', textAlign: 'right' }}>
                                {card.assisted > 0 ? `+${card.assisted}` : '0'}
                              </span>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontFamily: 'var(--font-sans)', fontSize: fs(11.5), lineHeight: 1.2, fontWeight: 700 }}>
                              <span style={{ color: card.escaped > 0 ? chart.crimsonBright : card.leaked > 0 ? chart.ochreBright : hudTheme.textMuted, flexShrink: 0 }}>漏</span>
                              <div style={{ flex: 1, height: '5px', background: hudTheme.trackBg, border: `1px solid ${hudTheme.trackBorder}`, borderRadius: '2px', overflow: 'hidden', display: 'flex' }}>
                                {coveredPct > 0 && <span style={{ width: `${coveredPct}%`, background: hudTheme.warn }} />}
                                {escapedPct > 0 && <span style={{ width: `${escapedPct}%`, background: chart.crimson }} />}
                              </div>
                              <span style={{ fontFamily: 'var(--font-sans)', flexShrink: 0, minWidth: '22px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                {card.leaked === 0 ? (
                                  <span style={{ color: hudTheme.textMuted }}>0</span>
                                ) : card.escaped === 0 ? (
                                  <span style={{ color: chart.ochreBright }}>{leakDisplay}</span>
                                ) : (
                                  <>
                                    <span style={{ color: chart.ochreBright }}>{leakDisplay}</span>
                                    <span style={{ color: chart.crimsonBright, marginLeft: '3px' }}>逃{card.escaped}</span>
                                  </>
                                )}
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>

              {/* Auto-Collapsed Bottom Leaked Enemy Icons (hidden when 0 leaked enemies!) */}
              {leakData.enemies.length > 0 && (() => {
                const maxEnemies = activeScale === 'sm' ? 3 : 4;
                const restCount = leakData.enemies.length - maxEnemies;
                return (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: leakCompactSm ? '1px 6px' : '1.5px 6px', background: 'rgba(255,77,79,0.08)', border: '1px solid rgba(255,77,79,0.28)', borderRadius: '2px', minHeight: leakCompactSm ? '18px' : '20px', lineHeight: 1.2 }}>
                    <span style={{ fontFamily: 'var(--font-sans)', fontSize: fs(11.5), fontWeight: 700, color: '#fb923c', flexShrink: 0 }}>
                      {leakCumulative ? `累计高漏(${leakData.totalLeaks})` : `R${String(leakSelectedRound).padStart(2, '0')}漏怪`}
                    </span>
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '4px', overflow: 'hidden' }}>
                      {leakData.enemies.slice(0, maxEnemies).map(e => (
                        <span
                          key={e.id}
                          title={`${e.name} ×${e.count}`}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            minWidth: 0,
                            padding: '0.5px 5px 0.5px 2px',
                            background: '#221215',
                            border: '1px solid rgba(255, 77, 79, 0.45)',
                            borderRadius: '2px',
                            fontFamily: 'var(--font-sans)',
                            fontSize: fs(11.5),
                            color: '#e2e8f0',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <span style={{ display: 'inline-flex', flexShrink: 0 }}>
                            <EnemyAvatar id={e.id} size={avatarEnemySize} />
                          </span>
                          <span title={e.name} style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {e.name.length > 5 ? e.name.slice(0, 5) : e.name}
                          </span>
                          <b style={{ fontFamily: 'var(--font-mono)', color: '#fca5a5', fontSize: fs(11), flexShrink: 0 }}>×{e.count}</b>
                        </span>
                      ))}
                      {restCount > 0 && (
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: fs(11), color: '#94a3b8', flexShrink: 0 }}>
                          +{restCount}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
            );
          })() : (
            /* ===== TAB 1: 情报（心仪牌池 + 未来两/三波单行同屏预报 + Full 节奏提示）===== */
            <>
              {fullGuideText && (
                <div
                  role={!isUiLocked ? 'button' : undefined}
                  tabIndex={!isUiLocked ? 0 : undefined}
                  aria-expanded={!isUiLocked ? paceTipExpanded : undefined}
                  onClick={() => {
                    if (!isUiLocked) setPaceTipExpanded(v => !v);
                  }}
                  onKeyDown={(e) => {
                    if (!isUiLocked && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      setPaceTipExpanded(v => !v);
                    }
                  }}
                  style={{
                    flex: 'none',
                    padding: activeScale === 'sm' ? '3px 8px' : '4px 8px',
                    borderBottom: `1px solid ${hudTheme.headerBorder}`,
                    background: paceTipExpanded ? `color-mix(in srgb, ${brandAccent} 12%, transparent)` : `color-mix(in srgb, ${brandAccent} 6%, transparent)`,
                    fontFamily: 'var(--font-sans)',
                    fontSize: fs(11.5),
                    lineHeight: activeScale === 'sm' ? 1.32 : 1.38,
                    color: hudTheme.text,
                    cursor: isUiLocked ? 'default' : 'pointer',
                    ...(paceTipExpanded
                      ? {}
                      : {
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }),
                  }}
                  title={
                    isManualGuidePreview
                      ? `[R${String(state.guide.round).padStart(2, '0')} 手动预览] ${fullGuideText}`
                      : isUiLocked
                        ? fullGuideText
                        : `${fullGuideText}（点击${paceTipExpanded ? '收起' : '展开全文'}）`
                  }
                >
                  {isManualGuidePreview && (
                    <span style={{ color: brandAccent, fontWeight: 800, marginRight: '5px' }}>
                      [R{String(state.guide.round).padStart(2, '0')} 手动预览]
                    </span>
                  )}
                  {fullGuideText}
                </div>
              )}

              <div style={{ flex: '1 0 auto', padding: activeScale === 'sm' ? '4px 8px' : '5px 8px', display: 'flex', flexDirection: 'column', gap: activeScale === 'sm' ? '4px' : '6px' }}>
                {parsed.deckPool && trackedOps.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontFamily: 'var(--font-sans)', fontSize: fs(11.5), color: hudTheme.textMuted }}>
                      <span style={{ color: chart.blue, fontWeight: 700 }}>
                        {trackedSource === 'wishlist'
                          ? `// 心仪牌池 · ${liveShopLevel}本`
                          : trackedSource === 'comp'
                            ? `// 核心牌池 · ${liveShopLevel}本`
                            : `// 热门牌池 · ${liveShopLevel}本`}
                      </span>
                      <span style={{ fontFamily: 'var(--font-sans)', color: emptyAlertCount > 0 ? chart.crimsonBright : hudTheme.textMuted }}>
                        {emptyAlertCount > 0 ? `池空告警 ${emptyAlertCount}` : `单刷 ${parsed.deckPool.shopSlots[liveShopLevel]?.char ?? 4} 格`}
                      </span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '4px' }}>
                      {trackedOps.map(op => {
                        const odds = computeOperatorOdds(parsed.deckPool!, op, liveShopLevel);
                        const inSelfShop = selfSeat !== null && op.inShopSeats.includes(selfSeat);
                        const isEmpty = odds.status === 'empty' || op.remaining === 0;
                        const isLocked = odds.status === 'locked';
                        return (
                          <div
                            key={`${op.charId}:${op.tier}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: activeScale === 'sm' ? '3px 6px 3px 4px' : '3.5px 6px 3.5px 4px',
                              background: isEmpty ? `color-mix(in srgb, ${chart.crimson} 12%, ${hudTheme.cardBg})` : inSelfShop ? `color-mix(in srgb, ${chart.ochre} 12%, ${hudTheme.cardBg})` : hudTheme.cardBg,
                              border: `1px solid ${isEmpty ? `color-mix(in srgb, ${chart.crimson} 54%, transparent)` : inSelfShop ? `color-mix(in srgb, ${chart.ochre} 50%, transparent)` : hudTheme.cardBorder}`,
                              borderLeft: isEmpty ? `2px solid ${chart.crimson}` : inSelfShop ? `2px solid ${chart.ochre}` : `2px solid ${hudTheme.controlBorder}`,
                              borderRadius: '2px',
                              minWidth: 0,
                              fontFamily: 'var(--font-sans)',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            <CompactOperatorBadge name={op.name} charId={op.charId} size={avatarOpSize} />
                            <span style={{ color: isEmpty ? chart.crimsonBright : hudTheme.text, fontFamily: 'var(--font-sans)', fontSize: fs(12.5), fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0 }}>
                              {op.name}
                            </span>
                            {inSelfShop ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0, fontFamily: 'var(--font-sans)', fontSize: fs(11.5) }}>
                                <b style={{ color: chart.ochreBright }}>在售</b>
                                <small style={{ fontSize: fs(11.5), color: hudTheme.textMuted }}>剩{op.remaining}</small>
                              </span>
                            ) : isEmpty ? (
                              <span style={{ flexShrink: 0, color: chart.crimsonBright, fontFamily: 'var(--font-sans)', fontSize: fs(11.5), fontWeight: 700 }}>
                                池空 0/{op.totalCopies}
                              </span>
                            ) : isLocked ? (
                              <span style={{ flexShrink: 0, color: hudTheme.textMuted, fontFamily: 'var(--font-sans)', fontSize: fs(11.5) }}>
                                {odds.tripleDiscoverProb !== null
                                  ? `三连${fmtHudPct(odds.tripleDiscoverProb)}`
                                  : `${op.tier}本 剩${op.remaining}`}
                              </span>
                            ) : (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0, fontFamily: 'var(--font-sans)', fontSize: fs(11.5) }}>
                                <small style={{ fontSize: fs(11.5), color: hudTheme.textMuted }}>剩{op.remaining}</small>
                                <b style={{ fontFamily: 'var(--font-mono)', fontSize: fs(12), color: odds.perRollProb >= 0.25 ? chart.ochreBright : chart.blue }}>
                                  {fmtHudPct(odds.perRollProb)}
                                </b>
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {waveDisplayRows.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontFamily: 'var(--font-sans)', fontSize: fs(11.5), color: hudTheme.textMuted }}>
                      <span style={{ color: hudTheme.secondary, fontWeight: 700 }}>
                        {showAllWaves
                          ? `// 全波次出怪 · ${allWaveRounds.length} 波`
                          : `// 近期出怪 · ${waveDisplayRows.map(w => `R${w.round}`).join(' · ')}`}
                      </span>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        {allWaveRounds.length > 1 && !isUiLocked && (
                          <button
                            type="button"
                            onClick={() => setShowAllWaves(v => !v)}
                            style={{
                              padding: '1px 6px',
                              fontFamily: 'var(--font-sans)',
                              fontSize: fs(11),
                              fontWeight: 700,
                              borderRadius: '2px',
                              cursor: 'pointer',
                              border: `1px solid color-mix(in srgb, ${hudTheme.secondary} 55%, transparent)`,
                              background: showAllWaves ? hudTheme.secondary : `color-mix(in srgb, ${hudTheme.secondary} 14%, transparent)`,
                              color: showAllWaves ? hudTheme.secondaryFg : hudTheme.secondary,
                            }}
                          >
                            {showAllWaves ? '收起' : `完整(${allWaveRounds.length})`}
                          </button>
                        )}
                      </div>
                    </div>

                    {showAllWaves ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        {allWaveRounds.map(w => {
                          const isCur = w.round === roundNo;
                          const isNext = w.round === spawnRound && spawnIsNext;
                          const isBossWave = bossRoundSet.has(w.round) || w.enemies.some(e => e.boss);
                          const isPast = w.round < roundNo;
                          return (
                            <div
                              key={w.round}
                              style={{
                                display: 'flex',
                                alignItems: 'flex-start',
                                gap: '5px',
                                padding: '3px 5px',
                                background: isCur ? `color-mix(in srgb, ${brandAccent} 10%, ${hudTheme.cardBg})` : isNext ? `color-mix(in srgb, ${hudTheme.secondary} 10%, ${hudTheme.cardBg})` : isBossWave ? `color-mix(in srgb, ${chart.crimson} 12%, ${hudTheme.cardBg})` : hudTheme.cardBg,
                                borderLeft: `2px solid ${isBossWave ? chart.crimson : isCur ? brandAccent : isNext ? hudTheme.secondary : hudTheme.cardBorder}`,
                                opacity: isPast ? 0.55 : 1,
                              }}
                            >
                              <span
                                style={{
                                  flexShrink: 0,
                                  minWidth: '34px',
                                  textAlign: 'center',
                                  padding: '1px 4px',
                                  borderRadius: '2px',
                                  fontFamily: 'var(--font-mono)',
                                  fontSize: fs(11),
                                  fontWeight: 800,
                                  background: isBossWave ? chart.crimson : isCur ? brandAccent : isNext ? hudTheme.secondary : hudTheme.controlBg,
                                  color: isBossWave ? contrastInkForHex(chart.crimson) : isCur ? brandFg : isNext ? hudTheme.secondaryFg : hudTheme.textSec,
                                }}
                              >
                                R{String(w.round).padStart(2, '0')}
                              </span>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', flex: 1, minWidth: 0 }}>
                                {w.enemies.map(sp => (
                                  <span
                                    key={`${w.round}-${sp.id}-${sp.name}`}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '3px',
                                      padding: '1px 5px 1px 2px',
                                      background: hudTheme.trackBg,
                                      border: `1px solid ${sp.boss ? `color-mix(in srgb, ${chart.crimson} 58%, transparent)` : hudTheme.cardBorder}`,
                                      borderRadius: '2px',
                                      fontFamily: 'var(--font-sans)',
                                      fontSize: fs(11.5),
                                      color: hudTheme.text,
                                    }}
                                  >
                                    <EnemyAvatar id={sp.id} size={avatarEnemySize} />
                                    <span>{sp.name}</span>
                                    {sp.count !== null && (
                                      <b style={{ fontFamily: 'var(--font-mono)', color: sp.boss ? chart.crimsonBright : brandAccent, fontSize: fs(11) }}>
                                        ×{sp.count}
                                      </b>
                                    )}
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      /* Full-Width Multi-Wave Stack: 近 2~3 波逐行全宽；单波残局有留白时适度折行 */
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        {waveDisplayRows.map((w, idx) => {
                          const shownEnemies = w.enemies.slice(0, w.maxItems);
                          const hiddenWaves = w.enemies.length - shownEnemies.length;
                          return (
                            <div
                              key={w.key}
                              style={{
                                display: 'flex',
                                alignItems: w.wrapAll ? 'flex-start' : 'center',
                                gap: '5px',
                                padding: '3px 5px',
                                background: w.isBossWave
                                  ? `color-mix(in srgb, ${chart.crimson} 12%, ${hudTheme.cardBg})`
                                  : idx === 0
                                    ? `color-mix(in srgb, ${hudTheme.secondary} 10%, ${hudTheme.cardBg})`
                                    : hudTheme.cardBg,
                                border: `1px solid ${w.isBossWave ? `color-mix(in srgb, ${chart.crimson} 48%, transparent)` : idx === 0 ? `color-mix(in srgb, ${hudTheme.secondary} 45%, transparent)` : hudTheme.cardBorder}`,
                                borderRadius: '2px',
                                minWidth: 0,
                                overflow: 'hidden',
                              }}
                            >
                              <span
                                style={{
                                  flexShrink: 0,
                                  minWidth: '42px',
                                  textAlign: 'center',
                                  padding: '1px 5px',
                                  borderRadius: '2px',
                                  fontFamily: 'var(--font-sans)',
                                  fontSize: fs(10.5),
                                  fontWeight: 800,
                                  background: w.isBossWave ? chart.crimson : idx === 0 ? hudTheme.secondary : hudTheme.controlBg,
                                  color: w.isBossWave ? contrastInkForHex(chart.crimson) : idx === 0 ? hudTheme.secondaryFg : hudTheme.textSec,
                                  whiteSpace: 'nowrap',
                                  marginTop: w.wrapAll ? '1px' : 0,
                                }}
                              >
                                {w.badgeText}
                              </span>
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  flexWrap: w.wrapAll ? 'wrap' : 'nowrap',
                                  gap: '3.5px',
                                  overflow: 'hidden',
                                  flex: 1,
                                  minWidth: 0,
                                }}
                              >
                                {shownEnemies.map(sp => (
                                  <span
                                    key={`${w.key}-${sp.id}-${sp.name}`}
                                    title={`${sp.name}${sp.count !== null ? ` ×${sp.count}` : ''}`}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '3px',
                                      minWidth: 0,
                                      flex: w.wrapAll ? '0 0 auto' : '0 1 auto',
                                      maxWidth: w.wrapAll ? '100%' : undefined,
                                      padding: '1px 5px 1px 2px',
                                      background: sp.boss ? `color-mix(in srgb, ${chart.crimson} 26%, ${hudTheme.trackBg})` : hudTheme.trackBg,
                                      border: `1px solid ${sp.boss ? `color-mix(in srgb, ${chart.crimson} 65%, transparent)` : hudTheme.cardBorder}`,
                                      borderRadius: '2px',
                                      fontFamily: 'var(--font-sans)',
                                      fontSize: fs(11.5),
                                      color: sp.boss ? '#ffe4e6' : hudTheme.text,
                                      fontWeight: sp.boss ? 700 : 500,
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                    }}
                                  >
                                    <span style={{ display: 'inline-flex', flexShrink: 0 }}>
                                      <EnemyAvatar id={sp.id} size={avatarEnemySize} />
                                    </span>
                                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {sp.name}
                                    </span>
                                    {sp.count !== null && (
                                      <b style={{ fontFamily: 'var(--font-mono)', color: sp.boss ? chart.crimsonBright : brandAccent, fontSize: fs(11), flexShrink: 0 }}>
                                        ×{sp.count}
                                      </b>
                                    )}
                                  </span>
                                ))}
                                {hiddenWaves > 0 && (
                                  <span
                                    title={w.enemies.slice(w.maxItems).map(e => `${e.name}${e.count !== null ? `×${e.count}` : ''}`).join('、')}
                                    style={{ fontSize: fs(11), color: hudTheme.textMuted, fontFamily: 'var(--font-mono)', flexShrink: 0 }}
                                  >
                                    +{hiddenWaves}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {!parsed.deckPool && waveDisplayRows.length === 0 && (
                  <span style={{ color: hudTheme.textMuted, fontFamily: 'var(--font-sans)', fontSize: fs(12) }}>
                    等待牌池与出怪预告同步 · 可随时切「漏兜」查 4 人数据，Boss 战自动切 MMO DPS 榜
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      </section>
      )}
    </div>
  );
}
