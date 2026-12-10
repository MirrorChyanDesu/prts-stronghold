// 青逝痕 Tenkinoko 制作
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Compass,
  Download,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Swords,
  Users,
} from 'lucide-react';
import { CovenantEmblemSvg } from '../components/StrongholdSvgIcons';
import { REFERENCE_STRATEGIES } from '../data/operatorReferenceMeta';
import type { SeasonCatalog } from '../data/seasonCatalog';
import { SEQUENCE_OPTIONS, type CompSequenceId } from '../data/seasonMeta';
import { EquipIcon } from '../desktop/EquipIcon';
import {
  buildArchetypePlazaTarget,
  buildOperatorPlazaTarget,
  buildStrategyPlazaTarget,
  fetchMetaSummary,
  formatRatePercent,
  formatRoundAvg,
  getDefaultDifficulty,
  getDifficultyMeta,
  getMetaKpiDisplay,
  isLowSample,
  META_DIFFICULTY_OPTIONS,
  META_PLAY_TYPE_OPTIONS,
  META_WINDOW_OPTIONS,
  resolveArchetypeMeta,
  resolveEquipMeta,
  resolveOperatorMeta,
  resolveStrategyMeta,
  sortMetaLeaderboardRows,
  type MetaLeaderboardTab,
  type MetaPlayType,
  type MetaPlazaJumpTarget,
  type MetaSortDirection,
  type MetaSortKey,
  type MetaSummaryResponse,
  type MetaWindow,
} from './metaApi';

export interface PlazaMetaViewProps {
  sequence: CompSequenceId;
  onChangeSequence(seq: CompSequenceId): void;
  catalog: SeasonCatalog | null;
  onJumpToPlaza(target: MetaPlazaJumpTarget): void;
  onOpenDownload(): void;
}

function formatGeneratedTime(iso: string | undefined): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

interface MetaOperatorThumbProps {
  name: string;
  avatarUrl: string | null;
  remoteAvatarUrl: string | null;
}

const MetaOperatorThumb: React.FC<MetaOperatorThumbProps> = React.memo(({
  name,
  avatarUrl,
  remoteAvatarUrl,
}) => {
  const candidates = useMemo(
    () => [avatarUrl, remoteAvatarUrl].filter((u, idx, arr): u is string => Boolean(u) && arr.indexOf(u) === idx),
    [avatarUrl, remoteAvatarUrl],
  );
  const candidateKey = `${name}|${candidates.join('|')}`;
  const [stage, setStage] = useState<{ key: string; idx: number }>({ key: candidateKey, idx: 0 });
  const activeIdx = stage.key === candidateKey ? stage.idx : 0;
  const activeSrc = candidates[activeIdx] ?? null;

  return (
    <div className="wm-op-avatar" aria-hidden={!activeSrc ? true : undefined}>
      {activeSrc ? (
        <img
          src={activeSrc}
          alt={name}
          width={40}
          height={40}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setStage({ key: candidateKey, idx: activeIdx + 1 })}
        />
      ) : (
        <span className="wm-op-avatar-fallback">{name.slice(0, 3)}</span>
      )}
    </div>
  );
});

export const PlazaMetaView: React.FC<PlazaMetaViewProps> = React.memo(({
  sequence,
  onChangeSequence,
  catalog,
  onJumpToPlaza,
  onOpenDownload,
}) => {
  const [playType, setPlayType] = useState<MetaPlayType>('ally');
  const [difficulty, setDifficulty] = useState<string>(() => getDefaultDifficulty('ally'));
  const [windowRange, setWindowRange] = useState<MetaWindow>('30d');
  const [activeTab, setActiveTab] = useState<MetaLeaderboardTab>('archetypes');
  const [userSortKey, setUserSortKey] = useState<MetaSortKey | null>(null);
  const [sortDir, setSortDir] = useState<MetaSortDirection>('desc');
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [manualRefresh, setManualRefresh] = useState<{ nonce: number; key: string }>({ nonce: 0, key: '' });

  const [data, setData] = useState<MetaSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const filterKey = `${sequence}|${playType}|${difficulty}|${windowRange}`;

  useEffect(() => {
    setSelectedRowKey(null);
  }, [activeTab, filterKey]);

  const handleToggleRowSelect = useCallback((rowKey: string, event: React.MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea')) return;
    if (typeof window !== 'undefined' && window.getSelection()?.toString()) return;
    setSelectedRowKey(prev => (prev === rowKey ? null : rowKey));
  }, []);

  const handleSelectPlayType = useCallback((next: MetaPlayType) => {
    setPlayType(next);
    setDifficulty(getDefaultDifficulty(next));
  }, []);

  const handleManualRefresh = useCallback(() => {
    setManualRefresh(prev => ({ nonce: prev.nonce + 1, key: filterKey }));
  }, [filterKey]);

  useEffect(() => {
    const controller = new AbortController();
    const bypassBrowserCache = manualRefresh.nonce > 0 && manualRefresh.key === filterKey;
    setLoading(true);
    setError(null);
    void fetchMetaSummary({
      season: sequence,
      playType,
      difficulty,
      window: windowRange,
      bypassBrowserCache,
      signal: controller.signal,
    }).then(res => {
      if (!controller.signal.aborted) {
        setData(res);
        setLoading(false);
      }
    }).catch(err => {
      if (controller.signal.aborted) return;
      if (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError') return;
      setError(err instanceof Error && err.message ? err.message : '暂时无法加载全服环境周报，请稍后重试');
      setLoading(false);
    });
    return () => controller.abort();
  }, [difficulty, filterKey, manualRefresh, playType, sequence, windowRange]);

  const difficultyOptions = META_DIFFICULTY_OPTIONS[playType];
  const selectedDiffMeta = useMemo(
    () => getDifficultyMeta(playType, difficulty),
    [difficulty, playType],
  );

  const effectiveSummary = useMemo<MetaSummaryResponse | null>(() => {
    if (!data) return null;
    return data;
  }, [data]);

  const kpiDisplay = useMemo(() => {
    if (effectiveSummary) return getMetaKpiDisplay(effectiveSummary);
    return getMetaKpiDisplay({
      ok: true,
      season: sequence,
      playType,
      difficulty,
      difficultyLabel: selectedDiffMeta.label,
      hasR14: selectedDiffMeta.hasR14,
      hasR15: selectedDiffMeta.hasR15,
      maxRounds: selectedDiffMeta.maxRounds,
      window: windowRange,
      windowDays: windowRange === 'all' ? null : 30,
      lowSampleThreshold: 30,
      generatedAt: '',
      overview: {
        totalMatches: 0,
        totalSeats: 0,
        clearRate: 0,
        r14ClearRate: selectedDiffMeta.hasR14 ? 0 : null,
        r15ClearRate: selectedDiffMeta.hasR15 ? 0 : null,
        avgMaxRound: 0,
        avgBossDamageShare: 0,
        lowSample: true,
      },
      archetypes: [],
      operators: [],
      strategies: [],
    });
  }, [difficulty, effectiveSummary, playType, selectedDiffMeta, sequence, windowRange]);

  const threshold = effectiveSummary?.lowSampleThreshold ?? 30;
  const hasR14 = effectiveSummary?.hasR14 ?? selectedDiffMeta.hasR14;
  const hasR15 = effectiveSummary?.hasR15 ?? selectedDiffMeta.hasR15;
  const maxRounds = effectiveSummary?.maxRounds ?? selectedDiffMeta.maxRounds;
  const clearColumnLabel = hasR14 ? 'R14 通关' : (maxRounds === 9 ? '9 轮通关' : '通关率');

  const defaultSortKey: MetaSortKey = activeTab === 'operators' ? 'pickRate' : 'clearRate';
  const requestedSortKey = userSortKey ?? defaultSortKey;
  const effectiveSortKey: MetaSortKey = requestedSortKey === 'r15ClearRate' && !hasR15
    ? 'clearRate'
    : requestedSortKey;

  const handleSelectSort = useCallback((nextKey: MetaSortKey) => {
    if (effectiveSortKey === nextKey) {
      setUserSortKey(nextKey);
      setSortDir(prev => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setUserSortKey(nextKey);
      setSortDir('desc');
    }
  }, [effectiveSortKey]);

  const sortOptions = useMemo<{ id: MetaSortKey; label: string }[]>(() => {
    const items: { id: MetaSortKey; label: string }[] = [
      { id: 'pickRate', label: '出场率' },
      { id: 'clearRate', label: clearColumnLabel },
    ];
    if (hasR15) {
      items.push({ id: 'r15ClearRate', label: 'R15 通关' });
    }
    return items;
  }, [clearColumnLabel, hasR15]);

  const renderSortIcon = (key: MetaSortKey, subtleWhenInactive = false) => {
    if (effectiveSortKey === key) {
      return sortDir === 'asc'
        ? <ArrowUp size={11} aria-hidden="true" />
        : <ArrowDown size={11} aria-hidden="true" />;
    }
    return subtleWhenInactive ? <ArrowUpDown size={11} className="wm-sort-idle-icon" aria-hidden="true" /> : null;
  };

  const sortedArchetypes = useMemo(() => {
    if (!effectiveSummary) return [];
    return sortMetaLeaderboardRows(effectiveSummary.archetypes, effectiveSortKey, {
      hasR14,
      hasR15,
      threshold,
      direction: sortDir,
    });
  }, [effectiveSortKey, effectiveSummary, hasR14, hasR15, sortDir, threshold]);

  const sortedOperators = useMemo(() => {
    if (!effectiveSummary) return [];
    return sortMetaLeaderboardRows(effectiveSummary.operators, effectiveSortKey, {
      hasR14,
      hasR15,
      threshold,
      direction: sortDir,
    });
  }, [effectiveSortKey, effectiveSummary, hasR14, hasR15, sortDir, threshold]);

  const sortedStrategies = useMemo(() => {
    if (!effectiveSummary) return [];
    return sortMetaLeaderboardRows(effectiveSummary.strategies, effectiveSortKey, {
      hasR14,
      hasR15,
      threshold,
      direction: sortDir,
    });
  }, [effectiveSortKey, effectiveSummary, hasR14, hasR15, sortDir, threshold]);

  const isColdStartEmpty = Boolean(
    !loading
    && !error
    && effectiveSummary
    && effectiveSummary.overview.totalMatches === 0
    && sortedArchetypes.length === 0
    && sortedOperators.length === 0
    && sortedStrategies.length === 0,
  );

  const activeSequenceOption = SEQUENCE_OPTIONS.find(o => o.id === sequence) ?? SEQUENCE_OPTIONS[0];
  const updatedTimeText = formatGeneratedTime(effectiveSummary?.generatedAt);

  return (
    <div className="wm-root">
      {/* Header & Window/Sequence Controls */}
      <section className="wm-header d-panel" aria-label="全服环境周报控制台">
        <div className="wm-header-top">
          <div className="wm-title-group">
            <div className="wm-title-badges">
              <span className="wm-eyebrow">
                <BarChart3 size={12} aria-hidden="true" />
                <span>PRTS // 全服匿名环境统计</span>
              </span>
              <span className={`wm-seq-pill is-${sequence}`}>
                {activeSequenceOption.label} · {sequence === 'seq1' ? '当前活跃序列' : '历史归档序列'}
              </span>
              {updatedTimeText && (
                <span className="wm-updated-tag">更新于 {updatedTimeText}</span>
              )}
            </div>
            <h1>全服环境周报</h1>
          </div>

          <div className="wm-header-controls">
            <div className="d-tabs d-sequence-tabs wm-seq-tabs" role="radiogroup" aria-label="切换周报版本序列">
              {SEQUENCE_OPTIONS.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={sequence === opt.id}
                  title={`${opt.label}（${opt.seasonLabel}）数据独立统计，互不混池`}
                  onClick={() => onChangeSequence(opt.id)}
                >
                  <span>{opt.label}</span>
                  <small className="d-seq-badge">{opt.badge}</small>
                </button>
              ))}
            </div>

            <div className="d-tabs wm-window-tabs" role="radiogroup" aria-label="统计周期">
              {META_WINDOW_OPTIONS.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={windowRange === opt.id}
                  title={opt.title}
                  onClick={() => setWindowRange(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="d-button d-small wm-refresh-btn"
              disabled={loading}
              aria-label={loading ? '正在刷新环境周报' : '刷新环境周报'}
              onClick={handleManualRefresh}
            >
              <RefreshCw size={12} className={loading ? 'p-spin' : undefined} aria-hidden="true" />
              <span>{loading ? '加载中' : '刷新'}</span>
            </button>
          </div>
        </div>

        {/* Mode & Official Difficulty Filter Bar */}
        <div className="wm-filter-bar">
          <div className="wm-filter-row">
            <div className="wm-filter-group">
              <span className="wm-filter-label">游戏方式</span>
              <div className="d-tabs wm-playtype-tabs" role="radiogroup" aria-label="游戏方式切换">
                {META_PLAY_TYPE_OPTIONS.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={playType === opt.id}
                    onClick={() => handleSelectPlayType(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="wm-filter-group is-diff">
              <span className="wm-filter-label">官方难度</span>
              <div className="wm-diff-pills" role="radiogroup" aria-label="官方难度筛选">
                {difficultyOptions.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`wm-diff-btn${difficulty === opt.id ? ' is-active' : ''}`}
                    aria-pressed={difficulty === opt.id}
                    title={opt.hint}
                    onClick={() => setDifficulty(opt.id)}
                  >
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <p className="wm-notice-copy">
            汇总玩家自愿匿名分享的常规卫戍对局，自动排除入门协议与单人作战关卡；样本不足 30 局的条目降权置底并标示。数据每 30 分钟更新。
          </p>
        </div>
      </section>

      {/* 4-Card KPI Ribbon */}
      <section className="wm-kpi-grid" aria-label="全服核心指标">
        <article className="wm-kpi-card d-panel">
          <span className="wm-kpi-label">有效对局样本</span>
          <strong className="wm-kpi-value">
            {effectiveSummary ? `${effectiveSummary.overview.totalMatches.toLocaleString()} 局` : (loading ? '…' : '0 局')}
          </strong>
          <small className="wm-kpi-sub">
            {effectiveSummary
              ? `含 ${effectiveSummary.overview.totalSeats.toLocaleString()} 席位记录`
              : `${selectedDiffMeta.label} · ${selectedDiffMeta.hint}`}
            {effectiveSummary?.overview.lowSample && effectiveSummary.overview.totalMatches > 0 && (
              <em className="wm-low-badge">样本&lt;{threshold}</em>
            )}
          </small>
        </article>

        <article className="wm-kpi-card d-panel is-accent">
          <span className="wm-kpi-label">{kpiDisplay.clearTitle}</span>
          <strong className="wm-kpi-value">{loading && !effectiveSummary ? '…' : kpiDisplay.clearValue}</strong>
          <small className="wm-kpi-sub">{kpiDisplay.clearSub}</small>
        </article>

        <article className={`wm-kpi-card d-panel${hasR15 ? ' is-info' : ' is-capped'}`}>
          <span className="wm-kpi-label">{kpiDisplay.r15Title}</span>
          <strong className="wm-kpi-value">{loading && !effectiveSummary ? '…' : kpiDisplay.r15Value}</strong>
          <small className="wm-kpi-sub">{kpiDisplay.r15Sub}</small>
        </article>

        <article className="wm-kpi-card d-panel">
          <span className="wm-kpi-label">{kpiDisplay.fourthTitle}</span>
          <strong className="wm-kpi-value">{loading && !effectiveSummary ? '…' : kpiDisplay.fourthValue}</strong>
          <small className="wm-kpi-sub">{kpiDisplay.fourthSub}</small>
        </article>
      </section>

      {/* Leaderboard Tabs */}
      <section className="wm-board-panel d-panel">
        <div className="wm-board-head">
          <div className="wm-view-tabs" role="tablist" aria-label="全服环境榜单切换">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'archetypes'}
              className={`wm-view-tab${activeTab === 'archetypes' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('archetypes')}
            >
              <Compass size={14} aria-hidden="true" />
              <span>体系胜率榜</span>
              {effectiveSummary && <small>({sortedArchetypes.length})</small>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'operators'}
              className={`wm-view-tab${activeTab === 'operators' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('operators')}
            >
              <Users size={14} aria-hidden="true" />
              <span>六星出装榜</span>
              {effectiveSummary && <small>({sortedOperators.length})</small>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'strategies'}
              className={`wm-view-tab${activeTab === 'strategies' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('strategies')}
            >
              <Swords size={14} aria-hidden="true" />
              <span>策略分队榜</span>
              {effectiveSummary && <small>({sortedStrategies.length})</small>}
            </button>
          </div>

          <div className="wm-board-tools">
            <div className="wm-sort-group" role="group" aria-label="榜单排序方式">
              <span className="wm-sort-label">排序</span>
              <div className="d-tabs wm-sort-tabs">
                {sortOptions.map(opt => {
                  const active = effectiveSortKey === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      title={active
                        ? `当前按${opt.label}${sortDir === 'desc' ? '降序' : '升序'}，再次点击切换方向`
                        : `按${opt.label}降序排列`}
                      onClick={() => handleSelectSort(opt.id)}
                    >
                      <span>{opt.label}</span>
                      {renderSortIcon(opt.id)}
                    </button>
                  );
                })}
              </div>
            </div>
            <span className="wm-board-meta">
              {selectedDiffMeta.label} · {selectedDiffMeta.hint}
            </span>
          </div>
        </div>

        {/* Loading State */}
        {loading && !effectiveSummary && (
          <div className="wm-state-box">
            <Loader2 size={20} className="p-spin" aria-hidden="true" />
            <strong>正在汇总全服对局数据…</strong>
            <p>正在拉取「{activeSequenceOption.label} · {selectedDiffMeta.label}」最新周报快照。</p>
          </div>
        )}

        {/* Error State */}
        {!loading && error && (
          <div className="wm-state-box is-error" role="alert">
            <AlertTriangle size={22} aria-hidden="true" />
            <strong>暂时无法获取全服环境周报</strong>
            <p>{error}</p>
            <button
              type="button"
              className="d-button d-small d-primary"
              onClick={handleManualRefresh}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>重新加载</span>
            </button>
          </div>
        )}

        {/* Graceful Cold-Start Empty State */}
        {isColdStartEmpty && (
          <div className="wm-state-box is-cold-start">
            <ShieldAlert size={24} aria-hidden="true" />
            <strong>当前筛选下暂无足够全服对局数据</strong>
            <p>
              当前「{activeSequenceOption.label} · {selectedDiffMeta.label}」尚无公开统计样本。在客户端或移动端开启自愿匿名对局统计，即可共同完善全服大数据榜单。
            </p>
            <div className="wm-empty-actions">
              {difficulty !== 'all' && (
                <button
                  type="button"
                  className="d-button d-small d-primary"
                  onClick={() => setDifficulty('all')}
                >
                  <span>切换全部难度</span>
                </button>
              )}
              {windowRange !== 'all' && (
                <button
                  type="button"
                  className="d-button d-small"
                  onClick={() => setWindowRange('all')}
                >
                  <span>查看全部时间</span>
                </button>
              )}
              <button
                type="button"
                className="d-button d-small"
                onClick={() => onJumpToPlaza({})}
              >
                <span>前往阵容广场查实测攻略</span>
                <ArrowRight size={12} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="d-button d-small"
                onClick={onOpenDownload}
              >
                <Download size={12} aria-hidden="true" />
                <span>下载客户端开启统计</span>
              </button>
            </div>
          </div>
        )}

        {/* 1. Archetype Win-Rate Leaderboard (Full list, never truncated) */}
        {!error && effectiveSummary && !isColdStartEmpty && activeTab === 'archetypes' && (
          sortedArchetypes.length === 0 ? (
            <div className="wm-state-box">
              <Compass size={20} aria-hidden="true" />
              <strong>当前筛选下暂无体系统计记录</strong>
              <p>可切换统计周期或选择「全部」难度查看更多全服体系表现。</p>
            </div>
          ) : (
            <div className="wm-list" role="region" aria-label="体系胜率榜">
              <div className={`wm-list-head is-archetype${hasR15 ? ' has-r15' : ''}`}>
                <span>#</span>
                <span>核心体系</span>
                <button
                  type="button"
                  className={`wm-col-sort-btn${effectiveSortKey === 'pickRate' ? ' is-active' : ''}`}
                  onClick={() => handleSelectSort('pickRate')}
                >
                  <span>出场率</span>
                  {renderSortIcon('pickRate', true)}
                </button>
                <button
                  type="button"
                  className={`wm-col-sort-btn${effectiveSortKey === 'clearRate' ? ' is-active' : ''}`}
                  onClick={() => handleSelectSort('clearRate')}
                >
                  <span>{clearColumnLabel}</span>
                  {renderSortIcon('clearRate', true)}
                </button>
                {hasR15 && (
                  <button
                    type="button"
                    className={`wm-col-sort-btn${effectiveSortKey === 'r15ClearRate' ? ' is-active' : ''}`}
                    onClick={() => handleSelectSort('r15ClearRate')}
                  >
                    <span>R15 通关</span>
                    {renderSortIcon('r15ClearRate', true)}
                  </button>
                )}
                <span>{playType === 'ally' ? '场均削血' : '场均回合'}</span>
                <span>攻略直达</span>
              </div>
              {sortedArchetypes.map((row, idx) => {
                const low = isLowSample(row, threshold);
                const cov = resolveArchetypeMeta(row.key, catalog);
                const mainClear = hasR14 && row.r14ClearRate !== null ? row.r14ClearRate : row.clearRate;
                const pickPct = Math.max(0, Math.min(100, row.pickRate * 100));
                const rowKey = `arch:${row.key}`;
                return (
                  <article
                    key={row.key}
                    className={`wm-row is-archetype${hasR15 ? ' has-r15' : ''}${low ? ' is-low-sample' : ''}${selectedRowKey === rowKey ? ' is-selected' : ''}`}
                    onClick={e => handleToggleRowSelect(rowKey, e)}
                  >
                    <div className={`wm-rank${idx < 3 && !low ? ` is-top-${idx + 1}` : ''}`}>
                      {idx + 1}
                    </div>

                    <div className="wm-identity">
                      <span className="wm-cov-icon-box">
                        <CovenantEmblemSvg name={cov.name} size={26} />
                      </span>
                      <div className="wm-identity-text">
                        <div className="wm-name-line">
                          <strong>{cov.name}</strong>
                          {low && <span className="wm-low-badge">样本&lt;{threshold}</span>}
                        </div>
                        <small>{row.sampleCount.toLocaleString()} 局样本</small>
                      </div>
                    </div>

                    <div className="wm-metric wm-metric-pick">
                      <span className="wm-metric-label">出场率</span>
                      <div className="wm-pick-wrap">
                        <strong>{formatRatePercent(row.pickRate)}</strong>
                        <div className="wm-bar-track" aria-hidden="true">
                          <div className="wm-bar-fill" style={{ width: `${pickPct}%` }} />
                        </div>
                      </div>
                    </div>

                    <div className="wm-metric">
                      <span className="wm-metric-label">{clearColumnLabel}</span>
                      <strong className="wm-rate-hi">{formatRatePercent(mainClear)}</strong>
                    </div>

                    {hasR15 && (
                      <div className="wm-metric">
                        <span className="wm-metric-label">R15 通关</span>
                        <strong className="wm-rate-accent">{formatRatePercent(row.r15ClearRate)}</strong>
                      </div>
                    )}

                    <div className="wm-metric">
                      <span className="wm-metric-label">{playType === 'ally' ? '场均削血' : '场均回合'}</span>
                      <strong>
                        {playType === 'ally'
                          ? formatRatePercent(row.avgBossDamageShare)
                          : formatRoundAvg(row.avgMaxRound)}
                      </strong>
                    </div>

                    <div className="wm-row-action">
                      <button
                        type="button"
                        className="d-button d-small wm-jump-btn"
                        onClick={() => onJumpToPlaza(buildArchetypePlazaTarget(row.key, catalog))}
                      >
                        <span>查攻略</span>
                        <ArrowRight size={12} aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        )}

        {/* 2. Six-Star Operator & Equipment Leaderboard (Full list, never truncated) */}
        {!error && effectiveSummary && !isColdStartEmpty && activeTab === 'operators' && (
          sortedOperators.length === 0 ? (
            <div className="wm-state-box">
              <Users size={20} aria-hidden="true" />
              <strong>当前筛选下暂无六星干员出装记录</strong>
              <p>可切换统计周期或选择「全部」难度查看更多全服干员数据。</p>
            </div>
          ) : (
            <div className="wm-list" role="region" aria-label="六星出装榜">
              <div className="wm-list-head is-operator">
                <span>#</span>
                <span>核心干员</span>
                <button
                  type="button"
                  className={`wm-col-sort-btn${effectiveSortKey === 'pickRate' ? ' is-active' : ''}`}
                  onClick={() => handleSelectSort('pickRate')}
                >
                  <span>出场率</span>
                  {renderSortIcon('pickRate', true)}
                </button>
                <button
                  type="button"
                  className={`wm-col-sort-btn${effectiveSortKey === 'clearRate' ? ' is-active' : ''}`}
                  onClick={() => handleSelectSort('clearRate')}
                >
                  <span>{clearColumnLabel}</span>
                  {renderSortIcon('clearRate', true)}
                </button>
                <span>场均削血</span>
                <span>热门出装（携带占比）</span>
                <span>攻略直达</span>
              </div>
              {sortedOperators.map((row, idx) => {
                const low = isLowSample(row, threshold);
                const op = resolveOperatorMeta(row.operatorId, catalog);
                const mainClear = hasR14 && row.r14ClearRate !== null ? row.r14ClearRate : row.clearRate;
                const pickPct = Math.max(0, Math.min(100, row.pickRate * 100));
                const topEquips = row.topEquips.slice(0, 4);
                const rowKey = `op:${row.operatorId}`;
                return (
                  <article
                    key={row.operatorId}
                    className={`wm-row is-operator${low ? ' is-low-sample' : ''}${selectedRowKey === rowKey ? ' is-selected' : ''}`}
                    onClick={e => handleToggleRowSelect(rowKey, e)}
                  >
                    <div className={`wm-rank${idx < 3 && !low ? ` is-top-${idx + 1}` : ''}`}>
                      {idx + 1}
                    </div>

                    <div className="wm-identity">
                      <MetaOperatorThumb
                        name={op.name}
                        avatarUrl={op.avatarUrl}
                        remoteAvatarUrl={op.remoteAvatarUrl}
                      />
                      <div className="wm-identity-text">
                        <div className="wm-name-line">
                          <strong>{op.name}</strong>
                          {low && <span className="wm-low-badge">样本&lt;{threshold}</span>}
                        </div>
                        <small>{row.sampleCount.toLocaleString()} 场出场</small>
                      </div>
                    </div>

                    <div className="wm-metric wm-metric-pick">
                      <span className="wm-metric-label">出场率</span>
                      <div className="wm-pick-wrap">
                        <strong>{formatRatePercent(row.pickRate)}</strong>
                        <div className="wm-bar-track" aria-hidden="true">
                          <div className="wm-bar-fill" style={{ width: `${pickPct}%` }} />
                        </div>
                      </div>
                    </div>

                    <div className="wm-metric">
                      <span className="wm-metric-label">{clearColumnLabel}</span>
                      <strong className="wm-rate-hi">
                        {formatRatePercent(mainClear)}
                        {hasR15 && row.r15ClearRate !== null && (
                          <em className="wm-sub-r15">R15 {formatRatePercent(row.r15ClearRate)}</em>
                        )}
                      </strong>
                    </div>

                    <div className="wm-metric">
                      <span className="wm-metric-label">场均削血</span>
                      <strong>{formatRatePercent(row.avgBossDamageShare)}</strong>
                    </div>

                    <div className="wm-equips-cell">
                      <span className="wm-metric-label">热门装备</span>
                      {topEquips.length > 0 ? (
                        <div className="wm-equip-chips">
                          {topEquips.map(eq => {
                            const equipMeta = resolveEquipMeta(eq.equipId, catalog);
                            return (
                              <span
                                key={eq.equipId}
                                className="wm-equip-chip"
                                title={`${equipMeta.name} · 携带占比 ${formatRatePercent(eq.share)}`}
                              >
                                <EquipIcon trapId={equipMeta.trapId} name={equipMeta.name} size={16} />
                                <span className="wm-equip-name">{equipMeta.name}</span>
                                <em>{formatRatePercent(eq.share, 0)}</em>
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="wm-no-equips">暂无高占比装备</span>
                      )}
                    </div>

                    <div className="wm-row-action">
                      <button
                        type="button"
                        className="d-button d-small wm-jump-btn"
                        onClick={() => onJumpToPlaza(buildOperatorPlazaTarget(row.operatorId, catalog))}
                      >
                        <span>查含此干员攻略</span>
                        <ArrowRight size={12} aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        )}

        {/* 3. Strategy Squad Leaderboard (Full list, never truncated) */}
        {!error && effectiveSummary && !isColdStartEmpty && activeTab === 'strategies' && (
          sortedStrategies.length === 0 ? (
            <div className="wm-state-box">
              <Swords size={20} aria-hidden="true" />
              <strong>当前筛选下暂无策略分队统计记录</strong>
              <p>可切换统计周期或选择「全部」难度查看更多策略分队数据。</p>
            </div>
          ) : (
            <div className="wm-list" role="region" aria-label="策略分队榜">
              <div className={`wm-list-head is-strategy${hasR15 ? ' has-r15' : ''}`}>
                <span>#</span>
                <span>策略家 / 分队</span>
                <button
                  type="button"
                  className={`wm-col-sort-btn${effectiveSortKey === 'pickRate' ? ' is-active' : ''}`}
                  onClick={() => handleSelectSort('pickRate')}
                >
                  <span>出场率</span>
                  {renderSortIcon('pickRate', true)}
                </button>
                <button
                  type="button"
                  className={`wm-col-sort-btn${effectiveSortKey === 'clearRate' ? ' is-active' : ''}`}
                  onClick={() => handleSelectSort('clearRate')}
                >
                  <span>{clearColumnLabel}</span>
                  {renderSortIcon('clearRate', true)}
                </button>
                {hasR15 && (
                  <button
                    type="button"
                    className={`wm-col-sort-btn${effectiveSortKey === 'r15ClearRate' ? ' is-active' : ''}`}
                    onClick={() => handleSelectSort('r15ClearRate')}
                  >
                    <span>R15 通关</span>
                    {renderSortIcon('r15ClearRate', true)}
                  </button>
                )}
                <span>场均回合</span>
                <span>攻略直达</span>
              </div>
              {sortedStrategies.map((row, idx) => {
                const low = isLowSample(row, threshold);
                const strat = resolveStrategyMeta(row.strategyBandId, catalog, REFERENCE_STRATEGIES);
                const mainClear = hasR14 && row.r14ClearRate !== null ? row.r14ClearRate : row.clearRate;
                const pickPct = Math.max(0, Math.min(100, row.pickRate * 100));
                const rowKey = `strat:${row.strategyBandId}`;
                return (
                  <article
                    key={row.strategyBandId}
                    className={`wm-row is-strategy${hasR15 ? ' has-r15' : ''}${low ? ' is-low-sample' : ''}${selectedRowKey === rowKey ? ' is-selected' : ''}`}
                    onClick={e => handleToggleRowSelect(rowKey, e)}
                  >
                    <div className={`wm-rank${idx < 3 && !low ? ` is-top-${idx + 1}` : ''}`}>
                      {idx + 1}
                    </div>

                    <div className="wm-identity">
                      <div className="wm-strat-thumb">
                        {strat.image ? (
                          <img
                            src={strat.image}
                            alt={strat.name}
                            width={36}
                            height={36}
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <Sparkles size={16} aria-hidden="true" />
                        )}
                      </div>
                      <div className="wm-identity-text">
                        <div className="wm-name-line">
                          <strong title={strat.title ? `${strat.name} · ${strat.title}` : strat.name}>
                            {strat.name}
                          </strong>
                          {low && <span className="wm-low-badge">样本&lt;{threshold}</span>}
                        </div>
                        <small>{row.sampleCount.toLocaleString()} 局样本</small>
                      </div>
                    </div>

                    <div className="wm-metric wm-metric-pick">
                      <span className="wm-metric-label">出场率</span>
                      <div className="wm-pick-wrap">
                        <strong>{formatRatePercent(row.pickRate)}</strong>
                        <div className="wm-bar-track" aria-hidden="true">
                          <div className="wm-bar-fill" style={{ width: `${pickPct}%` }} />
                        </div>
                      </div>
                    </div>

                    <div className="wm-metric">
                      <span className="wm-metric-label">{clearColumnLabel}</span>
                      <strong className="wm-rate-hi">{formatRatePercent(mainClear)}</strong>
                    </div>

                    {hasR15 && (
                      <div className="wm-metric">
                        <span className="wm-metric-label">R15 通关</span>
                        <strong className="wm-rate-accent">{formatRatePercent(row.r15ClearRate)}</strong>
                      </div>
                    )}

                    <div className="wm-metric">
                      <span className="wm-metric-label">场均回合</span>
                      <strong>{formatRoundAvg(row.avgMaxRound)}</strong>
                    </div>

                    <div className="wm-row-action">
                      <button
                        type="button"
                        className="d-button d-small wm-jump-btn"
                        onClick={() => onJumpToPlaza(buildStrategyPlazaTarget(row.strategyBandId, catalog, REFERENCE_STRATEGIES))}
                      >
                        <span>查同策略攻略</span>
                        <ArrowRight size={12} aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        )}
      </section>
    </div>
  );
});
