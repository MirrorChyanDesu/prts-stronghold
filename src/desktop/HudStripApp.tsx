// 青逝痕 Tenkinoko 制作
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Crosshair, Lock, PanelRightOpen, Skull, Unlock, X } from 'lucide-react';
import { PRODUCT_BRAND } from '../brand/productBrand';
import { resolveOperatorAvatars } from '../data/prtsAvatars';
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
import { formatTelemetryRate, formatTelemetryTotal, isNonOperatorEnvRow, isSoloMode, type DeckPoolOperator } from './combatTelemetry';
import { maxRoundForMode } from './battleBanSync';
import { formatCovenantsTooltip, normalizeOperatorName } from './covenantBonds';
import { computeOperatorOdds } from './deckPoolMath';
import {
  HUD_COLLAPSED_WINDOW_HEIGHT,
  HUD_SCALE_SPECS,
  buildHudBossTeamData,
  buildHudLeakData,
  buildHudMiniSummary,
  buildHudWavePlan,
  isHudPointInsideRect,
  mergeProtocolBossOperatorRows,
  resolveHudChosenWaveRound,
  resolveHudLegacySyncLockTransition,
} from './hudTelemetryViewModel';
import { PRTS_CHART } from './prtsChartKit';
import {
  emulatorShortLabel,
  isEmulatorClientSource,
  writeHudAutoPassthrough,
  type HudOverlayState,
  type HudScale,
} from './battleReports';
import { readDesktopTheme, subscribeDesktopTheme, type DesktopThemeId } from './desktopTheme';
import {
  mergeShopTargets,
  readShopTargetUserState,
  SHOP_TARGETS_CHANGE_EVENT,
  SHOP_TARGETS_STORAGE_KEY,
  type GameOverlayBridgeState,
} from './shopTargetStore';
import './desktop.css';
import './battleReports.css';
import './closureTheme.css';
import './terminalThemes.css';

export type HudNormalPage = 'intel' | 'peers' | 'leak' | 'dps';
type HudTab = 'intel' | 'leak' | 'dps';
type HudDpsSub = 'team' | 'ops';

const HUD_PAGE_STORAGE_KEY = 'prts:hud-normal-page:v2';
const HUD_COLLAPSED_STORAGE_KEY = 'prts:hud-collapsed:v1';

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
    shortcut: raw?.shortcut || '',
    shortcutAvailable: raw?.shortcutAvailable ?? false,
    status: raw?.status || 'starting',
    report: raw?.report ?? null,
    guide: {
      round: typeof rawGuide?.round === 'number' && Number.isFinite(rawGuide.round) ? rawGuide.round : 1,
      compTitle: typeof rawGuide?.compTitle === 'string' ? rawGuide.compTitle : '',
      paceTip: typeof rawGuide?.paceTip === 'string' ? rawGuide.paceTip : '',
      suggestedOperators: Array.isArray(rawGuide?.suggestedOperators) ? rawGuide.suggestedOperators : [],
    },
  };
}

interface HudOpRow {
  key: string;
  charId?: string;
  name: string;
  owner?: string;
  isSelf?: boolean;
  damage: number;
  dps: number | null;
  share: number;
  bossHpPct?: number | null;
}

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
}: {
  previewState?: HudOverlayState;
  initialPage?: HudNormalPage;
  previewScale?: HudScale;
}) {
  const isLiteBrand = PRODUCT_BRAND.mode === 'telemetry';
  const [themeId, setThemeId] = useState<DesktopThemeId>(readDesktopTheme);
  const brandAccent = themeId === 'protocol'
    ? '#1de2b0'
    : themeId === 'ursus'
      ? '#f29b24'
      : themeId === 'closure'
        ? (isLiteBrand ? '#1cf2ff' : '#ffd83d')
        : (isLiteBrand ? '#22d3ee' : '#ffe600');
  const brandFg = themeId === 'protocol'
    ? '#061512'
    : themeId === 'ursus'
      ? '#180f0a'
      : themeId === 'closure'
        ? '#080a20'
        : (isLiteBrand ? '#061318' : '#0b0d11');

  const hudApi = previewState ? undefined : window.electronAPI?.hud;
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
    if (isSafeGpu) {
      document.documentElement.classList.remove('prts-hud-transparent');
      document.documentElement.classList.add('prts-hud-safe-gpu');
      document.documentElement.style.background = '#0b0e14';
      document.body.style.background = '#0b0e14';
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
  }, [isPreview, isSafeGpu]);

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
  const opRows = useMemo<HudOpRow[]>(() => {
    const isProtocolOnly = !roundTele || roundTele.coverage === 'protocol';
    if (!isProtocolOnly && roundTele && roundTele.operators.length > 0) {
      const rows: HudOpRow[] = [];
      const valid = roundTele.operators.filter(o => o.totalDamage > 0 && !isNonOperatorEnvRow(o.charId, o.name));
      const total = valid.reduce((s, o) => s + o.totalDamage, 0);
      for (const op of valid) {
        rows.push({
          key: `${op.seat ?? 0}:${op.charId}`,
          charId: op.charId,
          name: op.name,
          owner: !soloMode && op.seat && parsed ? seatDisplayText(op.seat, parsed) : undefined,
          isSelf: op.seat !== null && op.seat === selfSeat,
          damage: op.totalDamage,
          dps: op.activeDps ?? op.spanDps,
          share: total > 0 ? op.totalDamage / total : 0,
        });
      }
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
    return [];
  }, [activeRound, bossRound, bossRounds, parsed, roundTele, selfSeat, soloMode]);

  // 2. Boss 4-player MMO ranking + Boss HP bar
  const bossPool = parsed?.telemetry?.enemyPool?.boss ?? roundTele?.enemyPool?.boss ?? null;
  const bossLeader = useMemo(() => (parsed ? reportLeader(parsed, bossRound?.number ?? bossRoundNo) : null), [bossRound?.number, bossRoundNo, parsed]);

  const bossElapsedSec = useMemo<number | null>(() => {
    const bossTele = (bossRound ? parsed?.telemetry?.rounds[bossRound.number] : null) ?? roundTele;
    if (bossTele?.logicSeconds && bossTele.logicSeconds > 0) return bossTele.logicSeconds;
    const tl = bossTele?.timeline;
    if (tl && tl.length >= 2) {
      const span = tl[tl.length - 1].t - tl[0].t;
      if (span > 0) return span;
    }
    return null;
  }, [bossRound, parsed?.telemetry?.rounds, roundTele]);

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
  const effectiveTab: HudTab = (activeTab === 'leak' && soloMode)
    ? 'intel'
    : (activeTab === 'dps' && !isBossContext)
      ? 'intel'
      : activeTab;
  const effectiveDpsSub: HudDpsSub = (dpsSub === 'team' && (soloMode || bossTeamData.teamTotal === 0) && opRows.length > 0)
    ? 'ops'
    : (dpsSub === 'ops' && opRows.length === 0 && bossTeamData.teamTotal > 0)
      ? 'team'
      : dpsSub;

  // Brand-aligned theme (Full: #ffe600 Industrial Yellow, Lite: #22d3ee Electric Cyan)
  const themeAccent = effectiveTab === 'dps'
    ? '#ff4d4f'
    : effectiveTab === 'leak'
      ? (!leakCumulative || leakData.totalEscaped > 0 ? '#ff7a00' : (isLiteBrand ? '#22d3ee' : '#00e5ff'))
      : brandAccent;
  const baseThemeBg = themeId === 'protocol'
    ? (isUiLocked ? 'rgba(9, 20, 23, 0.85)' : 'rgba(11, 24, 27, 0.96)')
    : themeId === 'ursus'
      ? (isUiLocked ? 'rgba(22, 16, 13, 0.86)' : 'rgba(26, 19, 15, 0.96)')
      : themeId === 'closure'
        ? (isUiLocked ? 'rgba(11, 14, 42, 0.85)' : 'rgba(14, 17, 50, 0.96)')
        : (isUiLocked ? 'rgba(11, 14, 20, 0.84)' : 'rgba(12, 16, 23, 0.96)');
  const shellBg = effectiveTab === 'dps'
    ? (isUiLocked ? 'rgba(24, 10, 13, 0.84)' : 'rgba(20, 10, 14, 0.96)')
    : effectiveTab === 'leak' && (!leakCumulative || leakData.totalEscaped > 0)
      ? (isUiLocked ? 'rgba(24, 15, 8, 0.84)' : 'rgba(22, 14, 9, 0.96)')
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

  const badgeLabel = effectiveTab === 'dps'
    ? `R${String(bossRound?.number ?? roundNo).padStart(2, '0')}·BOSS`
    : effectiveTab === 'leak'
      ? (leakCumulative ? `R1-${String(roundNo).padStart(2, '0')}` : `R${String(leakSelectedRound).padStart(2, '0')}`)
      : parsed?.mode === 'mode_solo_stage'
        ? 'SOLO'
        : `R${String(roundNo).padStart(2, '0')}${liveShopLevel ? `·${liveShopLevel}本` : ''}`;

  const peerBarPalettes = [
    'linear-gradient(90deg, rgba(14, 92, 112, 0.85), rgba(8, 145, 178, 0.72))',
    'linear-gradient(90deg, rgba(76, 29, 149, 0.85), rgba(124, 58, 237, 0.72))',
    'linear-gradient(90deg, rgba(30, 58, 95, 0.85), rgba(37, 99, 235, 0.72))',
    'linear-gradient(90deg, rgba(39, 50, 68, 0.85), rgba(71, 85, 105, 0.72))',
  ];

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
    effectiveTab,
    isBossContext,
    isLiteBrand,
    leakCumulative,
    leakData,
    leakSelectedRound,
    liveShopLevel,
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

  return (
    <div
      style={{
        width: previewState ? `${scaleSpec.width}px` : '100vw',
        height: previewState ? `${effectivelyCollapsed ? HUD_COLLAPSED_WINDOW_HEIGHT : scaleSpec.height}px` : (isSafeGpu ? '100vh' : 'auto'),
        maxHeight: previewState ? undefined : `${effectivelyCollapsed ? HUD_COLLAPSED_WINDOW_HEIGHT : scaleSpec.height}px`,
        boxSizing: 'border-box',
        padding: '3px 4px',
        background: isSafeGpu ? '#0b0e14' : 'transparent',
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
                  border: `1px solid ${isLiteBrand ? 'rgba(34,211,238,0.42)' : 'rgba(255,230,0,0.42)'}`,
                  background: isLiteBrand ? 'rgba(34,211,238,0.12)' : 'rgba(255,230,0,0.10)',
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
        style={{
          height: isSafeGpu ? '100%' : 'auto',
          maxHeight: isSafeGpu ? '100%' : `${scaleSpec.height - 6}px`,
          display: 'flex',
          flexDirection: 'column',
          background: shellBg,
          border: `1px solid ${isUiLocked ? `${themeAccent}66` : `${themeAccent}88`}`,
          borderLeft: `3px solid ${themeAccent}`,
          borderRadius: '2px',
          color: '#f1f5f9',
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
            borderBottom: '1px solid rgba(45, 54, 68, 0.78)',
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
              color: effectiveTab === 'dps' ? '#ffffff' : brandFg,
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

          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#cbd5e1', fontFamily: 'var(--font-sans)', fontSize: fs(12), fontWeight: 600 }}>
            {effectiveTab === 'dps'
              ? bossTeamData.bossName
              : [state.guide.compTitle, parsed?.difficulty].filter(Boolean).join(' · ') || `${PRODUCT_BRAND.shortName} 战术悬浮条`}
          </span>

          {isPeeking && (
            <span style={{ color: '#fde047', fontSize: fs(10.5), fontWeight: 700, padding: '1px 5px', border: '1px solid rgba(253,224,71,0.45)', borderRadius: '2px', background: 'rgba(253,224,71,0.12)', flexShrink: 0, whiteSpace: 'nowrap' }}>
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
                background: '#0c1017',
                border: '1px solid #2a3444',
                borderRadius: '2px',
                padding: '1px',
                gap: '1px',
                flexShrink: 0,
                WebkitAppRegion: 'no-drag',
              } as React.CSSProperties}
            >
              {([
                ['intel', '情报', brandAccent, brandFg],
                ...(!soloMode ? [['leak', currentRoundLeakCount > 0 ? `漏兜·${currentRoundLeakCount}` : '漏兜', currentRoundLeakCount > 0 ? '#ff7a00' : (isLiteBrand ? '#22d3ee' : '#00e5ff'), '#0b0d11'] as const] : []),
                ...(isBossContext ? [['dps', 'DPS', '#ff4d4f', '#ffffff'] as const] : []),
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
                      color: active ? activeFg : '#94a3b8',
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
                    color: shopOverlayEnabled ? '#6ee7b7' : '#94a3b8',
                    border: `1px solid ${shopOverlayEnabled ? 'rgba(52, 211, 153, 0.58)' : '#334155'}`,
                    background: shopOverlayEnabled ? 'rgba(16, 185, 129, 0.16)' : '#161c26',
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
                  color: '#cbd5e1',
                  border: '1px solid #334155',
                  background: '#161c26',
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
                      color: '#22d3ee',
                      border: '1px solid rgba(34,211,238,0.5)',
                      background: 'rgba(34,211,238,0.12)',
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
                  border: `1px solid ${isLiteBrand ? 'rgba(34,211,238,0.45)' : 'rgba(255,230,0,0.45)'}`,
                  background: isLiteBrand ? 'rgba(34,211,238,0.10)' : 'rgba(255,230,0,0.10)',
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
                  color: '#94a3b8',
                  border: '1px solid #2d3644',
                  background: '#161c26',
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
                        background: 'rgba(255, 230, 0, 0.16)',
                        border: '1px solid rgba(255, 230, 0, 0.45)',
                        color: '#ffe600',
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
                        color: '#f8fafc',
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
                        color: '#e2e8f0',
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
                            background: '#131a24',
                            border: '1px solid #263142',
                            fontSize: fs(11),
                            color: '#cbd5e1',
                          }}
                        >
                          <CompactOperatorBadge name={opName} size={avatarOpSize} />
                          <span>{opName}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', color: '#64748b', fontSize: fs(11), borderTop: '1px solid rgba(45,54,68,0.45)', paddingTop: '4px' }}>
                  <Unlock size={11} />
                  <span>等待对局实时信号…（进局自动同步牌池、出怪与 4 人漏兜）</span>
                </div>
              </div>
            ) : (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '10px', color: '#94a3b8', fontFamily: 'var(--font-sans)', fontSize: fs(12), gap: '6px' }}>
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
                    background: '#1d0b10',
                    border: '1px solid rgba(255, 77, 79, 0.55)',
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
                        background: 'linear-gradient(90deg, #b91c1c, #f97316)',
                        opacity: 0.72,
                      }}
                    />
                  ) : !bossTeamData.defeated && bossTeamData.estRemainPct !== null && bossTeamData.estRemainPct > 0 ? (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        width: `${bossTeamData.estRemainPct}%`,
                        background: 'linear-gradient(90deg, rgba(185, 28, 28, 0.72), rgba(234, 88, 12, 0.48))',
                        transition: 'width 0.35s ease',
                      }}
                    />
                  ) : null}
                  <span style={{ position: 'relative', color: bossTeamData.defeated ? '#4ade80' : '#ffffff', fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {bossTeamData.defeated
                      ? 'BOSS 已击破 · 0%'
                      : bossTeamData.hpPct !== null
                        ? `BOSS HP ${bossTeamData.hpPct}% · 余 ${formatTelemetryTotal(bossTeamData.bossHp ?? 0)}`
                        : bossTeamData.bossMaxHp !== null
                          ? `BOSS 总血 ${formatTelemetryTotal(bossTeamData.bossMaxHp)}${bossTeamData.observedPct > 0 ? ` · 已打${bossTeamData.observedPct}%` : ''}`
                          : 'BOSS 伤害统计'}
                  </span>
                  <span style={{ position: 'relative', color: '#fef08a', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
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
                      background: '#0c1017',
                      border: '1px solid #442329',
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
                          color: effectiveDpsSub === id ? '#ffffff' : '#fca5a5',
                          background: effectiveDpsSub === id ? '#dc2626' : 'transparent',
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
                    let peerIdx = 0;
                    const rowH = Math.round(30 * scaleSpec.ratio);
                    return bossTeamData.rows.map(row => {
                      const pct = row.damage > 0 ? Math.max(4, (row.damage / maxTeamDamage) * 100) : 0;
                      const barBg = row.isSelf
                        ? (isLiteBrand
                          ? 'linear-gradient(90deg, rgba(14, 116, 144, 0.88), rgba(34, 211, 238, 0.72))'
                          : 'linear-gradient(90deg, rgba(138, 115, 8, 0.88), rgba(212, 177, 6, 0.78))')
                        : peerBarPalettes[Math.min(peerIdx++, peerBarPalettes.length - 1)];
                      return (
                        <div
                          key={row.seat}
                          style={{
                            position: 'relative',
                            height: `${rowH}px`,
                            background: '#11161f',
                            border: `1px solid ${row.isSelf ? `${brandAccent}99` : '#232d3d'}`,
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
                          {pct > 0 && (
                            <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, background: barBg }} />
                          )}
                          <span style={{ position: 'relative', fontFamily: 'var(--font-mono)', fontSize: fs(11.5), fontWeight: 800, color: row.rank === 1 ? '#ffe600' : row.isSelf ? brandAccent : '#94a3b8', minWidth: '22px' }}>
                            #{row.rank}
                          </span>
                          {row.isSelf && (
                            <small style={{ position: 'relative', padding: '1px 4px', fontFamily: 'var(--font-sans)', fontSize: fs(11), lineHeight: 1.15, fontWeight: 800, background: brandAccent, color: brandFg, borderRadius: '2px' }}>
                              我
                            </small>
                          )}
                          <strong style={{ position: 'relative', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'var(--font-sans)', fontSize: fs(12.5), fontWeight: row.isSelf ? 700 : 600, color: '#ffffff' }}>
                            {row.label}
                          </strong>
                          {!bossTeamData.hasServerTotals && row.sourceKind !== 'none' && (
                            <span style={{ position: 'relative', fontFamily: 'var(--font-sans)', fontSize: fs(10.5), color: row.sourceKind === 'uplink' && row.isSelf ? '#fef08a' : row.sourceKind === 'milestone' ? '#7dd3fc' : '#94a3b8', padding: '0 4px', borderRadius: '2px', border: '1px solid rgba(148,163,184,0.35)', background: 'rgba(15,23,42,0.55)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                              {row.sourceKind === 'uplink' ? (row.isSelf ? '本家' : '实时') : row.sourceKind === 'top3' ? '前3单卡' : '达标'}
                            </span>
                          )}
                          <b style={{ position: 'relative', fontFamily: 'var(--font-sans)', fontSize: fs(12.5), fontWeight: 800, color: row.damage > 0 ? '#ffffff' : '#64748b', minWidth: '54px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {row.damage > 0 ? `${row.sourceKind === 'milestone' ? '≥' : ''}${formatTelemetryTotal(row.damage)}` : (bossTeamData.hasServerTotals ? '0' : '待结算')}
                          </b>
                          {row.dps !== null && (
                            <span style={{ position: 'relative', fontFamily: 'var(--font-sans)', fontSize: fs(11.5), color: row.isSelf ? '#fef08a' : '#bae6fd', minWidth: '58px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                              {formatTelemetryRate(row.dps)}
                            </span>
                          )}
                          <span style={{ position: 'relative', fontFamily: 'var(--font-mono)', fontSize: fs(12), fontWeight: 700, color: '#e2e8f0', minWidth: '48px', textAlign: 'right' }}>
                            {bossTeamData.hasServerTotals
                              ? `${row.sharePct.toFixed(1)}%`
                              : row.bossHpPct !== null
                                ? `血${row.sourceKind === 'milestone' ? '≥' : ''}${row.bossHpPct.toFixed(0)}%`
                                : '—'}
                          </span>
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
                    const barBg = i === 0
                      ? 'linear-gradient(90deg, rgba(138, 115, 8, 0.88), rgba(212, 177, 6, 0.78))'
                      : peerBarPalettes[Math.min(i - 1, peerBarPalettes.length - 1)];
                    return (
                      <div
                        key={op.key}
                        style={{
                          position: 'relative',
                          height: `${rowH}px`,
                          background: '#11161f',
                          border: `1px solid ${i === 0 ? 'rgba(255, 230, 0, 0.58)' : '#232d3d'}`,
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
                        <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, background: barBg }} />
                        <span style={{ position: 'relative', fontFamily: 'var(--font-mono)', fontSize: fs(11.5), fontWeight: 800, color: i === 0 ? '#ffe600' : '#94a3b8', minWidth: '22px' }}>
                          #{i + 1}
                        </span>
                        <span style={{ position: 'relative', display: 'inline-flex' }}>
                          <CompactOperatorBadge name={op.name} charId={op.charId} size={avatarOpSize} />
                        </span>
                        <strong style={{ position: 'relative', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'var(--font-sans)', fontSize: fs(12.5), fontWeight: 700, color: '#ffffff' }}>
                          {op.name}
                          {op.owner && (
                            <span style={{ marginLeft: '5px', fontSize: fs(10.5), fontWeight: 500, color: op.isSelf ? '#fef08a' : '#94a3b8' }}>
                              · {op.owner}
                            </span>
                          )}
                        </strong>
                        <b style={{ position: 'relative', fontFamily: 'var(--font-sans)', fontSize: fs(12.5), fontWeight: 800, color: '#ffffff', minWidth: '54px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {formatTelemetryTotal(op.damage)}
                        </b>
                        <span style={{ position: 'relative', fontFamily: op.dps !== null ? 'var(--font-sans)' : 'var(--font-mono)', fontSize: fs(11.5), color: i === 0 ? '#fef08a' : '#bae6fd', minWidth: '58px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {op.dps !== null
                            ? formatTelemetryRate(op.dps)
                            : op.bossHpPct !== null && op.bossHpPct !== undefined
                              ? `血${op.bossHpPct.toFixed(0)}%`
                              : `${(op.share * 100).toFixed(1)}%`}
                        </span>
                        {op.dps !== null && (
                          <span style={{ position: 'relative', fontFamily: 'var(--font-mono)', fontSize: fs(12), fontWeight: 700, color: '#e2e8f0', minWidth: '42px', textAlign: 'right' }}>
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
                    background: '#0c1017',
                    border: '1px solid #2a3444',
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
                      background: leakCumulative ? (isLiteBrand ? '#22d3ee' : '#00e5ff') : 'transparent',
                      color: leakCumulative ? '#0b0d11' : '#94a3b8',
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
                      background: !leakCumulative ? '#ff7a00' : 'transparent',
                      color: !leakCumulative ? '#0b0d11' : '#94a3b8',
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
                      style={{ display: 'inline-grid', placeItems: 'center', width: '18px', height: '18px', padding: 0, background: '#161c26', border: '1px solid #2a3444', color: brandAccent, borderRadius: '2px', cursor: 'pointer' }}
                    >
                      <ChevronLeft size={12} />
                    </button>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: fs(11.5), fontWeight: 700, color: '#e2e8f0', minWidth: '40px', textAlign: 'center', lineHeight: 1.2 }}>
                      {leakCumulative ? `R1-${roundNo}` : `R${String(leakSelectedRound).padStart(2, '0')}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepLeakRound(1)}
                      title="下一回合"
                      style={{ display: 'inline-grid', placeItems: 'center', width: '18px', height: '18px', padding: 0, background: '#161c26', border: '1px solid #2a3444', color: brandAccent, borderRadius: '2px', cursor: 'pointer' }}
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
                      background: leakData.totalLeaks > 0 ? 'rgba(245, 158, 11, 0.20)' : '#141b26',
                      border: `1px solid ${leakData.totalLeaks > 0 ? 'rgba(245, 158, 11, 0.80)' : '#273447'}`,
                      color: leakData.totalLeaks > 0 ? '#fbbf24' : '#64748b',
                    }}
                  >
                    漏 {leakData.totalLeaks}
                  </span>
                  <span
                    style={{
                      padding: '0 6px',
                      borderRadius: '2px',
                      background: leakData.totalAssisted > 0 ? 'rgba(0, 229, 255, 0.18)' : '#141b26',
                      border: `1px solid ${leakData.totalAssisted > 0 ? 'rgba(0, 229, 255, 0.80)' : '#273447'}`,
                      color: leakData.totalAssisted > 0 ? '#67e8f9' : '#64748b',
                    }}
                  >
                    兜 {leakData.totalAssisted}
                  </span>
                  <span
                    style={{
                      padding: '0 6px',
                      borderRadius: '2px',
                      background: leakData.totalEscaped > 0 ? 'rgba(255, 77, 79, 0.25)' : '#141b26',
                      border: `1px solid ${leakData.totalEscaped > 0 ? 'rgba(255, 77, 79, 0.90)' : '#273447'}`,
                      color: leakData.totalEscaped > 0 ? '#ff8080' : '#64748b',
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
                            ? 'rgba(18, 22, 30, 0.55)'
                            : card.isSelf
                              ? (isLiteBrand ? 'rgba(34, 211, 238, 0.09)' : 'rgba(255, 230, 0, 0.09)')
                              : card.escaped > 0
                                ? 'rgba(255, 77, 79, 0.11)'
                                : '#131a24',
                          border: `1px solid ${card.isSelf ? `${brandAccent}88` : card.escaped > 0 ? 'rgba(255, 77, 79, 0.5)' : '#263142'}`,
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
                            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'var(--font-sans)', fontSize: fs(12.5), fontWeight: card.isSelf ? 700 : 600, color: card.isSelf ? (isLiteBrand ? '#a5f3fc' : '#fff8b0') : '#e2e8f0' }}>
                              {card.label}
                            </span>
                          </div>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0, fontFamily: 'var(--font-sans)', fontSize: fs(11.5) }}>
                            {card.eliminated ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', color: '#f87171', fontWeight: 700, fontSize: fs(11) }}>
                                <Skull size={11} />R{card.elimRound}出局
                              </span>
                            ) : (
                              <>
                                <b style={{ fontFamily: 'var(--font-mono)', fontSize: fs(11.5), color: (card.hp ?? 99) <= 5 ? '#ff7875' : (card.hp ?? 0) >= 15 ? '#34d399' : '#cbd5e1' }}>
                                  ♥{card.hp ?? '—'}
                                </b>
                                {card.shopLevel && (
                                  <span style={{ padding: '0 4px', borderRadius: '2px', background: 'rgba(56,189,248,0.14)', border: '1px solid rgba(56,189,248,0.4)', color: '#7dd3fc', fontFamily: 'var(--font-sans)', fontWeight: 700, fontSize: fs(11), lineHeight: 1.2 }}>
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
                                      ? 'linear-gradient(90deg, rgba(245, 158, 11, 0.30), rgba(250, 204, 21, 0.22))'
                                      : isHigh
                                        ? 'rgba(250, 204, 21, 0.18)'
                                        : b.active
                                          ? 'rgba(34, 211, 238, 0.15)'
                                          : 'rgba(148, 163, 184, 0.12)',
                                    border: `1px solid ${isMax
                                      ? 'rgba(251, 191, 36, 0.92)'
                                      : isHigh
                                        ? 'rgba(250, 204, 21, 0.68)'
                                        : b.active
                                          ? 'rgba(34, 211, 238, 0.45)'
                                          : 'rgba(148, 163, 184, 0.28)'}`,
                                    color: isMax ? '#fff08a' : isHigh ? '#fde047' : b.active ? '#67e8f9' : '#94a3b8',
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
                                    color: '#7dd3fc',
                                    background: 'rgba(56, 189, 248, 0.14)',
                                    border: '1px solid rgba(56, 189, 248, 0.45)',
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
                                    color: bondsExpanded ? '#061318' : '#7dd3fc',
                                    background: bondsExpanded ? '#38bdf8' : 'rgba(56, 189, 248, 0.16)',
                                    border: '1px solid rgba(56, 189, 248, 0.55)',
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
                              background: '#0b1018',
                              border: '1px solid rgba(250, 204, 21, 0.65)',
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
                                    ? 'rgba(245, 158, 11, 0.28)'
                                    : b.tierTone === 'high'
                                      ? 'rgba(250, 204, 21, 0.16)'
                                      : 'rgba(34, 211, 238, 0.14)',
                                  border: `1px solid ${b.tierTone === 'max' || b.tierTone === 'high' ? 'rgba(250, 204, 21, 0.65)' : 'rgba(34, 211, 238, 0.42)'}`,
                                  color: b.tierTone === 'max' ? '#fff08a' : b.tierTone === 'high' ? '#fde047' : '#67e8f9',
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
                              <span style={{ color: card.assisted > 0 ? '#00e5ff' : '#64748b', flexShrink: 0 }}>兜</span>
                              <div style={{ flex: 1, height: '5px', background: '#0b0f16', border: '1px solid #1f2a3a', borderRadius: '2px', overflow: 'hidden', display: 'flex' }}>
                                {assistPct > 0 && <span style={{ width: `${assistPct}%`, background: '#00e5ff' }} />}
                              </div>
                              <span style={{ fontFamily: 'var(--font-mono)', color: card.assisted > 0 ? '#67e8f9' : '#475569', flexShrink: 0, minWidth: '22px', textAlign: 'right' }}>
                                {card.assisted > 0 ? `+${card.assisted}` : '0'}
                              </span>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontFamily: 'var(--font-sans)', fontSize: fs(11.5), lineHeight: 1.2, fontWeight: 700 }}>
                              <span style={{ color: card.escaped > 0 ? '#ff6b6b' : card.leaked > 0 ? '#fbbf24' : '#64748b', flexShrink: 0 }}>漏</span>
                              <div style={{ flex: 1, height: '5px', background: '#0b0f16', border: '1px solid #1f2a3a', borderRadius: '2px', overflow: 'hidden', display: 'flex' }}>
                                {coveredPct > 0 && <span style={{ width: `${coveredPct}%`, background: '#fb923c' }} />}
                                {escapedPct > 0 && <span style={{ width: `${escapedPct}%`, background: '#ff4d4f' }} />}
                              </div>
                              <span style={{ fontFamily: 'var(--font-sans)', flexShrink: 0, minWidth: '22px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                {card.leaked === 0 ? (
                                  <span style={{ color: '#475569' }}>0</span>
                                ) : card.escaped === 0 ? (
                                  <span style={{ color: '#fbbf24' }}>{leakDisplay}</span>
                                ) : (
                                  <>
                                    <span style={{ color: '#fbbf24' }}>{leakDisplay}</span>
                                    <span style={{ color: '#ff6b6b', marginLeft: '3px' }}>逃{card.escaped}</span>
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
                          <EnemyAvatar id={e.id} size={avatarEnemySize} />
                          <span title={e.name} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
                    borderBottom: '1px solid rgba(45, 54, 68, 0.55)',
                    background: paceTipExpanded ? 'rgba(255, 230, 0, 0.09)' : 'rgba(255, 230, 0, 0.05)',
                    fontFamily: 'var(--font-sans)',
                    fontSize: fs(11.5),
                    lineHeight: activeScale === 'sm' ? 1.32 : 1.38,
                    color: '#e2e8f0',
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
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontFamily: 'var(--font-sans)', fontSize: fs(11.5), color: '#7d8a9c' }}>
                      <span style={{ color: PRTS_CHART.blue, fontWeight: 700 }}>
                        {trackedSource === 'wishlist'
                          ? `// 心仪牌池 · ${liveShopLevel}本`
                          : trackedSource === 'comp'
                            ? `// 核心牌池 · ${liveShopLevel}本`
                            : `// 热门牌池 · ${liveShopLevel}本`}
                      </span>
                      <span style={{ fontFamily: 'var(--font-sans)', color: emptyAlertCount > 0 ? '#e88b85' : '#6f7d90' }}>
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
                              background: isEmpty ? 'rgba(214, 72, 64, 0.10)' : inSelfShop ? 'rgba(216, 191, 75, 0.10)' : '#141922',
                              border: `1px solid ${isEmpty ? 'rgba(214, 72, 64, 0.50)' : inSelfShop ? 'rgba(216, 191, 75, 0.45)' : '#232c3b'}`,
                              borderLeft: isEmpty ? `2px solid ${PRTS_CHART.crimson}` : inSelfShop ? `2px solid ${PRTS_CHART.ochre}` : '2px solid #2d384b',
                              borderRadius: '2px',
                              minWidth: 0,
                              fontFamily: 'var(--font-sans)',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            <CompactOperatorBadge name={op.name} charId={op.charId} size={avatarOpSize} />
                            <span style={{ color: isEmpty ? '#f5b4b0' : '#e4eaf3', fontFamily: 'var(--font-sans)', fontSize: fs(12.5), fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0 }}>
                              {op.name}
                            </span>
                            {inSelfShop ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0, fontFamily: 'var(--font-sans)', fontSize: fs(11.5) }}>
                                <b style={{ color: PRTS_CHART.ochreBright }}>在售</b>
                                <small style={{ fontSize: fs(11.5), color: '#8f9db0' }}>剩{op.remaining}</small>
                              </span>
                            ) : isEmpty ? (
                              <span style={{ flexShrink: 0, color: '#f08680', fontFamily: 'var(--font-sans)', fontSize: fs(11.5), fontWeight: 700 }}>
                                池空 0/{op.totalCopies}
                              </span>
                            ) : isLocked ? (
                              <span style={{ flexShrink: 0, color: '#7c8a9c', fontFamily: 'var(--font-sans)', fontSize: fs(11.5) }}>
                                {odds.tripleDiscoverProb !== null
                                  ? `三连${fmtHudPct(odds.tripleDiscoverProb)}`
                                  : `${op.tier}本 剩${op.remaining}`}
                              </span>
                            ) : (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0, fontFamily: 'var(--font-sans)', fontSize: fs(11.5) }}>
                                <small style={{ fontSize: fs(11.5), color: '#8a98ab' }}>剩{op.remaining}</small>
                                <b style={{ fontFamily: 'var(--font-mono)', fontSize: fs(12), color: odds.perRollProb >= 0.25 ? PRTS_CHART.ochreBright : PRTS_CHART.blue }}>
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
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontFamily: 'var(--font-sans)', fontSize: fs(11.5), color: '#7d8a9c' }}>
                      <span style={{ color: '#22d3ee', fontWeight: 700 }}>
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
                              border: '1px solid rgba(34, 211, 238, 0.55)',
                              background: showAllWaves ? '#22d3ee' : 'rgba(34, 211, 238, 0.12)',
                              color: showAllWaves ? '#061318' : '#22d3ee',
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
                                background: isCur ? 'rgba(255,230,0,0.08)' : isNext ? 'rgba(0,229,255,0.08)' : isBossWave ? 'rgba(255,77,79,0.1)' : '#101620',
                                borderLeft: `2px solid ${isBossWave ? '#ff4d4f' : isCur ? brandAccent : isNext ? '#00e5ff' : '#2a3547'}`,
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
                                  background: isBossWave ? '#ff4d4f' : isCur ? brandAccent : isNext ? '#00e5ff' : '#1e293b',
                                  color: (isCur || isNext) && !isBossWave ? brandFg : '#ffffff',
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
                                      background: '#131822',
                                      border: `1px solid ${sp.boss ? 'rgba(255,77,79,0.55)' : '#242e3e'}`,
                                      borderRadius: '2px',
                                      fontFamily: 'var(--font-sans)',
                                      fontSize: fs(11.5),
                                      color: '#e2e8f0',
                                    }}
                                  >
                                    <EnemyAvatar id={sp.id} size={avatarEnemySize} />
                                    <span>{sp.name}</span>
                                    {sp.count !== null && (
                                      <b style={{ fontFamily: 'var(--font-mono)', color: sp.boss ? '#fca5a5' : brandAccent, fontSize: fs(11) }}>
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
                                  ? 'rgba(255,77,79,0.10)'
                                  : idx === 0
                                    ? 'rgba(34,211,238,0.08)'
                                    : '#101620',
                                border: `1px solid ${w.isBossWave ? 'rgba(255,77,79,0.45)' : idx === 0 ? 'rgba(34,211,238,0.40)' : '#232e3f'}`,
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
                                  background: w.isBossWave ? '#ff4d4f' : idx === 0 ? '#22d3ee' : '#1e3a5f',
                                  color: w.isBossWave ? '#ffffff' : idx === 0 ? '#061318' : '#93c5fd',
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
                                      flexShrink: w.wrapAll ? 0 : 1,
                                      padding: '1px 5px 1px 2px',
                                      background: sp.boss ? 'rgba(127, 29, 29, 0.42)' : '#131822',
                                      border: `1px solid ${sp.boss ? 'rgba(252,165,165,0.62)' : '#242e3e'}`,
                                      borderRadius: '2px',
                                      fontFamily: 'var(--font-sans)',
                                      fontSize: fs(11.5),
                                      color: sp.boss ? '#ffe4e6' : '#e2e8f0',
                                      fontWeight: sp.boss ? 700 : 500,
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                    }}
                                  >
                                    <span style={{ display: 'inline-flex', flexShrink: 0 }}>
                                      <EnemyAvatar id={sp.id} size={avatarEnemySize} />
                                    </span>
                                    <span style={{ overflow: 'hidden', whiteSpace: 'nowrap' }}>
                                      {sp.name}
                                    </span>
                                    {sp.count !== null && (
                                      <b style={{ fontFamily: 'var(--font-mono)', color: sp.boss ? '#fca5a5' : brandAccent, fontSize: fs(11), flexShrink: 0 }}>
                                        ×{sp.count}
                                      </b>
                                    )}
                                  </span>
                                ))}
                                {hiddenWaves > 0 && (
                                  <span style={{ fontSize: fs(11), color: '#94a3b8', fontFamily: 'var(--font-mono)', flexShrink: 0 }}>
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
                  <span style={{ color: '#6b7888', fontFamily: 'var(--font-sans)', fontSize: fs(12) }}>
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
