// 青逝痕 Tenkinoko 制作
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Ban,
  BookOpen,
  Check,
  Compass,
  Cpu,
  Crown,
  Download,
  Layers,
  Monitor,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Skull,
  Smartphone,
  Sparkles,
  Swords,
  Upload,
  User,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  ALL_CORE_COVENANT_NAMES,
  ALL_SUB_COVENANT_NAMES,
  META_COMPS,
  TRANSFER_ITEM_RECIPES,
  type MetaCompGuide,
  type OperatorPlacement,
} from '../data/strongholdData';
import { PACT_BOSSES } from '../data/pactEncyclopedia';
import { getActiveSeasonCatalog, subscribeSeasonCatalog } from '../data/seasonCatalog';
import { rankCompsByBanState, type BanPickState } from '../utils/tacticalLogic';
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
import { OperatorAvatar } from '../components/OperatorAvatar';
import { CovenantEmblemSvg } from '../components/StrongholdSvgIcons';
import { summarizeBlockedReasons } from '../components/guidePresentation';
import { DesktopDialog } from '../desktop/DesktopDialog';
import { ImageLightboxModal } from '../components/ImageLightboxModal';
import { PlazaAuthModal } from '../components/PlazaAuthModal';
import type { PactReferenceTab } from '../components/PactEncyclopediaHub';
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
import { ClientDownloadDialog } from './ClientDownloadDialog';
import { WebCompCard } from './WebCompCard';
import { WebCompDetailView } from './WebCompDetailView';

const WebLineupEditor = lazy(() =>
  import('./WebLineupEditor').then(m => ({ default: m.WebLineupEditor })),
);
const PactEncyclopediaHub = lazy(() =>
  import('../components/PactEncyclopediaHub').then(m => ({ default: m.PactEncyclopediaHub })),
);

const WIKI_TABS = new Set<PactReferenceTab>([
  'operators',
  'covenants',
  'weapons',
  'strategies',
  'bosses',
  'enemies',
  'tactical',
  'calculator',
]);

type PlazaRoute =
  | { view: 'home' }
  | { view: 'plaza' }
  | { view: 'wiki'; tab: PactReferenceTab }
  | { view: 'comp'; compId: string }
  | { view: 'workshop'; editLineupId?: string };

function parsePlazaRoute(pathname: string, search: string): PlazaRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/plaza') return { view: 'plaza' };
  if (clean === '/wiki') {
    const rawTab = new URLSearchParams(search).get('tab') as PactReferenceTab | null;
    const tab = rawTab && WIKI_TABS.has(rawTab) ? rawTab : 'operators';
    return { view: 'wiki', tab };
  }
  const compMatch = /^\/comp\/([^/]+)$/.exec(clean);
  if (compMatch) {
    return { view: 'comp', compId: decodeURIComponent(compMatch[1]) };
  }
  if (clean === '/workshop') {
    const edit = new URLSearchParams(search).get('edit') || undefined;
    return { view: 'workshop', editLineupId: edit };
  }
  return { view: 'home' };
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

const SORT_OPTIONS: readonly { id: CompSortMode; label: string }[] = [
  { id: 'likes', label: '点赞最多' },
  { id: 'fit', label: '适配优先' },
  { id: 'comments', label: '评论最多' },
  { id: 'date', label: '最新发布' },
];

export function PlazaApp() {
  const isDesktopViewport = useIsDesktopViewport(960);
  const [route, setRoute] = useState<PlazaRoute>(() =>
    parsePlazaRoute(window.location.pathname, window.location.search),
  );
  const [seasonCatalog, setSeasonCatalog] = useState(() => getActiveSeasonCatalog());
  useEffect(() => subscribeSeasonCatalog(() => setSeasonCatalog(getActiveSeasonCatalog())), []);

  const [plazaSession, setPlazaSession] = useState<PlazaSession | null>(() => loadStoredPlazaSession());
  const [authModal, setAuthModal] = useState<{ open: boolean; hint?: string }>({ open: false });
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [plazaCache, setPlazaCache] = useState<PlazaCacheState>(EMPTY_PLAZA_CACHE);
  const [syncing, setSyncing] = useState(false);
  const [savedLocalLineups, setSavedLocalLineups] = useState<WorkshopLineup[]>(() => loadSavedWorkshopLineups());
  const [localFavorites, setLocalFavorites] = useState<string[]>(() => loadFavoriteCompIds());

  // Ban & Filter state
  const [banState, setBanState] = useState<BanPickState>({ bannedCovenants: [], bannedOperators: [] });
  const [banPanelOpen, setBanPanelOpen] = useState(false);
  const [homeShowSubBans, setHomeShowSubBans] = useState(false);
  const [homeSpotlightTab, setHomeSpotlightTab] = useState<'hot' | 'easy' | 'mid' | 'hard' | 'community'>('hot');
  const [coreCovFilter, setCoreCovFilter] = useState<string>('');
  const [sourceTab, setSourceTab] = useState<'all' | 'builtin' | 'plaza' | 'favorite'>('all');
  const [difficulty, setDifficulty] = useState('全部');
  const [sortMode, setSortMode] = useState<CompSortMode>('likes');
  const [searchQuery, setSearchQuery] = useState('');

  // Detail & Wiki state
  const [currentRound, setCurrentRound] = useState(1);
  const [wikiMapId, setWikiMapId] = useState<string>(() => seasonCatalog.maps[0]?.id ?? '1');
  const [wikiStageMode, setWikiStageMode] = useState<'道中' | 'Boss战'>('道中');
  const [wikiPlacement, setWikiPlacement] = useState<OperatorPlacement | null>(null);

  // Modals
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [shareText, setShareText] = useState('');
  const [shareError, setShareError] = useState('');
  const [shareBusy, setShareBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [workshopEditReq, setWorkshopEditReq] = useState<{ lineupId?: string; nonce: number } | null>(null);
  const [directLoadedComp, setDirectLoadedComp] = useState<PlazaCompRecord | null>(null);

  const heroBgUrl = seasonCatalog.maps.find(m => m.imageUrl)?.imageUrl ?? '';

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

  const coreCovCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const cov of ALL_CORE_COVENANT_NAMES) {
      counts.set(cov, evaluations.filter(ev => ev.comp.covenants.some(c => c.includes(cov))).length);
    }
    return counts;
  }, [evaluations]);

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
    if (!coreCovFilter) return base;
    return base.filter(ev => ev.comp.covenants.some(c => c.includes(coreCovFilter)));
  }, [banState.bannedCovenants.length, coreCovFilter, difficulty, evaluations, mergedFavorites, searchQuery, sortMode, sourceTab]);

  const homeQuickPicks = useMemo(() => evaluations.slice(0, 3), [evaluations]);

  const homeSpotlightComps = useMemo(() => {
    if (homeSpotlightTab === 'easy') {
      return evaluations.filter(ev => ev.comp.difficulty === '新手轮椅').slice(0, 6);
    }
    if (homeSpotlightTab === 'mid') {
      return evaluations.filter(ev => ev.comp.difficulty === '进阶公式').slice(0, 6);
    }
    if (homeSpotlightTab === 'hard') {
      return evaluations.filter(ev => ev.comp.difficulty === '高难上限').slice(0, 6);
    }
    if (homeSpotlightTab === 'community') {
      const online = evaluations.filter(ev => resolveCompSourceKind(ev.comp) === 'plaza');
      return (online.length ? online : evaluations).slice(0, 6);
    }
    return [...evaluations]
      .sort((a, b) => (b.comp.likeCount ?? 0) - (a.comp.likeCount ?? 0))
      .slice(0, 6);
  }, [evaluations, homeSpotlightTab]);

  const handleCommentCountChange = useCallback((id: string, count: number) => {
    setPlazaCache(prev => {
      const next = applyLocalPlazaCommentCount(prev, id, count);
      if (next !== prev) void saveCachedPlazaState(next);
      return next;
    });
  }, []);

  const handleRequireAuth = useCallback((hint?: string) => {
    setAuthModal({ open: true, hint });
  }, []);

  const handleToggleBan = useCallback((name: string) => {
    setBanState(prev => ({
      ...prev,
      bannedCovenants: prev.bannedCovenants.includes(name)
        ? prev.bannedCovenants.filter(x => x !== name)
        : [...prev.bannedCovenants, name],
    }));
  }, []);

  const handleToggleFavorite = useCallback((compId: string) => {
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
  }, [plazaSession?.token]);

  const handleToggleLike = useCallback((compId: string) => {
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
  }, [plazaSession?.token]);

  const handleCopyShareCode = useCallback(async (comp: MetaCompGuide) => {
    try {
      const lineup = metaCompGuideToWorkshopLineup(comp, seasonCatalog);
      const code = await encodeLineupShareCode(lineup);
      await navigator.clipboard.writeText(formatShareCodeMessage(lineup, code));
      notify('已复制 PRTS1 分享码，可直接发群聊或导入桌面端');
    } catch {
      notify('复制分享码失败，请检查浏览器剪贴板权限');
    }
  }, [notify, seasonCatalog]);

  const handleSelectComp = useCallback((compId: string) => {
    setCurrentRound(1);
    navigate(`/comp/${encodeURIComponent(compId)}`);
  }, [navigate]);

  const handleCloneToWorkshop = useCallback((comp: MetaCompGuide) => {
    const cloned = metaCompGuideToWorkshopLineup(comp, seasonCatalog);
    cloned.title = `${comp.title} · 复刻`;
    delete cloned.cloudCompId;
    upsertSavedWorkshopLineup(cloned);
    setSavedLocalLineups(loadSavedWorkshopLineups());
    const nextId = cloned.id.startsWith('workshop-') ? cloned.id : `workshop-${cloned.id}`;
    setWorkshopEditReq(prev => ({ lineupId: nextId, nonce: (prev?.nonce ?? 0) + 1 }));
    navigate(`/workshop?edit=${encodeURIComponent(nextId)}`);
  }, [navigate, seasonCatalog]);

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
            <strong>PRTS Stronghold</strong>
            <small>卫戍协议 · 战术中枢与阵容广场</small>
          </span>
        </button>

        <nav className="wp-nav" aria-label="网页广场导航">
          <button
            type="button"
            aria-current={route.view === 'home' ? 'page' : undefined}
            onClick={() => navigate('/')}
          >
            首页
          </button>
          <button
            type="button"
            aria-current={route.view === 'plaza' || route.view === 'comp' ? 'page' : undefined}
            onClick={() => navigate('/plaza')}
          >
            阵容广场
          </button>
          <button
            type="button"
            aria-current={route.view === 'workshop' ? 'page' : undefined}
            onClick={() => navigate('/workshop')}
          >
            <Wrench size={13} />
            <span>在线配阵</span>
          </button>
          <button
            type="button"
            aria-current={route.view === 'wiki' ? 'page' : undefined}
            onClick={() => navigate('/wiki?tab=operators')}
          >
            <BookOpen size={13} />
            <span>卫戍图鉴</span>
          </button>
        </nav>

        <div className="wp-header-tools">
          <button
            type="button"
            className="d-button d-small"
            onClick={() => { setShareError(''); setImportOpen(true); }}
          >
            <Upload size={13} />
            <span>分享码</span>
          </button>
          <button
            type="button"
            className="d-button d-small wp-download-btn"
            onClick={() => setDownloadOpen(true)}
          >
            <Download size={13} />
            <span>下载客户端</span>
          </button>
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

      {/* 1. HOME LANDING PAGE */}
      {route.view === 'home' && (
        <main className="wp-home">
          <section className="wp-landing-hero">
            {heroBgUrl && <div className="wp-hero-bg" style={{ backgroundImage: `url(${heroBgUrl})` }} aria-hidden="true" />}
            <div className="wp-hero-scrim" aria-hidden="true" />
            <div className="wp-hero-grid-overlay" aria-hidden="true" />

            <div className="wp-hero-split">
              {/* Left Portal Intro */}
              <div className="wp-hero-intro">
                <div className="wp-hero-kicker">
                  <span className="wp-kicker-dot" />
                  <span>PRTS STRONGHOLD // 明日方舟《卫戍协议·盟约》社区门户</span>
                </div>
                <h1 className="wp-landing-title">
                  <span>开局十秒定体系</span>
                  <em>禁选速查 · 逐回合跟打 · 在线可视化配阵</em>
                </h1>
                <p className="wp-landing-desc">
                  刚进游戏不知道这把玩什么？直接在右侧勾选本局被 Ban 盟约，即刻按适配度筛出最稳上分公式与阶段运营；
                  网页端免登录查看全干员 / 转职 / 策略家百科，还可在线搭建阵容并生成高清 PRTS 一图流。
                </p>

                <div className="wp-landing-actions">
                  <button type="button" className="wp-cta-primary" onClick={() => navigate('/plaza')}>
                    <span>浏览全部 {allComps.length} 套阵容</span>
                    <ArrowRight size={16} />
                  </button>
                  {isDesktopViewport && (
                    <button type="button" className="wp-cta-secondary" onClick={() => navigate('/workshop')}>
                      <Wrench size={15} />
                      <span>在线配阵工坊</span>
                    </button>
                  )}
                  <button type="button" className="wp-cta-ghost" onClick={() => navigate('/wiki?tab=operators')}>
                    <BookOpen size={15} />
                    <span>查干员与转职图鉴</span>
                  </button>
                </div>

                <div className="wp-hero-pills">
                  <span><Check size={13} />全程免登录查阵 / 导出一图流</span>
                  <span><ShieldCheck size={13} />{seasonCatalog.operators.length} 干员 · {seasonCatalog.equips.length} 装备 · {seasonCatalog.strategists.length} 策略家离线资料</span>
                  <button type="button" className="wp-hero-pill-link" onClick={() => setDownloadOpen(true)}>
                    <Download size={13} />客户端夸克网盘分流（支持内更新）→
                  </button>
                </div>
              </div>

              {/* Right Interactive Quick Ban & Faction Recommender */}
              <aside className="wp-quick-finder" aria-label="开局禁选与体系速查台">
                <div className="wp-qf-head">
                  <div>
                    <span className="wp-sec-eyebrow">INSTANT BAN CHECKER</span>
                    <h2>开局禁选速查台</h2>
                  </div>
                  {banState.bannedCovenants.length > 0 ? (
                    <button
                      type="button"
                      className="d-text-button"
                      onClick={() => setBanState({ bannedCovenants: [], bannedOperators: [] })}
                    >
                      清空已选 ({banState.bannedCovenants.length})
                    </button>
                  ) : (
                    <span className="wp-qf-hint">点选本局被禁盟约</span>
                  )}
                </div>

                <div className="wp-qf-chips" aria-label="十大核心盟约快捷禁用">
                  {ALL_CORE_COVENANT_NAMES.map(name => {
                    const active = banState.bannedCovenants.includes(name);
                    return (
                      <button
                        key={name}
                        type="button"
                        className={`wp-emblem-chip is-core${active ? ' is-banned' : ''}`}
                        aria-pressed={active}
                        onClick={() => handleToggleBan(name)}
                      >
                        <CovenantEmblemSvg name={name} size={14} />
                        <span>{name}</span>
                        {active && <X size={11} />}
                      </button>
                    );
                  })}
                </div>

                <div className="wp-qf-sub-toggle">
                  <button type="button" className="d-text-button" onClick={() => setHomeShowSubBans(v => !v)}>
                    {homeShowSubBans ? '收起 16 个附加盟约 ▲' : '展开 16 个附加盟约 (精准 / 迅捷 / 不屈…) ▼'}
                  </button>
                </div>

                {homeShowSubBans && (
                  <div className="wp-qf-chips is-sub">
                    {ALL_SUB_COVENANT_NAMES.map(name => {
                      const active = banState.bannedCovenants.includes(name);
                      return (
                        <button
                          key={name}
                          type="button"
                          className={`wp-emblem-chip${active ? ' is-banned' : ''}`}
                          aria-pressed={active}
                          onClick={() => handleToggleBan(name)}
                        >
                          <CovenantEmblemSvg name={name} size={13} />
                          <span>{name}</span>
                          {active && <X size={10} />}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="wp-qf-results">
                  <div className="wp-qf-res-head">
                    <strong>
                      {banState.bannedCovenants.length > 0
                        ? `当前禁选下最稳推荐（Top 3）`
                        : `当前热门首选阵容（Top 3）`}
                    </strong>
                    <button type="button" className="d-text-button" onClick={() => navigate('/plaza')}>
                      完整排序 →
                    </button>
                  </div>
                  <div className="wp-qf-list">
                    {homeQuickPicks.map(ev => {
                      const mainOps = ev.comp.coverOps?.slice(0, 4)
                        ?? ev.comp.phases.at(-1)?.fieldOperators.slice(0, 4).map(o => o.name)
                        ?? [];
                      return (
                        <button
                          key={ev.comp.id}
                          type="button"
                          className="wp-qf-item"
                          onClick={() => handleSelectComp(ev.comp.id)}
                        >
                          <div className="wp-qf-item-main">
                            <div className="wp-qf-item-top">
                              <span className={`wc-diff ${ev.comp.difficulty === '新手轮椅' ? 'is-easy' : ev.comp.difficulty === '高难上限' ? 'is-hard' : 'is-mid'}`}>
                                {ev.comp.difficulty}
                              </span>
                              {banState.bannedCovenants.length > 0 && (
                                <span className={`wp-qf-fit is-${ev.status}`}>{ev.statusLabel}</span>
                              )}
                            </div>
                            <strong>{ev.comp.title}</strong>
                            <small>
                              {banState.bannedCovenants.length > 0
                                ? summarizeBlockedReasons(ev.blockedReasons, ev.comp.subtitle)
                                : ev.comp.subtitle}
                            </small>
                          </div>
                          <div className="wp-qf-item-ops">
                            {mainOps.map(opName => (
                              <OperatorAvatar key={opName} name={opName} size="sm" showName={false} showTier={false} />
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </aside>
            </div>
          </section>

          <div className="wp-home-body">
            {/* Spotlight Comps */}
            <section className="wp-section">
              <div className="wp-section-head">
                <div>
                  <span className="wp-sec-eyebrow">FEATURED COMPOSITIONS</span>
                  <h2>热门与分流派阵容速览</h2>
                </div>
                <div className="wp-section-tools">
                  <div className="d-tabs" role="tablist">
                    <button type="button" aria-pressed={homeSpotlightTab === 'hot'} onClick={() => setHomeSpotlightTab('hot')}>综合热门</button>
                    <button type="button" aria-pressed={homeSpotlightTab === 'easy'} onClick={() => setHomeSpotlightTab('easy')}>新手轮椅</button>
                    <button type="button" aria-pressed={homeSpotlightTab === 'mid'} onClick={() => setHomeSpotlightTab('mid')}>进阶公式</button>
                    <button type="button" aria-pressed={homeSpotlightTab === 'hard'} onClick={() => setHomeSpotlightTab('hard')}>高难上限</button>
                    {plazaGuides.length > 0 && (
                      <button type="button" aria-pressed={homeSpotlightTab === 'community'} onClick={() => setHomeSpotlightTab('community')}>
                        玩家共创 ({plazaGuides.length})
                      </button>
                    )}
                  </div>
                  <button type="button" className="d-button d-small" onClick={() => navigate('/plaza')}>
                    全部 {allComps.length} 套阵容 <ArrowRight size={12} />
                  </button>
                </div>
              </div>
              <div className="wp-grid">
                {homeSpotlightComps.map((ev, idx) => (
                  <WebCompCard
                    key={ev.comp.id}
                    evaluation={ev}
                    rankIndex={idx}
                    banState={banState}
                    catalog={seasonCatalog}
                    isFavorite={mergedFavorites.has(ev.comp.id)}
                    onToggleFavorite={handleToggleFavorite}
                    onCopyShareCode={c => void handleCopyShareCode(c)}
                    onSelect={handleSelectComp}
                  />
                ))}
              </div>
            </section>

            {/* Encyclopedia Quick-Access Cards */}
            <section className="wp-section">
              <div className="wp-section-head">
                <div>
                  <span className="wp-sec-eyebrow">STRONGHOLD ENCYCLOPEDIA</span>
                  <h2>卫戍协议全资料百科（网页免登录直查）</h2>
                </div>
                <button type="button" className="d-button d-small" onClick={() => navigate('/wiki?tab=operators')}>
                  打开完整百科 <ArrowRight size={12} />
                </button>
              </div>

              <div className="wp-wiki-grid">
                <button type="button" className="wp-wiki-entry" onClick={() => navigate('/wiki?tab=operators')}>
                  <span className="wp-feature-icon is-gold"><Users size={19} /></span>
                  <div>
                    <strong>{seasonCatalog.operators.length} 干员与盟约词条</strong>
                    <small>普通 / 精锐变化对比、天赋模组与推荐携带技能</small>
                  </div>
                </button>
                <button type="button" className="wp-wiki-entry" onClick={() => navigate('/wiki?tab=weapons')}>
                  <span className="wp-feature-icon is-cyan"><Swords size={19} /></span>
                  <div>
                    <strong>{seasonCatalog.equips.length} 装备与转职合成公式</strong>
                    <small>{TRANSFER_ITEM_RECIPES.length} 种转职装备底材路线与变形同构体合成速查</small>
                  </div>
                </button>
                <button type="button" className="wp-wiki-entry" onClick={() => navigate('/wiki?tab=strategies')}>
                  <span className="wp-feature-icon is-emerald"><Crown size={19} /></span>
                  <div>
                    <strong>{seasonCatalog.strategists.length} 策略家与专属玩法</strong>
                    <small>流派分类、开局资源机制与推荐搭配体系</small>
                  </div>
                </button>
                <button type="button" className="wp-wiki-entry" onClick={() => navigate('/wiki?tab=bosses')}>
                  <span className="wp-feature-icon is-violet"><Skull size={19} /></span>
                  <div>
                    <strong>{PACT_BOSSES.length} 领袖 / 22 Boss 巡逻路线图</strong>
                    <small>阶段机制弱点与全路线巡逻轨迹高亮直览</small>
                  </div>
                </button>
              </div>
            </section>

            {/* Ecosystem Feature Showcase + Quark Download */}
            <section className="wp-section">
              <div className="wp-section-head">
                <div>
                  <span className="wp-sec-eyebrow">DESKTOP × MOBILE × WEB ECOSYSTEM</span>
                  <h2>搭配客户端：局内自动读 Ban 与无线副屏</h2>
                </div>
                <button type="button" className="d-button d-small wp-download-btn" onClick={() => setDownloadOpen(true)}>
                  <Download size={13} />夸克网盘获取 Windows / Android 版
                </button>
              </div>

              <div className="wp-feature-grid">
                <article className="wp-feature-card">
                  <div className="wp-feature-icon is-gold"><ShieldCheck size={20} /></div>
                  <h3>开局自动读 Ban & 适配评分</h3>
                  <p>PC 端本地实时解析开局禁选盟约（零注入、不上传抓包），结合核心必留条件自动重排最稳可玩阵容。</p>
                </article>
                <article className="wp-feature-card">
                  <div className="wp-feature-icon is-cyan"><Cpu size={20} /></div>
                  <h3>实时战报 & 牌库抽卡概率</h3>
                  <p>四席盟约叠层、兜底/漏怪、Boss 伤害占比与实时剩余牌池超几何单刷/三连概率一目了然。</p>
                </article>
                <article className="wp-feature-card">
                  <div className="wp-feature-icon is-emerald"><Radio size={20} /></div>
                  <h3>置顶穿透悬浮窗 & MuMu 抽屉</h3>
                  <p>支持 Ctrl+Shift+F10 鼠标穿透微缩悬浮窗，以及 MuMu 模拟器右侧自动贴边战术抽屉，单屏轻松跟打。</p>
                </article>
                <article className="wp-feature-card">
                  <div className="wp-feature-icon is-violet"><Smartphone size={20} /></div>
                  <h3>安卓免 Root 副屏 & 分享码互通</h3>
                  <p>同一局域网手机一键变身横屏无线战术副屏；网页与桌面端共用 PRTS1 分享码与社区账号体系。</p>
                </article>
              </div>
            </section>

            {/* Quick Tools + Bandwidth Notice Strip */}
            <section className="wp-quick-strip d-panel">
              <div>
                <strong>安装包夸克网盘分流说明 & 在线工坊入口</strong>
                <p className="d-muted" style={{ margin: '4px 0 0' }}>
                  为降低公益服务器带宽压力与负载、保证全站阵库秒开，桌面端与安卓客户端由夸克网盘统一分流（首次安装后支持应用内自动热更新）。
                </p>
              </div>
              <div className="d-inline">
                <button type="button" className="d-button d-small" onClick={() => setDownloadOpen(true)}>
                  <Download size={13} />网盘下载说明
                </button>
                <button type="button" className="d-button d-small" onClick={() => { setShareError(''); setImportOpen(true); }}>
                  <Upload size={13} />粘贴分享码查看
                </button>
                <button
                  type="button"
                  className="d-button d-primary d-small"
                  onClick={() => navigate(isDesktopViewport ? '/workshop' : '/plaza')}
                >
                  <Layers size={13} />{isDesktopViewport ? '打开可视化配阵器' : '浏览阵容广场'}
                </button>
              </div>
            </section>
          </div>
        </main>
      )}

      {/* 2. PLAZA BROWSE PAGE */}
      {route.view === 'plaza' && (
        <main className="wp-main">
          <section className="wp-plaza-banner">
            {heroBgUrl && <div className="wp-plaza-banner-bg" style={{ backgroundImage: `url(${heroBgUrl})` }} aria-hidden="true" />}
            <div className="wp-plaza-banner-inner">
              <div>
                <span className="wp-sec-eyebrow">PRTS STRONGHOLD // PLAZA</span>
                <h1>开放阵容广场</h1>
                <p>按核心阵营体系快筛，或模拟本局 Ban 选实时重排最稳可玩路线</p>
              </div>
              <div className="wp-hero-cta">
                <button
                  type="button"
                  className={`d-button d-small${banState.bannedCovenants.length > 0 ? ' is-pinned' : ''}`}
                  aria-expanded={banPanelOpen}
                  onClick={() => setBanPanelOpen(v => !v)}
                >
                  <Ban size={13} />
                  <span>本局 Ban 选模拟 ({banState.bannedCovenants.length})</span>
                </button>
                {isDesktopViewport && (
                  <button type="button" className="d-button d-primary d-small" onClick={() => navigate('/workshop')}>
                    <Plus size={13} />创作并发布新阵容
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* 10 Core Covenant Visual Faction Filter Strip */}
          <section className="wp-faction-strip d-panel" aria-label="核心阵营体系快筛">
            <button
              type="button"
              className={`wp-faction-pill${coreCovFilter === '' ? ' is-active' : ''}`}
              aria-pressed={coreCovFilter === ''}
              onClick={() => setCoreCovFilter('')}
            >
              <Compass size={15} />
              <span>全部体系</span>
              <small>{allComps.length}</small>
            </button>
            {ALL_CORE_COVENANT_NAMES.map(cov => {
              const active = coreCovFilter === cov;
              const banned = banState.bannedCovenants.includes(cov);
              const count = coreCovCounts.get(cov) ?? 0;
              return (
                <button
                  key={cov}
                  type="button"
                  className={`wp-faction-pill${active ? ' is-active' : ''}${banned ? ' is-banned' : ''}`}
                  aria-pressed={active}
                  title={banned ? `${cov}（本局已 Ban）` : `只看包含 ${cov} 的阵容`}
                  onClick={() => setCoreCovFilter(prev => (prev === cov ? '' : cov))}
                >
                  <CovenantEmblemSvg name={cov} size={15} />
                  <span>{cov}</span>
                  <small>{count}</small>
                </button>
              );
            })}
          </section>

          {/* Ban Simulation Drawer */}
          {(banPanelOpen || banState.bannedCovenants.length > 0) && (
            <section className="wp-ban-bar d-panel">
              <div className="wp-ban-bar-head">
                <strong style={{ fontSize: 13 }}>本局受限盟约筛选（勾选后卡片将实时计算适配评分）</strong>
                {banState.bannedCovenants.length > 0 && (
                  <div className="wp-active-bans">
                    {banState.bannedCovenants.map(name => (
                      <button key={name} type="button" className="wp-emblem-chip is-banned" onClick={() => handleToggleBan(name)}>
                        <CovenantEmblemSvg name={name} size={13} />
                        <span>{name}</span>
                        <X size={11} />
                      </button>
                    ))}
                    <button type="button" className="d-text-button" onClick={() => setBanState({ bannedCovenants: [], bannedOperators: [] })}>
                      清空 Ban 选
                    </button>
                  </div>
                )}
                <button type="button" className="d-text-button" style={{ marginLeft: 'auto' }} onClick={() => setBanPanelOpen(v => !v)}>
                  {banPanelOpen ? '收起盟约面板' : `展开全部 ${ALL_CORE_COVENANT_NAMES.length + ALL_SUB_COVENANT_NAMES.length} 盟约`}
                </button>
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
                          className={`wp-emblem-chip is-core${active ? ' is-banned' : ''}`}
                          aria-pressed={active}
                          onClick={() => handleToggleBan(name)}
                        >
                          <CovenantEmblemSvg name={name} size={14} />
                          <span>{name}</span>
                          {active && <Ban size={11} />}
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
                          className={`wp-emblem-chip${active ? ' is-banned' : ''}`}
                          aria-pressed={active}
                          onClick={() => handleToggleBan(name)}
                        >
                          <CovenantEmblemSvg name={name} size={13} />
                          <span>{name}</span>
                          {active && <Ban size={10} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Filters & Search Toolbar */}
          <section className="wp-toolbar d-panel">
            <div className="wp-filter-row">
              <div className="d-tabs" role="group" aria-label="来源筛选">
                <button type="button" aria-pressed={sourceTab === 'all'} onClick={() => setSourceTab('all')}>
                  全部 ({allComps.length})
                </button>
                <button type="button" aria-pressed={sourceTab === 'builtin'} onClick={() => setSourceTab('builtin')}>
                  官方公式 ({enrichedBuiltins.length})
                </button>
                {(plazaGuides.length > 0 || sourceTab === 'plaza') && (
                  <button type="button" aria-pressed={sourceTab === 'plaza'} onClick={() => setSourceTab('plaza')}>
                    玩家发布 ({plazaGuides.length})
                  </button>
                )}
                <button type="button" aria-pressed={sourceTab === 'favorite'} onClick={() => setSourceTab('favorite')}>
                  ☆ 收藏 ({mergedFavorites.size})
                </button>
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
                <Search size={14} />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="搜索阵容名、干员（如 砾 / 玛恩纳 / 火陈）、盟约或策略家…"
                />
                {searchQuery && (
                  <button type="button" className="d-text-button" aria-label="清除搜索" onClick={() => setSearchQuery('')}>
                    <X size={13} />
                  </button>
                )}
              </label>

              <div className="wp-sort-pills" role="group" aria-label="排序方式">
                {SORT_OPTIONS.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={sortMode === opt.id}
                    onClick={() => setSortMode(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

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
            {filtered.map((ev, index) => (
              <WebCompCard
                key={ev.comp.id}
                evaluation={ev}
                rankIndex={index}
                banState={banState}
                catalog={seasonCatalog}
                isFavorite={mergedFavorites.has(ev.comp.id)}
                onToggleFavorite={handleToggleFavorite}
                onCopyShareCode={c => void handleCopyShareCode(c)}
                onSelect={handleSelectComp}
              />
            ))}
            {!filtered.length && (
              <div className="d-panel wp-empty">
                <p>当前筛选条件下暂无匹配阵容。</p>
                <div className="d-inline">
                  {(coreCovFilter || difficulty !== '全部' || searchQuery || sourceTab !== 'all') && (
                    <button
                      type="button"
                      className="d-button d-small"
                      onClick={() => {
                        setCoreCovFilter('');
                        setDifficulty('全部');
                        setSourceTab('all');
                        setSearchQuery('');
                      }}
                    >
                      重置所有筛选
                    </button>
                  )}
                  {isDesktopViewport && (
                    <button type="button" className="d-button d-primary d-small" onClick={() => navigate('/workshop')}>
                      <Plus size={13} />去在线配阵创作新阵容
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        </main>
      )}

      {/* 3. WEB-NATIVE COMP DETAIL / FOLLOW-ALONG */}
      {route.view === 'comp' && (
        <main className="wp-detail-wrap">
          {!activeComp ? (
            <div className="d-panel wp-empty">
              <p>正在加载阵容详情，或该阵容已被下架…</p>
              <button type="button" className="d-button d-small" onClick={() => navigate('/plaza')}>返回阵容广场</button>
            </div>
          ) : (
            <WebCompDetailView
              comp={activeComp}
              bans={banState}
              catalog={seasonCatalog}
              round={currentRound}
              onRound={setCurrentRound}
              onBack={() => navigate('/plaza')}
              onOpenImage={(url, title) => setLightboxImage({ url, title })}
              customMapPositions={allMapPositions[activeComp.id]}
              onCopyShareCode={() => void handleCopyShareCode(activeComp)}
              onCloneToWorkshop={() => handleCloneToWorkshop(activeComp)}
              isDesktopViewport={isDesktopViewport}
              isFavorite={mergedFavorites.has(activeComp.id)}
              onToggleFavorite={() => handleToggleFavorite(activeComp.id)}
              isLiked={likedSet.has(activeComp.cloudCompId || activeComp.id)}
              onToggleLike={() => handleToggleLike(activeComp.cloudCompId || activeComp.id)}
              plazaSession={plazaSession}
              onRequireAuth={handleRequireAuth}
              onCommentCountChange={handleCommentCountChange}
            />
          )}
        </main>
      )}

      {/* 4. WEB-NATIVE SPLIT LINEUP BUILDER (/workshop) */}
      {route.view === 'workshop' && (
        <main className="wp-workshop-wrap">
          {!isDesktopViewport ? (
            <div className="d-panel wp-desktop-only-gate">
              <Monitor size={34} />
              <h2>在线可视化配阵工坊仅开放电脑端浏览器</h2>
              <p>为了保证双栏干员/装备图鉴点选、多阶段编队、2.5D 官方战场站位与实时卡片预览体验，手机端暂仅支持查阵容、模拟 Ban 选、跟打与百科查阅。</p>
              <div className="d-inline">
                <button type="button" className="d-button d-primary" onClick={() => navigate('/plaza')}>返回阵容广场</button>
                <button type="button" className="d-button" onClick={() => setDownloadOpen(true)}>
                  <Download size={14} />下载客户端（夸克网盘）
                </button>
              </div>
            </div>
          ) : (
            <Suspense fallback={<div className="d-panel wp-empty">正在加载可视化配阵工坊…</div>}>
              <WebLineupEditor
                savedLineups={savedLocalLineups}
                onSavedLineupsChange={setSavedLocalLineups}
                onGoToComp={handleSelectComp}
                onOpenImage={(url, title) => setLightboxImage({ url, title })}
                editRequest={workshopEditReq}
                plazaSession={plazaSession}
                onRequireAuth={handleRequireAuth}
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

      {/* 5. WEB ENCYCLOPEDIA (/wiki) */}
      {route.view === 'wiki' && (
        <main className="wp-wiki-wrap">
          <Suspense fallback={<div className="d-panel wp-empty">正在加载卫戍协议全资料图鉴…</div>}>
            <div className="wp-wiki-frame">
              <PactEncyclopediaHub
                activeTab={route.tab}
                onChangeTab={tab => navigate(`/wiki?tab=${encodeURIComponent(tab)}`)}
                selectedCompId={allComps[0]?.id ?? '1'}
                onSelectCompId={handleSelectComp}
                bannedCovenants={banState.bannedCovenants}
                selectedMapId={wikiMapId}
                onSelectMapId={setWikiMapId}
                stageMode={wikiStageMode}
                onChangeStageMode={setWikiStageMode}
                selectedPlacement={wikiPlacement}
                onSelectPlacement={setWikiPlacement}
                onOpenImage={(url, title) => setLightboxImage({ url, title })}
              />
            </div>
          </Suspense>
        </main>
      )}

      <footer className="wp-footer">
        <div className="wp-footer-left">
          <span>PRTS Stronghold · 明日方舟《卫戍协议》开源战术辅助与社区阵容广场</span>
          <button type="button" className="d-text-button" onClick={() => setDownloadOpen(true)}>
            客户端夸克网盘分流说明
          </button>
        </div>
        <span>青逝痕 Tenkinoko 制作 · 仅作玩家战术交流工具，非鹰角网络官方站点</span>
      </footer>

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

      <ClientDownloadDialog
        open={downloadOpen}
        onClose={() => setDownloadOpen(false)}
        onCopied={notify}
      />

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
