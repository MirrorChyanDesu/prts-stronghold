// 青逝痕 Tenkinoko 制作
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Crown,
  Flame,
  Grid,
  Heart,
  LayoutGrid,
  List,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldAlert,
  Skull,
  Sparkles,
  Swords,
  Users,
  X,
} from 'lucide-react';
import {
  PACT_BOSSES,
  PACT_COVENANTS,
  PACT_ENEMIES,
  PACT_OPERATORS,
  PACT_STRATEGIES,
  PACT_WEAPONS,
  ROMAN_TIER,
  filterPactEnemies,
  filterPactOperators,
  filterPactStrategies,
  filterPactWeapons,
  type PactOperator,
} from '../data/pactEncyclopedia';
import {
  META_COMPS,
  TRANSFER_ITEM_RECIPES,
  type OperatorPlacement,
  type TransferItemRecipe,
} from '../data/strongholdData';
import { BOSS_ENCOUNTERS } from '../data/bossEncounterData';
import enemyPortraitsJson from '../desktop/enemyPortraits.json';
import enemyPortraitsUrl from '../desktop/enemyPortraits.webp';
import { EquipIcon } from '../desktop/EquipIcon';
import { resolveOperatorAvatars } from '../data/prtsAvatars';
import { OperatorAvatar } from './OperatorAvatar';
import { CovenantEmblemSvg } from './StrongholdSvgIcons';
import { operatorAbilities } from './referenceData';
import { Tactical2DMapView } from './Tactical2DMapView';
import { StackingCalculatorView } from './StackingCalculatorView';
import { BossRoutes } from './BossRoutes';
import './pactEncyclopedia.css';

export type PactReferenceTab =
  | 'operators'
  | 'covenants'
  | 'weapons'
  | 'strategies'
  | 'bosses'
  | 'enemies'
  | 'tactical'
  | 'calculator';

interface PactEncyclopediaHubProps {
  activeTab: PactReferenceTab;
  onChangeTab: (tab: PactReferenceTab) => void;
  selectedCompId: string;
  onSelectCompId: (id: string) => void;
  bannedCovenants: string[];
  selectedMapId: string;
  onSelectMapId: (id: string) => void;
  stageMode: '道中' | 'Boss战';
  onChangeStageMode: (mode: '道中' | 'Boss战') => void;
  selectedPlacement: OperatorPlacement | null;
  onSelectPlacement: (node: OperatorPlacement | null) => void;
  onOpenImage: (url: string, title: string) => void;
}

const TIER_COLORS: Record<number, string> = {
  1: '#c8cdd6',
  2: '#4ade80',
  3: '#38bdf8',
  4: '#c084fc',
  5: '#ffe600',
  6: '#fb923c',
};

const enemySlotMap = new Map<string, number>(
  (enemyPortraitsJson.ids as string[]).map((id, idx) => [id, idx]),
);
const enemyPortraitRows = Math.ceil(enemyPortraitsJson.ids.length / enemyPortraitsJson.columns);

function EnemyPortraitBadge({ id, size = 34 }: { id?: string; size?: number }) {
  if (!id) return null;
  const direct = enemySlotMap.get(id) ?? enemySlotMap.get(id.replace(/_[23]$/, ''));
  if (direct === undefined) {
    return (
      <span
        style={{
          width: size,
          height: size,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#0a0c10',
          border: '1px solid rgba(255,255,255,0.12)',
          borderRadius: 2,
          color: '#64748b',
          flexShrink: 0,
        }}
      >
        <Skull size={Math.round(size * 0.5)} />
      </span>
    );
  }
  const col = direct % enemyPortraitsJson.columns;
  const row = Math.floor(direct / enemyPortraitsJson.columns);
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        display: 'inline-block',
        flexShrink: 0,
        borderRadius: 2,
        border: '1px solid rgba(255,255,255,0.14)',
        backgroundColor: '#0a0c10',
        backgroundImage: `url(${enemyPortraitsUrl})`,
        backgroundSize: `${enemyPortraitsJson.columns * 100}% ${enemyPortraitRows * 100}%`,
        backgroundPosition: `${(col * 100) / (enemyPortraitsJson.columns - 1)}% ${(row * 100) / (enemyPortraitRows - 1)}%`,
      }}
    />
  );
}

function OpMiniPortrait({ name, size = 24 }: { name: string; size?: number }) {
  const item = resolveOperatorAvatars(name)[0];
  const src = item?.avatarUrl || item?.remoteAvatarUrl;
  if (!src) {
    return (
      <span
        style={{
          width: size,
          height: size,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#1e2430',
          border: '1px solid rgba(255,255,255,0.14)',
          borderRadius: 2,
          fontSize: Math.max(9, Math.round(size * 0.48)),
          fontWeight: 700,
          color: '#cbd5e1',
          flexShrink: 0,
        }}
      >
        {name.slice(0, 1)}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={name}
      width={size}
      height={size}
      loading="lazy"
      style={{
        width: size,
        height: size,
        objectFit: 'cover',
        borderRadius: 2,
        border: '1px solid rgba(255,255,255,0.14)',
        background: '#0a0c10',
        flexShrink: 0,
      }}
    />
  );
}

function formatWan(num: number): string {
  if (!num) return '—';
  if (num >= 10000) return `${(num / 10000).toFixed(num >= 100000 ? 1 : 2)}万`;
  return num.toLocaleString('zh-CN');
}

const PRIMARY_TABS: {
  id: PactReferenceTab;
  label: string;
  count: number;
  Icon: React.ComponentType<{ size?: number }>;
}[] = [
  { id: 'operators', label: '干员', count: PACT_OPERATORS.length, Icon: Users },
  { id: 'covenants', label: '盟约', count: PACT_COVENANTS.length, Icon: BookOpen },
  { id: 'weapons', label: '武器', count: PACT_WEAPONS.length, Icon: Swords },
  { id: 'strategies', label: '策略', count: PACT_STRATEGIES.length, Icon: Flame },
  { id: 'bosses', label: 'Boss', count: PACT_BOSSES.length, Icon: Crown },
  { id: 'enemies', label: '敌人', count: PACT_ENEMIES.length, Icon: Skull },
];

const TOOL_TABS: {
  id: PactReferenceTab;
  label: string;
  Icon: React.ComponentType<{ size?: number }>;
}[] = [
  { id: 'tactical', label: '2D 站位', Icon: Grid },
  { id: 'calculator', label: '叠层模拟', Icon: Calculator },
];

export const PactEncyclopediaHub: React.FC<PactEncyclopediaHubProps> = ({
  activeTab,
  onChangeTab,
  selectedCompId,
  onSelectCompId,
  bannedCovenants,
  selectedMapId,
  onSelectMapId,
  stageMode,
  onChangeStageMode,
  selectedPlacement,
  onSelectPlacement,
  onOpenImage,
}) => {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');

  // Operator tab state
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [selectedBonds, setSelectedBonds] = useState<string[]>([]);
  const [bondMatchMode, setBondMatchMode] = useState<'and' | 'or'>('and');
  const [excludeBanned, setExcludeBanned] = useState(false);
  const [onlyCompCore, setOnlyCompCore] = useState(false);
  const [triggerFilter, setTriggerFilter] = useState<string>('全部');
  const [tierFilter, setTierFilter] = useState<number | 'all'>('all');
  const [viewMode, setViewMode] = useState<'large' | 'small' | 'list'>('large');
  const [sortBy, setSortBy] = useState<'tier' | 'name' | 'comp'>('tier');
  const [globalElite, setGlobalElite] = useState(false);
  const [cardEliteMap, setCardEliteMap] = useState<Record<string, boolean>>({});
  const [detailOperator, setDetailOperator] = useState<PactOperator | null>(null);

  // Covenants tab state
  const [covScope, setCovScope] = useState<'all' | 'core' | 'sub'>('all');

  // Weapons tab state
  const [weaponScope, setWeaponScope] = useState<'all' | 'transfer' | 'recipe' | 'upgradable'>('all');
  const [weaponTier, setWeaponTier] = useState<number | 'all'>('all');
  const [weaponBond, setWeaponBond] = useState<string>('全部');
  const [weaponEliteMap, setWeaponEliteMap] = useState<Record<string, boolean>>({});

  // Strategies tab state
  const [stratScope, setStratScope] = useState<'all' | 'general' | 'bond'>('all');
  const [stratBond, setStratBond] = useState<string>('全部');

  // Bosses tab state
  const [bossView, setBossView] = useState<'archive' | 'routes'>('archive');
  const [bossDiff, setBossDiff] = useState<'abyss' | 'hard' | 'normal' | 'single20' | 'single15'>('abyss');

  // Enemies tab state
  const [enemyScope, setEnemyScope] = useState<string>('all');
  const [enemySort, setEnemySort] = useState<'hp' | 'atk' | 'def' | 'res'>('hp');
  const [enemyLimit, setEnemyLimit] = useState(60);

  // `/` shortcut focuses search bar, Esc closes modal or clears search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (detailOperator) {
          setDetailOperator(null);
          return;
        }
        if (document.activeElement === searchInputRef.current) {
          setQuery('');
          searchInputRef.current?.blur();
        }
        return;
      }
      if (
        e.key === '/' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailOperator]);

  const bannedSet = useMemo(() => new Set(bannedCovenants), [bannedCovenants]);

  const activeComp = useMemo(
    () => META_COMPS.find((c) => c.id === selectedCompId) || META_COMPS[0],
    [selectedCompId],
  );

  const compOperatorNames = useMemo(() => {
    const set = new Set<string>();
    if (!activeComp) return set;
    for (const phase of activeComp.phases || []) {
      for (const op of phase.fieldOperators || []) {
        const clean = op.name.replace(/[（(][^）)]*[）)]/g, '').trim();
        if (clean) set.add(clean);
      }
      for (const op of phase.benchOperators || []) {
        const clean = op.name.replace(/[（(][^）)]*[）)]/g, '').trim();
        if (clean) set.add(clean);
      }
    }
    return set;
  }, [activeComp]);

  const recipeByWeaponName = useMemo(() => {
    const map = new Map<string, TransferItemRecipe>();
    for (const r of TRANSFER_ITEM_RECIPES) {
      map.set(r.baseEquipmentName, r);
    }
    return map;
  }, []);

  const recipeNameSet = useMemo(() => new Set(recipeByWeaponName.keys()), [recipeByWeaponName]);

  const coreCovenants = useMemo(() => PACT_COVENANTS.filter((c) => c.kind === 'core'), []);
  const subCovenants = useMemo(() => PACT_COVENANTS.filter((c) => c.kind === 'sub'), []);

  const filteredOperators = useMemo(
    () =>
      filterPactOperators(PACT_OPERATORS, {
        selectedBonds,
        matchMode: bondMatchMode,
        query,
        triggerKind: triggerFilter,
        tier: tierFilter,
        excludeBanned,
        bannedCovenants,
        onlyCompNames: onlyCompCore ? compOperatorNames : null,
        sortBy,
        compNames: compOperatorNames,
      }),
    [
      selectedBonds,
      bondMatchMode,
      query,
      triggerFilter,
      tierFilter,
      excludeBanned,
      bannedCovenants,
      onlyCompCore,
      compOperatorNames,
      sortBy,
    ],
  );

  const groupedOperatorsByTier = useMemo(() => {
    if (sortBy !== 'tier') return null;
    const groups: { tier: number; items: PactOperator[] }[] = [];
    for (let t = 1; t <= 6; t++) {
      const items = filteredOperators.filter((o) => o.tier === t);
      if (items.length > 0) groups.push({ tier: t, items });
    }
    return groups;
  }, [filteredOperators, sortBy]);

  const filteredCovenants = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PACT_COVENANTS.filter((c) => {
      if (covScope !== 'all' && c.kind !== covScope) return false;
      if (q && !`${c.name} ${c.formula} ${c.officialDesc}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [covScope, query]);

  const filteredWeapons = useMemo(
    () =>
      filterPactWeapons(PACT_WEAPONS, {
        query,
        scope: weaponScope,
        tier: weaponTier,
        bond: weaponBond,
        recipeNames: recipeNameSet,
        excludeBanned,
        bannedCovenants,
      }),
    [query, weaponScope, weaponTier, weaponBond, recipeNameSet, excludeBanned, bannedCovenants],
  );

  const groupedWeaponsByTier = useMemo(() => {
    const groups: { tier: number; items: typeof filteredWeapons }[] = [];
    for (let t = 1; t <= 6; t++) {
      const items = filteredWeapons.filter((w) => w.tier === t);
      if (items.length > 0) groups.push({ tier: t, items });
    }
    return groups;
  }, [filteredWeapons]);

  const filteredStrategies = useMemo(
    () => filterPactStrategies(PACT_STRATEGIES, { query, scope: stratScope, bond: stratBond }),
    [query, stratScope, stratBond],
  );

  const encounterByEnemyId = useMemo(() => {
    const map = new Map<string, (typeof BOSS_ENCOUNTERS)[number]>();
    for (const enc of BOSS_ENCOUNTERS) map.set(enc.id, enc);
    return map;
  }, []);

  const filteredBosses = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return PACT_BOSSES;
    return PACT_BOSSES.filter((b) => `${b.name} ${b.bossId} ${b.enemyId}`.toLowerCase().includes(q));
  }, [query]);

  const enemySpecialTypes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of PACT_ENEMIES) {
      if (e.specialType) counts.set(e.specialType, (counts.get(e.specialType) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, []);

  const filteredEnemies = useMemo(
    () => filterPactEnemies(PACT_ENEMIES, { query, scope: enemyScope, sortBy: enemySort }),
    [query, enemyScope, enemySort],
  );

  const toggleBond = (bondName: string) => {
    setSelectedBonds((prev) =>
      prev.includes(bondName) ? prev.filter((x) => x !== bondName) : [...prev, bondName],
    );
  };

  const jumpToBondOperators = (bondName: string) => {
    setSelectedBonds([bondName]);
    setBondMatchMode('and');
    setTierFilter('all');
    setTriggerFilter('全部');
    setOnlyCompCore(false);
    setQuery('');
    onChangeTab('operators');
  };

  const isOpElite = (id: string) =>
    Object.prototype.hasOwnProperty.call(cardEliteMap, id) ? cardEliteMap[id] : globalElite;

  const setOpElite = (id: string, elite: boolean) => {
    setCardEliteMap((prev) => ({ ...prev, [id]: elite }));
  };

  const setAllElite = (elite: boolean) => {
    setGlobalElite(elite);
    setCardEliteMap({});
  };

  const renderOperatorLargeCard = (op: PactOperator) => {
    const elite = isOpElite(op.id);
    const tierColor = TIER_COLORS[op.tier] || '#d4d4d8';
    const isComp = compOperatorNames.has(op.name);
    const desc = elite ? op.eliteDesc : op.normalDesc;
    const hasRefDetail = Boolean(operatorAbilities[op.name] || operatorAbilities[op.name.replace(/[“”"']/g, '')]);

    return (
      <article
        key={op.id}
        className={`pe-op-card ${isComp ? 'is-comp-core' : ''} ${elite ? 'is-elite' : ''}`}
      >
        <div className="pe-op-avatar-col">
          <div
            className="pe-op-avatar-box"
            onClick={() => setDetailOperator(op)}
            title="点击查看干员天赋、技能与模组详情"
          >
            <OperatorAvatar name={op.name} size="md" showName={false} showTier={false} />
            <span className="pe-tier-tag" style={{ '--tier-color': tierColor } as React.CSSProperties}>
              {ROMAN_TIER[op.tier]}
            </span>
          </div>
          {isComp && <span className="pe-comp-badge">阵容核</span>}
        </div>

        <div className="pe-op-body">
          <div className="pe-op-top">
            <div className="pe-op-name-row">
              <button
                type="button"
                className="pe-op-name"
                onClick={() => setDetailOperator(op)}
                title={op.name}
              >
                {op.name}
              </button>
              <span className="pe-skill-chip">{op.skillIndex}技</span>
            </div>
            <span className="pe-cost-chip" title={`商店购买费用 ${op.price} 资金`}>
              ◆{op.price}
            </span>
          </div>

          <div className="pe-op-meta-row">
            <span className="pe-trigger-badge">
              <Sparkles size={11} />
              {op.triggerLabel}
            </span>
            <div className="pe-grade-toggle" role="group" aria-label={`${op.name}普通或精锐切换`}>
              <button
                type="button"
                className={`pe-grade-btn ${!elite ? 'is-active' : ''}`}
                onClick={() => setOpElite(op.id, false)}
              >
                普通
              </button>
              <button
                type="button"
                className={`pe-grade-btn is-elite ${elite ? 'is-active' : ''}`}
                onClick={() => setOpElite(op.id, true)}
              >
                精锐
              </button>
            </div>
          </div>

          <div className="pe-op-bonds">
            {op.bonds.map((b) => (
              <button
                key={b}
                type="button"
                className={`pe-op-bond-chip ${bannedSet.has(b) ? 'is-banned' : ''}`}
                onClick={() => toggleBond(b)}
                title={bannedSet.has(b) ? `${b}（本局受限）· 点击筛选` : `点击筛选【${b}】`}
              >
                <CovenantEmblemSvg name={b} size={13} />
                <span>{b}</span>
              </button>
            ))}
          </div>

          <p className="pe-op-desc">{desc || '暂无词条描述'}</p>

          {hasRefDetail && (
            <div className="pe-op-footer">
              <button type="button" className="pe-detail-link" onClick={() => setDetailOperator(op)}>
                天赋 / 技能 / 模组详情 <ChevronRight size={12} />
              </button>
            </div>
          )}
        </div>
      </article>
    );
  };

  const renderOperatorSmallCard = (op: PactOperator) => {
    const elite = isOpElite(op.id);
    const tierColor = TIER_COLORS[op.tier] || '#d4d4d8';
    const isComp = compOperatorNames.has(op.name);
    return (
      <div
        key={op.id}
        className={`pe-op-card-small ${isComp ? 'is-comp-core' : ''}`}
        onClick={() => setDetailOperator(op)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setDetailOperator(op);
          }
        }}
      >
        <div className="pe-op-avatar-box">
          <OperatorAvatar name={op.name} size="sm" showName={false} showTier={false} />
          <span className="pe-tier-tag" style={{ '--tier-color': tierColor } as React.CSSProperties}>
            {ROMAN_TIER[op.tier]}
          </span>
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
            <strong style={{ fontSize: 12.5, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {op.name}
            </strong>
            <span className="pe-cost-chip" style={{ fontSize: 10.5 }}>
              {op.skillIndex}技 · ◆{op.price}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 3 }}>
            {op.bonds.map((b) => (
              <span
                key={b}
                style={{
                  fontSize: 10,
                  color: bannedSet.has(b) ? '#ff8e88' : '#94a3b8',
                  textDecoration: bannedSet.has(b) ? 'line-through' : undefined,
                }}
              >
                [{b}]
              </span>
            ))}
          </div>
          <div
            style={{
              fontSize: 11,
              color: elite ? '#ffe600' : '#9ba4b2',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              marginTop: 2,
            }}
            title={elite ? op.eliteDesc : op.normalDesc}
          >
            {elite ? op.eliteDesc : op.normalDesc}
          </div>
        </div>
      </div>
    );
  };

  const detailAbility = detailOperator
    ? operatorAbilities[detailOperator.name] || operatorAbilities[detailOperator.name.replace(/[“”"']/g, '')]
    : null;

  return (
    <div className="pe-shell">
      {/* 顶栏导航 */}
      <div className="pe-header">
        <div className="pe-nav-groups">
          <div className="pe-tabs" role="tablist" aria-label="战术资料主图鉴">
            {PRIMARY_TABS.map(({ id, label, count, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                className="pe-tab"
                aria-selected={activeTab === id}
                onClick={() => onChangeTab(id)}
              >
                <Icon size={13} />
                <span>{label}</span>
                <span className="pe-tab-count">{count}</span>
              </button>
            ))}
          </div>

          <span className="pe-divider" aria-hidden="true" />

          <div className="pe-tabs" role="tablist" aria-label="辅助战术工具">
            {TOOL_TABS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                className="pe-tab is-tool"
                aria-selected={activeTab === id}
                onClick={() => onChangeTab(id)}
              >
                <Icon size={13} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="pe-header-right">
          {activeTab !== 'tactical' && activeTab !== 'calculator' && (
            <div className="pe-search-wrap">
              <Search size={13} className="pe-search-icon" />
              <input
                ref={searchInputRef}
                type="text"
                className="pe-search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  activeTab === 'operators'
                    ? '搜索干员 / 盟约 / 叠层词条…'
                    : activeTab === 'weapons'
                      ? '搜索武器 / 转职 / 效果…'
                      : activeTab === 'strategies'
                        ? '搜索策略家 / 称号 / 效果…'
                        : activeTab === 'enemies'
                          ? '搜索敌怪名称…'
                          : '搜索资料…'
                }
                aria-label="全局检索战术资料"
              />
              {query ? (
                <button
                  type="button"
                  className="pe-search-clear"
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                >
                  <X size={11} />
                </button>
              ) : (
                <kbd className="pe-search-kbd">/</kbd>
              )}
            </div>
          )}

          <select
            className="pe-comp-select"
            value={selectedCompId}
            onChange={(e) => onSelectCompId(e.target.value)}
            aria-label="当前关联阵容"
            title="当前关联阵容（用于高亮核心干员与站位关联）"
          >
            {META_COMPS.map((c) => (
              <option key={c.id} value={c.id}>
                关联：{c.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 1. 干员查询（首页） */}
      {activeTab === 'operators' && (
        <div className="pe-workspace">
          {sidebarOpen && (
            <aside className="pe-sidebar" aria-label="盟约与条件筛选">
              <div className="pe-side-head">
                <span className="pe-side-title">盟约筛选</span>
                <div className="pe-mode-switch" role="group" aria-label="多盟约匹配模式">
                  <button
                    type="button"
                    className={`pe-mode-btn ${bondMatchMode === 'and' ? 'is-active' : ''}`}
                    onClick={() => setBondMatchMode('and')}
                    title="同时具备所选全部盟约（查交集）"
                  >
                    同时具备
                  </button>
                  <button
                    type="button"
                    className={`pe-mode-btn ${bondMatchMode === 'or' ? 'is-active' : ''}`}
                    onClick={() => setBondMatchMode('or')}
                    title="具备所选任意盟约（查并集）"
                  >
                    任一
                  </button>
                </div>
              </div>

              {selectedBonds.length > 0 && (
                <button
                  type="button"
                  className="pe-side-clear"
                  onClick={() => setSelectedBonds([])}
                >
                  清空已选盟约 ({selectedBonds.length})
                </button>
              )}

              <div>
                <div className="pe-side-section-label">
                  <span>核心盟约 · 3 人激活</span>
                  <span>10</span>
                </div>
                <div className="pe-bond-grid">
                  {coreCovenants.map((c) => {
                    const selected = selectedBonds.includes(c.name);
                    const banned = bannedSet.has(c.name);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className={`pe-bond-btn ${selected ? 'is-selected' : ''} ${banned ? 'is-banned' : ''}`}
                        onClick={() => toggleBond(c.name)}
                        title={banned ? `${c.name}（本局已 Ban）` : `${c.name}（${c.operatorCount} 名干员）`}
                      >
                        <span className="pe-bond-left">
                          <CovenantEmblemSvg name={c.name} size={14} />
                          <span className="pe-bond-name">{c.name}</span>
                        </span>
                        <span className="pe-bond-cnt">{c.operatorCount}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="pe-side-section-label">
                  <span>附加盟约</span>
                  <span>16</span>
                </div>
                <div className="pe-bond-grid">
                  {subCovenants.map((c) => {
                    const selected = selectedBonds.includes(c.name);
                    const banned = bannedSet.has(c.name);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className={`pe-bond-btn ${selected ? 'is-selected' : ''} ${banned ? 'is-banned' : ''}`}
                        onClick={() => toggleBond(c.name)}
                        title={banned ? `${c.name}（本局已 Ban）` : `${c.name}（${c.operatorCount} 名干员）`}
                      >
                        <span className="pe-bond-left">
                          <CovenantEmblemSvg name={c.name} size={14} />
                          <span className="pe-bond-name">{c.name}</span>
                        </span>
                        <span className="pe-bond-cnt">{c.operatorCount}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pe-side-toggle-row">
                {bannedCovenants.length > 0 && (
                  <button
                    type="button"
                    className={`pe-check-pill is-danger ${excludeBanned ? 'is-active' : ''}`}
                    onClick={() => setExcludeBanned((v) => !v)}
                  >
                    <span>排除本局被 Ban 盟约</span>
                    <span className="pe-num">{bannedCovenants.length}</span>
                  </button>
                )}
                <button
                  type="button"
                  className={`pe-check-pill ${onlyCompCore ? 'is-active' : ''}`}
                  onClick={() => setOnlyCompCore((v) => !v)}
                >
                  <span>仅看当前阵容干员</span>
                  <span className="pe-num">{compOperatorNames.size}</span>
                </button>
              </div>
            </aside>
          )}

          <main className="pe-main">
            <div className="pe-toolbar">
              <div className="pe-toolbar-left">
                <button
                  type="button"
                  className="pe-action-btn"
                  onClick={() => setSidebarOpen((v) => !v)}
                  title={sidebarOpen ? '收起左侧盟约筛选' : '展开左侧盟约筛选'}
                >
                  {sidebarOpen ? <PanelLeftClose size={13} /> : <PanelLeftOpen size={13} />}
                  <span>{sidebarOpen ? '收起筛选' : '展开筛选'}</span>
                </button>

                <span className="pe-stat-headline">
                  <strong className="pe-stat-num">{filteredOperators.length}</strong>
                  <span>名干员</span>
                </span>

                <div className="pe-pill-group" role="group" aria-label="按机制筛选">
                  {['全部', '持续叠加', '单次叠加', '作战能力', '整备能力'].map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      className={`pe-pill-btn is-cyan ${triggerFilter === kind ? 'is-active' : ''}`}
                      onClick={() => setTriggerFilter(kind)}
                    >
                      {kind}
                    </button>
                  ))}
                </div>

                <div className="pe-pill-group" role="group" aria-label="按阶数筛选">
                  <button
                    type="button"
                    className={`pe-pill-btn ${tierFilter === 'all' ? 'is-active' : ''}`}
                    onClick={() => setTierFilter('all')}
                  >
                    全阶
                  </button>
                  {[1, 2, 3, 4, 5, 6].map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`pe-pill-btn ${tierFilter === t ? 'is-active' : ''}`}
                      onClick={() => setTierFilter(t)}
                    >
                      {ROMAN_TIER[t]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pe-toolbar-right">
                <div className="pe-pill-group" role="group" aria-label="全部切换普通或精锐">
                  <button
                    type="button"
                    className={`pe-pill-btn ${!globalElite ? 'is-active' : ''}`}
                    onClick={() => setAllElite(false)}
                  >
                    全普通
                  </button>
                  <button
                    type="button"
                    className={`pe-pill-btn ${globalElite ? 'is-active' : ''}`}
                    onClick={() => setAllElite(true)}
                  >
                    全精锐
                  </button>
                </div>

                <div className="pe-pill-group" role="group" aria-label="卡片视图模式">
                  <button
                    type="button"
                    className={`pe-pill-btn is-cyan ${viewMode === 'large' ? 'is-active' : ''}`}
                    onClick={() => setViewMode('large')}
                    title="大卡视图"
                  >
                    大卡
                  </button>
                  <button
                    type="button"
                    className={`pe-pill-btn is-cyan ${viewMode === 'small' ? 'is-active' : ''}`}
                    onClick={() => setViewMode('small')}
                    title="紧凑小卡"
                  >
                    小卡
                  </button>
                  <button
                    type="button"
                    className={`pe-pill-btn is-cyan ${viewMode === 'list' ? 'is-active' : ''}`}
                    onClick={() => setViewMode('list')}
                    title="全量对比表"
                  >
                    <List size={12} style={{ display: 'inline', verticalAlign: '-2px' }} /> 列表
                  </button>
                </div>

                <select
                  className="pe-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'tier' | 'name' | 'comp')}
                  aria-label="干员排序"
                >
                  <option value="tier">按阶数分组</option>
                  <option value="comp">当前阵容优先</option>
                  <option value="name">按名称排序</option>
                </select>
              </div>
            </div>

            {filteredOperators.length === 0 ? (
              <div className="pe-empty">
                未找到符合条件的干员。可尝试切换「任一」匹配、放宽筛选条件或清空搜索关键词。
              </div>
            ) : viewMode === 'list' ? (
              <div className="pe-table-wrap">
                <table className="pe-table">
                  <thead>
                    <tr>
                      <th>阶</th>
                      <th>干员</th>
                      <th>技 / 费</th>
                      <th>盟约</th>
                      <th>机制</th>
                      <th>普通效果</th>
                      <th>精锐效果</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOperators.map((op) => (
                      <tr key={op.id}>
                        <td className="pe-num" style={{ color: TIER_COLORS[op.tier], fontWeight: 800 }}>
                          {ROMAN_TIER[op.tier]}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="pe-op-name"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5 }}
                            onClick={() => setDetailOperator(op)}
                          >
                            <OpMiniPortrait name={op.name} size={26} />
                            <span>{op.name}</span>
                          </button>
                        </td>
                        <td className="pe-num" style={{ whiteSpace: 'nowrap', color: '#fbbf24' }}>
                          {op.skillIndex}技 · ◆{op.price}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {op.bonds.join(' / ')}
                        </td>
                        <td style={{ whiteSpace: 'nowrap', color: '#94a3b8', fontSize: 11 }}>
                          {op.triggerLabel}
                        </td>
                        <td style={{ fontSize: 11.5 }}>{op.normalDesc}</td>
                        <td style={{ fontSize: 11.5, color: '#fff3a8' }}>{op.eliteDesc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : groupedOperatorsByTier ? (
              groupedOperatorsByTier.map((group) => (
                <section key={group.tier} className="pe-tier-section">
                  <header
                    className="pe-tier-head"
                    style={{ '--tier-color': TIER_COLORS[group.tier] } as React.CSSProperties}
                  >
                    <span className="pe-tier-title">{ROMAN_TIER[group.tier]} 阶</span>
                    <span className="pe-tier-sub">{group.items.length} 名</span>
                  </header>
                  <div className={viewMode === 'large' ? 'pe-op-grid-large' : 'pe-op-grid-small'}>
                    {group.items.map((op) =>
                      viewMode === 'large' ? renderOperatorLargeCard(op) : renderOperatorSmallCard(op),
                    )}
                  </div>
                </section>
              ))
            ) : (
              <div className={viewMode === 'large' ? 'pe-op-grid-large' : 'pe-op-grid-small'}>
                {filteredOperators.map((op) =>
                  viewMode === 'large' ? renderOperatorLargeCard(op) : renderOperatorSmallCard(op),
                )}
              </div>
            )}
          </main>
        </div>
      )}

      {/* 2. 盟约 26 */}
      {activeTab === 'covenants' && (
        <main className="pe-main">
          <div className="pe-toolbar">
            <div className="pe-toolbar-left">
              <span className="pe-stat-headline">
                <strong className="pe-stat-num">{filteredCovenants.length}</strong>
                <span>项盟约（10 核心 + 16 附加）</span>
              </span>
              <div className="pe-pill-group">
                {(['all', 'core', 'sub'] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    className={`pe-pill-btn ${covScope === sc ? 'is-active' : ''}`}
                    onClick={() => setCovScope(sc)}
                  >
                    {sc === 'all' ? '全部 (26)' : sc === 'core' ? '核心盟约 (10)' : '附加盟约 (16)'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pe-cov-grid">
            {filteredCovenants.map((c) => {
              const banned = bannedSet.has(c.name);
              return (
                <article
                  key={c.id}
                  className={`pe-cov-card ${c.kind === 'core' ? 'is-core' : 'is-sub'} ${banned ? 'is-banned' : ''}`}
                >
                  <div className="pe-cov-head">
                    <div className="pe-cov-title-wrap">
                      <CovenantEmblemSvg name={c.name} size={22} />
                      <span className="pe-cov-title">{c.name}</span>
                      <span className="pe-skill-chip">
                        {c.kind === 'core' ? '核心' : '附加'} · {c.activeCount}人激活
                      </span>
                      {c.isActiveInDeck && <span className="pe-comp-badge">备战区生效</span>}
                      {banned && (
                        <span style={{ fontSize: 10.5, color: '#ff8e88', fontWeight: 700 }}>
                          本局受限
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="pe-action-btn"
                      onClick={() => jumpToBondOperators(c.name)}
                    >
                      查看 {c.operatorCount} 名干员 <ChevronRight size={12} />
                    </button>
                  </div>

                  <div className="pe-cov-formula">{c.formula}</div>
                </article>
              );
            })}
          </div>
        </main>
      )}

      {/* 3. 武器 70（全量商店装备 + 转职合成攻略） */}
      {activeTab === 'weapons' && (
        <main className="pe-main">
          <div className="pe-toolbar">
            <div className="pe-toolbar-left">
              <span className="pe-stat-headline">
                <strong className="pe-stat-num">{filteredWeapons.length}</strong>
                <span>件武器与装备</span>
              </span>

              <div className="pe-pill-group">
                {(
                  [
                    ['all', `全部 (${PACT_WEAPONS.length})`],
                    ['transfer', '带盟约转职 (24)'],
                    ['recipe', `含转职攻略 (${TRANSFER_ITEM_RECIPES.length})`],
                    ['upgradable', '可进阶精锐 (46)'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`pe-pill-btn ${weaponScope === id ? 'is-active' : ''}`}
                    onClick={() => setWeaponScope(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="pe-pill-group">
                <button
                  type="button"
                  className={`pe-pill-btn is-cyan ${weaponTier === 'all' ? 'is-active' : ''}`}
                  onClick={() => setWeaponTier('all')}
                >
                  全阶
                </button>
                {[1, 2, 3, 4, 5, 6].map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`pe-pill-btn is-cyan ${weaponTier === t ? 'is-active' : ''}`}
                    onClick={() => setWeaponTier(t)}
                  >
                    {ROMAN_TIER[t]}
                  </button>
                ))}
              </div>
            </div>

            <div className="pe-toolbar-right">
              <select
                className="pe-select"
                value={weaponBond}
                onChange={(e) => setWeaponBond(e.target.value)}
                aria-label="按赋予盟约筛选武器"
              >
                <option value="全部">全部盟约</option>
                {PACT_COVENANTS.map((c) => (
                  <option key={c.id} value={c.name}>
                    转职 · {c.name}
                  </option>
                ))}
              </select>

              {bannedCovenants.length > 0 && (
                <button
                  type="button"
                  className={`pe-action-btn`}
                  style={excludeBanned ? { borderColor: '#ff3b30', color: '#ff9b95' } : undefined}
                  onClick={() => setExcludeBanned((v) => !v)}
                >
                  {excludeBanned ? '已排除本局被Ban转职' : '排除被Ban转职'}
                </button>
              )}
            </div>
          </div>

          {filteredWeapons.length === 0 ? (
            <div className="pe-empty">未找到符合条件的武器或装备。</div>
          ) : (
            groupedWeaponsByTier.map((group) => (
              <section key={group.tier} className="pe-tier-section">
                <header
                  className="pe-tier-head"
                  style={{ '--tier-color': TIER_COLORS[group.tier] } as React.CSSProperties}
                >
                  <span className="pe-tier-title">{ROMAN_TIER[group.tier]} 阶装备</span>
                  <span className="pe-tier-sub">{group.items.length} 件</span>
                </header>
                <div className="pe-weapon-grid">
                  {group.items.map((w) => {
                    const recipe = recipeByWeaponName.get(w.name);
                    const showElite = Boolean(weaponEliteMap[w.id]);
                    return (
                      <article
                        key={w.id}
                        className={`pe-weapon-card ${w.giveBond ? 'is-transfer' : ''}`}
                      >
                        <div className="pe-weapon-top">
                          <EquipIcon trapId={w.trapId} name={w.name} size={42} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                              <strong style={{ fontSize: 13.5, color: '#f8fafc' }}>{w.name}</strong>
                              <span className="pe-cost-chip">◆{w.price}</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                {w.giveBond && (
                                  <span className="pe-op-bond-chip" style={{ cursor: 'default' }}>
                                    <CovenantEmblemSvg name={w.giveBond} size={12} />
                                    <span>转职 · {w.giveBond}</span>
                                  </span>
                                )}
                                {w.hideInShop && <span className="pe-skill-chip">非商店/特殊</span>}
                              </div>
                              {w.eliteDesc && (
                                <div className="pe-grade-toggle">
                                  <button
                                    type="button"
                                    className={`pe-grade-btn ${!showElite ? 'is-active' : ''}`}
                                    onClick={() => setWeaponEliteMap((p) => ({ ...p, [w.id]: false }))}
                                  >
                                    普通
                                  </button>
                                  <button
                                    type="button"
                                    className={`pe-grade-btn is-elite ${showElite ? 'is-active' : ''}`}
                                    onClick={() => setWeaponEliteMap((p) => ({ ...p, [w.id]: true }))}
                                  >
                                    进阶
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>

                        <p
                          className="pe-op-desc"
                          style={showElite ? { color: '#fff4b8' } : undefined}
                        >
                          {showElite && w.eliteDesc ? w.eliteDesc : w.normalDesc}
                        </p>

                        {recipe && (
                          <div className="pe-weapon-recipe">
                            {recipe.freeSourceOperators.length > 0 && (
                              <div>
                                <span style={{ color: '#94a3b8' }}>免费产出：</span>
                                <strong style={{ color: '#7cf3ff' }}>{recipe.freeSourceOperators.join('、')}</strong>
                              </div>
                            )}
                            {recipe.bestRecipients.length > 0 && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                                <span style={{ color: '#94a3b8' }}>推荐佩戴：</span>
                                {recipe.bestRecipients.map((rName) => (
                                  <span
                                    key={rName}
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#ffe600', fontWeight: 600 }}
                                  >
                                    <OpMiniPortrait name={rName} size={18} />
                                    {rName}
                                  </span>
                                ))}
                              </div>
                            )}
                            <div style={{ color: '#cbd5e1', lineHeight: 1.45 }}>{recipe.tacticalNote}</div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </main>
      )}

      {/* 4. 策略 61 */}
      {activeTab === 'strategies' && (
        <main className="pe-main">
          <div className="pe-toolbar">
            <div className="pe-toolbar-left">
              <span className="pe-stat-headline">
                <strong className="pe-stat-num">{filteredStrategies.length}</strong>
                <span>个策略家与开局策略</span>
              </span>
              <div className="pe-pill-group">
                {(
                  [
                    ['all', `全部 (${PACT_STRATEGIES.length})`],
                    ['general', '通用策略'],
                    ['bond', '盟约关联'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`pe-pill-btn ${stratScope === id ? 'is-active' : ''}`}
                    onClick={() => setStratScope(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pe-toolbar-right">
              <select
                className="pe-select"
                value={stratBond}
                onChange={(e) => setStratBond(e.target.value)}
                aria-label="按关联盟约筛选策略"
              >
                <option value="全部">全部关联盟约</option>
                {PACT_COVENANTS.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pe-strat-grid">
            {filteredStrategies.map((s) => (
              <article key={s.id} className="pe-strat-card">
                {s.image ? (
                  <img
                    src={s.image.startsWith('/') ? `.${s.image}` : s.image}
                    alt={`${s.name}·${s.title}`}
                    className="pe-strat-img"
                    loading="lazy"
                  />
                ) : (
                  <div className="pe-strat-img" />
                )}
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 13.5, color: '#f8fafc' }}>{s.name}</strong>
                      <span style={{ marginLeft: 6, fontSize: 12, color: '#ffe600', fontWeight: 700 }}>
                        【{s.title}】
                      </span>
                    </div>
                    <span
                      className="pe-num"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                        fontSize: 11.5,
                        color: '#4ade80',
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      <Heart size={11} />
                      {s.hp}
                    </span>
                  </div>
                  {s.relateBonds.length > 0 && (
                    <div className="pe-op-bonds">
                      {s.relateBonds.map((b) => (
                        <button
                          key={b}
                          type="button"
                          className="pe-op-bond-chip"
                          onClick={() => jumpToBondOperators(b)}
                        >
                          <CovenantEmblemSvg name={b} size={12} />
                          <span>{b}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="pe-op-desc">{s.effect}</p>
                </div>
              </article>
            ))}
          </div>
        </main>
      )}

      {/* 5. Boss 17 + 巡逻路线图 */}
      {activeTab === 'bosses' && (
        <main className="pe-main">
          <div className="pe-toolbar">
            <div className="pe-toolbar-left">
              <div className="pe-pill-group">
                <button
                  type="button"
                  className={`pe-pill-btn ${bossView === 'archive' ? 'is-active' : ''}`}
                  onClick={() => setBossView('archive')}
                >
                  首领数值档案 ({PACT_BOSSES.length})
                </button>
                <button
                  type="button"
                  className={`pe-pill-btn is-cyan ${bossView === 'routes' ? 'is-active' : ''}`}
                  onClick={() => setBossView('routes')}
                >
                  Boss 巡逻路线与随从详解
                </button>
              </div>
            </div>

            {bossView === 'archive' && (
              <div className="pe-toolbar-right">
                <div className="pe-pill-group" role="group" aria-label="首领难度血量切换">
                  {(
                    [
                      ['abyss', '合作深渊'],
                      ['hard', '合作困难'],
                      ['normal', '合作普通'],
                      ['single20', '单人20'],
                      ['single15', '单人15'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`pe-pill-btn is-cyan ${bossDiff === id ? 'is-active' : ''}`}
                      onClick={() => setBossDiff(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {bossView === 'routes' ? (
            <BossRoutes onOpenImage={onOpenImage} />
          ) : (
            <div className="pe-boss-grid">
              {filteredBosses.map((b) => {
                const enc = encounterByEnemyId.get(b.enemyId);
                const modeHp = b.hpByMode[bossDiff] || b.baseStats?.hp || 0;
                const r14 = enc?.rounds[14];
                const r15 = enc?.rounds[15];
                return (
                  <article key={b.bossId} className="pe-boss-card">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <EnemyPortraitBadge id={b.enemyId} size={46} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 14.5, color: '#f8fafc' }}>{b.name}</strong>
                          <span className="pe-skill-chip">{b.bossId.toUpperCase()}</span>
                          {b.isHidden && (
                            <span style={{ fontSize: 10.5, color: '#ffe600', fontWeight: 700 }}>
                              隐秘/特殊首领
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 11, color: '#7c8798', marginTop: 2 }}>
                          {enc ? '含 R14 / R15 详细随行与领袖部件档案' : b.enemyId}
                        </div>
                      </div>
                    </div>

                    <div className="pe-boss-stats">
                      <div className="pe-boss-stat">
                        <div className="pe-boss-stat-label">模式血量</div>
                        <div className="pe-boss-stat-val" style={{ color: '#ff6b63' }}>
                          {formatWan(modeHp)}
                        </div>
                      </div>
                      <div className="pe-boss-stat">
                        <div className="pe-boss-stat-label">基础攻击</div>
                        <div className="pe-boss-stat-val">
                          {r14 ? Math.round(r14.stats[1]) : b.baseStats?.atk ?? '—'}
                        </div>
                      </div>
                      <div className="pe-boss-stat">
                        <div className="pe-boss-stat-label">防御</div>
                        <div className="pe-boss-stat-val" style={{ color: '#fbbf24' }}>
                          {r14 ? Math.round(r14.stats[2]) : b.baseStats?.def ?? '—'}
                        </div>
                      </div>
                      <div className="pe-boss-stat">
                        <div className="pe-boss-stat-label">法抗</div>
                        <div className="pe-boss-stat-val" style={{ color: '#7cf3ff' }}>
                          {r14 ? Math.round(r14.stats[3]) : b.baseStats?.res ?? '—'}
                        </div>
                      </div>
                    </div>

                    {(r14 || r15) && (
                      <div style={{ fontSize: 11.5, color: '#cbd5e1', display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {r14 && r14.attendants.length > 0 && (
                          <div>
                            <span style={{ color: '#94a3b8' }}>R14 随行：</span>
                            {r14.attendants.map(([aName, cat, solo, pair]) => `${aName}(${cat} ${solo}/${pair})`).join(' · ')}
                          </div>
                        )}
                        {r15 && (
                          <div>
                            <span style={{ color: '#ffe600' }}>R15 隐秘：</span>
                            血量 {formatWan(r15.stats[0])} · 防 {Math.round(r15.stats[2])} · 法抗 {Math.round(r15.stats[3])}
                            {r15.attendants.length > 0
                              ? ` ｜ 部件/随行：${r15.attendants.map(([aName]) => aName).join('、')}`
                              : ''}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </main>
      )}

      {/* 6. 敌人 456 */}
      {activeTab === 'enemies' && (
        <main className="pe-main">
          <div className="pe-toolbar">
            <div className="pe-toolbar-left">
              <span className="pe-stat-headline">
                <strong className="pe-stat-num">{filteredEnemies.length}</strong>
                <span>种敌方单位（官方 V3_1 全量面板）</span>
              </span>

              <div className="pe-pill-group">
                <button
                  type="button"
                  className={`pe-pill-btn ${enemyScope === 'all' ? 'is-active' : ''}`}
                  onClick={() => { setEnemyScope('all'); setEnemyLimit(60); }}
                >
                  全部 ({PACT_ENEMIES.length})
                </button>
                <button
                  type="button"
                  className={`pe-pill-btn ${enemyScope === 'boss' ? 'is-active' : ''}`}
                  onClick={() => { setEnemyScope('boss'); setEnemyLimit(60); }}
                >
                  首领
                </button>
                {enemySpecialTypes.slice(0, 6).map(([sp, cnt]) => (
                  <button
                    key={sp}
                    type="button"
                    className={`pe-pill-btn is-cyan ${enemyScope === sp ? 'is-active' : ''}`}
                    onClick={() => { setEnemyScope(sp); setEnemyLimit(60); }}
                  >
                    {sp} ({cnt})
                  </button>
                ))}
              </div>
            </div>

            <div className="pe-toolbar-right">
              <select
                className="pe-select"
                value={enemySort}
                onChange={(e) => setEnemySort(e.target.value as 'hp' | 'atk' | 'def' | 'res')}
                aria-label="敌怪排序"
              >
                <option value="hp">按基础生命降序</option>
                <option value="atk">按基础攻击降序</option>
                <option value="def">按基础防御降序</option>
                <option value="res">按基础法抗降序</option>
              </select>
            </div>
          </div>

          <div className="pe-table-wrap">
            <table className="pe-table">
              <thead>
                <tr>
                  <th>敌方单位</th>
                  <th>标签</th>
                  <th>基础生命</th>
                  <th>攻击</th>
                  <th>防御</th>
                  <th>法抗</th>
                </tr>
              </thead>
              <tbody>
                {filteredEnemies.slice(0, enemyLimit).map((e) => (
                  <tr key={e.id}>
                    <td>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                        <EnemyPortraitBadge id={e.id} size={30} />
                        <div>
                          <div style={{ fontWeight: 700, color: e.isBoss ? '#ff8e88' : '#f8fafc' }}>{e.name}</div>
                          <div style={{ fontSize: 10, color: '#64748b' }}>{e.id}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      {e.isBoss && (
                        <span className="pe-skill-chip" style={{ color: '#ff8e88', borderColor: 'rgba(255,59,48,0.4)' }}>
                          首领
                        </span>
                      )}
                      {e.specialType && (
                        <span className="pe-skill-chip" style={{ marginLeft: e.isBoss ? 4 : 0 }}>
                          {e.specialType}
                        </span>
                      )}
                    </td>
                    <td className="pe-num" style={{ fontWeight: 700, color: '#f8fafc' }}>
                      {formatWan(e.hp)}
                    </td>
                    <td className="pe-num">{e.atk.toLocaleString('zh-CN')}</td>
                    <td className="pe-num" style={{ color: '#fbbf24' }}>{e.def.toLocaleString('zh-CN')}</td>
                    <td className="pe-num" style={{ color: '#7cf3ff' }}>{e.res}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {filteredEnemies.length > enemyLimit && (
            <div style={{ textAlign: 'center', marginTop: 12 }}>
              <button
                type="button"
                className="pe-action-btn"
                onClick={() => setEnemyLimit((n) => n + 80)}
              >
                加载更多（当前 {enemyLimit} / {filteredEnemies.length}）
              </button>
            </div>
          )}
        </main>
      )}

      {/* 7. 辅助工具：2D 战术站位 */}
      {activeTab === 'tactical' && (
        <div className="pe-tool-body">
          <Tactical2DMapView
            selectedMapId={selectedMapId}
            onSelectMapId={onSelectMapId}
            stageMode={stageMode}
            onChangeStageMode={onChangeStageMode}
            selectedPlacement={selectedPlacement}
            onSelectPlacement={onSelectPlacement}
            onOpenImage={onOpenImage}
          />
        </div>
      )}

      {/* 8. 辅助工具：叠层模拟器 */}
      {activeTab === 'calculator' && (
        <div className="pe-tool-body">
          <StackingCalculatorView onOpenImage={onOpenImage} />
        </div>
      )}

      {/* 干员全量详情弹窗（天赋 / 专精技能 / 模组 / 普通与精锐双词条） */}
      {detailOperator && (
        <div
          className="pe-modal-backdrop"
          onClick={() => setDetailOperator(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`${detailOperator.name}干员详情`}
        >
          <div className="pe-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pe-modal-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <OperatorAvatar name={detailOperator.name} size="sm" showName={false} showTier={false} />
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <strong style={{ fontSize: 16, color: '#f8fafc' }}>{detailOperator.name}</strong>
                    <span
                      className="pe-skill-chip"
                      style={{ color: TIER_COLORS[detailOperator.tier], borderColor: TIER_COLORS[detailOperator.tier] }}
                    >
                      {ROMAN_TIER[detailOperator.tier]} 阶
                    </span>
                    <span className="pe-skill-chip">默认 {detailOperator.skillIndex} 技</span>
                    <span className="pe-cost-chip">◆{detailOperator.price}</span>
                  </div>
                  <div className="pe-op-bonds" style={{ marginTop: 4 }}>
                    {detailOperator.bonds.map((b) => (
                      <span key={b} className="pe-op-bond-chip" style={{ cursor: 'default' }}>
                        <CovenantEmblemSvg name={b} size={12} />
                        {b}
                      </span>
                    ))}
                    <span className="pe-trigger-badge" style={{ marginLeft: 4 }}>
                      {detailOperator.triggerLabel}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="pe-action-btn"
                onClick={() => setDetailOperator(null)}
                aria-label="关闭干员详情"
              >
                <X size={14} /> 关闭
              </button>
            </div>

            <div className="pe-modal-body">
              <div className="pe-modal-block">
                <h4>卫戍协议专属效果（普通 / 精锐对比）</h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div style={{ padding: '7px 9px', background: '#13171f', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 2 }}>
                    <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 4, fontWeight: 700 }}>普通形态</div>
                    <div style={{ fontSize: 12, color: '#e2e8f0', lineHeight: 1.5, whiteSpace: 'pre-line' }}>
                      {detailOperator.normalDesc}
                    </div>
                  </div>
                  <div style={{ padding: '7px 9px', background: 'rgba(255,230,0,0.06)', border: '1px solid rgba(255,230,0,0.3)', borderRadius: 2 }}>
                    <div style={{ fontSize: 10.5, color: '#ffe600', marginBottom: 4, fontWeight: 700 }}>精锐形态（三连金卡）</div>
                    <div style={{ fontSize: 12, color: '#fff4b8', lineHeight: 1.5, whiteSpace: 'pre-line' }}>
                      {detailOperator.eliteDesc}
                    </div>
                  </div>
                </div>
              </div>

              {detailAbility ? (
                <>
                  {detailAbility.trait?.length > 0 && (
                    <div className="pe-modal-block">
                      <h4>职业特性</h4>
                      <div style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.5 }}>
                        {detailAbility.trait.join(' ')}
                      </div>
                    </div>
                  )}

                  {detailAbility.talents?.length > 0 && (
                    <div className="pe-modal-block">
                      <h4>天赋与模组</h4>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {detailAbility.talents.map(([tName, stage, desc], idx) => (
                          <div key={`${tName}-${stage}-${idx}`} style={{ fontSize: 12, lineHeight: 1.5 }}>
                            <strong style={{ color: '#7cf3ff' }}>{tName}</strong>
                            <span className="pe-skill-chip" style={{ margin: '0 6px' }}>{stage}</span>
                            <span style={{ color: '#d6dde8' }}>{desc}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {detailAbility.skills?.length > 0 && (
                    <div className="pe-modal-block">
                      <h4>干员技能（默认携带 {detailOperator.skillIndex} 技）</h4>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {detailAbility.skills.map((sk, idx) => {
                          const isDefault = idx + 1 === detailOperator.skillIndex;
                          const topLvl = sk.levels[sk.levels.length - 1];
                          return (
                            <div
                              key={sk.name}
                              style={{
                                padding: '7px 9px',
                                background: isDefault ? 'rgba(0,229,255,0.06)' : '#13171f',
                                border: `1px solid ${isDefault ? 'rgba(0,229,255,0.4)' : 'rgba(255,255,255,0.07)'}`,
                                borderRadius: 2,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 4 }}>
                                <div>
                                  <strong style={{ color: isDefault ? '#7cf3ff' : '#f8fafc', fontSize: 12.5 }}>
                                    {idx + 1}技 · {sk.name}
                                  </strong>
                                  {isDefault && <span className="pe-comp-badge" style={{ marginLeft: 6 }}>模式默认</span>}
                                </div>
                                <span style={{ fontSize: 10.5, color: '#94a3b8' }}>{sk.type}</span>
                              </div>
                              {topLvl && (
                                <div style={{ fontSize: 12, color: '#d6dde8', lineHeight: 1.5 }}>
                                  <span style={{ color: '#ffe600', marginRight: 6 }}>[{topLvl[0]}]</span>
                                  {topLvl[1]}
                                  <span style={{ color: '#94a3b8', marginLeft: 8, fontSize: 11 }}>
                                    （初始 {topLvl[2]} / 消耗 {topLvl[3]} / 持续 {topLvl[4]}）
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div style={{ fontSize: 12, color: '#7c8798' }}>
                  该单位为卫戍协议专属单位，以上为其完整对局词条。
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
