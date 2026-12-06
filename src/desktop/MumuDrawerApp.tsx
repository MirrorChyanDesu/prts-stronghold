// 青逝痕 Tenkinoko 制作
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  Ban,
  ChevronDown,
  ChevronRight,
  Compass,
  Crosshair,
  FileDown,
  Layers,
  LayoutDashboard,
  Maximize2,
  MessageSquarePlus,
  Palette,
  PanelTopClose,
  Pin,
  Radio,
  RotateCcw,
  ScanLine,
  Search,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Stethoscope,
  Unlock,
  X,
} from 'lucide-react';
import { PRODUCT_BRAND } from '../brand/productBrand';
import { DerivedText } from '../components/DerivedText';
import { loadoutSummary } from '../components/guidePresentation';
import { OperatorAvatar } from '../components/OperatorAvatar';
import {
  ALL_CORE_COVENANT_NAMES,
  ALL_SUB_COVENANT_NAMES,
  META_COMPS,
  type MetaCompGuide,
} from '../data/strongholdData';
import { resolveOperatorAvatars } from '../data/prtsAvatars';
import { isCorrection, mentionedOperators } from '../mobile/guideContent';
import { matchesOperatorQuery } from '../data/operatorSearchAlias';
import {
  classifyBannedOperators,
  getRecommendedPaceForRound,
  normalizeBanOperatorName,
  rankCompsByBanState,
  VISIBLE_BAN_OPERATORS,
  type BanPickState,
} from '../utils/tacticalLogic';
import { deriveBanScanDisplay, type BattleBanSyncState } from './battleBanSync';
import {
  defaultBossRound,
  REPORT_ROUNDS,
  type PreviewRoundFilter,
} from './battleReportData';
import { BattleReportDeckPool, buildDeckMatchKey, readPersistedWishlist, WISHLIST_STORAGE_PREFIX } from './BattleReportDeckPool';
import { isCombatRound, summarizeBattleReport, type ReportSummary } from './battleReportExport';
import { BattleReportExportDialog } from './BattleReportExportDialog';
import { BossDamage } from './BattleReportPanels';
import { RoundMatrix } from './BattleReportRounds';
import { EnemyAvatar, SpawnPreview } from './BattleReportSpawns';
import { BattleReportTelemetry, CompactOperatorBadge } from './BattleReportTelemetry';
import { SeatTelemetryStrip } from './SeatTelemetryStrip';
import {
  emulatorShortLabel,
  isEmulatorClientSource,
  readHudAutoPassthrough,
  reportWithPlayerNames,
  subscribeHudAutoPassthrough,
  writeHudAutoPassthrough,
  type BattleReportsBridge,
  type ClientSource,
  type HudOverlayState,
  type MumuWindowBounds,
  type NpcapInstallState,
  type ReportRecords,
  type ReportSeat,
  type ReportStatus,
} from './battleReports';
import { isSoloMode, type DeckPoolOperator } from './combatTelemetry';
import { computeOperatorOdds } from './deckPoolMath';
import { HotUpdateControl } from './HotUpdateControl';
import { NpcapSetupBanner } from './NpcapSetupBanner';
import { ShopTargetInlineBar } from './ShopTargetModal';
import { extractCanonicalEquipNamesFromTexts, SHOP_TARGETS_STORAGE_KEY } from './shopTargetStore';
import type { ShopOverlayBarState } from './useShopOverlayController';
import { applyDesktopTheme, getTerminalThemeMeta, nextTerminalTheme, readDesktopTheme, subscribeDesktopTheme, type DesktopThemeId } from './desktopTheme';
import {
  applyFontScale,
  applyFontScaleKeyboardEvent,
  getFontScaleMeta,
  nextFontScale,
  readFontScale,
  subscribeFontScale,
  type FontScaleId,
} from '../shared/fontScale';
import './desktop.css';
import './battleReports.css';
import './mumuDrawer.css';
import './closureTheme.css';
import './terminalThemes.css';

type DrawerTab = 'overview' | 'guide' | 'deck' | 'report';
type ReportSubTab = 'rounds' | 'boss' | 'telemetry' | 'preview';

const pctFmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' });
const EMPTY_STRING_LIST: string[] = [];

function fmtPct(prob: number): string {
  if (prob <= 0) return '0%';
  if (prob < 0.001) return '<0.1%';
  return `${pctFmt.format(prob * 100)}%`;
}

function normalizeOpName(raw: string): string {
  const resolved = resolveOperatorAvatars(raw);
  if (resolved[0]?.cleanName) return resolved[0].cleanName;
  return raw.replace(/["“”'‘’「」『』]/g, '').trim();
}

export interface MumuDrawerAppProps {
  records: ReportRecords;
  reportStatus: ReportStatus;
  failureReason?: string;
  restarting?: boolean;
  clientSource: ClientSource;
  mumuWindow?: MumuWindowBounds | null;
  placement?: 'outside-right' | 'inside-right' | 'screen-right' | null;
  npcapInstalled?: boolean;
  npcapInstall?: NpcapInstallState;
  reportsApi?: BattleReportsBridge;
  banState: BanPickState;
  onChangeBanState: React.Dispatch<React.SetStateAction<BanPickState>>;
  banSync: BattleBanSyncState;
  onResyncBans(): void;
  onScanWindow?(): void;
  onClearBans(): Promise<void>;
  selectedCompId: string;
  onSelectCompId(id: string): void;
  onExitComp?(): void;
  currentRound: number;
  autoFollowRound: boolean;
  onToggleAutoFollow(): void;
  onChangeRound(round: number): void;
  hudState: HudOverlayState | null;
  alwaysOnTop?: boolean;
  pinPending?: boolean;
  onToggleAlwaysOnTop?(): void;
  onSnapMumu?(): void;
  onExpandWide?(): void;
  onCollapseToHud?(): void;
  onShowDiagnostics?(): void;
  customComps?: MetaCompGuide[];
  plazaComps?: MetaCompGuide[];
  plazaSyncError?: string | null;
  plazaSyncing?: boolean;
  onRefreshPlaza?(): void;
  onOpenTickets?(): void;
  onOpenLanSync?(): void;
  lanEnabled?: boolean;
  guideStage?: 'picker' | 'detail';
  shopOverlay?: ShopOverlayBarState;
}

export default function MumuDrawerApp({
  records,
  reportStatus,
  failureReason,
  restarting,
  clientSource,
  placement,
  npcapInstalled,
  npcapInstall,
  reportsApi,
  banState,
  onChangeBanState,
  banSync,
  onResyncBans,
  onScanWindow,
  onClearBans,
  selectedCompId,
  onSelectCompId,
  onExitComp,
  currentRound,
  autoFollowRound,
  onToggleAutoFollow,
  onChangeRound,
  hudState,
  alwaysOnTop = false,
  pinPending = false,
  onToggleAlwaysOnTop,
  onSnapMumu,
  onExpandWide,
  onCollapseToHud,
  onShowDiagnostics,
  customComps,
  plazaComps,
  plazaSyncError,
  plazaSyncing = false,
  onRefreshPlaza,
  onOpenTickets,
  onOpenLanSync,
  lanEnabled = false,
  guideStage = 'picker',
  shopOverlay,
}: MumuDrawerAppProps) {
  const [desktopTheme, setDesktopTheme] = useState<DesktopThemeId>(readDesktopTheme);
  useEffect(() => subscribeDesktopTheme(setDesktopTheme), []);
  const handleToggleTheme = () => {
    setDesktopTheme(applyDesktopTheme(nextTerminalTheme(desktopTheme)));
  };
  const [fontScale, setFontScale] = useState<FontScaleId>(() => readFontScale());
  useEffect(() => subscribeFontScale(setFontScale), []);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const next = applyFontScaleKeyboardEvent(e);
      if (next) setFontScale(next);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const [activeTab, setActiveTab] = useState<DrawerTab>('overview');
  const [reportSubTab, setReportSubTab] = useState<ReportSubTab>('rounds');
  const [openedKey, setOpenedKey] = useState<string | null>(null);
  const [perspective, setPerspective] = useState<{ key: string; seat: ReportSeat } | null>(null);
  const [bossFilter, setBossFilter] = useState<{ key: string; round: number } | null>(null);
  const [previewFilter, setPreviewFilter] = useState<{ key: string; round: PreviewRoundFilter } | null>(null);
  const [exported, setExported] = useState<ReportSummary | null>(null);
  const [phaseOverride, setPhaseOverride] = useState<number | null>(null);
  const [opBanExpanded, setOpBanExpanded] = useState(false);
  const [opBanScope, setOpBanScope] = useState<'banned' | 'pure' | 'all'>('banned');
  const [opBanQuery, setOpBanQuery] = useState('');
  const [wishTick, setWishTick] = useState(0);
  const [hudAutoPassthrough, setHudAutoPassthrough] = useState(readHudAutoPassthrough);
  useEffect(() => subscribeHudAutoPassthrough(() => setHudAutoPassthrough(readHudAutoPassthrough())), []);
  const prevLiveKeyRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const prevKey = prevLiveKeyRef.current;
    const nextKey = records.live?.key;
    if (prevKey && !nextKey) {
      setOpenedKey(current => (current === null || current === prevKey ? prevKey : current));
    } else if (!prevKey && nextKey) {
      setOpenedKey(null);
    } else if (prevKey && nextKey && prevKey !== nextKey) {
      setOpenedKey(null);
    }
    prevLiveKeyRef.current = nextKey;
  }, [records.live?.key]);

  useEffect(() => {
    const bump = () => setWishTick(t => t + 1);
    const onStorage = (ev: StorageEvent) => {
      if (!ev.key || ev.key.startsWith(WISHLIST_STORAGE_PREFIX) || ev.key === SHOP_TARGETS_STORAGE_KEY) {
        bump();
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('prts-shop-targets-change', bump);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('prts-shop-targets-change', bump);
    };
  }, []);

  useEffect(() => {
    if (activeTab === 'overview') {
      setWishTick(t => t + 1);
    }
  }, [activeTab]);

  useEffect(() => {
    setPhaseOverride(null);
  }, [selectedCompId, currentRound]);

  const opened = openedKey === records.live?.key ? records.live : records.history.find(item => item.key === openedKey);
  const entry = opened ?? records.live ?? records.history[0];
  const report = entry ? reportWithPlayerNames(entry) : undefined;
  const entryKey = entry?.key ?? '';
  const replay = Boolean(entry && entry.key !== records.live?.key);
  const liveView = reportStatus === 'listening' && Boolean(records.live && entry?.key === records.live.key);
  const solo = isSoloMode(report?.mode);
  const selfSeat = report?.self ?? (solo ? 1 : null);
  const seat = perspective?.key === entryKey ? perspective.seat : report?.self ?? null;
  const liveRound = report?.current || report?.rounds.at(-1)?.number || null;
  const liveShopLevel = (seat !== null ? report?.lineups[seat]?.shopLevel : undefined)
    ?? (selfSeat !== null ? report?.lineups[selfSeat]?.shopLevel : undefined)
    ?? Object.values(report?.lineups ?? {}).find(l => l.shopLevel)?.shopLevel
    ?? 1;

  const allComps = useMemo(() => {
    const merged: MetaCompGuide[] = [];
    const seen = new Set<string>();
    for (const item of [...(customComps ?? []), ...(plazaComps ?? []), ...META_COMPS]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    return merged;
  }, [customComps, plazaComps]);
  const evaluations = useMemo(() => rankCompsByBanState(allComps, banState), [allComps, banState]);
  const activeEval = evaluations.find(ev => ev.comp.id === selectedCompId) || evaluations[0];
  const activeComp = activeEval.comp;
  const pace = useMemo(() => getRecommendedPaceForRound(activeComp, currentRound), [activeComp, currentRound]);
  const automaticPhaseIdx = Math.max(0, activeComp.phases.findIndex(p => p.phaseName === pace.activePhaseName));
  const phaseIndex = phaseOverride ?? automaticPhaseIdx;
  const activePhase = activeComp.phases[phaseIndex] || activeComp.phases[0];
  const paceActionText = pace.currentAction || activeComp.strategistTip;
  const focusedOps = phaseOverride === null ? mentionedOperators(paceActionText) : [];

  const suggestedOperatorNames = useMemo(
    () => [
      ...new Set(
        activeComp.phases.flatMap(p => [
          ...p.fieldOperators.map(o => o.name),
          ...p.benchOperators.map(o => o.name),
        ]),
      ),
    ],
    [activeComp],
  );
  const suggestedEquipNames = useMemo(
    () => extractCanonicalEquipNamesFromTexts(activeComp.equipmentTips),
    [activeComp.equipmentTips],
  );

  const matchKey = buildDeckMatchKey(report ?? null);
  const { trackedOps, trackedSource } = useMemo<{
    trackedOps: DeckPoolOperator[];
    trackedSource: 'wishlist' | 'comp' | 'hot';
  }>(() => {
    const pool = report?.deckPool;
    if (!pool || pool.operators.length === 0) {
      return { trackedOps: [], trackedSource: 'hot' };
    }
    const overlayOpTargets = (shopOverlay?.targets ?? []).filter(t => t.kind === 'operator');
    if (overlayOpTargets.length > 0) {
      const matched: DeckPoolOperator[] = [];
      const seen = new Set<string>();
      for (const target of overlayOpTargets) {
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
      if (matched.length > 0) {
        return {
          trackedOps: matched.slice(0, 6),
          trackedSource: guideStage === 'detail' ? 'comp' : 'wishlist',
        };
      }
    }
    const saved = readPersistedWishlist(matchKey, wishTick >= 0);
    if (saved.chars.length > 0) {
      const charSet = new Set(saved.chars);
      const matched = pool.operators.filter(o => charSet.has(o.charId));
      if (matched.length > 0) {
        return { trackedOps: matched.slice(0, 6), trackedSource: 'wishlist' };
      }
    }
    if (guideStage === 'detail' && suggestedOperatorNames.length > 0) {
      const matched: DeckPoolOperator[] = [];
      const seen = new Set<string>();
      for (const raw of suggestedOperatorNames) {
        const clean = normalizeOpName(raw);
        if (!clean) continue;
        const found = pool.operators.find(o => !seen.has(o.charId) && (o.name === raw || normalizeOpName(o.name) === clean));
        if (found) {
          seen.add(found.charId);
          matched.push(found);
        }
      }
      if (matched.length > 0) {
        return { trackedOps: matched.slice(0, 6), trackedSource: 'comp' };
      }
    }
    const hot = [...pool.operators]
      .sort((a, b) => {
        const aShop = selfSeat !== null && a.inShopSeats.includes(selfSeat) ? 1 : 0;
        const bShop = selfSeat !== null && b.inShopSeats.includes(selfSeat) ? 1 : 0;
        if (aShop !== bShop) return bShop - aShop;
        const aOpen = a.tier <= liveShopLevel ? 1 : 0;
        const bOpen = b.tier <= liveShopLevel ? 1 : 0;
        if (aOpen !== bOpen) return bOpen - aOpen;
        return b.tier - a.tier || b.takenTotal - a.takenTotal;
      })
      .slice(0, 5);
    return { trackedOps: hot, trackedSource: 'hot' };
  }, [guideStage, liveShopLevel, matchKey, report?.deckPool, selfSeat, shopOverlay?.targets, suggestedOperatorNames, wishTick]);

  const waveWarning = useMemo(() => {
    type WaveItem = { id: string; name: string; count: number | null; boss?: true };
    if (!report || report.preview.length === 0) return null;
    const planRows = report.preview.filter(p => p.kind === 'plan');
    const sourceRows = planRows.length > 0 ? planRows : report.preview;
    const byRound = new Map<number, Map<string, WaveItem>>();
    for (const sp of sourceRows) {
      const bucket = byRound.get(sp.round) ?? new Map<string, WaveItem>();
      const k = `${sp.boss ? '1' : '0'}:${sp.id}:${sp.name}`;
      const prev = bucket.get(k);
      if (!prev) bucket.set(k, { id: sp.id, name: sp.name, count: sp.count, boss: sp.boss });
      else if (sp.count !== null) prev.count = (prev.count ?? 0) + sp.count;
      byRound.set(sp.round, bucket);
    }
    const allWaveRounds = [...byRound.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([r, m]) => ({
        round: r,
        items: [...m.values()].sort(
          (a, b) => Number(Boolean(b.boss)) - Number(Boolean(a.boss)) || (b.count ?? 0) - (a.count ?? 0),
        ),
      }));
    const refRound = liveRound ?? currentRound;
    const curRoundObj = report.rounds.find(r => r.number === refRound);
    const settled = curRoundObj?.phase === 'settle' || curRoundObj?.phase === 'end';
    const targetRound = settled && refRound < 15 && byRound.has(refRound + 1)
      ? refRound + 1
      : byRound.has(refRound)
        ? refRound
        : (allWaveRounds.find(w => w.round >= refRound)?.round ?? allWaveRounds[0]?.round ?? refRound);
    const upcoming = allWaveRounds.filter(w => w.round >= targetRound).slice(0, 2);
    const waves = upcoming.length > 0 ? upcoming : allWaveRounds.slice(-2);
    return {
      waves,
      totalWaves: allWaveRounds.length,
    };
  }, [currentRound, liveRound, report]);

  const canExport = Boolean(report && (report.rounds.some(isCombatRound) || (report.telemetry?.operators.length ?? 0) > 0));
  const bossNumber = bossFilter?.key === entryKey ? bossFilter.round : defaultBossRound(report);
  const previewRound = previewFilter?.key === entryKey ? previewFilter.round : replay ? 'all' : 'follow';

  const isEmulator = isEmulatorClientSource(clientSource);
  const emulatorLabel = emulatorShortLabel(clientSource);
  const topRoundLabel = report
    ? `R${liveRound ?? currentRound} · ${liveShopLevel}本`
    : `${emulatorLabel} 待进局`;

  const footerTone = npcapInstalled === false || restarting || reportStatus === 'failed' || reportStatus === 'permission'
    ? 'warn'
    : isEmulator && reportStatus === 'listening'
      ? 'live'
      : 'idle';
  const footerText = npcapInstalled === false
    ? '待装 Npcap（仅采基础结算）'
    : restarting
      ? (failureReason || '采集自动重连中…')
      : reportStatus === 'failed'
        ? '采集中断（不影响游戏）'
        : isEmulator
          ? (reportStatus === 'listening' ? `${emulatorLabel} 监听中` : reportStatus === 'permission' ? '需管理员权限' : `${emulatorLabel} 待进局`)
          : reportStatus === 'listening'
            ? '协议监听中'
            : '待进局';

  const toggleBanCovenant = (name: string) => {
    onChangeBanState(prev => ({
      ...prev,
      bannedCovenants: prev.bannedCovenants.includes(name)
        ? prev.bannedCovenants.filter(item => item !== name)
        : [...prev.bannedCovenants, name],
    }));
  };

  const toggleBanOperator = (name: string) => {
    const targetNorm = normalizeBanOperatorName(name) || name;
    onChangeBanState(prev => {
      const exists = prev.bannedOperators.some(item => (normalizeBanOperatorName(item) || item) === targetNorm);
      return {
        ...prev,
        bannedOperators: exists
          ? prev.bannedOperators.filter(item => (normalizeBanOperatorName(item) || item) !== targetNorm)
          : [...prev.bannedOperators, name],
      };
    });
  };

  const classifiedBannedOps = useMemo(
    () => classifyBannedOperators(banState.bannedOperators, banState.bannedCovenants),
    [banState.bannedOperators, banState.bannedCovenants],
  );
  const bannedOpNormSet = useMemo(
    () => new Set(banState.bannedOperators.map(n => normalizeBanOperatorName(n) || n)),
    [banState.bannedOperators],
  );
  const drawerOpCandidates = useMemo(() => {
    const q = opBanQuery.trim();
    if (q) {
      return VISIBLE_BAN_OPERATORS.filter(op => matchesOperatorQuery(op.searchIndex, q, op.charId)).map(op => op.name);
    }
    if (opBanScope === 'banned') {
      return classifiedBannedOps.all;
    }
    if (opBanScope === 'pure') {
      return VISIBLE_BAN_OPERATORS.filter(op => op.isPureSecondary).map(op => op.name);
    }
    return VISIBLE_BAN_OPERATORS.map(op => op.name);
  }, [classifiedBannedOps.all, opBanQuery, opBanScope]);

  const toggleHudWindow = async () => {
    const hudApi = window.electronAPI?.hud;
    if (!hudApi) return;
    await hudApi.setOpen(!hudState?.open);
  };

  const scanDisplay = deriveBanScanDisplay(banSync);
  const scanPhase = scanDisplay.phase;
  const busyManualScan = banSync.ocrStatus === 'scanning' && banSync.ocrSource !== 'auto';
  const busyAnyScan = scanPhase === 'detected' || scanPhase === 'scanning';
  const syncedOps = banSync.bannedOperators ?? [];
  const syncedOpCount = syncedOps.length || (banSync.ocrBannedOperatorCount ?? 0);
  const noDownlinkFallback = Boolean(
    banSync.matchKey && !banSync.hasDownlink && banSync.npcapInstalled === false && banSync.bannedCovenants.length === 0 && syncedOpCount === 0,
  );
  const hasSyncedResult = banSync.bannedCovenants.length > 0
    || syncedOpCount > 0
    || banSync.syncSource === 'ocr'
    || (banSync.syncSource === 'packet' && Boolean(banSync.matchKey) && !noDownlinkFallback);
  const sameCovAsSynced = banState.bannedCovenants.length === banSync.bannedCovenants.length
    && banSync.bannedCovenants.every(name => banState.bannedCovenants.includes(name));
  const sameOpsAsSynced = syncedOps.length === 0
    ? true
    : (
        banState.bannedOperators.length === syncedOps.length
        && syncedOps.every(op => bannedOpNormSet.has(normalizeBanOperatorName(op) || op))
      );
  const sameAsSynced = hasSyncedResult && sameCovAsSynced && sameOpsAsSynced;
  const showDrawerProgress = busyAnyScan || (banSync.syncSource === 'ocr' && (banSync.ocrProgress > 0 || banSync.ocrSeenCount > 0));
  let drawerProgressTone: 'is-detected' | 'is-scanning' | 'is-complete' | 'is-partial';
  let drawerProgressValue: number;
  let drawerProgressLabel: string;
  if (scanPhase === 'detected') {
    drawerProgressTone = 'is-detected';
    drawerProgressValue = banSync.ocrVisualStage === 'detected' ? 28 : Math.max(24, Math.min(42, banSync.ocrProgress || 28));
    drawerProgressLabel = '监测到新局 · 正在锁定开局画面…';
  } else if (scanPhase === 'scanning') {
    drawerProgressTone = 'is-scanning';
    drawerProgressValue = banSync.ocrVisualStage === 'scanning'
      ? 64
      : (banSync.ocrSource === 'auto'
        ? Math.max(52, Math.min(94, banSync.ocrProgress || 64))
        : Math.max(12, Math.min(96, banSync.ocrProgress || 25)));
    drawerProgressLabel = banSync.ocrVisualStage === 'scanning'
      ? '检测 Ban 位中…'
      : (banSync.ocrStageLabel
        && !banSync.ocrStageLabel.includes('读全')
        && !banSync.ocrStageLabel.includes('完毕')
        ? banSync.ocrStageLabel
        : (banSync.ocrSource === 'auto' ? '检测 Ban 位中…' : '暂时隐藏悬浮窗并识别…'));
  } else if (scanPhase === 'complete') {
    drawerProgressTone = 'is-complete';
    drawerProgressValue = 100;
    drawerProgressLabel = banSync.ocrStageLabel.includes('18/18')
      ? `Ban 位检测完毕 · 18/18（${banSync.bannedCovenants.length} 项受限）`
      : `Ban 位检测完毕 · 26/26（${banSync.bannedCovenants.length} 项受限）`;
  } else {
    drawerProgressTone = 'is-partial';
    drawerProgressValue = Math.max(0, Math.min(96, banSync.ocrProgress || Math.round((banSync.ocrSeenCount / 26) * 100)));
    drawerProgressLabel = banSync.ocrStageLabel || `已识别 ${banSync.ocrSeenCount}/26`;
  }

  return (
    <div className="mumu-drawer desktop-app" data-placement={placement || 'screen-right'}>
      {/* 1. 38px Top Bar */}
      <header className="mumu-topbar">
        <div className="mumu-topbar-left">
          <span className="mumu-brand-chip">{PRODUCT_BRAND.shortName}</span>
          <span
            className="mumu-source-pill"
            data-mumu={isEmulator}
            data-live={liveView}
            title={placement === 'inside-right' ? `右侧空间不足，已叠放至 ${emulatorLabel} 内侧最右` : `已吸附 ${emulatorLabel} 窗口`}
          >
            <span className="mumu-dot" aria-hidden="true" />
            <span>{topRoundLabel}</span>
          </span>
        </div>

        <div className="mumu-top-actions">
          <HotUpdateControl variant="compact" />
          {window.electronAPI?.hud && hudState?.open && hudState?.locked && !hudAutoPassthrough && (
            <button
              type="button"
              className="mumu-top-btn is-yellow"
              onClick={() => {
                writeHudAutoPassthrough(false);
                void window.electronAPI?.hud?.setLocked(false);
              }}
              title={`悬浮窗当前处于鼠标穿透锁定状态，点击立即解锁穿透（热键：${hudState.shortcut}）`}
            >
              <Unlock size={11} />
              <span>解锁穿透</span>
            </button>
          )}
          {onToggleAlwaysOnTop && (
            <button
              type="button"
              className={`mumu-top-btn is-compact-icon${alwaysOnTop ? ' is-pinned' : ''}`}
              aria-pressed={alwaysOnTop}
              aria-label={alwaysOnTop ? '取消窗口置顶' : '置顶窗口'}
              disabled={pinPending}
              onClick={onToggleAlwaysOnTop}
              title={alwaysOnTop ? '取消窗口置顶（切换其他软件时不再遮挡）' : `置顶窗口（${emulatorLabel} 全屏叠放时建议开启）`}
            >
              <Pin size={11} />
              <span>{alwaysOnTop ? '已置顶' : '置顶'}</span>
            </button>
          )}
          {onSnapMumu && (
            <button
              type="button"
              className="mumu-top-btn is-compact-icon"
              aria-label={`重新吸附定位到 ${emulatorLabel} 窗口`}
              onClick={onSnapMumu}
              title={`重新吸附定位到 ${emulatorLabel} 窗口右侧`}
            >
              <Crosshair size={11} />
              <span>吸附</span>
            </button>
          )}
          {onExpandWide && (
            <button
              type="button"
              className="mumu-top-btn is-yellow is-compact-icon"
              aria-label="切回标准 3 域战术终端"
              onClick={onExpandWide}
              title="切回标准 3 域战术终端"
            >
              <Maximize2 size={11} />
              <span>全屏</span>
            </button>
          )}
          {onCollapseToHud && (
            <button
              type="button"
              className="mumu-top-btn"
              onClick={onCollapseToHud}
              title={`收起到 ${emulatorLabel} 顶部微缩悬浮条`}
            >
              <PanelTopClose size={11} />
              <span>收起</span>
            </button>
          )}
        </div>
      </header>

      {/* 2. 32px 4 Tactical Tabs */}
      <nav className="mumu-tabs" role="tablist" aria-label={`${emulatorLabel} 战术抽屉标签`}>
        {([
          ['overview', '总览', LayoutDashboard],
          ['guide', '跟打', Compass],
          ['deck', '牌库', Layers],
          ['report', '战报', Activity],
        ] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
          >
            <Icon size={12} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {placement === 'inside-right' && (
        <div className="mumu-inside-alert" role="status">
          <span>
            <AlertTriangle size={11} />
            当前内侧叠放于 {emulatorLabel} 右侧（空间不足）
          </span>
          {onCollapseToHud && (
            <button type="button" onClick={onCollapseToHud}>
              挡商店时收起至HUD ▸
            </button>
          )}
        </div>
      )}

      {plazaSyncError && (
        <div className="mumu-sync-alert" role="alert" title={plazaSyncError}>
          <span>
            <AlertTriangle size={11} />
            线上阵容同步失败：{plazaSyncError}
          </span>
          {onRefreshPlaza && (
            <button type="button" disabled={plazaSyncing} onClick={onRefreshPlaza}>
              {plazaSyncing ? '同步中…' : '重试同步'}
            </button>
          )}
        </div>
      )}

      {/* 3. Scrollable Content Area */}
      <main className="mumu-body">
        {activeTab === 'overview' && (
          <>
            {/* 本回合节奏黄条 */}
            <button
              type="button"
              className="mumu-pace-banner"
              onClick={() => setActiveTab('guide')}
              title="点击前往「跟打」查看完整阵容与站位"
            >
              <div className="mumu-pace-top">
                <span className="mumu-pace-badge">
                  R{currentRound} · 推荐 {pace.recommendedTier} 本
                </span>
                <span className="mumu-pace-comp">
                  {guideStage === 'detail' ? activeComp.title : '未锁定阵容 · 点击前往「跟打」选阵'}
                </span>
              </div>
              <p className="mumu-pace-text">
                <DerivedText text={paceActionText} />
              </p>
            </button>

            {shopOverlay && (
              <ShopTargetInlineBar
                variant="drawer"
                enabled={shopOverlay.enabled}
                onToggleEnabled={shopOverlay.onToggleEnabled}
                onOpenModal={() => shopOverlay.onOpenModal('pick')}
                targets={shopOverlay.targets}
                covenants={shopOverlay.covenants}
                hasExplicitComp={guideStage === 'detail'}
                compTitle={guideStage === 'detail' ? activeComp.title : ''}
                syncRound={shopOverlay.syncRound}
                shortcut={shopOverlay.shortcut}
                safeGpu={shopOverlay.safeGpu}
                className="mumu-shop-bar"
              />
            )}

            {/* 四席态势 2×2（统一无「稳」双轨 兜/漏 + 实时已激活盟约 + 累计/单轮切换） */}
            {!report ? (
              <section className="mumu-card" aria-label="四席态势">
                <header className="mumu-card-head">
                  <span className="mumu-card-title">
                    <b className="mumu-slash">//</b>四席态势
                  </span>
                </header>
                <p className="mumu-muted">
                  等待 {emulatorLabel} 进入卫戍对局，进局后自动同步四席双轨兜漏、血量、本数与实时已激活盟约。
                </p>
              </section>
            ) : (
              <SeatTelemetryStrip
                report={report}
                focusSeat={seat}
                onSelectSeat={s => {
                  if (solo) return;
                  setPerspective(prev => (prev?.key === entryKey && prev.seat === s ? null : { key: entryKey, seat: s }));
                }}
                onResetPerspective={() => setPerspective(null)}
                layout="grid-2x2"
                compact
                title={solo ? '单兵态势' : '四席态势'}
              />
            )}

            {/* 心仪牌池实时追踪 */}
            <section className="mumu-card" aria-label="心仪牌池实时追踪">
              <header className="mumu-card-head">
                <span className="mumu-card-title">
                  <b className="mumu-slash">//</b>
                  {trackedSource === 'wishlist'
                    ? `心仪牌池 · ${liveShopLevel}本`
                    : trackedSource === 'comp'
                      ? `阵容核心追踪 · ${liveShopLevel}本`
                      : `牌池实时追踪 · ${liveShopLevel}本`}
                </span>
                <button
                  type="button"
                  className="mumu-link-btn"
                  onClick={() => setActiveTab('deck')}
                >
                  牌库选卡 <ChevronRight size={11} />
                </button>
              </header>

              {!report?.deckPool || trackedOps.length === 0 ? (
                <p className="mumu-muted">
                  进入对局收到开局场景后，自动追踪心仪或当前阵容核心干员余量与单刷率。
                </p>
              ) : (
                <div className="mumu-wish-list">
                  {trackedOps.map(op => {
                    const odds = computeOperatorOdds(report.deckPool!, op, liveShopLevel);
                    const inShop = selfSeat !== null && op.inShopSeats.includes(selfSeat);
                    const isEmpty = odds.status === 'empty' || op.remaining === 0;
                    const isLocked = odds.status === 'locked';
                    return (
                      <div
                        key={`${op.charId}:${op.tier}`}
                        className="mumu-wish-row"
                        data-shop={inShop}
                        data-empty={isEmpty}
                      >
                        <CompactOperatorBadge name={op.name} size={22} />
                        <span className="mumu-wish-ident">
                          <strong>{op.name}</strong>
                          {inShop && <span className="mumu-shop-tag">在售</span>}
                        </span>
                        <span className="mumu-wish-rem">
                          剩 {op.remaining}/{op.totalCopies}
                        </span>
                        {isEmpty ? (
                          <span className="mumu-wish-odds is-empty">池空</span>
                        ) : isLocked ? (
                          <span className="mumu-wish-odds is-locked">
                            {odds.tripleDiscoverProb !== null ? `三连 ${fmtPct(odds.tripleDiscoverProb)}` : `${op.tier}本解锁`}
                          </span>
                        ) : (
                          <span className="mumu-wish-odds">{fmtPct(odds.perRollProb)}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Npcap 紧凑横幅（未安装时显示）+ 本波出怪预警卡 */}
            {npcapInstalled === false && reportsApi && (
              <NpcapSetupBanner
                api={reportsApi}
                npcapInstalled={npcapInstalled}
                installState={npcapInstall}
                compact
              />
            )}

            <section className="mumu-card" aria-label="未来两波出怪预警">
              <header className="mumu-card-head">
                <span className="mumu-card-title">
                  <b className="mumu-slash">//</b>
                  {waveWarning && waveWarning.waves.length >= 2
                    ? `未来两波出怪 (R${waveWarning.waves[0].round} + R${waveWarning.waves[1].round})`
                    : waveWarning && waveWarning.waves.length === 1
                      ? `R${waveWarning.waves[0].round} 本波出怪预警`
                      : '未来两波出怪预警'}
                </span>
                {waveWarning && waveWarning.totalWaves > 0 && (
                  <button
                    type="button"
                    className="mumu-link-btn"
                    onClick={() => {
                      setActiveTab('report');
                      setReportSubTab('preview');
                    }}
                  >
                    完整({waveWarning.totalWaves}) <ChevronRight size={11} />
                  </button>
                )}
              </header>

              {!waveWarning || waveWarning.waves.length === 0 ? (
                <p className="mumu-muted">开战或收到预告包后在此提示未来两波敌人实机图标与压力。</p>
              ) : (
                <div className="mumu-dual-waves">
                  {waveWarning.waves.map((w, idx) => {
                    const isBoss = w.round >= 14 || w.items.some(i => i.boss);
                    return (
                      <div
                        key={w.round}
                        className="mumu-wave-line"
                        data-boss={isBoss}
                        data-primary={idx === 0}
                      >
                        <span className="mumu-wave-badge">
                          {idx === 0 ? `下波R${String(w.round).padStart(2, '0')}` : `预R${String(w.round).padStart(2, '0')}`}
                        </span>
                        <div className="mumu-spawn-chips">
                          {w.items.slice(0, 6).map(sp => (
                            <span
                              key={`${w.round}:${sp.id}:${sp.name}`}
                              className="mumu-spawn-chip"
                              data-boss={Boolean(sp.boss)}
                            >
                              <EnemyAvatar id={sp.id} size={15} />
                              <span>{sp.name}</span>
                              {sp.count !== null && <b>×{sp.count}</b>}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {activeTab === 'guide' && (
          <>
            {shopOverlay && (
              <ShopTargetInlineBar
                variant="drawer"
                enabled={shopOverlay.enabled}
                onToggleEnabled={shopOverlay.onToggleEnabled}
                onOpenModal={() => shopOverlay.onOpenModal('pick')}
                targets={shopOverlay.targets}
                covenants={shopOverlay.covenants}
                hasExplicitComp={guideStage === 'detail'}
                compTitle={guideStage === 'detail' ? activeComp.title : ''}
                syncRound={shopOverlay.syncRound}
                shortcut={shopOverlay.shortcut}
                safeGpu={shopOverlay.safeGpu}
                className="mumu-shop-bar"
              />
            )}

            {/* 禁选同步状态 */}
            <section className="mumu-card" aria-label="禁选同步">
              <header className="mumu-card-head">
                <span className="mumu-card-title">
                  <Radio size={12} color="#00e5ff" />
                  禁选同步
                </span>
                <span className="mumu-muted">
                  {scanDisplay.pill?.label ?? (banSync.status === 'listening' ? '监听对局中' : '待同步')}
                </span>
              </header>

              <div className="mumu-ban-actions">
                {onScanWindow && (
                  <button
                    type="button"
                    className="mumu-btn is-primary"
                    disabled={!banSync.ocrAvailable || busyManualScan}
                    onClick={() => void onScanWindow()}
                    title={`截取 ${emulatorLabel} 游戏窗口识别开局受限盟约`}
                  >
                    <ScanLine size={12} />
                    {scanPhase === 'detected'
                      ? '监测到新局…'
                      : scanPhase === 'scanning'
                        ? (banSync.ocrSource === 'auto' ? '检测 Ban 位中…' : '识别中…')
                        : `识别 ${emulatorLabel} 禁选`}
                  </button>
                )}
                {hasSyncedResult && !sameAsSynced && (
                  <button type="button" className="mumu-btn" onClick={onResyncBans}>
                    同步自动结果
                  </button>
                )}
                {(banState.bannedCovenants.length > 0 || banState.bannedOperators.length > 0) && (
                  <button type="button" className="mumu-btn" onClick={() => void onClearBans()}>
                    <RotateCcw size={11} />清空
                  </button>
                )}
              </div>

              {showDrawerProgress && (
                <div
                  className={`d-ocr-progress ${drawerProgressTone}`}
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={drawerProgressValue}
                  aria-label={drawerProgressLabel}
                >
                  <div className="d-ocr-progress-head">
                    <span>{drawerProgressLabel}</span>
                    <b>{drawerProgressValue}%</b>
                  </div>
                  <div className="d-ocr-progress-track">
                    <i className="d-ocr-progress-fill" style={{ width: `${drawerProgressValue}%` }} />
                  </div>
                </div>
              )}

              {banState.bannedCovenants.length > 0 ? (
                <div className="mumu-ban-chips" aria-label="已禁盟约">
                  {banState.bannedCovenants.map(name => (
                    <button
                      key={name}
                      type="button"
                      className="mumu-ban-chip"
                      onClick={() => toggleBanCovenant(name)}
                      title="点击取消禁用"
                    >
                      <Ban size={10} />
                      <span>{name}</span>
                      <span>×</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mumu-muted">
                  {banSync.ocrMessage || '后台自动监测中：进入「1/3 确认本局信息」自动检测 Ban 位，亦可点上方手动识别。'}
                </p>
              )}

              {classifiedBannedOps.all.length > 0 && (
                <div className="mumu-op-ban-wrap">
                  <div className="mumu-op-ban-bar">
                    <span className="mumu-op-ban-summary">
                      <Ban size={11} />
                      <span>禁用干员 {classifiedBannedOps.all.length}</span>
                      {classifiedBannedOps.independent.length > 0 && classifiedBannedOps.independent.length < classifiedBannedOps.all.length && (
                        <em className="mumu-op-ind-badge">独立 {classifiedBannedOps.independent.length}</em>
                      )}
                    </span>
                    <button
                      type="button"
                      className="mumu-op-ban-toggle"
                      aria-expanded={opBanExpanded}
                      onClick={() => {
                        setOpBanExpanded(v => {
                          const next = !v;
                          if (next) setOpBanScope('banned');
                          return next;
                        });
                      }}
                    >
                      <span>{opBanExpanded ? '收起' : '展开/编辑'}</span>
                      <ChevronDown size={11} className={opBanExpanded ? 'is-open' : undefined} />
                    </button>
                  </div>
                  {opBanExpanded && (
                    <div className="mumu-op-ban-panel">
                      <div className="mumu-op-ban-tools">
                        <label className="mumu-op-ban-search">
                          <Search size={11} aria-hidden="true" />
                          <input
                            type="search"
                            aria-label="搜索禁用干员"
                            value={opBanQuery}
                            onChange={e => setOpBanQuery(e.target.value)}
                            placeholder="搜干员 / 拼音…"
                          />
                          {opBanQuery && (
                            <button type="button" aria-label="清空干员搜索" onClick={() => setOpBanQuery('')}>
                              <X size={10} />
                            </button>
                          )}
                        </label>
                        <div className="mumu-op-ban-tabs" role="tablist">
                          <button type="button" aria-pressed={opBanScope === 'banned'} onClick={() => setOpBanScope('banned')}>
                            已禁({classifiedBannedOps.all.length})
                          </button>
                          <button type="button" aria-pressed={opBanScope === 'pure'} onClick={() => setOpBanScope('pure')}>
                            纯附加
                          </button>
                          <button type="button" aria-pressed={opBanScope === 'all'} onClick={() => setOpBanScope('all')}>
                            全部
                          </button>
                        </div>
                      </div>
                      <div className="mumu-op-ban-scroll">
                        {drawerOpCandidates.map(name => {
                          const active = bannedOpNormSet.has(normalizeBanOperatorName(name) || name);
                          return (
                            <button
                              key={name}
                              type="button"
                              className={`mumu-op-chip${active ? ' is-banned' : ''}`}
                              aria-pressed={active}
                              onClick={() => toggleBanOperator(name)}
                            >
                              <span>{name}</span>
                              {active && <X size={9} />}
                            </button>
                          );
                        })}
                        {drawerOpCandidates.length === 0 && (
                          <span className="mumu-muted">未找到匹配干员</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <details className="mumu-ban-fold">
                <summary>
                  手动切换受限盟约 ({banState.bannedCovenants.length}/26)
                  {classifiedBannedOps.all.length === 0 ? ' · 干员' : ''}
                </summary>
                <div className="mumu-ban-toggle-grid">
                  {[...ALL_CORE_COVENANT_NAMES, ...ALL_SUB_COVENANT_NAMES].map(name => {
                    const active = banState.bannedCovenants.includes(name);
                    return (
                      <button
                        key={name}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleBanCovenant(name)}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
                {classifiedBannedOps.all.length === 0 && (
                  <div className="mumu-op-ban-panel is-inside-fold">
                    <div className="mumu-op-ban-tools">
                      <label className="mumu-op-ban-search">
                        <Search size={11} aria-hidden="true" />
                        <input
                          type="search"
                          aria-label="手动标记禁用干员"
                          value={opBanQuery}
                          onChange={e => setOpBanQuery(e.target.value)}
                          placeholder="搜 142 干员手动禁选…"
                        />
                        {opBanQuery && (
                          <button type="button" aria-label="清空干员搜索" onClick={() => setOpBanQuery('')}>
                            <X size={10} />
                          </button>
                        )}
                      </label>
                      <div className="mumu-op-ban-tabs" role="tablist">
                        <button type="button" aria-pressed={opBanScope !== 'all'} onClick={() => setOpBanScope('pure')}>
                          纯附加
                        </button>
                        <button type="button" aria-pressed={opBanScope === 'all'} onClick={() => setOpBanScope('all')}>
                          全部
                        </button>
                      </div>
                    </div>
                    <div className="mumu-op-ban-scroll">
                      {(opBanQuery.trim()
                        ? VISIBLE_BAN_OPERATORS.filter(op => matchesOperatorQuery(op.searchIndex, opBanQuery, op.charId))
                        : (opBanScope === 'all' ? VISIBLE_BAN_OPERATORS : VISIBLE_BAN_OPERATORS.filter(op => op.isPureSecondary))
                      ).map(op => {
                        const active = bannedOpNormSet.has(normalizeBanOperatorName(op.name) || op.name);
                        return (
                          <button
                            key={op.charId}
                            type="button"
                            className={`mumu-op-chip${active ? ' is-banned' : ''}`}
                            aria-pressed={active}
                            onClick={() => toggleBanOperator(op.name)}
                          >
                            <span>{op.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </details>
            </section>

            {/* 阵容下拉选择 + 回合快捷轨 */}
            <section className="mumu-card" aria-label="阵容与回合跟打">
              <header className="mumu-card-head">
                <span className="mumu-card-title">
                  <b className="mumu-slash">//</b>跟打阵容
                </span>
                <span className="mumu-muted">{activeEval.statusLabel}</span>
              </header>

              <select
                aria-label="选择跟打阵容"
                className="mumu-select"
                value={guideStage === 'detail' ? activeComp.id : ''}
                onChange={e => {
                  if (!e.target.value) onExitComp?.();
                  else onSelectCompId(e.target.value);
                }}
              >
                <option value="">— 未锁定阵容（点此选择跟打阵容） —</option>
                {evaluations.map(ev => (
                  <option key={ev.comp.id} value={ev.comp.id}>
                    {ev.comp.title} · {ev.score}分
                  </option>
                ))}
              </select>

              {activeEval.blockedReasons.length > 0 && (
                <p className="mumu-muted" style={{ color: activeEval.status === 'blocked' ? '#fca5a5' : '#fbbf24' }}>
                  <ShieldAlert size={11} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
                  {activeEval.blockedReasons[0]}
                </p>
              )}

              <div className="mumu-card-head" style={{ marginTop: 2 }}>
                <span className="mumu-pace-badge">R{currentRound} · 推荐 {pace.recommendedTier} 本</span>
                <button
                  type="button"
                  className={`mumu-foot-btn${autoFollowRound ? ' is-active' : ''}`}
                  onClick={onToggleAutoFollow}
                  title={banSync.liveRound ? `实局当前 R${banSync.liveRound}` : '开启后将自动跟随战报回合'}
                >
                  {autoFollowRound ? (banSync.liveRound ? `自动跟随 R${banSync.liveRound}` : '自动跟随中') : '手动固定回合'}
                </button>
              </div>

              <div className="mumu-round-grid" role="group" aria-label="快捷选择回合">
                {REPORT_ROUNDS.map(r => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={currentRound === r}
                    onClick={() => onChangeRound(r)}
                  >
                    R{r}
                  </button>
                ))}
              </div>

              <div className="mumu-pace-banner" style={{ cursor: 'default' }}>
                <p className="mumu-pace-text">
                  <DerivedText text={paceActionText} />
                </p>
              </div>
            </section>

            {/* 当前阶段场上/备战干员头像 & 装备/转职提示 */}
            <section className="mumu-card" aria-label="阶段阵型与配装">
              <header className="mumu-card-head">
                <span className="mumu-card-title">
                  <b className="mumu-slash">//</b>{activePhase.phaseName}
                </span>
                <span className="mumu-muted">{activePhase.shopTier}</span>
              </header>

              {activeComp.phases.length > 1 && (
                <div className="mumu-phase-pills">
                  {activeComp.phases.map((p, idx) => (
                    <button
                      key={p.phaseName}
                      type="button"
                      aria-pressed={phaseIndex === idx}
                      onClick={() => setPhaseOverride(idx === automaticPhaseIdx ? null : idx)}
                    >
                      {p.rounds}
                    </button>
                  ))}
                </div>
              )}

              <div className="mumu-field-ops">
                {activePhase.fieldOperators.map((op, idx) => {
                  const opParts = op.name.split('/').map(s => normalizeBanOperatorName(s)).filter(Boolean);
                  const isBanned = opParts.length > 0 && opParts.every(p => bannedOpNormSet.has(p));
                  return (
                    <div
                      key={`${op.name}-${idx}`}
                      className={`mumu-op-box${focusedOps.some(n => op.name.includes(n)) ? ' is-focused' : ''}${isBanned ? ' is-banned' : ''}`}
                      title={`${op.note || op.role}${isBanned ? '（本局已禁用）' : ''}`}
                    >
                      <OperatorAvatar name={op.name} tier={op.tier} size="sm" />
                      {isBanned && <span className="mumu-op-ban-tag">禁</span>}
                      {op.note && <span className="mumu-op-note">{op.note}</span>}
                    </div>
                  );
                })}
              </div>

              {activePhase.benchOperators.length > 0 && (
                <div className="mumu-bench-row">
                  <span className="mumu-muted" style={{ flex: 'none' }}>整备：</span>
                  {activePhase.benchOperators.map((op, idx) => (
                    <OperatorAvatar key={`${op.name}-${idx}`} name={op.name} tier={op.tier} size="sm" showTier={false} />
                  ))}
                </div>
              )}

              <div style={{ paddingTop: 4, borderTop: '1px dashed var(--mumu-line-soft)' }}>
                <p className="mumu-muted" style={{ color: '#ffe600', fontWeight: 650, marginBottom: 4 }}>
                  <Sparkles size={11} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
                  {loadoutSummary(activeComp)}
                </p>
                <ul className="mumu-tips-list">
                  {activeComp.equipmentTips.filter(t => !isCorrection(t)).slice(0, 3).map((tip, i) => (
                    <li key={i}>{tip}</li>
                  ))}
                </ul>
              </div>
            </section>
          </>
        )}

        {activeTab === 'deck' && (
          <BattleReportDeckPool
            key={entryKey}
            report={report}
            suggestedOperatorNames={guideStage === 'detail' ? suggestedOperatorNames : EMPTY_STRING_LIST}
            suggestedEquipNames={guideStage === 'detail' ? suggestedEquipNames : EMPTY_STRING_LIST}
            compTitle={guideStage === 'detail' ? activeComp.title : ''}
            activeCompId={guideStage === 'detail' ? activeComp.id : undefined}
            compTargetIds={shopOverlay?.compTargetIds}
            resolvedTargetIds={guideStage === 'detail' && shopOverlay ? shopOverlay.targets.map(t => t.id) : undefined}
            onOpenShopTargets={shopOverlay ? () => shopOverlay.onOpenModal('pick') : undefined}
          />
        )}

        {activeTab === 'report' && (
          <>
            <div className="mumu-report-bar">
              <div className="mumu-seg" role="tablist" aria-label="战报子视图">
                {([
                  ['rounds', '回合'],
                  ['boss', 'Boss'],
                  ['telemetry', '伤害'],
                  ['preview', '出怪'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={reportSubTab === id}
                    aria-pressed={reportSubTab === id}
                    onClick={() => setReportSubTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="mumu-top-actions">
                <button
                  type="button"
                  className="mumu-btn"
                  disabled={!canExport}
                  onClick={() => {
                    if (entry && report && canExport) {
                      setExported(summarizeBattleReport(entry, report, liveView, new Date()));
                    }
                  }}
                  title={canExport ? '导出战报文档' : '尚无实战回合可导出'}
                >
                  <FileDown size={11} />
                  <span>导出战报</span>
                </button>
                <button
                  type="button"
                  className="mumu-btn"
                  onClick={() => {
                    if (onShowDiagnostics) onShowDiagnostics();
                    else void reportsApi?.showDiagnostics();
                  }}
                  title="打开战报采集诊断 (Ctrl+Shift+F9)"
                >
                  <Stethoscope size={11} />
                  <span>诊断</span>
                </button>
              </div>
            </div>

            {records.history.length > 0 && (
              <select
                aria-label="选择战报对局"
                className="mumu-select"
                value={entry && entry.key !== records.live?.key ? entry.key : ''}
                onChange={e => setOpenedKey(e.target.value || null)}
              >
                <option value="">{records.live?.label ?? '实时战报'}（当前）</option>
                {records.history.map(item => (
                  <option key={item.key} value={item.key}>
                    {item.label} · {dateTime.format(item.seenAt)}{item.report.difficulty ? ` · ${item.report.difficulty}` : ''}
                  </option>
                ))}
              </select>
            )}

            <div className="d-report-shell">
              {reportSubTab === 'rounds' && (
                <RoundMatrix
                  key={entryKey}
                  report={report}
                  seat={seat}
                  live={liveView}
                  onPreview={() => setReportSubTab('preview')}
                />
              )}
              {reportSubTab === 'boss' && (
                <BossDamage
                  report={report}
                  seat={seat}
                  number={bossNumber}
                  onRound={round => {
                    if (round >= 1 && round <= 15) setBossFilter({ key: entryKey, round });
                  }}
                  reference={null}
                  onPreview={() => setReportSubTab('preview')}
                />
              )}
              {reportSubTab === 'telemetry' && (
                <BattleReportTelemetry key={entryKey} report={report} />
              )}
              {reportSubTab === 'preview' && (
                <SpawnPreview
                  key={entryKey}
                  report={report}
                  live={liveView}
                  filter={previewRound}
                  onSelect={round => setPreviewFilter({ key: entryKey, round })}
                />
              )}
            </div>
          </>
        )}
      </main>

      {/* 4. 28px Bottom Bar */}
      <footer className="mumu-footer">
        <span className="mumu-foot-status" data-tone={footerTone}>
          <span className="mumu-dot" aria-hidden="true" />
          <span>{footerText}</span>
        </span>
        <div className="mumu-foot-actions">
          {reportStatus === 'failed' && reportsApi?.restart && (
            <button
              type="button"
              className="mumu-foot-btn is-active"
              onClick={() => void reportsApi.restart?.()}
              title={failureReason || '一键重启本地战报采集进程'}
            >
              重启采集
            </button>
          )}
          {(() => {
            const themeMeta = getTerminalThemeMeta(desktopTheme);
            return (
              <button
                type="button"
                className={`mumu-foot-btn${desktopTheme !== 'endfield' ? ' is-active' : ''}`}
                onClick={handleToggleTheme}
                title={`当前：${themeMeta.fullTitle}（点击轮换四套终端主题）`}
              >
                <Palette size={10} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 2 }} />
                {themeMeta.shortLabel}
              </button>
            );
          })()}
          <button
            type="button"
            className={`mumu-foot-btn${fontScale !== 'std' ? ' is-active' : ''}`}
            onClick={() => setFontScale(applyFontScale(nextFontScale(fontScale)))}
            title={`当前字号：${getFontScaleMeta(fontScale).label}（点击切换 标准 / 护眼大字 / 超大字）`}
          >
            Aa {getFontScaleMeta(fontScale).shortLabel}
          </button>
          {onOpenTickets && (
            <button
              type="button"
              className="mumu-foot-btn"
              onClick={onOpenTickets}
              title="提交意见建议 / Bug 反馈工单"
            >
              <MessageSquarePlus size={10} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 2 }} />
              工单
            </button>
          )}
          {onOpenLanSync && (
            <button
              type="button"
              className={`mumu-foot-btn${lanEnabled ? ' is-active' : ''}`}
              onClick={onOpenLanSync}
              title={lanEnabled ? '无线 / USB 副屏广播运行中（点击查看配对码）' : '开启无线 / USB 战术副屏'}
            >
              <Smartphone size={10} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 2 }} />
              副屏
            </button>
          )}
          {window.electronAPI?.hud && (
            <button
              type="button"
              className={`mumu-foot-btn${hudState?.open ? ' is-active' : ''}`}
              onClick={() => void toggleHudWindow()}
              title="开关游戏悬浮窗（支持一键折叠单行迷你条）"
            >
              <AppWindow size={10} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 2 }} />
              悬浮窗
            </button>
          )}
          {window.electronAPI?.hud && hudState?.open && hudState?.locked && !hudAutoPassthrough && (
            <button
              type="button"
              className="mumu-foot-btn is-active"
              onClick={() => {
                writeHudAutoPassthrough(false);
                void window.electronAPI?.hud?.setLocked(false);
              }}
              title={`悬浮窗当前处于鼠标穿透锁定状态，点击立即解锁穿透（热键：${hudState.shortcut}）`}
            >
              <Unlock size={10} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 2 }} />
              解锁穿透
            </button>
          )}
          {onExpandWide && (
            <button
              type="button"
              className="mumu-foot-btn"
              onClick={onExpandWide}
            >
              标准视图
            </button>
          )}
        </div>
      </footer>

      {exported && <BattleReportExportDialog report={exported} onClose={() => setExported(null)} />}
    </div>
  );
}
