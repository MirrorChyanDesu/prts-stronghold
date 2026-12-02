// 青逝痕 Tenkinoko 制作
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Ban,
  Check,
  CloudDownload,
  Copy,
  ExternalLink,
  Heart,
  MapPin,
  Monitor,
  Pause,
  Play,
  Radio,
  Smartphone,
  Sparkles,
  Upload,
  Users,
  Wrench,
} from 'lucide-react';
import { hypergeometricAtLeastOne, repeatedRollProb } from '../desktop/deckPoolMath';
import type { SeasonCatalog } from '../data/seasonCatalog';
import { TRANSFER_ITEM_RECIPES } from '../data/strongholdData';
import { PACT_BOSSES, PACT_ENEMIES } from '../data/pactEncyclopedia';
import { CovenantEmblemSvg } from '../components/StrongholdSvgIcons';
import { OFFICIAL_QQ_GROUP, QUARK_DOWNLOAD_URL } from './ClientDownloadDialog';

export interface DeckLabInput {
  poolTotal: number;
  targetRemaining: number;
  shopSlots: number;
  exactTierTotal: number;
}

export interface DeckLabOutput {
  perRollProb: number;
  fiveRollProb: number;
  tripleDiscoverProb: number;
  expectedRolls: number | null;
}

export function computeDeckLabOdds(input: DeckLabInput): DeckLabOutput {
  const perRollProb = hypergeometricAtLeastOne(input.poolTotal, input.targetRemaining, input.shopSlots);
  const fiveRollProb = repeatedRollProb(perRollProb, 5);
  const tripleDiscoverProb = hypergeometricAtLeastOne(input.exactTierTotal, input.targetRemaining, 3);
  const expectedRolls = perRollProb > 0 ? 1 / perRollProb : null;
  return { perRollProb, fiveRollProb, tripleDiscoverProb, expectedRolls };
}

/* ==================== 1. SESSION BOOT SHUTTER OVERLAY ==================== */
export function PlazaBootOverlay({ motionEnabled }: { motionEnabled: boolean }) {
  const [active, setActive] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('prts-booting'),
  );
  const [phase, setPhase] = useState<'idle' | 'armed' | 'opening'>('idle');
  const skippedRef = useRef(false);

  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    try {
      sessionStorage.setItem('prts-plaza-boot', '1');
    } catch {
      // ignore storage errors
    }

    if (!motionEnabled) {
      document.documentElement.classList.remove('prts-booting');
      setActive(false);
      return;
    }

    let armTimer: number | null = null;
    let openTimer: number | null = null;
    let doneTimer: number | null = null;
    let skipTimer: number | null = null;

    const cleanupTimers = () => {
      if (armTimer !== null) window.clearTimeout(armTimer);
      if (openTimer !== null) window.clearTimeout(openTimer);
      if (doneTimer !== null) window.clearTimeout(doneTimer);
      if (skipTimer !== null) window.clearTimeout(skipTimer);
    };

    const finish = () => {
      document.documentElement.classList.remove('prts-booting');
      setActive(false);
    };

    const triggerSkip = () => {
      if (skippedRef.current) return;
      skippedRef.current = true;
      cleanupTimers();
      setPhase('opening');
      skipTimer = window.setTimeout(finish, 240);
    };

    armTimer = window.setTimeout(() => setPhase('armed'), 40);
    openTimer = window.setTimeout(() => {
      skippedRef.current = true;
      setPhase('opening');
    }, 860);
    doneTimer = window.setTimeout(finish, 1340);

    const onKeyOrWheel = () => triggerSkip();
    window.addEventListener('keydown', onKeyOrWheel, { passive: true });
    window.addEventListener('wheel', onKeyOrWheel, { passive: true });
    window.addEventListener('click', onKeyOrWheel, { passive: true });

    return () => {
      cleanupTimers();
      window.removeEventListener('keydown', onKeyOrWheel);
      window.removeEventListener('wheel', onKeyOrWheel);
      window.removeEventListener('click', onKeyOrWheel);
    };
  }, [active, motionEnabled]);

  if (!active) return null;

  return (
    <div
      className="wp-boot-overlay"
      data-phase={phase}
      role="dialog"
      aria-modal="true"
      aria-label="PRTS Stronghold 启动自检"
    >
      <div className="wp-boot-shutter is-top">
        <div className="wp-boot-ruler" />
      </div>
      <div className="wp-boot-shutter is-bottom">
        <div className="wp-boot-hazard" />
      </div>
      <div className="wp-boot-laser" />
      <div className="wp-boot-plate">
        <span className="wp-boot-eyebrow">RHODES ISLAND :// PRTS STRONGHOLD</span>
        <strong className="wp-boot-title">V3_1_1 // SEQUENCE I TACTICAL PORTAL</strong>
        <span className="wp-boot-skip">CLICK OR PRESS ANY KEY TO SKIP</span>
      </div>
    </div>
  );
}

/* ==================== 2. PERSISTENT VISUAL WORLD BACKDROP ==================== */
export function PlazaVisualWorld({ isHome, motionEnabled }: { isHome: boolean; motionEnabled: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof window === 'undefined') return;

    if (!isHome) {
      el.style.setProperty('--wp-vw-opacity', '0.14');
      return;
    }

    let rafId: number | null = null;
    const syncOpacity = () => {
      rafId = null;
      const denom = Math.max(1, 0.9 * window.innerHeight);
      const f = Math.max(0.08, 1 - window.scrollY / denom);
      const smooth = f * f * (3 - 2 * f);
      el.style.setProperty('--wp-vw-opacity', smooth.toFixed(4));
    };

    syncOpacity();

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(syncOpacity);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [isHome]);

  return (
    <div
      ref={rootRef}
      className={`wp-visual-world${motionEnabled ? '' : ' is-static'}`}
      aria-hidden="true"
    >
      <div className="wp-vw-grid" />
      <div className="wp-vw-orbit is-1" />
      <div className="wp-vw-orbit is-2" />
      <div className="wp-vw-orbit is-3" />
    </div>
  );
}

/* ==================== 3. LIVE TELEMETRY & HYPERGEOMETRIC LAB ==================== */
interface DemoSeatRow {
  seat: number;
  tag: string;
  tier: number;
  hp: number;
  assists: number;
  leaks: number;
  bossPct: number;
  bonds: { name: string; label: string; tone: 'gold' | 'cyan' | 'stack' }[];
}

const DEMO_SEATS: readonly DemoSeatRow[] = [
  {
    seat: 1,
    tag: '我方',
    tier: 5,
    hp: 28,
    assists: 12,
    leaks: 0,
    bossPct: 34,
    bonds: [
      { name: '乌萨斯', label: '6乌萨斯', tone: 'gold' },
      { name: '卡西米尔', label: '4卡西米尔', tone: 'cyan' },
      { name: '不屈', label: '165不屈', tone: 'stack' },
    ],
  },
  {
    seat: 2,
    tag: '队友',
    tier: 5,
    hp: 24,
    assists: 8,
    leaks: 1,
    bossPct: 26,
    bonds: [
      { name: '拉特兰', label: '6拉特兰', tone: 'gold' },
      { name: '精准', label: '4精准', tone: 'cyan' },
    ],
  },
  {
    seat: 3,
    tag: '队友',
    tier: 4,
    hp: 19,
    assists: 5,
    leaks: 2,
    bossPct: 16,
    bonds: [{ name: '维多利亚', label: '6维多利亚', tone: 'gold' }],
  },
  {
    seat: 4,
    tag: '队友',
    tier: 6,
    hp: 31,
    assists: 14,
    leaks: 0,
    bossPct: 24,
    bonds: [
      { name: '谢拉格', label: '6谢拉格', tone: 'gold' },
      { name: '灵巧', label: '520灵巧', tone: 'stack' },
    ],
  },
];

const SHOP_TIER_PRESETS: readonly {
  id: string;
  label: string;
  poolTotal: number;
  shopSlots: number;
  exactTierTotal: number;
}[] = [
  { id: 't3', label: '3本 · 4槽 (池120 / 同阶90)', poolTotal: 120, shopSlots: 4, exactTierTotal: 90 },
  { id: 't4', label: '4本 · 5槽 (池155 / 同阶75)', poolTotal: 155, shopSlots: 5, exactTierTotal: 75 },
  { id: 't5', label: '5本 · 5槽 (池185 / 同阶54)', poolTotal: 185, shopSlots: 5, exactTierTotal: 54 },
  { id: 't6', label: '6本 · 6槽 (池210 / 同阶36)', poolTotal: 210, shopSlots: 6, exactTierTotal: 36 },
];

const REMAINING_OPTIONS = [1, 2, 3, 5, 9, 0] as const;

export function LiveTelemetryHudPreview({ catalog }: { catalog: SeasonCatalog }) {
  const [presetId, setPresetId] = useState<string>('t3');
  const [targetRemaining, setTargetRemaining] = useState<number>(9);

  const preset = SHOP_TIER_PRESETS.find(p => p.id === presetId) ?? SHOP_TIER_PRESETS[0];
  const odds = useMemo(
    () => computeDeckLabOdds({
      poolTotal: preset.poolTotal,
      targetRemaining,
      shopSlots: preset.shopSlots,
      exactTierTotal: preset.exactTierTotal,
    }),
    [preset, targetRemaining],
  );

  const maxMetric = 14;

  return (
    <div className="wp-telem-root">
      <div className="wp-telem-banner">
        <span>CLIENT LIVE TELEMETRY // 客户端实局遥测形态与真实牌库算法试算</span>
        <small>{catalog.seasonLabel}</small>
      </div>

      {/* Upper: 4-seat dual-track simulation strip */}
      <div className="wp-telem-seats" aria-label="四席双轨实时态势拟真演示">
        {DEMO_SEATS.map(row => (
          <div key={row.seat} className={`wp-telem-seat${row.seat === 1 ? ' is-self' : ''}`}>
            <div className="wp-telem-seat-head">
              <span className="wp-telem-seat-id">
                <em>#{row.seat}</em>
                <strong>{row.tag}</strong>
              </span>
              <span className="wp-telem-seat-stats">
                <span className="wp-telem-tier">{row.tier}本</span>
                <span className="wp-telem-hp"><Heart size={10} />{row.hp}</span>
              </span>
            </div>

            <div className="wp-telem-bonds">
              {row.bonds.map(b => (
                <span key={b.label} className={`wp-telem-bond is-${b.tone}`}>
                  <CovenantEmblemSvg name={b.name} size={11} />
                  <span>{b.label}</span>
                </span>
              ))}
            </div>

            <div className="wp-telem-bars">
              <div className="wp-telem-bar-row">
                <span>兜</span>
                <div className="wp-telem-track">
                  <i className="is-assist" style={{ width: `${(row.assists / maxMetric) * 100}%` }} />
                </div>
                <b>{row.assists}</b>
              </div>
              <div className="wp-telem-bar-row">
                <span>漏</span>
                <div className="wp-telem-track">
                  {row.leaks > 0 && (
                    <i className="is-leak" style={{ width: `${(row.leaks / maxMetric) * 100}%` }} />
                  )}
                </div>
                <b>{row.leaks}</b>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* R15 Boss Damage Contribution Mini Bar */}
      <div className="wp-telem-boss-bar" aria-label="R15 Boss 团队削血贡献">
        <div className="wp-telem-boss-head">
          <span>R15 BOSS 团队削血贡献（客户端四席汇总示意）</span>
          <small>100% 联机同步</small>
        </div>
        <div className="wp-telem-boss-track">
          {DEMO_SEATS.map(s => (
            <span
              key={s.seat}
              className={`wp-telem-boss-seg is-s${s.seat}`}
              style={{ width: `${s.bossPct}%` }}
              title={`#${s.seat} ${s.tag} · ${s.bossPct}%`}
            >
              #{s.seat} {s.bossPct}%
            </span>
          ))}
        </div>
      </div>

      {/* Lower: Interactive Hypergeometric Deck Pool Calculator */}
      <div className="wp-decklab">
        <div className="wp-decklab-head">
          <strong>超几何牌库抽卡概率试算</strong>
          <span>无放回精准计算 · hypergeometricAtLeastOne</span>
        </div>

        <div className="wp-decklab-controls">
          <div className="wp-decklab-group" role="group" aria-label="商店档位预设">
            {SHOP_TIER_PRESETS.map(p => (
              <button
                key={p.id}
                type="button"
                aria-pressed={presetId === p.id}
                onClick={() => setPresetId(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="wp-decklab-counts" role="group" aria-label="目标干员剩余张数">
            <span className="wp-decklab-label">目标干员池内剩余：</span>
            {REMAINING_OPTIONS.map(cnt => (
              <button
                key={cnt}
                type="button"
                aria-pressed={targetRemaining === cnt}
                onClick={() => setTargetRemaining(cnt)}
              >
                {cnt} 张
              </button>
            ))}
          </div>
        </div>

        <div className="wp-decklab-metrics">
          <div className="wp-decklab-metric is-accent">
            <small>单刷命中率</small>
            <strong>{(odds.perRollProb * 100).toFixed(1)}%</strong>
          </div>
          <div className="wp-decklab-metric">
            <small>5连刷出率</small>
            <strong>{(odds.fiveRollProb * 100).toFixed(1)}%</strong>
          </div>
          <div className="wp-decklab-metric">
            <small>三连升阶三选一</small>
            <strong>{(odds.tripleDiscoverProb * 100).toFixed(1)}%</strong>
          </div>
          <div className="wp-decklab-metric">
            <small>期望刷新次数</small>
            <strong>{odds.expectedRolls === null ? '—' : `${odds.expectedRolls.toFixed(1)} 次`}</strong>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ==================== 4. FIVE-COLUMN TELEMETRY STATS RIBBON ==================== */
export function PlazaStatsRibbon({
  catalog,
  totalCompsCount,
}: {
  catalog: SeasonCatalog;
  totalCompsCount: number;
}) {
  const activeOps = useMemo(() => catalog.operators.filter(o => !o.retired), [catalog.operators]);
  const regularCount = useMemo(() => activeOps.filter(o => !o.isAssist).length, [activeOps]);
  const assistCount = useMemo(() => activeOps.filter(o => o.isAssist).length, [activeOps]);
  const covenantTotal = catalog.coreCovenants.length + catalog.subCovenants.length;
  const recipeCount = TRANSFER_ITEM_RECIPES.length;
  const bossCount = PACT_BOSSES.length;
  const normalBossCount = useMemo(() => PACT_BOSSES.filter(b => !b.isHidden).length, []);
  const hiddenBossCount = useMemo(() => PACT_BOSSES.filter(b => b.isHidden).length, []);
  const enemyCount = PACT_ENEMIES.length;

  const stats = [
    {
      kicker: '01 // OPERATORS',
      value: activeOps.length,
      unit: '名干员',
      sub: `${regularCount} 常规 + ${assistCount} 六星外援 · V3_1_1`,
      primary: true,
    },
    {
      kicker: '02 // COVENANTS',
      value: covenantTotal,
      unit: '项盟约',
      sub: `${catalog.coreCovenants.length} 核心 + ${catalog.subCovenants.length} 附加 · 27 枚原版图标`,
      primary: false,
    },
    {
      kicker: '03 // ARMORY & TACTICS',
      value: catalog.equips.length,
      unit: '件装备',
      sub: `${recipeCount} 条转职合成 · ${catalog.strategists.length} 名策略家`,
      primary: false,
    },
    {
      kicker: '04 // BOSS & INTEL',
      value: bossCount,
      unit: '名首领',
      sub: `${normalBossCount} 常规 + ${hiddenBossCount} 隐秘 · 22 路线图 · ${enemyCount} 敌方`,
      primary: false,
    },
    {
      kicker: '05 // LINEUPS & ARENAS',
      value: totalCompsCount,
      unit: '套阵容',
      sub: `${catalog.maps.length} 张官方战场 · 20 张 910×512 原图`,
      primary: false,
    },
  ];

  return (
    <section className="wp-stats-ribbon wp-reveal" aria-label="核心战术数据库规模">
      {stats.map((st, idx) => (
        <article
          key={st.kicker}
          className={`wp-stat-col${st.primary ? ' is-primary' : ''}`}
          style={{ ['--reveal-delay' as string]: `${idx * 70}ms` }}
        >
          <span className="wp-stat-kicker">{st.kicker}</span>
          <div className="wp-stat-val-row">
            <strong>{st.value}</strong>
            <span>{st.unit}</span>
          </div>
          <small className="wp-stat-sub">{st.sub}</small>
        </article>
      ))}
    </section>
  );
}

/* ==================== 5. 5-CHANNEL TACTICAL FEATURES SHOWCASE ==================== */
const CHANNELS = [
  {
    code: 'CH 01',
    title: '开局禁选识别与适配评分',
    brief: '本机 WinRT OCR + 手动点选双引擎，三档适配度实时重排。',
  },
  {
    code: 'CH 02',
    title: '多阶段演进与 2.5D 官方战场',
    brief: '15 回合逐拍指挥台与 10 张官方战场 4 机位角点透视映射。',
  },
  {
    code: 'CH 03',
    title: '实局四席遥测与超几何牌库',
    brief: '四席盟约叠层、漏/兜双轨条与实时剩余卡池无放回抽卡概率。',
  },
  {
    code: 'CH 04',
    title: '穿透微缩 HUD / MuMu 抽屉 / 安卓副屏',
    brief: '单屏挂机、模拟器贴边与免 Root 无线副屏全形态跟打覆盖。',
  },
  {
    code: 'CH 05',
    title: '13字云端短码与双栏可视化配阵',
    brief: 'PRTS# 云端去重短码压缩 + 网页端双栏干员/装备实时拼阵。',
  },
] as const;

export function PlazaFeaturesShowcase({
  catalog,
  motionEnabled,
  compsCount,
  onNavigate,
  onOpenImport,
  onOpenDownload,
  onOpenSampleComp,
}: {
  catalog: SeasonCatalog;
  motionEnabled: boolean;
  compsCount: number;
  onNavigate(path: string): void;
  onOpenImport(): void;
  onOpenDownload(): void;
  onOpenSampleComp(): void;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const [inView, setInView] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [autoMode, setAutoMode] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          setInView(entry.isIntersecting);
        }
      },
      { threshold: 0.35 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!inView || !motionEnabled || !autoMode) return;
    const timer = window.setInterval(() => {
      setTick(prev => {
        if (prev + 1 >= 80) {
          setActiveIdx(i => (i + 1) % CHANNELS.length);
          return 0;
        }
        return prev + 1;
      });
    }, 100);
    return () => window.clearInterval(timer);
  }, [autoMode, inView, motionEnabled]);

  const handleSelectChannel = useCallback((idx: number) => {
    setActiveIdx(idx);
    setAutoMode(false);
    setTick(0);
  }, []);

  const currentCh = CHANNELS[activeIdx];

  return (
    <section
      id="features"
      ref={sectionRef}
      className="wp-features-sec wp-reveal"
      aria-label="PRTS Stronghold 五大核心战术终端特性"
    >
      <div className="wp-section-head">
        <div>
          <span className="wp-sec-eyebrow">SYSTEM CAPABILITIES // 01–05</span>
          <h2 className="wp-plate-heading">五频道实机战术矩阵</h2>
        </div>
        <span className="wp-section-meta">真实客户端功能与算法直连演示 · 共 {compsCount} 套方案</span>
      </div>

      <div className="wp-showcase-grid">
        <div className="wp-ch-list" role="tablist" aria-label="功能频道列表">
          {CHANNELS.map((ch, idx) => {
            const active = idx === activeIdx;
            return (
              <button
                key={ch.code}
                type="button"
                role="tab"
                aria-selected={active}
                className={`wp-ch-btn${active ? ' is-active' : ''}`}
                onClick={() => handleSelectChannel(idx)}
              >
                <div className="wp-ch-btn-top">
                  <span className="wp-ch-code">{ch.code}</span>
                  <strong>{ch.title}</strong>
                </div>
                <small>{ch.brief}</small>
                <span className="wp-ch-progress-track" aria-hidden="true">
                  <i
                    className="wp-ch-progress-fill"
                    style={{
                      transform: `scaleX(${active ? (autoMode && motionEnabled ? tick / 80 : 1) : 0})`,
                    }}
                  />
                </span>
              </button>
            );
          })}
        </div>

        <div className="wp-ch-inspector" role="tabpanel" aria-label={currentCh.title}>
          <header className="wp-ch-insp-bar">
            <span className="wp-ch-insp-title">
              <b>{currentCh.code} / 05</b>
              <span>// {currentCh.title}</span>
            </span>
            <button
              type="button"
              className="wp-ch-mode-btn"
              onClick={() => {
                setAutoMode(v => !v);
                setTick(0);
              }}
            >
              {autoMode && motionEnabled ? <Pause size={11} /> : <Play size={11} />}
              <span>{autoMode ? 'AUTO 8S' : 'MANUAL'}</span>
            </button>
          </header>

          <div className="wp-ch-insp-body">
            {activeIdx === 0 && (
              <div className="wp-ch-panel">
                <p className="wp-ch-lead">
                  根据局内禁用盟约（桌面端开局由本机 WinRT 原生 OCR 自动识别，网页端支持一键点选），结合每套阵容的
                  <strong>核心必留干员</strong>与<strong>刚需盟约</strong>即时判分排序：
                </p>
                <div className="wp-ch1-tiers">
                  <div className="wp-ch1-card is-optimal">
                    <div className="wp-ch1-badge"><Check size={13} /> 最优可玩 · SCORE 100</div>
                    <strong>核心干员与刚需盟约 0 冲突</strong>
                    <div className="wp-ch1-covs">
                      <span><CovenantEmblemSvg name="乌萨斯" size={12} />乌萨斯</span>
                      <span><CovenantEmblemSvg name="不屈" size={12} />不屈</span>
                    </div>
                  </div>
                  <div className="wp-ch1-card is-degraded">
                    <div className="wp-ch1-badge"><Sparkles size={13} /> 可行变阵 · SCORE 72</div>
                    <strong>可选挂件受限，自动提示下位替代</strong>
                    <div className="wp-ch1-covs">
                      <span><CovenantEmblemSvg name="精准" size={12} />精准(按需)</span>
                    </div>
                  </div>
                  <div className="wp-ch1-card is-blocked">
                    <div className="wp-ch1-badge"><Ban size={13} /> 核心受限 · SCORE 45</div>
                    <strong>关键大C或核心盟约被禁，规避天谴开局</strong>
                    <div className="wp-ch1-covs">
                      <span><CovenantEmblemSvg name="卡西米尔" size={12} />卡西米尔(已禁)</span>
                    </div>
                  </div>
                </div>
                <div className="wp-ch-actions">
                  <button type="button" className="wp-endfield-btn" onClick={() => onNavigate('/plaza')}>
                    <span>一键进入广场筛选</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            )}

            {activeIdx === 1 && (
              <div className="wp-ch-panel">
                <p className="wp-ch-lead">
                  每套攻略拆解 R1–R15 逐回合升本节奏、阶段上阵干员与出装备注，并内置
                  <strong> {catalog.maps.length} 张官方 910×512px 战场</strong>（道中 / Boss 双形态共 20 张原图）四机位角点校准：
                </p>
                <div className="wp-ch2-grid">
                  {catalog.maps.slice(0, 4).map(m => {
                    const q = m.boardQuad;
                    const quadText = q
                      ? `[${q[0][0]},${q[0][1]}] → [${q[1][0]},${q[1][1]}] → [${q[2][0]},${q[2][1]}] → [${q[3][0]},${q[3][1]}]`
                      : '标准 10×4 棋盘映射';
                    return (
                      <div key={m.id} className="wp-ch2-map">
                        <div className="wp-ch2-map-top">
                          <span className="wp-ch2-code"><MapPin size={12} />{m.code || m.id.toUpperCase()}</span>
                          <strong>{m.shortName || m.name}</strong>
                        </div>
                        <small>{m.region} · {m.imageWidth ?? 910}×{m.imageHeight ?? 512}</small>
                        <code>{quadText}</code>
                      </div>
                    );
                  })}
                </div>
                <div className="wp-ch-actions">
                  <button type="button" className="wp-endfield-btn" onClick={onOpenSampleComp}>
                    <span>打开示例攻略</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            )}

            {activeIdx === 2 && <LiveTelemetryHudPreview catalog={catalog} />}

            {activeIdx === 3 && (
              <div className="wp-ch-panel">
                <p className="wp-ch-lead">
                  桌面客户端提供不遮挡游戏画面的三种低侵入联动形态，并支持同一局域网手机免 Root 配对作为无线副屏：
                </p>
                <div className="wp-ch4-grid">
                  <article className="wp-ch4-card">
                    <span className="wp-ch4-tag"><Monitor size={13} /> Ctrl+Shift+F10 穿透浮窗</span>
                    <strong>三档精确微缩缩放</strong>
                    <div className="wp-ch4-specs">
                      <code>500 × 248</code>
                      <code>580 × 280</code>
                      <code>660 × 316</code>
                    </div>
                    <small>置顶透明鼠标穿透，单屏玩家无需频繁 Alt+Tab 切屏。</small>
                  </article>
                  <article className="wp-ch4-card">
                    <span className="wp-ch4-tag"><Radio size={13} /> MuMu 右侧自动贴边</span>
                    <strong>mumu-drawer / rail 双模式</strong>
                    <small>完整版展开 MuMu 右侧战术抽屉（mumu-drawer）；Lite 卫戍战报仪切换窄轨贴边（rail）。</small>
                  </article>
                  <article className="wp-ch4-card">
                    <span className="wp-ch4-tag"><Smartphone size={13} /> Android 免 Root 无线副屏</span>
                    <strong>局域网扫码 / IP 配对</strong>
                    <small>横屏同步 PC 端四席态势、当前回合操作指令与战报截图相册。</small>
                  </article>
                </div>
                <div className="wp-ch-actions">
                  <button type="button" className="wp-cyan-btn" onClick={onOpenDownload}>
                    <CloudDownload size={14} />
                    <span>获取桌面 / 安卓客户端</span>
                  </button>
                </div>
              </div>
            )}

            {activeIdx === 4 && (
              <div className="wp-ch-panel">
                <p className="wp-ch-lead">
                  云端共享码自动对阵容结构去重索引，将动辄数千字的完整多阶段+棋盘站位方案压缩为群聊友好的 13 字短码：
                </p>
                <div className="wp-ch5-compare">
                  <div className="wp-ch5-box is-short">
                    <small>CLOUD SHORT CODE // 13 字云端去重短码</small>
                    <strong>PRTS#ABCD2345</strong>
                    <span>仅 13 个字符 · 群聊/微信一秒复制导入（离线自动回退 PRTS1-）</span>
                  </div>
                  <div className="wp-ch5-arrow" aria-hidden="true">⇄</div>
                  <div className="wp-ch5-box is-long">
                    <small>RAW PAYLOAD // 完整多阶段 + 10 战场站位坐标</small>
                    <strong>~5,850 字符 JSON / 离线流</strong>
                    <span>完整保留 R1–R15 手动指令、干员技能/模组/精锐及 2.5D 站位</span>
                  </div>
                </div>
                <div className="wp-ch-actions">
                  <button type="button" className="wp-endfield-btn" onClick={onOpenImport}>
                    <Upload size={14} />
                    <span>一键粘贴分享码</span>
                  </button>
                  <button type="button" className="wp-cyan-btn" onClick={() => onNavigate('/workshop')}>
                    <Wrench size={14} />
                    <span>进入在线配阵工坊</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ==================== 6. FOUR-TERMINAL PRODUCT MATRIX ==================== */
const MATRIX_COLUMNS = [
  {
    id: 'full',
    title: 'Windows 完整版',
    subtitle: 'PRTS Stronghold · 5 域终端',
    tone: 'gold',
    items: [
      { label: '开局读 Ban', val: '本机 WinRT 原生 OCR 自动读 Ban', ok: true },
      { label: '实时战报 & 牌库', val: '四席态势 + 超几何概率 + Npcap 监听', ok: true },
      { label: 'HUD / 贴边', val: 'Ctrl+Shift+F10 穿透浮窗 + MuMu 抽屉', ok: true },
      { label: '攻略 / 工坊 / 图鉴', val: '5 域全套：跟打 + 双栏配阵 + 全百科', ok: true },
      { label: '分享码互通', val: 'PRTS# 13字短码 / PRTS1- 离线码', ok: true },
    ],
  },
  {
    id: 'lite',
    title: 'Windows 纯净版',
    subtitle: 'Stronghold Lite · 卫戍战报仪',
    tone: 'cyan',
    items: [
      { label: '开局读 Ban', val: '无 OCR / 攻略页，专注纯对局战报监测', ok: false },
      { label: '实时战报 & 牌库', val: '极简纯战报 + 牌库超几何抽卡概率', ok: true },
      { label: 'HUD / 贴边', val: '置顶穿透微缩 HUD + MuMu 窄轨 rail', ok: true },
      { label: '攻略 / 工坊 / 图鉴', val: '剥离攻略图与盟约 OCR，专注纯监测', ok: false },
      { label: '分享码互通', val: '独立签名发布，与主线数据隔离运行', ok: true },
    ],
  },
  {
    id: 'android',
    title: 'Android 免 Root 端',
    subtitle: '随行无线战术副屏',
    tone: 'emerald',
    items: [
      { label: '开局读 Ban', val: '同局域网配对同步 PC 完整版识图状态', ok: true },
      { label: '实时战报 & 牌库', val: '无线同步四席战报与战报相册保存', ok: true },
      { label: 'HUD / 贴边', val: '横屏专属战术副屏，大屏游戏零遮挡', ok: true },
      { label: '攻略 / 工坊 / 图鉴', val: '随身速览回合跟打、站位与出装提示', ok: true },
      { label: '分享码互通', val: 'PRTS# 13字短码 / PRTS1- 导入分享', ok: true },
    ],
  },
  {
    id: 'web',
    title: 'Web 公网广场',
    subtitle: 'plaza.prts325.top · 免装直达',
    tone: 'slate',
    items: [
      { label: '开局读 Ban', val: '开局手动点选 26 盟约即时判分重排', ok: true },
      { label: '实时战报 & 牌库', val: '内置超几何牌库试算与客户端态势预览', ok: true },
      { label: 'HUD / 贴边', val: '浏览器多端自适应，无需下载安装即可查阵', ok: false },
      { label: '攻略 / 工坊 / 图鉴', val: '完整阵容广场 + 桌面双栏工坊 + 全图鉴', ok: true },
      { label: '分享码互通', val: 'PRTS# 云端短码生成/去重导入 + 社区账号', ok: true },
    ],
  },
] as const;

export function PlazaProductMatrix() {
  return (
    <section className="wp-matrix-sec wp-reveal" aria-label="四端产品矩阵对比">
      <div className="wp-section-head">
        <div>
          <span className="wp-sec-eyebrow">MULTI-TERMINAL ECOSYSTEM</span>
          <h2 className="wp-plate-heading">四端产品能力矩阵</h2>
        </div>
        <span className="wp-section-meta">全端共享数据规范 · 按各自定位严守边界</span>
      </div>

      <div className="wp-matrix-grid">
        {MATRIX_COLUMNS.map(col => (
          <article key={col.id} className={`wp-matrix-col is-${col.tone}`}>
            <header className="wp-matrix-head">
              <strong>{col.title}</strong>
              <small>{col.subtitle}</small>
            </header>
            <ul>
              {col.items.map(row => (
                <li key={row.label} className={row.ok ? 'is-yes' : 'is-no'}>
                  <span>{row.label}</span>
                  <strong>{row.val}</strong>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}

/* ==================== 7. DOWNLOAD & QQ GROUP SECTION ==================== */
export function PlazaDownloadSection({ onCopied }: { onCopied?(msg: string): void }) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedQq, setCopiedQq] = useState(false);
  const urlTimerRef = useRef<number | null>(null);
  const qqTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (urlTimerRef.current !== null) window.clearTimeout(urlTimerRef.current);
    if (qqTimerRef.current !== null) window.clearTimeout(qqTimerRef.current);
  }, []);

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(QUARK_DOWNLOAD_URL);
      setCopiedUrl(true);
      onCopied?.('已复制夸克网盘下载地址');
      if (urlTimerRef.current !== null) window.clearTimeout(urlTimerRef.current);
      urlTimerRef.current = window.setTimeout(() => {
        urlTimerRef.current = null;
        setCopiedUrl(false);
      }, 1600);
    } catch {
      onCopied?.('复制失败，请手动复制夸克网盘地址');
    }
  };

  const copyQq = async () => {
    try {
      await navigator.clipboard.writeText(OFFICIAL_QQ_GROUP);
      setCopiedQq(true);
      onCopied?.(`已复制官方 QQ 群号：${OFFICIAL_QQ_GROUP}`);
      if (qqTimerRef.current !== null) window.clearTimeout(qqTimerRef.current);
      qqTimerRef.current = window.setTimeout(() => {
        qqTimerRef.current = null;
        setCopiedQq(false);
      }, 1600);
    } catch {
      onCopied?.(`复制失败，请手动搜索群号 ${OFFICIAL_QQ_GROUP}`);
    }
  };

  return (
    <section id="download" className="wp-download-sec wp-reveal" aria-label="客户端与群文件下载">
      <div className="wp-dl-baseline">
        <span className="wp-dl-baseline-dot" aria-hidden="true" />
        <strong>RELEASE BASELINE // v2.2.0 正式版（支持客户端内静默热更新） · DATA // CN V3_1_1 [序列 I]</strong>
      </div>

      <div className="wp-dl-channels is-home">
        <article className="wp-dl-channel-card is-quark">
          <div className="wp-dl-channel-head">
            <span className="wp-dl-channel-tag">CHANNEL 01 · 夸克网盘高速分流</span>
            <strong>免登录直下全平台安装包</strong>
          </div>
          <p className="wp-dl-channel-desc">
            统一收录 Windows 完整版、Stronghold Lite 卫戍战报仪与 Android APK；装好后可在客户端内自动在线热更新。
          </p>
          <div className="wp-dl-code-box">
            <code>{QUARK_DOWNLOAD_URL}</code>
          </div>
          <div className="wp-dl-channel-actions">
            <a
              className="wp-endfield-btn wp-dl-go"
              href={QUARK_DOWNLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              <CloudDownload size={15} />
              <span>前往夸克网盘下载</span>
              <ExternalLink size={13} />
            </a>
            <button type="button" className="d-button d-small" onClick={() => void copyUrl()}>
              {copiedUrl ? <Check size={13} /> : <Copy size={13} />}
              <span>{copiedUrl ? '已复制' : '复制网盘链接'}</span>
            </button>
          </div>
        </article>

        <article className="wp-dl-channel-card is-qq">
          <div className="wp-dl-channel-head">
            <span className="wp-dl-channel-tag">CHANNEL 02 · 官方 QQ 群文件下载</span>
            <strong>加群实时同步最新客户端与内测包</strong>
          </div>
          <div className="wp-dl-qq-plate">
            <small>OFFICIAL QQ GROUP NUMBER</small>
            <strong>{OFFICIAL_QQ_GROUP}</strong>
          </div>
          <p className="wp-dl-channel-desc">
            群文件第一时间同步最新版安装包、热更新补丁说明与序列 I 高分阵容实战交流。
          </p>
          <div className="wp-dl-channel-actions">
            <button type="button" className="wp-cyan-btn" onClick={() => void copyQq()}>
              {copiedQq ? <Check size={14} /> : <Users size={14} />}
              <span>{copiedQq ? '已复制群号' : `复制 QQ 群号 ${OFFICIAL_QQ_GROUP}`}</span>
            </button>
          </div>
        </article>
      </div>
    </section>
  );
}
