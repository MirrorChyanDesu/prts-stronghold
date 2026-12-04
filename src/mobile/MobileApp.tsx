// 青逝痕 Tenkinoko 制作
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Crosshair,
  Download,
  Import,
  MessageSquarePlus,
  MessageSquareWarning,
  Palette,
  RotateCcw,
  ShieldBan,
  SlidersHorizontal,
  Star,
  User,
  Wifi,
  X,
} from 'lucide-react';
import { ALL_CORE_COVENANT_NAMES, ALL_SUB_COVENANT_NAMES, BAN_SENSITIVE_OPERATORS, META_COMPS, type MetaCompGuide } from '../data/strongholdData';
import { buildOperatorSearchIndex, matchesOperatorQuery } from '../data/operatorSearchAlias';
import { getActiveSeasonCatalog } from '../data/seasonCatalog';
import { getRecommendedPaceForRound, rankCompsByBanState } from '../utils/tacticalLogic';
import { MOBILE_FAVORITES_KEY, MOBILE_SESSION_KEY, mobileReducer, restoreFavorites, restoreSession, toggleFavoriteId } from './mobileSession';
import { MobileReference } from './MobileReference';
import { CovenantScanner, useCovenantScanner } from './CovenantScanner';
import type { CovenantScan } from './covenantScan';
import { MobileGuide } from './MobileGuide';
import MatchReport from './MatchReport';
import {
  buildLanJournalImportPayload,
  isSecondScreenActive,
  MobileLanPanel,
  useMobileLanHost,
  useMobileLanSync,
} from './MobileLanPanel';
import type { BattleReport } from '../desktop/battleReportData';
import {
  MobileBossRankCard,
  MobileCaptureToggle,
  MobileLeakEnemiesPanel,
  MobileNextWavesPanel,
  MobileSeatCards,
  resolveMobileLeakEnemies,
  resolveMobileNextTwoWaves,
  useMobileCaptureSync,
} from './MobileCapturePanel';
import { MobileSecondScreen } from './MobileSecondScreen';
import { readBestNativeLiveRound, type RoundSyncProgress } from './RoundSync';
import { StrategyBadge } from '../components/StrategyBadge';
import { OperatorAvatar } from '../components/OperatorAvatar';
import { summarizeBlockedReasons } from '../components/guidePresentation';
import { FeedbackTicketModal } from '../components/FeedbackTicketModal';
import { PlazaAuthModal } from '../components/PlazaAuthModal';
import {
  fetchFeedbackTickets,
  fetchMe,
  loadStoredPlazaSession,
  saveStoredPlazaSession,
  type PlazaSession,
} from '../shared/plazaApi';
import {
  buildPlazaGuidesAndMaps,
  EMPTY_PLAZA_CACHE,
  loadCachedPlazaState,
  syncPlazaCacheIncremental,
  type PlazaCacheState,
} from '../shared/plazaSyncStore';
import { importLineupFromShareInput } from '../shared/lineupShareCode';
import { workshopLineupToMetaCompGuide } from '../desktop/lineupWorkshopModel';
import { applyDesktopTheme, readDesktopTheme, subscribeDesktopTheme, type DesktopThemeId } from '../desktop/desktopTheme';
import './mobile.css';
import { MobileHotUpdateControl, type MobileHotUpdateSummary } from './MobileHotUpdateControl';
import './telemetryMobile.css';
import './mobileClosureTheme.css';

const MOBILE_IMPORTED_COMPS_KEY = 'prts-mobile-imported-comps-v1';

export { readBestNativeLiveRound };

function loadMobileImportedComps(): MetaCompGuide[] {
  try {
    const raw = localStorage.getItem(MOBILE_IMPORTED_COMPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function MobileApp() {
  const [session, dispatch] = useReducer(mobileReducer, null, () => {
    try { return restoreSession(localStorage.getItem(MOBILE_SESSION_KEY)); } catch { return restoreSession(null); }
  });
  const [favorites, setFavorites] = useState<string[]>(() => {
    try { return restoreFavorites(localStorage.getItem(MOBILE_FAVORITES_KEY)); } catch { return []; }
  });
  const [storageError, setStorageError] = useState(false);
  const [operatorQuery, setOperatorQuery] = useState('');
  const [difficulty, setDifficulty] = useState('全部');
  const [seasonFilter, setSeasonFilter] = useState<'v1' | 'v0'>('v1');
  const [sourceFilter, setSourceFilter] = useState<'online' | 'local'>('online');
  const [themeId, setThemeId] = useState<DesktopThemeId>(readDesktopTheme);
  useEffect(() => subscribeDesktopTheme(setThemeId), []);
  const handleSelectTheme = (next: DesktopThemeId) => setThemeId(applyDesktopTheme(next));
  const [plazaSession, setPlazaSession] = useState<PlazaSession | null>(() => loadStoredPlazaSession());
  const [plazaCache, setPlazaCache] = useState<PlazaCacheState>(EMPTY_PLAZA_CACHE);
  const [plazaSyncing, setPlazaSyncing] = useState(false);
  const [plazaSyncError, setPlazaSyncError] = useState<string | null>(null);
  const [importedComps, setImportedComps] = useState<MetaCompGuide[]>(loadMobileImportedComps);
  const [sysMenuOpen, setSysMenuOpen] = useState(false);
  const [authModalState, setAuthModalState] = useState<{ open: boolean; hint?: string }>({ open: false });
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [adminOpenTickets, setAdminOpenTickets] = useState(0);
  const [hotUpdateSummary, setHotUpdateSummary] = useState<MobileHotUpdateSummary | null>(null);
  const [hotUpdateOpenSignal, setHotUpdateOpenSignal] = useState(0);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareInput, setShareInput] = useState('');
  const [shareBusy, setShareBusy] = useState(false);
  const [shareError, setShareError] = useState('');
  const [image, setImage] = useState<{ url: string; title: string } | null>(null);
  const [zoom, setZoom] = useState(100);
  const [resetPrompt, setResetPrompt] = useState(false);
  const [help, setHelp] = useState(false);
  const [lanModal, setLanModal] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [reportCum, setReportCum] = useState(true);
  const [reportRound, setReportRound] = useState(1);
  const [libraryVisited, setLibraryVisited] = useState(() => session.step === 'library');
  useEffect(() => {
    if (session.step === 'library') setLibraryVisited(true);
  }, [session.step]);
  const overlay = new URLSearchParams(window.location.search).get('overlay') === '1';
  const scrollRef = useRef<HTMLElement>(null);
  const roundSyncProgress = useRef<RoundSyncProgress>({ id: '', handled: '', synchronized: false, pending: null });

  const refreshPlaza = useCallback(async (forceFull = false, tokenOverride?: string | null) => {
    const token = tokenOverride !== undefined ? tokenOverride : plazaSession?.token;
    setPlazaSyncing(true);
    setPlazaSyncError(null);
    try {
      const synced = await syncPlazaCacheIncremental({ token, forceFull });
      setPlazaCache(synced);
      setPlazaSyncError(null);
    } catch (err) {
      setPlazaSyncError(err instanceof Error && err.message ? err.message : '无法连接社区服务器，请检查网络或稍后重试');
    } finally {
      setPlazaSyncing(false);
    }
  }, [plazaSession?.token]);

  useEffect(() => {
    let alive = true;
    const existing = loadStoredPlazaSession();
    if (existing) {
      void fetchMe(existing.token).then(user => {
        if (!alive) return;
        if (user) {
          const next: PlazaSession = { ...existing, user };
          saveStoredPlazaSession(next);
          setPlazaSession(next);
        } else {
          saveStoredPlazaSession(null);
          setPlazaSession(null);
        }
      }).catch(() => {});
    }
    void loadCachedPlazaState().then(cached => {
      if (!alive) return;
      setPlazaCache(cached);
      setPlazaSyncing(true);
      void syncPlazaCacheIncremental({ token: existing?.token ?? null }).then(synced => {
        if (alive) {
          setPlazaCache(synced);
          setPlazaSyncError(null);
        }
      }).catch(err => {
        if (alive) {
          setPlazaSyncError(err instanceof Error && err.message ? err.message : '无法连接社区服务器，请检查网络或稍后重试');
        }
      }).finally(() => {
        if (alive) setPlazaSyncing(false);
      });
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!plazaSession?.user?.isAdmin) {
      setAdminOpenTickets(0);
      return;
    }
    let alive = true;
    void fetchFeedbackTickets(plazaSession.token, { scope: 'all', status: 'open' })
      .then(res => { if (alive) setAdminOpenTickets(res.openCount); })
      .catch(() => {});
    return () => { alive = false; };
  }, [plazaSession?.token, plazaSession?.user?.isAdmin]);

  const seasonCatalog = useMemo(() => getActiveSeasonCatalog(), []);
  const { plazaGuides } = useMemo(
    () => buildPlazaGuidesAndMaps(plazaCache, seasonCatalog),
    [plazaCache, seasonCatalog],
  );
  const allComps = useMemo(() => {
    const merged: MetaCompGuide[] = [];
    const seen = new Set<string>();
    for (const item of [...importedComps, ...plazaGuides, ...META_COMPS]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    return merged;
  }, [importedComps, plazaGuides]);

  const handleImportShareCode = async () => {
    const raw = shareInput.trim();
    if (!raw || shareBusy) return;
    setShareBusy(true);
    setShareError('');
    try {
      const lineup = await importLineupFromShareInput(raw);
      const guide = workshopLineupToMetaCompGuide(lineup, seasonCatalog);
      setImportedComps(prev => {
        const next = [guide, ...prev.filter(item => item.id !== guide.id)].slice(0, 30);
        try { localStorage.setItem(MOBILE_IMPORTED_COMPS_KEY, JSON.stringify(next)); } catch {}
        return next;
      });
      setShareModalOpen(false);
      setShareInput('');
      dispatch({ type: 'choose', id: guide.id });
    } catch (err) {
      setShareError(err instanceof Error ? err.message : '无法解析分享码，请核对后重试');
    } finally {
      setShareBusy(false);
    }
  };

  const comp = allComps.find(item => item.id === session.compId);
  const round = comp ? session.rounds[comp.id] || 1 : 1;
  const favSet = useMemo(() => new Set(favorites), [favorites]);
  const ranked = useMemo(() => rankCompsByBanState(allComps, session.bans), [allComps, session.bans]);
  const available = useMemo(() => {
    const viable = ranked.filter(item => item.status !== 'blocked');
    return [...viable].sort((a, b) => Number(favSet.has(b.comp.id)) - Number(favSet.has(a.comp.id)));
  }, [ranked, favSet]);
  const filtered = available.filter(item => {
    const isSeq1 = item.comp.seasonId === seasonCatalog.seasonId;
    if (seasonFilter === 'v1' && !isSeq1) return false;
    if (seasonFilter === 'v0' && isSeq1) return false;
    const isOnline = item.comp.sourceKind === 'plaza';
    if (sourceFilter === 'online' && !isOnline) return false;
    if (sourceFilter === 'local' && isOnline) return false;
    if (difficulty === '全部') return true;
    if (difficulty === '已收藏') return favSet.has(item.comp.id);
    return item.comp.difficulty === difficulty;
  });
  const blocked = ranked.filter(item => item.status === 'blocked');
  const banCount = session.bans.bannedCovenants.length + session.bans.bannedOperators.length;
  const toggleFavorite = (id: string) => setFavorites(prev => toggleFavoriteId(prev, id));
  const manualRound = (value: number) => { window.PRTSRound?.pause(); dispatch({ type: 'round', round: value }); };
  const openImage = (url: string, title: string) => { setZoom(100); setImage({ url, title }); };
  const resetRoundSync = useCallback(() => {
    window.PRTSRound?.stop();
    roundSyncProgress.current = { id: '', handled: '', synchronized: false, pending: null };
  }, []);
  const applyScan = useCallback((scan: CovenantScan) => {
    if (scan.status === 'ready') {
      resetRoundSync();
      setResetPrompt(false);
      setHelp(false);
      setImage(null);
    }
    dispatch({ type: 'applyScan', scan });
    setCorrecting(false);
  }, [resetRoundSync]);
  const scanner = useCovenantScanner(session.scanId, applyScan);
  const handleLanSync = useCallback((data: { bannedCovenants: string[]; round: number; selectedCompId?: string }) => {
    dispatch({ type: 'applyLanSync', ...data });
  }, []);
  const handleCaptureSync = useCallback((data: { matchSerial: number; bansConfirmed: boolean; bannedCovenants: string[]; round: number }) => {
    dispatch({ type: 'applyCaptureSync', ...data });
  }, []);
  const lanSync = useMobileLanSync(handleLanSync);
  const lanHost = useMobileLanHost();
  const captureSync = useMobileCaptureSync(handleCaptureSync);
  const secondScreenOn = isSecondScreenActive(lanSync.lan);
  useEffect(() => {
    window.PRTSDisplay?.setSecondScreenMode(secondScreenOn);
  }, [secondScreenOn]);
  useEffect(() => {
    if (!lanHost.hostState?.enabled) return;
    const activeGuideComp = comp || available[0]?.comp || META_COMPS[0];
    const activeGuideRound = comp ? round : (session.captureRound || 1);
    const pace = activeGuideComp ? getRecommendedPaceForRound(activeGuideComp, activeGuideRound) : null;
    const paceTip = pace
      ? `推荐 ${pace.recommendedTier} 本 · ${pace.currentAction || activeGuideComp.strategistTip}`
      : '';
    lanHost.syncGuide({
      bannedCovenants: session.bans.bannedCovenants,
      currentRound: activeGuideRound,
      selectedCompId: comp?.id || '',
      compTitle: comp?.title || '',
      paceTip,
    });
  }, [
    lanHost.hostState?.enabled,
    lanHost.syncGuide,
    session.bans.bannedCovenants,
    session.captureRound,
    comp,
    round,
    available,
  ]);
  const handleImportLanReport = useCallback((reportData: BattleReport) => {
    const raw = buildLanJournalImportPayload(reportData, lanSync.lan?.payload?.mobileCapture?.boss);
    if (!raw) return '当前尚无实战回合可导入';
    if (window.PRTSJournal?.importLanMatch?.(raw)) {
      return '已同步图形战报，可前往「战报」页存入相册';
    }
    return '请在安卓安装版中使用一键导入';
  }, [lanSync.lan?.payload?.mobileCapture?.boss]);
  const startNewMatch = () => {
    window.PRTSScan?.reset();
    resetRoundSync();
    dispatch({ type: 'newMatch' });
    setResetPrompt(false);
  };

  useEffect(() => {
    try { localStorage.setItem(MOBILE_SESSION_KEY, JSON.stringify(session)); setStorageError(false); }
    catch { setStorageError(true); }
  }, [session]);
  useEffect(() => {
    try { localStorage.setItem(MOBILE_FAVORITES_KEY, JSON.stringify(favorites)); } catch {}
  }, [favorites]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [session.step, session.compId]);

  // 悬浮窗按需获取输入焦点：仅在聚焦输入框时弹出软键盘，平时保持 FLAG_NOT_FOCUSABLE 不抢游戏触控
  useEffect(() => {
    if (!overlay || !window.PRTSOverlay?.setFocusable) return;
    let blurTimer: number | null = null;
    const isTextInput = (el: EventTarget | null) =>
      el instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button'].includes(el.type)
      || el instanceof HTMLTextAreaElement;
    const onFocusIn = (ev: FocusEvent) => {
      if (isTextInput(ev.target)) {
        if (blurTimer !== null) { window.clearTimeout(blurTimer); blurTimer = null; }
        window.PRTSOverlay?.setFocusable?.(true);
      }
    };
    const onFocusOut = () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(() => {
        blurTimer = null;
        if (!isTextInput(document.activeElement)) {
          window.PRTSOverlay?.setFocusable?.(false);
        }
      }, 90);
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      window.PRTSOverlay?.setFocusable?.(false);
    };
  }, [overlay]);

  // 悬浮窗从球/条重新展开或页面恢复可见时同步实局回合与解除连续性死锁；监听战术迷你条的 ◀ ▶ 回合步进
  useEffect(() => {
    const syncNativeWakeRound = (detail?: unknown) => {
      roundSyncProgress.current.synchronized = false;
      roundSyncProgress.current.handled = '';
      roundSyncProgress.current.pending = null;
      const bestRound = readBestNativeLiveRound(detail);
      if (bestRound !== null && bestRound >= 1) {
        dispatch({ type: 'round', round: bestRound });
      }
    };
    const onExpanded = (ev: Event) => {
      setImage(null);
      syncNativeWakeRound((ev as CustomEvent).detail);
    };
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        syncNativeWakeRound();
      }
    };
    const onStripRound = (ev: Event) => {
      const next = Number((ev as CustomEvent).detail);
      if (!Number.isFinite(next) || next < 1 || next > 15) return;
      const targetRound = Math.trunc(next);
      try {
        const rawRound = window.PRTSRound?.getState?.();
        if (rawRound) {
          const scan = JSON.parse(rawRound) as { status?: string; round?: number };
          if (scan?.status === 'scanning' && typeof scan.round === 'number' && scan.round >= 1) {
            if (targetRound < scan.round) {
              window.PRTSRound?.pause();
            } else {
              window.PRTSRound?.resume();
            }
          } else if (scan?.status === 'paused' && typeof scan.round === 'number' && scan.round >= 1 && targetRound >= scan.round) {
            window.PRTSRound?.resume();
          }
        }
      } catch {}
      dispatch({ type: 'round', round: targetRound });
    };
    window.addEventListener('prts-overlay-expanded', onExpanded);
    window.addEventListener('prts-strip-round', onStripRound);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    return () => {
      window.removeEventListener('prts-overlay-expanded', onExpanded);
      window.removeEventListener('prts-strip-round', onStripRound);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, []);

  const banButtons = (names: readonly string[], group: 'bannedCovenants' | 'bannedOperators') => <div className="m-ban-grid">
    {names.map(name => <button key={name} aria-pressed={session.bans[group].includes(name)}
      className={`m-ban ${session.bans[group].includes(name) ? 'is-banned' : ''}`}
      onClick={() => dispatch({ type: 'ban', group, name })}>
      <span>{name}</span><span className="m-ban-mark">{session.bans[group].includes(name) ? '受限' : group === 'bannedCovenants' && session.scanId && !session.confirmedCovenants?.includes(name) ? '未确认' : '可用'}</span>
    </button>)}
  </div>;

  const guiding = session.step === 'guide' && Boolean(comp);
  if (secondScreenOn && lanSync.lan) {
    return (
      <><MobileHotUpdateControl variant="full" overlay={true} silent /><MobileSecondScreen
        lan={lanSync.lan}
        onDisconnect={lanSync.disconnect}
        onImportReport={handleImportLanReport}
        comps={allComps}
        productMode={lanSync.lan.payload?.product === 'telemetry' ? 'telemetry' : 'full'}
      /></>
    );
  }
  return <div className={`mobile-app ${overlay ? 'is-overlay' : ''}${guiding ? ' is-guiding' : ''}`}>
    <MobileHotUpdateControl
      variant="full"
      overlay={overlay}
      headless
      externalOpenSignal={hotUpdateOpenSignal}
      onSummaryChange={setHotUpdateSummary}
    />
    <header className="m-workbar" hidden={guiding}><strong>{session.step === 'ban' ? '识别与推荐' : session.step === 'plans' ? '选择方案' : session.step === 'report' ? '局内战报与导出' : '随行资料库'}</strong>
      {hotUpdateSummary?.hasUpdate && (
        <button
          type="button"
          className="m-icon-button m-menu-trigger"
          aria-label="发现可用更新"
          title={hotUpdateSummary.label}
          onClick={() => setHotUpdateOpenSignal(n => n + 1)}
        >
          <Download size={16} />
          <span className="m-menu-dot" aria-hidden="true" />
        </button>
      )}
      {overlay && (lanSync.supported || lanHost.supported) && <button className={`m-icon-button m-lan-trigger${(lanSync.lan?.status === 'connected' || lanHost.hostState?.enabled) ? ' is-connected' : ''}`} aria-label="无线副屏与投屏配对" title="无线副屏与投屏配对" onClick={() => setLanModal(true)}><Wifi size={16} /></button>}
      <button className="m-icon-button" aria-label="开始新局" title="开始新局" onClick={() => setResetPrompt(true)}><RotateCcw size={16} /></button>
      <button
        type="button"
        className={`m-workbar-ticket-btn${adminOpenTickets > 0 ? ' has-alert' : ''}`}
        aria-label="工单与意见反馈"
        title="工单与意见反馈"
        onClick={() => setTicketModalOpen(true)}
      >
        <MessageSquareWarning size={14} />
        <span>工单</span>
        {adminOpenTickets > 0 && <span className="m-menu-dot" aria-hidden="true" />}
      </button>
      <button
        type="button"
        className="m-icon-button m-menu-trigger"
        aria-label="打开菜单（主题、账号、工单与帮助）"
        title="菜单"
        onClick={() => setSysMenuOpen(true)}
      >
        <SlidersHorizontal size={16} />
        {(adminOpenTickets > 0 || hotUpdateSummary?.hasUpdate) && <span className="m-menu-dot" aria-hidden="true" />}
      </button>
    </header>
    {storageError && <p role="alert" className="m-warning">本机未能保存进度，关闭前请记下当前回合。</p>}
    <main className={`m-scroll ${session.step === 'guide' ? 'is-guide' : session.step === 'ban' ? 'is-scan' : session.step === 'library' ? 'is-library' : ''}`} ref={scrollRef}>
      {session.step === 'ban' && <div className="m-scan-layout"><section className="m-scan-controls" aria-label="识别与校正">
        <CovenantScanner appliedId={session.scanId} scanner={scanner} />
        <MobileCaptureToggle
          capture={captureSync.capture}
          supported={captureSync.supported}
          onStart={captureSync.start}
          onStop={captureSync.stop}
          onRestart={captureSync.restart}
        />
        {!overlay && <MobileLanPanel
          sharedLan={lanSync.lan}
          onConnect={lanSync.connect}
          onDisconnect={lanSync.disconnect}
          sharedHost={lanHost.hostState}
          hostSupported={lanHost.supported}
          onToggleHost={lanHost.setEnabled}
          onRefreshHostPin={lanHost.refreshPin}
        />}
        <div className="m-ban-result"><div className="m-result-heading"><strong>{session.scanComplete ? '26 项已确认' : session.scanId ? `已确认 ${session.confirmedCovenants?.length || 0}/26` : '本局条件'} · {session.bans.bannedCovenants.length} 项受限</strong><button className="m-text-button" aria-expanded={correcting} onClick={() => setCorrecting(true)}>补录 / 校正</button></div>
          <div className="m-restricted-chips">{session.bans.bannedCovenants.map(name => <button key={name} onClick={() => dispatch({ type: 'ban', group: 'bannedCovenants', name })} aria-label={`将${name}改为可用`}>{name}<X size={12} /></button>)}</div>
        </div>
        {session.scanComplete === false && <p className="m-warning">仍有 {26 - (session.confirmedCovenants?.length || 0)} 项未确认，以下仅为候选，请补录或重新识别。</p>}
        <dialog className="m-correction-dialog" ref={element => { if (!element) return; if (correcting && !element.open) element.showModal(); else if (!correcting && element.open) element.close(); }} onClose={() => setCorrecting(false)} aria-label="核对盟约与干员">
        <header><strong>核对盟约与干员 · {banCount} 项受限</strong><button className="m-icon-button" aria-label="关闭校正" onClick={() => setCorrecting(false)}><X size={16} /></button></header>
        <div className="m-correction-content">
        <div className="m-ban-sections"><section className="m-card"><h2>核心盟约 <small>10</small></h2>{banButtons(ALL_CORE_COVENANT_NAMES, 'bannedCovenants')}</section>
        <section className="m-card"><h2>附加盟约 <small>16</small></h2>{banButtons(ALL_SUB_COVENANT_NAMES, 'bannedCovenants')}<p className="m-footnote">附加盟约被 Ban 时仍需核对存活干员与转职，推荐会保留可调整的方案。</p></section>
        </div>
        <details className="m-card"><summary>核心干员 <span>{session.bans.bannedOperators.length} 项已禁</span><ChevronDown size={16} /></summary>
          <input className="m-input" aria-label="搜索核心干员" placeholder="搜索干员 / 拼音 / 黑话" value={operatorQuery} onChange={e => setOperatorQuery(e.target.value)} />
          {banButtons(
            (operatorQuery.trim()
              ? BAN_SENSITIVE_OPERATORS.filter(op => matchesOperatorQuery(buildOperatorSearchIndex(op.name, ''), operatorQuery))
              : BAN_SENSITIVE_OPERATORS
            ).map(op => op.name),
            'bannedOperators'
          )}
        </details>
        {banCount > 0 && <button className="m-text-button" onClick={() => { window.PRTSScan?.reset(); dispatch({ type: 'clearBans' }); }}>清空 Ban 选择</button>}
        </div></dialog>
        </section><section className="m-recommendations" aria-label="本局推荐方案">
        <div className="m-quick-plans">{available.slice(0, 2).map(({ comp: item, statusLabel, blockedReasons }, index) => {
          const isFav = favSet.has(item.id);
          return <div key={item.id} className={`m-quick-plan-row ${index === 0 ? 'is-first' : ''}${isFav ? ' is-fav' : ''}`}>
            <button className="m-quick-plan" onClick={() => dispatch({ type: 'choose', id: item.id })}>
              <span className={`m-quick-rank${isFav ? ' is-fav' : ''}`}>{isFav ? '★收藏' : session.scanComplete ? (index === 0 ? '首选' : '备选') : '候选'}</span>
              <span><strong title={item.title}>{item.title}</strong><StrategyBadge text={item.strategist} /><small>{summarizeBlockedReasons(blockedReasons, statusLabel)} · {item.difficulty}</small></span>
              <ArrowRight size={17} />
            </button>
            <button type="button" className={`m-star-btn${isFav ? ' is-active' : ''}`} aria-pressed={isFav} aria-label={isFav ? `取消收藏 ${item.title}` : `收藏 ${item.title}`} title={isFav ? '取消收藏' : '收藏并置顶'} onClick={() => toggleFavorite(item.id)}>
              <Star size={14} fill={isFav ? 'currentColor' : 'none'} />
            </button>
          </div>;
        })}</div>
        {available.length === 0 && <p className="m-notice">当前条件没有可用方案，可校正条件或查看全部方案中的受限说明。</p>}
        <button className="m-text-button m-wide" onClick={() => dispatch({ type: 'step', step: 'plans' })}>查看全部方案 · {available.length} 套候选 <ArrowRight size={16} /></button>
        </section></div>}

      {session.step === 'plans' && <>
        <div className="m-plans-source-row">
          <div className="m-season-seg" role="group" aria-label="阵容版本序列">
            <button type="button" className={seasonFilter === 'v1' ? 'is-active' : ''} onClick={() => setSeasonFilter('v1')}>序列 I</button>
            <button type="button" className={seasonFilter === 'v0' ? 'is-active' : ''} onClick={() => setSeasonFilter('v0')}>序列 0</button>
          </div>
          <div className="m-season-seg" role="group" aria-label="阵容来源">
            <button type="button" className={sourceFilter === 'online' ? 'is-active' : ''} onClick={() => setSourceFilter('online')}>线上</button>
            <button type="button" className={sourceFilter === 'local' ? 'is-active' : ''} onClick={() => setSourceFilter('local')}>本地</button>
          </div>
          <button
            type="button"
            className="m-share-btn"
            onClick={() => { setShareError(''); setShareModalOpen(true); }}
          >
            <Import size={13} />
            <span>分享码</span>
          </button>
        </div>
        <div className="m-plans-compact-bar">
          <button className="m-compact-back" onClick={() => dispatch({ type: 'step', step: 'ban' })}><ArrowLeft size={13} /> 校正({banCount}禁)</button>
          <span className="m-compact-count">可用 {filtered.length} 套</span>
          <div className="m-chips m-chips-compact" aria-label="阵容难度">
            {([
              ['全部', '全部'],
              ['已收藏', favorites.length > 0 ? `★${favorites.length}` : '★收藏'],
              ['新手轮椅', '新手'],
              ['进阶公式', '进阶'],
              ['高难上限', '高难'],
            ] as const).map(([key, label]) => (
              <button key={key} aria-pressed={difficulty === key} onClick={() => setDifficulty(key)}>{label}</button>
            ))}
          </div>
        </div>
        {session.scanComplete === false && <p className="m-warning">本次盟约尚未读全，以下为候选方案。</p>}
        {plazaSyncError && sourceFilter === 'online' && filtered.length > 0 && (
          <div className="m-warning" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span>线上刷新失败：{plazaSyncError}</span>
            <button type="button" className="m-text-button" disabled={plazaSyncing} onClick={() => void refreshPlaza(false)}>
              {plazaSyncing ? '重试中…' : '重试'}
            </button>
          </div>
        )}
        {filtered.length === 0 && (
          sourceFilter === 'online' && plazaSyncError ? (
            <div className="m-card" role="alert">
              <h2>无法连接社区广场</h2>
              <p>{plazaSyncError}</p>
              <div className="m-two-buttons" style={{ marginTop: 8 }}>
                <button type="button" className="m-primary" disabled={plazaSyncing} onClick={() => void refreshPlaza(false)}>
                  {plazaSyncing ? '正在重连…' : '重试同步'}
                </button>
                <button type="button" className="m-secondary" onClick={() => { setSeasonFilter('v0'); setSourceFilter('local'); setDifficulty('全部'); }}>
                  查看序列 0 公式
                </button>
              </div>
            </div>
          ) : (
          <div className="m-card">
            <h2>{difficulty === '已收藏' ? '还没有可用的收藏阵容' : sourceFilter === 'online' ? '当前筛选暂无线上下发阵容' : '当前版本本地暂无阵容'}</h2>
            <p>{difficulty === '已收藏' ? '点击任意方案右上角星标即可收藏并置顶。' : '可切换「序列 0 / 本地」查看经典 40 套官方公式，或直接导入分享码。'}</p>
            <div className="m-two-buttons" style={{ marginTop: 8 }}>
              <button type="button" className="m-secondary" onClick={() => { setSeasonFilter('v0'); setSourceFilter('local'); setDifficulty('全部'); }}>
                查看序列 0 公式
              </button>
              <button type="button" className="m-primary" onClick={() => { setShareError(''); setShareModalOpen(true); }}>
                导入分享码
              </button>
            </div>
          </div>
          )
        )}
        <div className="m-plan-grid m-plan-grid-compact">{filtered.map(({ comp: item, score, statusLabel, blockedReasons, pivotAdvice }, index) => {
          const mainPhase = getRecommendedPaceForRound(item, 15).activePhaseName;
          const previewOps = item.phases.find(phase => phase.phaseName === mainPhase)?.fieldOperators || [];
          const isFav = favSet.has(item.id);
          const resumedRound = session.rounds[item.id];
          return <article
            className={`m-card m-plan m-plan-compact${isFav ? ' is-fav' : ''}${session.compId === item.id ? ' is-selected' : ''}`}
            key={item.id}
            onClick={(ev) => {
              if ((ev.target as HTMLElement).closest('button,details,summary')) return;
              dispatch({ type: 'choose', id: item.id });
            }}
          >
            <div className="m-plan-toprow">
              <span className="m-plan-rank">{String(index + 1).padStart(2, '0')}</span>
              <h2 className="m-plan-title" title={item.title}>{item.title}</h2>
              <strong className="m-plan-score">{score}</strong>
              <button type="button" className={`m-star-btn m-star-sm${isFav ? ' is-active' : ''}`} aria-pressed={isFav} aria-label={isFav ? `取消收藏 ${item.title}` : `收藏 ${item.title}`} title={isFav ? '取消收藏' : '收藏并置顶'} onClick={() => toggleFavorite(item.id)}>
                <Star size={12} fill={isFav ? 'currentColor' : 'none'} />
              </button>
              <button type="button" className="m-plan-go" aria-label={`选择方案 ${item.title}`} onClick={() => dispatch({ type: 'choose', id: item.id })}>
                {resumedRound ? `R${resumedRound}` : '跟打'}<ArrowRight size={12} />
              </button>
            </div>
            <div className="m-plan-subrow">
              <StrategyBadge text={item.strategist} />
              <span className="m-plan-diff">{item.difficulty}</span>
              <div className="m-tags m-tags-compact">{item.covenants.map(cov => <span key={cov}>{cov}</span>)}</div>
            </div>
            <div className="m-plan-avatars m-plan-avatars-compact" aria-label="主阵容预览">
              {previewOps.map((op, i) => <OperatorAvatar key={`${op.name}-${i}`} name={op.name} tier={op.tier} size="sm" eager={index < 8} />)}
            </div>
            {blockedReasons.length > 0 && <details className="m-notice m-notice-compact"><summary>{summarizeBlockedReasons(blockedReasons, statusLabel)}</summary><ul>{blockedReasons.map(line => <li key={line}>{line}</li>)}</ul><p>{pivotAdvice}</p></details>}
          </article>;
        })}</div>
        {blocked.length > 0 && <details className="m-card m-blocked-fold"><summary>受限方案 <span>{blocked.length} 套</span><ChevronDown size={15} /></summary>{blocked.map(item => <div className="m-blocked" key={item.comp.id}><h3>{item.comp.title}</h3><ul>{item.blockedReasons.map(line => <li key={line}>{line}</li>)}</ul><p>{item.pivotAdvice}</p><button className="m-secondary m-wide" onClick={() => dispatch({ type: 'choose', id: item.comp.id })}>查看攻略与限制</button></div>)}</details>}
      </>}

      {session.step === 'guide' && !comp && (
        <div className="m-card" style={{ marginTop: 8 }}>
          <h2>正在载入方案数据…</h2>
          <p className="m-muted">若该线上方案已被作者删除或尚未同步完成，可返回列表重新选择。</p>
          <button type="button" className="m-primary m-wide" style={{ marginTop: 8 }} onClick={() => dispatch({ type: 'step', step: 'plans' })}>
            返回选择方案
          </button>
        </div>
      )}
      {guiding && comp && <>
        {!overlay && <MobileLanPanel
          sharedLan={lanSync.lan}
          onConnect={lanSync.connect}
          onDisconnect={lanSync.disconnect}
          sharedHost={lanHost.hostState}
          hostSupported={lanHost.supported}
          onToggleHost={lanHost.setEnabled}
          onRefreshHostPin={lanHost.refreshPin}
        />}
        <MobileGuide
          comp={comp}
          round={round}
          bans={session.bans}
          ownedMap={session.ownedOperators?.[comp.id] || {}}
          liveCapture={captureSync.capture}
          roundSyncProgress={roundSyncProgress}
          onRound={value => dispatch({ type: 'round', round: value })}
          onToggleOwned={name => dispatch({ type: 'toggleOwned', compId: comp.id, name })}
          onClearOwned={() => dispatch({ type: 'clearOwned', compId: comp.id })}
          onBack={() => dispatch({ type: 'step', step: 'plans' })}
          onOpenImage={openImage}
          plazaSession={plazaSession}
          onRequireAuth={hint => setAuthModalState({ open: true, hint })}
        />
      </>}
      {session.step === 'report' && (() => {
        const cap = captureSync.capture;
        const capRound = Math.max(1, Math.min(15, cap?.round || round || 1));
        const capRounds = cap?.rounds ?? [];
        const effRound = reportCum ? 0 : Math.max(1, Math.min(capRound, reportRound));
        const baseSeats = cap?.seats ?? [];
        const dispSeats = reportCum || baseSeats.length === 0
          ? baseSeats
          : baseSeats.map(s => {
              const cell = capRounds.find(r => r.round === effRound)?.seats.find(c => c.seat === s.seat);
              return {
                ...s,
                leaked: cell?.leaked ?? 0,
                assisted: cell?.assisted ?? 0,
                covered: cell?.covered ?? 0,
                escaped: cell?.escaped ?? 0,
              };
            });
        const maxM = Math.max(1, ...dispSeats.map(s => Math.max(s.leaked, s.assisted)));
        const curRec = capRounds.find(r => r.round === effRound);
        const totLeak = reportCum ? (cap?.leak?.cumLeaks ?? cap?.leak?.totalLeaks ?? 0) : (curRec?.totalLeaks ?? 0);
        const totAssist = reportCum ? (cap?.leak?.cumAssisted ?? cap?.leak?.assistKills ?? 0) : (curRec?.totalAssisted ?? 0);
        const totEsc = reportCum ? (cap?.leak?.cumEscaped ?? cap?.leak?.uncoveredLeaks ?? 0) : (curRec?.totalEscaped ?? 0);
        const leakEnemies = resolveMobileLeakEnemies(cap, reportCum, effRound, capRound);
        const nextTwoWaves = resolveMobileNextTwoWaves(cap, capRound);
        const boss = cap?.boss;
        return (
          <div className="mlite-full-brand" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <MobileCaptureToggle
              capture={cap}
              supported={captureSync.supported}
              onStart={captureSync.start}
              onStop={captureSync.stop}
              onRestart={captureSync.restart}
            />
            {dispSeats.length > 0 && (
              <>
                <div className="mlite-scope-bar">
                  <div className="mlite-scope-left">
                    <div className="mlite-seg" role="group" aria-label="统计范围">
                      <button type="button" className={reportCum ? 'is-active' : ''} onClick={() => setReportCum(true)}>累计</button>
                      <button type="button" className={!reportCum ? 'is-active-round' : ''} onClick={() => { setReportCum(false); setReportRound(capRound); }}>单回合</button>
                    </div>
                    <div className="mlite-stepper">
                      <button type="button" aria-label="上一回合" onClick={() => { if (reportCum) { setReportCum(false); setReportRound(capRound); } else setReportRound(p => Math.max(1, p - 1)); }}><ChevronLeft size={12} /></button>
                      <span>{reportCum ? `R1-${String(capRound).padStart(2, '0')}` : `R${String(effRound).padStart(2, '0')}`}</span>
                      <button type="button" aria-label="下一回合" onClick={() => { if (reportCum) { setReportCum(false); setReportRound(capRound); } else setReportRound(p => Math.min(capRound, p + 1)); }}><ChevronRight size={12} /></button>
                    </div>
                  </div>
                  <div className="mlite-top-pills">
                    <span className={`mlite-pill${totLeak > 0 ? ' is-leak' : ''}`}>漏 {totLeak}</span>
                    <span className={`mlite-pill${totAssist > 0 ? ' is-assist' : ''}`}>兜 {totAssist}</span>
                    <span className={`mlite-pill${totEsc > 0 ? ' is-escape' : ''}`}>{totEsc > 0 ? `逃 ${totEsc}` : '零逃'}</span>
                  </div>
                </div>
                <MobileSeatCards seats={dispSeats} maxMetric={maxM} />
              </>
            )}
            <MobileLeakEnemiesPanel
              enemies={leakEnemies}
              cumulative={reportCum}
              effectiveRound={effRound}
              iconClassName="m-enemy-icon"
            />
            {(nextTwoWaves.length > 0 || Boolean(cap?.running)) && (
              <MobileNextWavesPanel
                waves={nextTwoWaves}
                totalWavesCount={cap?.allWaves?.length ?? 0}
                emptyText={cap?.running ? '等待服务端同步下两波出怪清单…' : undefined}
                waveIconSize={15}
                iconClassName="m-enemy-icon"
              />
            )}
            <MobileBossRankCard boss={boss} brand="full" iconClassName="m-enemy-icon" />
            {dispSeats.length > 0 && capRounds.length > 0 && (
              <section className="mlite-panel" aria-label="本局回合漏兜矩阵">
                <div className="mlite-panel-head">
                  <span>// 本局 R01–R{String(capRound).padStart(2, '0')} 回合漏兜矩阵</span>
                  <span style={{ color: '#94a3b8', fontWeight: 600 }}>漏{cap?.leak?.cumLeaks ?? 0} · 兜{cap?.leak?.cumAssisted ?? 0} · 逃{cap?.leak?.cumEscaped ?? 0}</span>
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table className="mlite-matrix-table">
                    <thead>
                      <tr>
                        <th style={{ textAlign: 'left' }}>回合</th>
                        {baseSeats.map(s => (
                          <th key={s.seat} style={{ color: s.isSelf ? '#ffe600' : undefined }}>{s.isSelf ? '我·' : ''}{s.name.slice(0, 5)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[...capRounds].reverse().map(r => (
                        <tr key={r.round}>
                          <td style={{ textAlign: 'left', fontWeight: 800, color: r.totalEscaped > 0 ? '#ff8080' : '#cbd5e1' }}>R{String(r.round).padStart(2, '0')}</td>
                          {r.seats.map(cell => (
                            <td key={cell.seat}>
                              {cell.assisted === 0 && cell.leaked === 0 ? (
                                <span style={{ color: '#475569' }}>0</span>
                              ) : (
                                <span style={{ display: 'inline-flex', gap: 4, justifyContent: 'center' }}>
                                  {cell.assisted > 0 && <b style={{ color: '#67e8f9' }}>兜+{cell.assisted}</b>}
                                  {cell.leaked > 0 && <b style={{ color: cell.escaped > 0 ? '#ff8080' : '#fbbf24' }}>漏{cell.leaked}{cell.escaped > 0 ? `(逃${cell.escaped})` : ''}</b>}
                                </span>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
            <MatchReport />
          </div>
        );
      })()}
      {libraryVisited && (
        <div className="m-library-keepalive" hidden={session.step !== 'library'}>
          <MobileReference bans={session.bans} onOpenImage={openImage} />
        </div>
      )}
    </main>
    {guiding && <div className="m-round-controls"><button className="m-secondary chamfer-box" aria-label="上一回合" disabled={round <= 1} onClick={() => manualRound(round - 1)}><ArrowLeft size={17} /><span>上一回合</span></button><button className="m-primary chamfer-box" aria-label="下一回合" disabled={round >= 15} onClick={() => manualRound(round + 1)}><span>{round === 15 ? '已到终盘' : '下一回合'}</span><ArrowRight size={17} /></button></div>}
    <nav className="m-bottom-nav" aria-label="手机导航">{([
      ['ban', '识别', ShieldBan], ['plans', '方案', Crosshair], ['guide', '跟进', Check], ['report', '战报', Activity], ['library', '资料', BookOpen],
    ] as const).map(([step, title, Icon]) => (
      <button
        key={step}
        aria-current={session.step === step ? 'page' : undefined}
        onClick={() => {
          if (step === 'guide' && !session.compId) {
            const fallbackId = filtered[0]?.comp.id || available[0]?.comp.id || ranked[0]?.comp.id;
            if (fallbackId) {
              dispatch({ type: 'choose', id: fallbackId });
              return;
            }
          }
          dispatch({ type: 'step', step });
        }}
      >
        <Icon size={19} /><span>{title}</span>
      </button>
    ))}</nav>
    {help && <div className="m-modal-backdrop" onClick={() => setHelp(false)}><section className="m-confirm" role="dialog" aria-modal="true" aria-label="使用帮助" onClick={e => e.stopPropagation()}><button className="m-icon-button m-close" aria-label="关闭帮助" onClick={() => setHelp(false)}><X size={18} /></button><h2>识别 → 选方案 → 跟进</h2><p><b>本机实时抓包（免 Root）</b>：开启后仅旁路解析明日方舟对局 TCP 帧，自动同步本局 Ban、回合、<b>下回合出怪种类</b>与<b>实时漏怪/协防兜底数</b>（与系统梯子/加速器互斥，不点开启则保持纯离线模式）。</p><p><b>悬浮球快捷手势</b>：单击展开侧栏、双击一键扫盟约、长按切换顶部战术迷你条；迷你条支持 2~3 行完整显示不截断，点正文可一键折叠，右上角可随时切「兜底」查看应急止损。</p><p><b>核心打卡与分享码</b>：点击干员角标打卡（<b>✓ 已到手 / ★ 已精锐</b>）同步缺卡清单；支持一键导入 <b>PRTS#</b> 超短分享码直达跟打；常用阵容可点星标收藏置顶。</p></section></div>}
    {sysMenuOpen && (
      <div className="m-modal-backdrop" onClick={() => setSysMenuOpen(false)}>
        <section className="m-sysmenu-card" role="dialog" aria-modal="true" aria-label="系统与账号菜单" onClick={e => e.stopPropagation()}>
          <div className="m-sysmenu-head">
            <h2>终端菜单</h2>
            <button type="button" className="m-icon-button" aria-label="关闭菜单" onClick={() => setSysMenuOpen(false)}><X size={16} /></button>
          </div>
          <button
            type="button"
            className="m-sysmenu-account"
            onClick={() => { setSysMenuOpen(false); setAuthModalState({ open: true }); }}
          >
            <span className="m-sysmenu-avatar"><User size={16} /></span>
            <span className="m-sysmenu-account-meta">
              <strong>{plazaSession ? plazaSession.user.nickname : '登录 / 注册社区账号'}</strong>
              <small>{plazaSession ? plazaSession.user.email : '登录后可提交反馈工单、发表阵容评论'}</small>
            </span>
          </button>
          <div className="m-sysmenu-theme-row">
            <span className="m-sysmenu-row-label"><Palette size={14} /><span>界面主题</span></span>
            <div className="m-sysmenu-theme-seg" role="group" aria-label="主题切换">
              <button type="button" className={themeId === 'endfield' ? 'is-active' : ''} onClick={() => handleSelectTheme('endfield')}>工业黑金</button>
              <button type="button" className={themeId === 'closure' ? 'is-active is-closure' : ''} onClick={() => handleSelectTheme('closure')}>可露希尔</button>
            </div>
          </div>
          <div className="m-sysmenu-list">
            <button type="button" className="m-sysmenu-item" onClick={() => { setSysMenuOpen(false); setTicketModalOpen(true); }}>
              <MessageSquarePlus size={15} />
              <span className="m-sysmenu-item-text">工单与意见反馈</span>
              {adminOpenTickets > 0 ? <span className="m-sysmenu-badge is-alert">{adminOpenTickets} 待处理</span> : <span className="m-sysmenu-badge">截图 / 视频</span>}
            </button>
            {(lanSync.supported || lanHost.supported) && (
              <button type="button" className="m-sysmenu-item" onClick={() => { setSysMenuOpen(false); setLanModal(true); }}>
                <Wifi size={15} />
                <span className="m-sysmenu-item-text">无线 / USB 副屏与投屏</span>
                <span className="m-sysmenu-badge">{lanSync.lan?.status === 'connected' ? '已连接' : lanHost.hostState?.enabled ? `广播中(${lanHost.hostState.peerCount})` : '配对'}</span>
              </button>
            )}
            {window.PRTSUpdate && (
              <button type="button" className="m-sysmenu-item" onClick={() => { setSysMenuOpen(false); setHotUpdateOpenSignal(n => n + 1); }}>
                <Download size={15} />
                <span className="m-sysmenu-item-text">版本与热更新</span>
                <span className={`m-sysmenu-badge${hotUpdateSummary?.hasUpdate ? ' is-alert' : ''}`}>{hotUpdateSummary?.label || '检查更新'}</span>
              </button>
            )}
            <button type="button" className="m-sysmenu-item" onClick={() => { setSysMenuOpen(false); setHelp(true); }}>
              <CircleHelp size={15} />
              <span className="m-sysmenu-item-text">使用帮助</span>
            </button>
          </div>
        </section>
      </div>
    )}
    {shareModalOpen && (
      <div className="m-modal-backdrop" onClick={() => setShareModalOpen(false)}>
        <section className="m-sysmenu-card" role="dialog" aria-modal="true" aria-label="导入阵容分享码" onClick={e => e.stopPropagation()}>
          <div className="m-sysmenu-head">
            <h2>导入阵容分享码</h2>
            <button type="button" className="m-icon-button" aria-label="关闭" onClick={() => setShareModalOpen(false)}><X size={16} /></button>
          </div>
          <p className="m-muted" style={{ margin: 0, fontSize: 12 }}>支持粘贴 13 字超短码（PRTS#XXXXXXXX）或离线长码（PRTS1-），导入后立即跟打。</p>
          <textarea
            className="m-share-textarea"
            placeholder="粘贴分享码，例如 PRTS#PHX8JRLZ"
            value={shareInput}
            onChange={e => setShareInput(e.target.value)}
          />
          {shareError && <p role="alert" style={{ color: '#fca5a5', fontSize: 12, margin: 0 }}>{shareError}</p>}
          <div className="m-two-buttons" style={{ margin: 0 }}>
            <button type="button" className="m-secondary" onClick={() => setShareModalOpen(false)}>取消</button>
            <button type="button" className="m-primary" disabled={shareBusy || !shareInput.trim()} onClick={() => void handleImportShareCode()}>
              {shareBusy ? '解析中…' : '导入并跟打'}
            </button>
          </div>
        </section>
      </div>
    )}
    {lanModal && <div className="m-modal-backdrop" onClick={() => setLanModal(false)}><section className="m-confirm m-lan-modal" role="dialog" aria-modal="true" aria-label="无线副屏配对" onClick={e => e.stopPropagation()}><button className="m-icon-button m-close" aria-label="关闭无线副屏设置" onClick={() => setLanModal(false)}><X size={18} /></button><h2>无线 / USB 副屏与平板投屏</h2><MobileLanPanel sharedLan={lanSync.lan} onConnect={lanSync.connect} onDisconnect={lanSync.disconnect} sharedHost={lanHost.hostState} hostSupported={lanHost.supported} onToggleHost={lanHost.setEnabled} onRefreshHostPin={lanHost.refreshPin} /></section></div>}
    {resetPrompt && <div className="m-modal-backdrop"><section className="m-confirm" role="dialog" aria-modal="true" aria-label="开始新局"><h2>开始新的一局？</h2><p>将清空本局 Ban、已抓干员打卡与各方案回合进度（收藏阵容会保留）。</p><div className="m-two-buttons"><button className="m-secondary" onClick={() => setResetPrompt(false)}>继续本局</button><button className="m-primary" onClick={startNewMatch}>开始新局</button></div></section></div>}
    {image && <section className="m-image-modal" role="dialog" aria-modal="true" aria-label={image.title}><header><button className="m-icon-button" aria-label="关闭原图" onClick={() => setImage(null)}><X /></button><strong>{image.title}</strong><button className="m-secondary" onClick={() => setZoom(zoom >= 250 ? 100 : zoom + 50)}>{zoom}%</button></header><div className="m-image-scroll"><img src={image.url} alt={image.title} style={{ width: `${zoom}%`, maxWidth: 'none' }} /></div><p>拖动查看长图 · 点击比例放大 · 支持双指缩放</p></section>}
    <PlazaAuthModal
      open={authModalState.open}
      session={plazaSession}
      hint={authModalState.hint}
      onSessionChange={next => {
        setPlazaSession(next);
        void refreshPlaza(true, next?.token ?? null);
      }}
      onClose={() => setAuthModalState({ open: false })}
    />
    <FeedbackTicketModal
      open={ticketModalOpen}
      session={plazaSession}
      activeTheme={themeId}
      onClose={() => setTicketModalOpen(false)}
      onRequireAuth={hint => setAuthModalState({ open: true, hint })}
      onOpenImage={openImage}
      onAdminOpenCountChange={setAdminOpenTickets}
    />
  </div>;
}
