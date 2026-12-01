// 青逝痕 Tenkinoko 制作
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Heart,
  Monitor,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  Star,
  Upload,
  User,
  Wrench,
} from 'lucide-react';
import {
  ALL_CORE_COVENANT_NAMES,
  ALL_SUB_COVENANT_NAMES,
  META_COMPS,
  type MetaCompGuide,
} from '../data/strongholdData';
import { getActiveSeasonCatalog, subscribeSeasonCatalog } from '../data/seasonCatalog';
import { rankCompsByBanState, getRecommendedPaceForRound, type BanPickState } from '../utils/tacticalLogic';
import {
  filterAndSortEvaluations,
  loadFavoriteCompIds,
  resolveCompSourceKind,
  toggleFavoriteCompId,
  type CompSortMode,
} from '../desktop/compFavorites';
import {
  metaCompGuideToWorkshopLineup,
  workshopLineupToMetaCompGuide,
  type WorkshopFormation,
  type WorkshopLineup,
} from '../desktop/lineupWorkshopModel';
import { loadSavedWorkshopLineups, parseImportedWorkshopLineupJson, upsertSavedWorkshopLineup } from '../desktop/lineupWorkshopStorage';
import { decodeLineupShareCode, encodeLineupShareCode, formatShareCodeMessage, isShareCodeInput } from '../shared/lineupShareCode';
import { renderLineupInfographic } from '../desktop/lineupInfographic';
import { useResolvedLineupImage } from '../desktop/lineupImageStore';
import { OperatorAvatar } from '../components/OperatorAvatar';
import { StrategyBadge } from '../components/StrategyBadge';
import { summarizeBlockedReasons } from '../components/guidePresentation';
import { DesktopCompGuide } from '../desktop/DesktopCompGuide';
import { DesktopDialog } from '../desktop/DesktopDialog';
import { ImageLightboxModal } from '../components/ImageLightboxModal';
import { PlazaAuthModal } from '../components/PlazaAuthModal';
import { CompCommentsPanel } from '../components/CompCommentsPanel';
import { DerivedText } from '../components/DerivedText';
import {
  fetchMe,
  fetchPlazaCompDetail,
  loadStoredPlazaSession,
  PlazaApiError,
  saveStoredPlazaSession,
  votePlazaComp,
  type PlazaCompRecord,
  type PlazaSession,
} from '../shared/plazaApi';
import {
  applyLocalPlazaCommentCount,
  applyLocalPlazaCompDelete,
  applyLocalPlazaCompUpsert,
  applyLocalPlazaVotePatch,
  buildPlazaGuidesAndMaps,
  EMPTY_PLAZA_CACHE,
  loadCachedPlazaState,
  saveCachedPlazaState,
  syncPlazaCacheIncremental,
  type PlazaCacheState,
} from '../shared/plazaSyncStore';

const LineupWorkshopView = lazy(() => import('../desktop/LineupWorkshopView'));
const DOWNLOAD_CLIENT_URL = 'https://github.com/Tenkinoko-Hen/prts-stronghold/releases/latest';

type PlazaRoute =
  | { view: 'plaza' }
  | { view: 'comp'; compId: string }
  | { view: 'workshop'; editLineupId?: string };

function parsePlazaRoute(pathname: string, search: string): PlazaRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const compMatch = /^\/comp\/([^/]+)$/.exec(clean);
  if (compMatch) {
    return { view: 'comp', compId: decodeURIComponent(compMatch[1]) };
  }
  if (clean === '/workshop') {
    const edit = new URLSearchParams(search).get('edit') || undefined;
    return { view: 'workshop', editLineupId: edit };
  }
  return { view: 'plaza' };
}

function useIsDesktopViewport(breakpoint = 960): boolean {
  const [wide, setWide] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth >= breakpoint));
  useEffect(() => {
    const onResize = () => setWide(window.innerWidth >= breakpoint);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [breakpoint]);
  return wide;
}

function MobileCompDetailView({
  comp,
  bans,
  round,
  onRound,
  onBack,
  onOpenImage,
  onCopyShareCode,
  isFavorite,
  onToggleFavorite,
  isLiked,
  onToggleLike,
  plazaSession,
  onRequireAuth,
  onCommentCountChange,
}: {
  comp: MetaCompGuide;
  bans: BanPickState;
  round: number;
  onRound(round: number): void;
  onBack(): void;
  onOpenImage(url: string, title: string): void;
  onCopyShareCode(): void;
  isFavorite: boolean;
  onToggleFavorite(): void;
  isLiked: boolean;
  onToggleLike(): void;
  plazaSession: PlazaSession | null;
  onRequireAuth(hint?: string): void;
  onCommentCountChange(compId: string, count: number): void;
}) {
  const pace = getRecommendedPaceForRound(comp, round);
  const autoIndex = Math.max(0, comp.phases.findIndex(p => p.phaseName === pace.activePhaseName));
  const [phaseIdx, setPhaseIdx] = useState<number | null>(null);
  const activePhase = comp.phases[phaseIdx ?? autoIndex] ?? comp.phases[0];
  const resolvedImg = useResolvedLineupImage(comp.imageUrl);
  const [generatedImg, setGeneratedImg] = useState('');
  const [genBusy, setGenBusy] = useState(false);

  useEffect(() => {
    setPhaseIdx(null);
    setGeneratedImg('');
  }, [comp.id]);

  const effectiveImg = resolvedImg || generatedImg;
  const handleGen = async () => {
    if (genBusy) return;
    setGenBusy(true);
    try {
      const rendered = await renderLineupInfographic(metaCompGuideToWorkshopLineup(comp));
      setGeneratedImg(rendered.previewDataUrl);
    } finally {
      setGenBusy(false);
    }
  };

  return (
    <div className="wp-mobile-detail">
      <div className="wp-mobile-detail-bar">
        <button type="button" className="d-button d-small" onClick={onBack}>
          <ArrowLeft size={14} />返回广场
        </button>
        <div className="wp-mobile-detail-actions">
          <button
            type="button"
            className={`d-button d-small d-like-header-btn${isLiked ? ' is-liked' : ''}`}
            onClick={onToggleLike}
          >
            <Heart size={13} fill={isLiked ? 'currentColor' : 'none'} />
            <span>{comp.likeCount ?? 0}</span>
          </button>
          <button
            type="button"
            className={`d-button d-small d-fav-header-btn${isFavorite ? ' is-fav' : ''}`}
            onClick={onToggleFavorite}
          >
            <Star size={13} fill={isFavorite ? 'currentColor' : 'none'} />
          </button>
          <button type="button" className="d-button d-small" onClick={onCopyShareCode}>
            <Share2 size={13} />分享码
          </button>
        </div>
      </div>

      <section className="d-panel wp-mobile-card">
        <div className="wp-mobile-head">
          <span className="wp-badge">{comp.difficulty}</span>
          {comp.authorNickname && <span className="d-muted">@{comp.authorNickname}</span>}
          <StrategyBadge text={comp.strategist} />
        </div>
        <h1 className="wp-mobile-title">{comp.title}</h1>
        <p className="wp-mobile-sub">{comp.subtitle}</p>
        <div className="d-tags">
          {comp.covenants.map(cov => (
            <span key={cov} className={bans.bannedCovenants.some(b => cov.includes(b)) ? 'is-hit' : ''}>{cov}</span>
          ))}
        </div>
      </section>

      <section className="d-panel wp-mobile-card">
        <div className="wp-mobile-round-head">
          <strong>R{round} / 15 · 推荐 {pace.recommendedTier} 本</strong>
          <div className="d-inline">
            <button type="button" className="d-icon" disabled={round <= 1} onClick={() => onRound(round - 1)}><ChevronLeft size={15} /></button>
            <button type="button" className="d-icon" disabled={round >= 15} onClick={() => onRound(round + 1)}><ChevronRight size={15} /></button>
          </div>
        </div>
        <p className="wp-mobile-round-action"><DerivedText text={pace.currentAction || comp.strategistTip} /></p>
        <div className="wp-mobile-rounds">
          {Array.from({ length: 15 }, (_, i) => i + 1).map(r => (
            <button key={r} type="button" aria-pressed={r === round} onClick={() => onRound(r)}>R{r}</button>
          ))}
        </div>
      </section>

      <section className="d-panel wp-mobile-card">
        <div className="wp-mobile-phase-tabs">
          {comp.phases.map((p, i) => (
            <button
              key={p.phaseName}
              type="button"
              aria-pressed={(phaseIdx ?? autoIndex) === i}
              onClick={() => setPhaseIdx(i)}
            >
              {i + 1} · {p.rounds}
            </button>
          ))}
        </div>
        <h2 className="wp-mobile-sec-title">{activePhase.phaseName} <small>{activePhase.shopTier}</small></h2>
        <div className="wp-mobile-ops">
          {activePhase.fieldOperators.map((op, i) => (
            <div key={`${op.name}-${i}`} className="wp-mobile-op-item">
              <OperatorAvatar name={op.name} tier={op.tier} size="sm" />
              <div className="wp-mobile-op-meta">
                <strong>{op.name}</strong>
                <span>{op.role}{op.note ? ` · ${op.note}` : ''}</span>
              </div>
            </div>
          ))}
        </div>
        <ul className="d-key-actions" style={{ marginTop: 10 }}>
          {activePhase.keyActions.map((line, i) => <li key={i}>{line}</li>)}
        </ul>
      </section>

      <section className="d-panel wp-mobile-card">
        <h2 className="wp-mobile-sec-title">构筑核心与出装</h2>
        <p className="wp-mobile-para">{comp.coreHighlight}</p>
        <ul className="d-key-actions">
          {comp.equipmentTips.map((tip, i) => <li key={i}>{tip}</li>)}
        </ul>
      </section>

      <section className="d-panel wp-mobile-card">
        <div className="d-section-head">
          <h2 className="wp-mobile-sec-title" style={{ margin: 0 }}>一图流攻略图</h2>
          {!effectiveImg && (
            <button type="button" className="d-button d-small d-primary" disabled={genBusy} onClick={() => void handleGen()}>
              <Sparkles size={13} />{genBusy ? '生成中…' : '生成标准一图流'}
            </button>
          )}
        </div>
        {effectiveImg && (
          <button
            type="button"
            className="d-reference-image"
            style={{ marginTop: 8 }}
            onClick={() => onOpenImage(effectiveImg, comp.title)}
          >
            <img src={effectiveImg} alt={comp.title} />
          </button>
        )}
      </section>

      <section className="d-panel wp-mobile-card">
        <CompCommentsPanel
          compId={comp.cloudCompId || comp.id}
          session={plazaSession}
          onRequireAuth={onRequireAuth}
          onCommentCountChange={onCommentCountChange}
          isLocalOnly={comp.sourceKind === 'custom' && !comp.cloudCompId}
        />
      </section>
    </div>
  );
}

export function PlazaApp() {
  const isDesktopViewport = useIsDesktopViewport(960);
  const [route, setRoute] = useState<PlazaRoute>(() =>
    parsePlazaRoute(window.location.pathname, window.location.search),
  );
  const [seasonCatalog, setSeasonCatalog] = useState(() => getActiveSeasonCatalog());
  useEffect(() => subscribeSeasonCatalog(() => setSeasonCatalog(getActiveSeasonCatalog())), []);

  const [plazaSession, setPlazaSession] = useState<PlazaSession | null>(() => loadStoredPlazaSession());
  const [authModal, setAuthModal] = useState<{ open: boolean; hint?: string }>({ open: false });
  const [plazaCache, setPlazaCache] = useState<PlazaCacheState>(EMPTY_PLAZA_CACHE);
  const [syncing, setSyncing] = useState(false);
  const [savedLocalLineups, setSavedLocalLineups] = useState<WorkshopLineup[]>(() => loadSavedWorkshopLineups());
  const [localFavorites, setLocalFavorites] = useState<string[]>(() => loadFavoriteCompIds());
  const [banState, setBanState] = useState<BanPickState>({ bannedCovenants: [], bannedOperators: [] });
  const [banPanelOpen, setBanPanelOpen] = useState(false);
  const [sourceTab, setSourceTab] = useState<'all' | 'builtin' | 'plaza' | 'favorite'>('all');
  const [difficulty, setDifficulty] = useState('全部');
  const [sortMode, setSortMode] = useState<CompSortMode>('likes');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentRound, setCurrentRound] = useState(1);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [shareText, setShareText] = useState('');
  const [shareError, setShareError] = useState('');
  const [shareBusy, setShareBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [workshopEditReq, setWorkshopEditReq] = useState<{ lineupId?: string; nonce: number } | null>(null);
  const [directLoadedComp, setDirectLoadedComp] = useState<PlazaCompRecord | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), 2800);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    window.history.pushState({}, '', nextPath);
    const url = new URL(nextPath, window.location.origin);
    setRoute(parsePlazaRoute(url.pathname, url.search));
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parsePlazaRoute(window.location.pathname, window.location.search));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const refreshPlaza = useCallback(async (forceFull = false, tokenOverride?: string | null) => {
    const token = tokenOverride !== undefined ? tokenOverride : plazaSession?.token;
    setSyncing(true);
    try {
      const next = await syncPlazaCacheIncremental({ token, forceFull });
      setPlazaCache(next);
    } catch {
      // preserve offline cache
    } finally {
      setSyncing(false);
    }
  }, [plazaSession?.token]);

  useEffect(() => {
    let cancelled = false;
    void loadCachedPlazaState().then(cached => {
      if (!cancelled) setPlazaCache(cached);
      void syncPlazaCacheIncremental({ token: loadStoredPlazaSession()?.token }).then(synced => {
        if (!cancelled) setPlazaCache(synced);
      }).catch(() => {});
    });
    const stored = loadStoredPlazaSession();
    if (stored?.token) {
      void fetchMe(stored.token).then(user => {
        if (cancelled) return;
        const next: PlazaSession = { ...stored, user };
        saveStoredPlazaSession(next);
        setPlazaSession(next);
      }).catch(err => {
        if (!cancelled && err instanceof PlazaApiError && err.status === 401) {
          saveStoredPlazaSession(null);
          setPlazaSession(null);
        }
      });
    }
    return () => { cancelled = true; };
  }, []);

  const { plazaGuides, plazaMapPositions, builtinStatsById } = useMemo(
    () => buildPlazaGuidesAndMaps(plazaCache, seasonCatalog),
    [plazaCache, seasonCatalog],
  );
  const localGuides = useMemo(
    () => savedLocalLineups.map(l => workshopLineupToMetaCompGuide(l, seasonCatalog)),
    [savedLocalLineups, seasonCatalog],
  );
  const enrichedBuiltins = useMemo(
    () => META_COMPS.map(c => {
      const s = builtinStatsById[c.id];
      return s ? { ...c, likeCount: s.likeCount, commentCount: s.commentCount, favoriteCount: s.favoriteCount } : c;
    }),
    [builtinStatsById],
  );
  const allComps = useMemo(() => {
    const base = [...localGuides, ...plazaGuides, ...enrichedBuiltins];
    if (directLoadedComp && !base.some(c => c.id === directLoadedComp.id)) {
      const converted = workshopLineupToMetaCompGuide(directLoadedComp.lineup, seasonCatalog);
      return [{
        ...converted,
        id: directLoadedComp.id,
        cloudCompId: directLoadedComp.id,
        sourceKind: directLoadedComp.sourceKind,
        authorNickname: directLoadedComp.authorNickname,
        likeCount: directLoadedComp.likeCount,
        commentCount: directLoadedComp.commentCount,
        favoriteCount: directLoadedComp.favoriteCount,
        updatedAt: directLoadedComp.updatedAt,
      }, ...base];
    }
    return base;
  }, [directLoadedComp, enrichedBuiltins, localGuides, plazaGuides, seasonCatalog]);

  const allMapPositions = useMemo<Record<string, Record<string, WorkshopFormation[]>>>(() => ({
    ...plazaMapPositions,
    ...Object.fromEntries(savedLocalLineups.map(l => [l.id.startsWith('workshop-') ? l.id : `workshop-${l.id}`, l.mapPositions])),
    ...(directLoadedComp?.lineup.mapPositions ? { [directLoadedComp.id]: directLoadedComp.lineup.mapPositions } : {}),
  }), [directLoadedComp, plazaMapPositions, savedLocalLineups]);

  // Direct link fallback if /comp/:id is not yet in cache
  useEffect(() => {
    if (route.view !== 'comp') return;
    if (allComps.some(c => c.id === route.compId)) return;
    let cancelled = false;
    void fetchPlazaCompDetail(route.compId, plazaSession?.token).then(res => {
      if (!cancelled) setDirectLoadedComp(res.item);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [allComps, plazaSession?.token, route]);

  const mergedFavorites = useMemo(
    () => new Set(plazaSession ? [...localFavorites, ...plazaCache.favoritedIds] : localFavorites),
    [localFavorites, plazaCache.favoritedIds, plazaSession],
  );
  const likedSet = useMemo(() => new Set(plazaCache.likedIds), [plazaCache.likedIds]);

  const evaluations = useMemo(() => rankCompsByBanState(allComps, banState), [allComps, banState]);
  const filtered = useMemo(() => {
    const base = filterAndSortEvaluations(evaluations, {
      difficulty,
      sourceFilter: sourceTab === 'favorite'
        ? { all: false, tags: ['favorite'] }
        : sourceTab === 'plaza'
          ? { all: false, tags: ['online'] }
          : sourceTab === 'builtin'
            ? { all: false, tags: ['local'] }
            : { all: true, tags: [] },
      sortMode: banState.bannedCovenants.length > 0 && sortMode === 'likes' ? 'fit' : sortMode,
      searchQuery,
      favoriteIds: mergedFavorites,
    });
    return base;
  }, [banState.bannedCovenants.length, difficulty, evaluations, mergedFavorites, searchQuery, sortMode, sourceTab]);

  const handleToggleBan = (name: string) => {
    setBanState(prev => ({
      ...prev,
      bannedCovenants: prev.bannedCovenants.includes(name)
        ? prev.bannedCovenants.filter(x => x !== name)
        : [...prev.bannedCovenants, name],
    }));
  };

  const handleToggleFavorite = (compId: string) => {
    setLocalFavorites(toggleFavoriteCompId(compId));
    if (!plazaSession?.token || compId.startsWith('workshop-')) return;
    void votePlazaComp(plazaSession.token, compId, 'favorite').then(res => {
      setPlazaCache(prev => {
        const next = applyLocalPlazaVotePatch(prev, compId, {
          kind: 'favorite',
          active: res.active,
          likeCount: res.likeCount,
          favoriteCount: res.favoriteCount,
        });
        void saveCachedPlazaState(next);
        return next;
      });
    }).catch(() => {});
  };

  const handleToggleLike = (compId: string) => {
    if (!plazaSession?.token) {
      setAuthModal({ open: true, hint: '登录社区账号后即可为阵容点赞' });
      return;
    }
    if (compId.startsWith('workshop-')) return;
    void votePlazaComp(plazaSession.token, compId, 'upvote').then(res => {
      setPlazaCache(prev => {
        const next = applyLocalPlazaVotePatch(prev, compId, {
          kind: 'upvote',
          active: res.active,
          likeCount: res.likeCount,
          favoriteCount: res.favoriteCount,
        });
        void saveCachedPlazaState(next);
        return next;
      });
    }).catch(() => {});
  };

  const handleCopyShareCode = async (comp: MetaCompGuide) => {
    try {
      const lineup = metaCompGuideToWorkshopLineup(comp, seasonCatalog);
      const code = await encodeLineupShareCode(lineup);
      const text = formatShareCodeMessage(lineup, code);
      await navigator.clipboard.writeText(text);
      notify('已复制 PRTS1 分享码，可直接发群聊或在客户端导入');
    } catch {
      notify('复制分享码失败，请检查浏览器剪贴板权限');
    }
  };

  const handleImportShareSubmit = async () => {
    if (!shareText.trim() || shareBusy) return;
    setShareBusy(true);
    setShareError('');
    try {
      const parsed = isShareCodeInput(shareText)
        ? await decodeLineupShareCode(shareText, seasonCatalog.maps.map(m => m.id))
        : parseImportedWorkshopLineupJson(shareText);
      if (!upsertSavedWorkshopLineup(parsed)) {
        throw new Error('保存到浏览器本地失败');
      }
      setSavedLocalLineups(loadSavedWorkshopLineups());
      const id = parsed.id.startsWith('workshop-') ? parsed.id : `workshop-${parsed.id}`;
      setImportOpen(false);
      setShareText('');
      navigate(`/comp/${encodeURIComponent(id)}`);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : '分享码解析失败');
    } finally {
      setShareBusy(false);
    }
  };

  const activeComp = route.view === 'comp'
    ? allComps.find(c => c.id === route.compId) ?? null
    : null;

  return (
    <div className="wp-shell">
      <header className="wp-header">
        <button type="button" className="wp-brand" onClick={() => navigate('/')}>
          <span className="wp-brand-mark">PRTS</span>
          <span className="wp-brand-text">
            <strong>卫戍协议 · 阵容广场</strong>
            <small>STRONGHOLD COMMUNITY PLAZA</small>
          </span>
        </button>

        <nav className="wp-nav" aria-label="网页广场导航">
          <button
            type="button"
            aria-current={route.view === 'plaza' || route.view === 'comp' ? 'page' : undefined}
            onClick={() => navigate('/')}
          >
            阵容广场
          </button>
          <button
            type="button"
            aria-current={route.view === 'workshop' ? 'page' : undefined}
            onClick={() => navigate('/workshop')}
          >
            <Wrench size={13} />
            <span>在线工坊</span>
            <em className="wp-desktop-tag">PC</em>
          </button>
        </nav>

        <div className="wp-header-tools">
          <a
            className="d-button d-small wp-download-btn"
            href={DOWNLOAD_CLIENT_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Download size={13} />
            <span>下载桌面端</span>
            <ExternalLink size={11} />
          </a>
          <button
            type="button"
            className={`d-button d-small p-account-btn${plazaSession ? ' is-pinned' : ''}`}
            onClick={() => setAuthModal({ open: true })}
          >
            <User size={13} />
            <span>{plazaSession ? plazaSession.user.nickname : '登录 / 注册'}</span>
          </button>
        </div>
      </header>

      {toast && <div className="wp-toast" role="status">{toast}</div>}

      {route.view === 'plaza' && (
        <main className="wp-main">
          <section className="wp-hero d-panel">
            <div className="wp-hero-copy">
              <h1>卫戍协议 · 开放阵容广场</h1>
              <p>免登录浏览全部官方公式与玩家原创阵容，支持模拟本局禁选实时评分、逐回合跟打、分享码一键导入。</p>
            </div>
            <div className="wp-hero-cta">
              <button type="button" className="d-button d-small" onClick={() => { setShareError(''); setImportOpen(true); }}>
                <Upload size={13} />导入分享码
              </button>
              {isDesktopViewport && (
                <button type="button" className="d-button d-primary d-small" onClick={() => navigate('/workshop')}>
                  <Plus size={13} />在线创作并发布
                </button>
              )}
              <a className="d-button d-small" href={DOWNLOAD_CLIENT_URL} target="_blank" rel="noopener noreferrer">
                <Monitor size={13} />桌面端自动读 Ban & 战报
              </a>
            </div>
          </section>

          <section className="wp-ban-bar d-panel">
            <div className="wp-ban-bar-head">
              <button
                type="button"
                className="d-button d-small"
                aria-expanded={banPanelOpen}
                onClick={() => setBanPanelOpen(v => !v)}
              >
                <Ban size={13} />
                <span>本局 Ban 选模拟（已选 {banState.bannedCovenants.length} 项）</span>
              </button>
              {banState.bannedCovenants.length > 0 && (
                <button
                  type="button"
                  className="d-text-button"
                  onClick={() => setBanState({ bannedCovenants: [], bannedOperators: [] })}
                >
                  清空禁选
                </button>
              )}
              <span className="d-muted wp-ban-hint">勾选本局被 Ban 盟约，立即按适配度重排全部阵容</span>
            </div>
            {banPanelOpen && (
              <div className="wp-ban-groups">
                <div className="wp-ban-chips">
                  {ALL_CORE_COVENANT_NAMES.map(name => {
                    const active = banState.bannedCovenants.includes(name);
                    return (
                      <button
                        key={name}
                        type="button"
                        className={`wp-ban-chip is-core${active ? ' is-banned' : ''}`}
                        aria-pressed={active}
                        onClick={() => handleToggleBan(name)}
                      >
                        {active && <Ban size={10} />}{name}
                      </button>
                    );
                  })}
                </div>
                <div className="wp-ban-chips">
                  {ALL_SUB_COVENANT_NAMES.map(name => {
                    const active = banState.bannedCovenants.includes(name);
                    return (
                      <button
                        key={name}
                        type="button"
                        className={`wp-ban-chip${active ? ' is-banned' : ''}`}
                        aria-pressed={active}
                        onClick={() => handleToggleBan(name)}
                      >
                        {active && <Ban size={10} />}{name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          <section className="wp-toolbar d-panel">
            <div className="wp-filter-row">
              <div className="d-tabs" role="group" aria-label="来源筛选">
                {([
                  ['all', `全部 (${allComps.length})`],
                  ['builtin', '官方/本地'],
                  ['plaza', `玩家发布 (${plazaGuides.length})`],
                  ['favorite', '☆ 收藏'],
                ] as const).map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={sourceTab === id} onClick={() => setSourceTab(id)}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="d-tabs" role="group" aria-label="难度筛选">
                {['全部', '新手轮椅', '进阶公式', '高难上限'].map(d => (
                  <button key={d} type="button" aria-pressed={difficulty === d} onClick={() => setDifficulty(d)}>
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div className="wp-search-row">
              <label className="wp-search-box">
                <Search size={13} />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="搜索阵容名、干员、盟约或策略家…"
                />
              </label>
              <select
                className="d-picker-sort"
                aria-label="排序方式"
                value={sortMode}
                onChange={e => setSortMode(e.target.value as CompSortMode)}
              >
                <option value="likes">点赞最多</option>
                <option value="fit">适配优先</option>
                <option value="comments">评论最多</option>
                <option value="date">最新发布</option>
              </select>
              <button
                type="button"
                className="d-button d-small"
                disabled={syncing}
                onClick={() => void refreshPlaza(false)}
              >
                <RefreshCw size={12} className={syncing ? 'p-spin' : undefined} />
                <span>{syncing ? '同步中' : '刷新'}</span>
              </button>
            </div>
          </section>

          <section className="wp-grid" aria-label="阵容广场列表">
            {filtered.map((ev, index) => {
              const comp = ev.comp;
              const kind = resolveCompSourceKind(comp);
              const isFav = mergedFavorites.has(comp.id);
              const mainPhaseName = getRecommendedPaceForRound(comp, 15).activePhaseName;
              const mainPhase = comp.phases.find(p => p.phaseName === mainPhaseName) ?? comp.phases[0];
              const previewOps = comp.coverOps?.length
                ? comp.coverOps.slice(0, 5).map(name => ({ name, tier: '' }))
                : (mainPhase?.fieldOperators.slice(0, 5) ?? []);
              const cardCovs = comp.cardCovenants?.length ? comp.cardCovenants : comp.covenants;
              return (
                <article
                  key={comp.id}
                  role="button"
                  tabIndex={0}
                  className="d-comp-card wp-card"
                  onClick={() => {
                    setCurrentRound(1);
                    navigate(`/comp/${encodeURIComponent(comp.id)}`);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setCurrentRound(1);
                      navigate(`/comp/${encodeURIComponent(comp.id)}`);
                    }
                  }}
                >
                  <div className="d-card-kicker">
                    <span>#{index + 1} · {comp.difficulty}</span>
                    {kind === 'plaza' && <em className="d-online-badge" style={{ fontStyle: 'normal' }}>玩家发布</em>}
                    {kind === 'custom' && <em className="w-custom-badge" style={{ fontStyle: 'normal' }}>本地导入</em>}
                    {comp.authorNickname && <span className="d-card-author">@{comp.authorNickname}</span>}
                    <StrategyBadge text={comp.strategist} />
                    <button
                      type="button"
                      className={`d-card-fav-btn${isFav ? ' is-fav' : ''}`}
                      aria-label={isFav ? '取消收藏' : '收藏阵容'}
                      onClick={e => {
                        e.stopPropagation();
                        handleToggleFavorite(comp.id);
                      }}
                    >
                      <Star size={12} fill={isFav ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <h3>{comp.title}</h3>
                  <div className="d-preview-ops">
                    {previewOps.map((op, i) => <OperatorAvatar key={`${op.name}-${i}`} name={op.name} tier={op.tier} size="sm" />)}
                  </div>
                  <div className="d-tags">
                    {cardCovs.slice(0, 4).map(cov => (
                      <span key={cov} className={banState.bannedCovenants.some(b => cov.includes(b)) ? 'is-hit' : ''}>{cov}</span>
                    ))}
                  </div>
                  <div className={`d-fit d-fit-${ev.status}`}>
                    <strong>{ev.status === 'optimal' ? <Check size={14} /> : <Ban size={14} />}{ev.statusLabel}</strong>
                    <span>{summarizeBlockedReasons(ev.blockedReasons, comp.subtitle)}</span>
                  </div>
                  <div className="d-card-enter">
                    <span>进入逐回合跟打</span>
                    <span className="d-card-stats">
                      <span>♡ {comp.likeCount ?? 0}</span>
                      <span>评 {comp.commentCount ?? 0}</span>
                      <ChevronRight size={14} />
                    </span>
                  </div>
                </article>
              );
            })}
            {!filtered.length && (
              <div className="d-panel wp-empty">
                <p>当前筛选条件下暂无阵容。</p>
                {sourceTab === 'plaza' && isDesktopViewport && (
                  <button type="button" className="d-button d-primary d-small" onClick={() => navigate('/workshop')}>
                    <Plus size={13} />去在线工坊发布第一套玩家阵容
                  </button>
                )}
              </div>
            )}
          </section>
        </main>
      )}

      {route.view === 'comp' && (
        <main className="wp-detail-wrap">
          {!activeComp ? (
            <div className="d-panel wp-empty">
              <p>正在加载阵容详情，或该阵容已被下架…</p>
              <button type="button" className="d-button d-small" onClick={() => navigate('/')}>返回阵容广场</button>
            </div>
          ) : isDesktopViewport ? (
            <div className="wp-desktop-guide-shell">
              <div className="wp-detail-subbar">
                <span className="d-muted">
                  {activeComp.authorNickname ? `发布者：@${activeComp.authorNickname}` : 'PRTS 官方预设公式'}
                </span>
                <div className="d-inline">
                  <button type="button" className="d-button d-small" onClick={() => void handleCopyShareCode(activeComp)}>
                    <Copy size={12} />复制 PRTS1 分享码
                  </button>
                  <button
                    type="button"
                    className="d-button d-small"
                    onClick={() => {
                      const cloned = metaCompGuideToWorkshopLineup(activeComp, seasonCatalog);
                      cloned.title = `${activeComp.title} · 复刻`;
                      delete cloned.cloudCompId;
                      upsertSavedWorkshopLineup(cloned);
                      setSavedLocalLineups(loadSavedWorkshopLineups());
                      const nextId = cloned.id.startsWith('workshop-') ? cloned.id : `workshop-${cloned.id}`;
                      setWorkshopEditReq(prev => ({ lineupId: nextId, nonce: (prev?.nonce ?? 0) + 1 }));
                      navigate(`/workshop?edit=${encodeURIComponent(nextId)}`);
                    }}
                  >
                    <Wrench size={12} />在网页工坊复刻
                  </button>
                </div>
              </div>
              <DesktopCompGuide
                comp={activeComp}
                evaluations={evaluations}
                bans={banState}
                round={currentRound}
                onRound={setCurrentRound}
                onSelectComp={id => navigate(`/comp/${encodeURIComponent(id)}`)}
                onBack={() => navigate('/')}
                onOpenImage={(url, title) => setLightboxImage({ url, title })}
                customMapPositions={allMapPositions[activeComp.id]}
                isFavorite={mergedFavorites.has(activeComp.id)}
                onToggleFavorite={() => handleToggleFavorite(activeComp.id)}
                isLiked={likedSet.has(activeComp.cloudCompId || activeComp.id)}
                onToggleLike={() => handleToggleLike(activeComp.cloudCompId || activeComp.id)}
                plazaSession={plazaSession}
                onRequireAuth={hint => setAuthModal({ open: true, hint })}
                onCommentCountChange={(id, count) => {
                  setPlazaCache(prev => {
                    const next = applyLocalPlazaCommentCount(prev, id, count);
                    if (next !== prev) void saveCachedPlazaState(next);
                    return next;
                  });
                }}
              />
            </div>
          ) : (
            <MobileCompDetailView
              comp={activeComp}
              bans={banState}
              round={currentRound}
              onRound={setCurrentRound}
              onBack={() => navigate('/')}
              onOpenImage={(url, title) => setLightboxImage({ url, title })}
              onCopyShareCode={() => void handleCopyShareCode(activeComp)}
              isFavorite={mergedFavorites.has(activeComp.id)}
              onToggleFavorite={() => handleToggleFavorite(activeComp.id)}
              isLiked={likedSet.has(activeComp.cloudCompId || activeComp.id)}
              onToggleLike={() => handleToggleLike(activeComp.cloudCompId || activeComp.id)}
              plazaSession={plazaSession}
              onRequireAuth={hint => setAuthModal({ open: true, hint })}
              onCommentCountChange={(id, count) => {
                setPlazaCache(prev => {
                  const next = applyLocalPlazaCommentCount(prev, id, count);
                  if (next !== prev) void saveCachedPlazaState(next);
                  return next;
                });
              }}
            />
          )}
        </main>
      )}

      {route.view === 'workshop' && (
        <main className="wp-workshop-wrap">
          {!isDesktopViewport ? (
            <div className="d-panel wp-desktop-only-gate">
              <Monitor size={34} />
              <h2>在线阵容工坊仅开放电脑端浏览器</h2>
              <p>为了保证多阶段拖拽排阵、2.5D 全地图站位与一图流导出的编辑体验，手机端暂仅支持浏览、模拟 Ban 选评分、跟打与评论。</p>
              <div className="d-inline">
                <button type="button" className="d-button d-primary" onClick={() => navigate('/')}>返回阵容广场</button>
                <a className="d-button" href={DOWNLOAD_CLIENT_URL} target="_blank" rel="noopener noreferrer">
                  下载 Windows 桌面端
                </a>
              </div>
            </div>
          ) : (
            <Suspense fallback={<div className="d-panel wp-empty">正在加载在线阵容工坊…</div>}>
              <LineupWorkshopView
                visible
                savedLineups={savedLocalLineups}
                onSavedLineupsChange={setSavedLocalLineups}
                onGoToGuide={compId => navigate(`/comp/${encodeURIComponent(compId)}`)}
                onOpenImage={(url, title) => setLightboxImage({ url, title })}
                editRequest={workshopEditReq}
                plazaSession={plazaSession}
                onRequireAuth={hint => setAuthModal({ open: true, hint })}
                onPlazaCompPublished={item => {
                  setPlazaCache(prev => {
                    const next = applyLocalPlazaCompUpsert(prev, item);
                    void saveCachedPlazaState(next);
                    return next;
                  });
                }}
                onPlazaCompDeleted={compId => {
                  setPlazaCache(prev => {
                    const next = applyLocalPlazaCompDelete(prev, compId);
                    void saveCachedPlazaState(next);
                    return next;
                  });
                }}
              />
            </Suspense>
          )}
        </main>
      )}

      {importOpen && (
        <DesktopDialog title="导入分享码 / 阵容 JSON" onClose={() => setImportOpen(false)}>
          <p className="d-muted" style={{ margin: '0 0 8px' }}>粘贴「PRTS1-...」分享码整段文本或阵容 JSON，即可直接打开逐回合跟打。</p>
          <textarea
            className="w-textarea"
            rows={6}
            style={{ width: '100%', boxSizing: 'border-box' }}
            value={shareText}
            onChange={e => { setShareText(e.target.value); setShareError(''); }}
            placeholder="粘贴【PRTS阵容 · ...】PRTS1-... 或 JSON"
          />
          {shareError && <p role="alert" style={{ color: '#ff9690', margin: '6px 0 0' }}>{shareError}</p>}
          <div className="d-inline" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
            <button type="button" className="d-button" onClick={() => setImportOpen(false)}>取消</button>
            <button type="button" className="d-button d-primary" disabled={!shareText.trim() || shareBusy} onClick={() => void handleImportShareSubmit()}>
              {shareBusy ? '解析中…' : '导入并查看'}
            </button>
          </div>
        </DesktopDialog>
      )}

      {lightboxImage && (
        <ImageLightboxModal
          initialUrl={lightboxImage.url}
          initialTitle={lightboxImage.title}
          onClose={() => setLightboxImage(null)}
        />
      )}

      <PlazaAuthModal
        open={authModal.open}
        session={plazaSession}
        hint={authModal.hint}
        onSessionChange={next => {
          setPlazaSession(next);
          void refreshPlaza(true, next?.token ?? null);
        }}
        onClose={() => setAuthModal({ open: false })}
      />
    </div>
  );
}
