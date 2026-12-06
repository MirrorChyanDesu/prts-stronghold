// 青逝痕 Tenkinoko 制作
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Heart,
  Layers,
  Map as MapIcon,
  ShieldAlert,
  Sparkles,
  Star,
  Wrench,
} from 'lucide-react';
import type { MetaCompGuide } from '../data/strongholdData';
import { resolveCompSequence, type SeasonCatalog } from '../data/seasonCatalog';
import {
  evaluateCompUnderBans,
  getRecommendedPaceForRound,
  type BanPickState,
} from '../utils/tacticalLogic';
import { resolveOperatorAvatars } from '../data/prtsAvatars';
import { equipmentNames, isCorrection, mentionedOperators, type GuideOperator } from '../mobile/guideContent';
import { loadoutSummary } from '../components/guidePresentation';
import { OperatorAvatar } from '../components/OperatorAvatar';
import { OperatorDetails } from '../components/OperatorDetails';
import { TacticalOperatorCard } from '../components/TacticalOperatorCard';
import { StrategyBadge } from '../components/StrategyBadge';
import { CovenantEmblemSvg } from '../components/StrongholdSvgIcons';
import { PlanAPortrait } from '../components/PlanACardParts';
import { DerivedText } from '../components/DerivedText';
import { CompCommentsPanel } from '../components/CompCommentsPanel';
import { DesktopDialog } from '../desktop/DesktopDialog';
import { EquipIcon } from '../desktop/EquipIcon';
import {
  buildInfographicFilename,
  downloadPngBlob,
  renderLineupInfographic,
  type RenderedInfographicResult,
} from '../desktop/lineupInfographic';
import { useResolvedLineupImage } from '../desktop/lineupImageStore';
import { metaCompGuideToWorkshopLineup, type WorkshopFormation } from '../desktop/lineupWorkshopModel';
import { getConfiguredWorkshopMaps, WorkshopMapPreview } from '../desktop/WorkshopMapPreview';
import { prefetchCompComments, type PlazaSession } from '../shared/plazaApi';
import { advanceMediaElementFallback } from '../shared/prtsEndpoints';
import { extractCompFeaturedEquips, extractCovenantDisplayName } from './WebCompCard';

function EquipmentText({ text }: { text: string }) {
  const pattern = new RegExp(
    `(${equipmentNames.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
    'g',
  );
  return (
    <>
      {text.split(pattern).map((part, index) =>
        equipmentNames.includes(part) ? <mark key={index}>{part}</mark> : part,
      )}
    </>
  );
}

function normalizeOpKey(name: string): string {
  const resolved = resolveOperatorAvatars(name);
  return resolved[0]?.cleanName || name.replace(/["“”'‘’「」『』]/g, '').trim();
}

export interface WebCompDetailViewProps {
  comp: MetaCompGuide;
  bans: BanPickState;
  catalog: SeasonCatalog;
  round: number;
  onRound(round: number): void;
  onBack(): void;
  onOpenImage(url: string, title: string): void;
  customMapPositions?: Record<string, WorkshopFormation[]>;
  onCopyShareCode(): void;
  onCloneToWorkshop?: () => void;
  onEditWorkshop?: () => void;
  isDesktopViewport: boolean;
  isFavorite: boolean;
  onToggleFavorite(): void;
  isLiked: boolean;
  onToggleLike(): void;
  plazaSession: PlazaSession | null;
  onRequireAuth(hint?: string): void;
  onCommentCountChange(compId: string, count: number): void;
}

export function WebCompDetailView({
  comp,
  bans,
  catalog,
  round,
  onRound,
  onBack,
  onOpenImage,
  customMapPositions,
  onCopyShareCode,
  onCloneToWorkshop,
  onEditWorkshop,
  isDesktopViewport,
  isFavorite,
  onToggleFavorite,
  isLiked,
  onToggleLike,
  plazaSession,
  onRequireAuth,
  onCommentCountChange,
}: WebCompDetailViewProps) {
  const [stageMode, setStageMode] = useState<'overview' | 'focus'>('overview');
  const [focusStageIdx, setFocusStageIdx] = useState(0);
  const [operatorDialog, setOperatorDialog] = useState<GuideOperator | null>(null);
  const [generatedInfo, setGeneratedInfo] = useState<RenderedInfographicResult | null>(null);
  const [genBusy, setGenBusy] = useState(false);
  const [genError, setGenError] = useState('');

  const pace = getRecommendedPaceForRound(comp, round);
  const autoStageIdx = Math.max(0, comp.phases.findIndex(p => p.phaseName === pace.activePhaseName));
  const evaluation = evaluateCompUnderBans(comp, bans);
  const configuredMaps = useMemo(() => getConfiguredWorkshopMaps(customMapPositions, catalog), [catalog, customMapPositions]);
  const resolvedStoredImage = useResolvedLineupImage(comp.imageUrl);
  const effectiveInfographicUrl = resolvedStoredImage || generatedInfo?.previewDataUrl || '';

  const unitTiers = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of comp.phases) {
      for (const op of p.fieldOperators) {
        if (op.tier) map.set(op.name, op.tier);
      }
    }
    return map;
  }, [comp.phases]);

  const featuredEquips = useMemo(() => extractCompFeaturedEquips(comp, catalog.equips, 6), [catalog.equips, comp]);
  const leadOpName = comp.coverOps?.[0]
    || comp.phases.at(-1)?.fieldOperators[0]?.name
    || comp.phases[0]?.fieldOperators[0]?.name
    || '';

  const prepWarnings = useMemo(() => {
    const candidates = [
      comp.strategistTip,
      ...comp.equipmentTips,
      ...comp.phases.flatMap(p => p.keyActions),
    ];
    const hits = candidates.filter(
      line => line && (isCorrection(line) || /卸模组|下掉模组|拆模组|进图前|带[123]技能|切[123]技能/.test(line)),
    );
    return [...new Set(hits)].slice(0, 3);
  }, [comp]);

  const parsedCovs = useMemo(
    () => comp.covenants.map(raw => ({ raw, ...extractCovenantDisplayName(raw) })),
    [comp.covenants],
  );

  const coreOpKeys = useMemo(() => {
    const set = new Set<string>();
    for (const op of comp.coverOps ?? []) set.add(normalizeOpKey(op));
    for (const op of comp.banPolicy?.criticalOperators ?? []) set.add(normalizeOpKey(op));
    return set;
  }, [comp.banPolicy?.criticalOperators, comp.coverOps]);

  const focusedOps = mentionedOperators(pace.currentAction || comp.strategistTip);

  const isLocalOnly = comp.sourceKind === 'custom' && !comp.cloudCompId;
  const seq = resolveCompSequence(comp.seasonId);

  useEffect(() => {
    setStageMode('overview');
    setFocusStageIdx(0);
    setOperatorDialog(null);
    setGeneratedInfo(null);
    setGenError('');
  }, [comp.id]);

  useEffect(() => {
    if (isLocalOnly) return;
    const targetId = comp.cloudCompId || comp.id;
    if (!targetId) return;
    const timer = window.setTimeout(() => {
      prefetchCompComments(targetId, plazaSession?.token);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [comp.cloudCompId, comp.id, isLocalOnly, plazaSession?.token]);

  useEffect(() => {
    if (stageMode === 'focus') {
      setFocusStageIdx(autoStageIdx);
    }
  }, [autoStageIdx, stageMode]);

  const handleGenerateInfographic = async () => {
    if (genBusy) return;
    setGenBusy(true);
    setGenError('');
    try {
      const rendered = await renderLineupInfographic(metaCompGuideToWorkshopLineup(comp, catalog));
      setGeneratedInfo(rendered);
    } catch {
      setGenError('生成一图流失败，请稍后重试');
    } finally {
      setGenBusy(false);
    }
  };

  const phasesToRender = stageMode === 'overview'
    ? comp.phases.map((p, idx) => ({ phase: p, index: idx }))
    : [{ phase: comp.phases[focusStageIdx] ?? comp.phases[0], index: focusStageIdx }];

  return (
    <div className="wd-root">
      {/* Top Action Bar */}
      <div className="wd-topbar">
        <button type="button" className="d-button d-small" onClick={onBack}>
          <ArrowLeft size={14} />
          <span>返回阵容广场</span>
        </button>

        <div className="wd-topbar-actions">
          {(comp.sourceKind !== 'custom' || comp.cloudCompId) && (
            <button
              type="button"
              className={`d-button d-small d-like-header-btn${isLiked ? ' is-liked' : ''}`}
              aria-pressed={isLiked}
              onClick={onToggleLike}
            >
              <Heart size={13} fill={isLiked ? 'currentColor' : 'none'} />
              <span>{comp.likeCount ?? 0}</span>
            </button>
          )}
          <button
            type="button"
            className={`d-button d-small d-fav-header-btn${isFavorite ? ' is-fav' : ''}`}
            aria-pressed={isFavorite}
            onClick={onToggleFavorite}
          >
            <Star size={13} fill={isFavorite ? 'currentColor' : 'none'} />
            <span>{isFavorite ? '已收藏' : '收藏'}</span>
          </button>
          <button
            type="button"
            className="d-button d-small"
            title="支持复制 13 字 PRTS# 短码（离线自动回退 PRTS1）"
            onClick={onCopyShareCode}
          >
            <Copy size={13} />
            <span>复制分享码</span>
          </button>
          {isDesktopViewport && (isLocalOnly && onEditWorkshop ? (
            <button type="button" className="d-button d-small d-primary" onClick={onEditWorkshop}>
              <Wrench size={13} />
              <span>编辑草稿并发布</span>
            </button>
          ) : onCloneToWorkshop ? (
            <button type="button" className="d-button d-small d-primary" onClick={onCloneToWorkshop}>
              <Wrench size={13} />
              <span>以此模板改阵</span>
            </button>
          ) : null)}
        </div>
      </div>

      {/* Hero Header */}
      <header className="wd-hero">
        {leadOpName && (
          <PlanAPortrait
            name={leadOpName}
            wrapperClassName="wd-hero-art"
            imgClassName="wd-hero-img"
            fallbackClassName="wd-hero-fallback"
            loading="eager"
          />
        )}
        <div className="wd-hero-scrim" aria-hidden="true" />

        <div className="wd-hero-content">
          <div className="wd-hero-kicker">
            <span className={`wc-seq is-${seq}`}>{seq === 'seq1' ? '序列 I' : '序列 0'}</span>
            <span className={`wc-diff ${comp.difficulty === '新手轮椅' ? 'is-easy' : comp.difficulty === '高难上限' ? 'is-hard' : 'is-mid'}`}>
              {comp.difficulty}
            </span>
            <span className="wd-author-tag">
              {comp.authorNickname ? `作者：@${comp.authorNickname}` : 'PRTS 官方精选公式'}
            </span>
            <StrategyBadge text={comp.strategist} detailed={false} />
          </div>

          <h1 className="wd-title" title={comp.title}>{comp.title}</h1>
          <p className="wd-subtitle">{comp.subtitle}</p>
          {comp.strategistTip && comp.strategistTip !== comp.subtitle && (
            <p className="wd-strat-tip">策略家与定位提示：{comp.strategistTip}</p>
          )}

          <div className="wd-hero-covs">
            {parsedCovs.map(cov => {
              const hit = bans.bannedCovenants.some(name => cov.raw.includes(name));
              return (
                <span
                  key={cov.raw}
                  className={`wd-cov-badge ${cov.isCore ? 'is-core' : 'is-sub'}${cov.isRequired ? ' is-req' : ''}${hit ? ' is-hit' : ''}`}
                  title={hit ? `${cov.raw}（本局已禁选）` : cov.raw}
                >
                  <CovenantEmblemSvg name={cov.name} size={15} />
                  {cov.count && <em>{cov.count}</em>}
                  <strong>{cov.name}</strong>
                  {cov.qual && <small>{cov.qual}</small>}
                </span>
              );
            })}
          </div>

          {evaluation.blockedReasons.length > 0 && (
            <div className="wd-ban-alert" role="alert">
              <ShieldAlert size={16} />
              <div>
                <strong>本局禁选冲突提示（{evaluation.statusLabel}）：</strong>
                <span>{evaluation.blockedReasons.join('；')}</span>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Out-of-game prep & pitfall warning banner */}
      {prepWarnings.length > 0 && (
        <section className="wd-prep-warning" aria-label="局外准备与避坑提示">
          <div className="wd-prep-head">
            <AlertTriangle size={16} />
            <strong>局外准备 / 核心避坑提示（进图前先确认）</strong>
          </div>
          <ul>
            {prepWarnings.map((tip, i) => <li key={i}>{tip}</li>)}
          </ul>
        </section>
      )}

      {/* Responsive Two-Column Editorial Layout */}
      <div className="wd-body">
        {/* Left Main Column */}
        <div className="wd-main">
          {/* Stages Evolution */}
          <section className="wd-card d-panel" aria-label="阵容阶段演进">
            <div className="wd-sec-head">
              <div>
                <h2>阵容阶段演进（前期过渡 → 成型终场）</h2>
              </div>
              <div className="d-tabs" role="tablist" aria-label="阶段查看模式">
                <button
                  type="button"
                  aria-pressed={stageMode === 'overview'}
                  onClick={() => setStageMode('overview')}
                >
                  全阶段纵览 ({comp.phases.length})
                </button>
                <button
                  type="button"
                  aria-pressed={stageMode === 'focus'}
                  onClick={() => setStageMode('focus')}
                >
                  单阶段聚焦
                </button>
              </div>
            </div>

            {stageMode === 'focus' && (
              <div className="wd-stage-tabs">
                {comp.phases.map((p, idx) => (
                  <button
                    key={p.phaseName}
                    type="button"
                    aria-pressed={focusStageIdx === idx}
                    onClick={() => setFocusStageIdx(idx)}
                  >
                    <strong>{idx + 1} · {p.phaseName}</strong>
                    <small>{p.rounds} · {p.shopTier}</small>
                  </button>
                ))}
              </div>
            )}

            <div className="wd-stages-list">
              {phasesToRender.map(({ phase, index }) => {
                if (!phase) return null;
                const prevStageOps = index > 0
                  ? new Set(comp.phases[index - 1].fieldOperators.map(op => normalizeOpKey(op.name)))
                  : null;
                const isActiveRoundPhase = phase.phaseName === pace.activePhaseName;

                return (
                  <article
                    key={phase.phaseName}
                    className={`wd-stage-block${isActiveRoundPhase ? ' is-current-round' : ''}`}
                  >
                    <div className="wd-stage-head">
                      <div className="wd-stage-title-group">
                        <span className="wd-stage-index">阶段 0{index + 1}</span>
                        <h3>{phase.phaseName}</h3>
                        <span className="wd-stage-rounds">{phase.rounds}</span>
                        <span className="wd-stage-tier">{phase.shopTier}</span>
                        {isActiveRoundPhase && (
                          <span className="wd-stage-now">R{round} 所在阶段</span>
                        )}
                      </div>
                      <span className="wd-stage-cov">{phase.covenantTarget}</span>
                    </div>

                    <div className="wd-ops-grid d-field-ops">
                      {phase.fieldOperators.map((op, opIdx) => {
                        const key = normalizeOpKey(op.name);
                        const isNew = prevStageOps !== null && !prevStageOps.has(key);
                        const isCoreCarry = coreOpKeys.has(key);
                        return (
                          <div
                            key={`${op.name}-${opIdx}`}
                            className="wd-op-slot"
                            data-has-badges={(isNew || isCoreCarry) ? 'true' : undefined}
                          >
                            {(isNew || isCoreCarry) && (
                              <div className="wd-op-badges">
                                {isCoreCarry && <span className="wd-badge-core">核心</span>}
                                {isNew && <span className="wd-badge-new">新上阵</span>}
                              </div>
                            )}
                            <TacticalOperatorCard
                              compId={comp.id}
                              operator={op}
                              className="wd-op-card"
                              eager={opIdx < 8}
                              focused={focusedOps.some(name => op.name.includes(name))}
                              onClick={() => setOperatorDialog(op)}
                            />
                          </div>
                        );
                      })}
                    </div>

                    {phase.benchOperators.length > 0 && (
                      <div className="wd-bench-row">
                        <strong>整备区 / 挂件：</strong>
                        <div className="wd-bench-items">
                          {phase.benchOperators.map((op, bIdx) => (
                            <button
                              key={`${op.name}-${bIdx}`}
                              type="button"
                              className="wd-bench-chip"
                              onClick={() => setOperatorDialog({ ...op, role: '整备区' })}
                            >
                              <OperatorAvatar name={op.name} tier={op.tier} size="sm" showName={false} />
                              <span>{op.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {phase.keyActions.length > 0 && (
                      <ul className="wd-actions-list">
                        {phase.keyActions.map((line, lIdx) => <li key={lIdx}>{line}</li>)}
                      </ul>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          {/* Core Build & Equipments */}
          <section className="wd-card d-panel" aria-label="核心构筑与出装">
            <div className="wd-sec-head">
              <div>
                <h2>核心构筑与出装指南</h2>
              </div>
              <span className="d-muted" style={{ fontSize: 12 }}>高亮装备名可核对转职与战力搭配</span>
            </div>

            {featuredEquips.length > 0 && (
              <div className="wd-equips-showcase">
                {featuredEquips.map(eq => (
                  <div key={eq.name} className="wd-eq-card">
                    <EquipIcon trapId={eq.trapId} name={eq.name} size={32} />
                    <div className="wd-eq-info">
                      <strong>{eq.name}</strong>
                      <small>{eq.covenant ? `转职 · ${eq.covenant}` : eq.category}</small>
                      {eq.normalDesc && <span>{eq.normalDesc}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="wd-loadout-box">
              <strong>核心思路总结：</strong>
              <p><EquipmentText text={loadoutSummary(comp)} /></p>
              {comp.coreHighlight && comp.coreHighlight !== loadoutSummary(comp) && (
                <p className="wd-core-highlight">{comp.coreHighlight}</p>
              )}
            </div>

            {comp.equipmentTips.length > 0 && (
              <ul className="wd-actions-list">
                {comp.equipmentTips.map((tip, idx) => (
                  <li key={idx}><EquipmentText text={tip} /></li>
                ))}
              </ul>
            )}
          </section>

          {/* 2.5D Battlefield & Infographic */}
          <section className="wd-card d-panel" aria-label="战场站位与一图流">
            <div className="wd-sec-head">
              <div>
                <h2>战场站位与高清一图流</h2>
              </div>
              <div className="d-inline">
                {generatedInfo && (
                  <button
                    type="button"
                    className="d-button d-small"
                    onClick={() => downloadPngBlob(generatedInfo.pngBlob, buildInfographicFilename(comp.title))}
                  >
                    <Download size={13} />
                    <span>下载一图流 PNG</span>
                  </button>
                )}
                <button
                  type="button"
                  className="d-button d-small d-primary"
                  disabled={genBusy}
                  onClick={() => void handleGenerateInfographic()}
                >
                  <Sparkles size={13} />
                  <span>{genBusy ? '生成中…' : effectiveInfographicUrl ? '重新生成一图流' : '生成高清 PRTS 一图流'}</span>
                </button>
              </div>
            </div>

            {genError && <p role="alert" style={{ color: '#ff9c96', margin: 0 }}>{genError}</p>}

            {configuredMaps.length > 0 && customMapPositions && (
              <div className="wd-map-block">
                <div className="wd-subblock-title"><MapIcon size={14} />官方 2.5D 战场推荐站位</div>
                <WorkshopMapPreview
                  mapPositions={customMapPositions}
                  catalog={catalog}
                  unitTiers={unitTiers}
                />
              </div>
            )}

            {effectiveInfographicUrl ? (
              <button
                type="button"
                className="wd-infographic-preview"
                onClick={() => onOpenImage(effectiveInfographicUrl, comp.title)}
              >
                <img
                  src={effectiveInfographicUrl}
                  alt={`${comp.title} 一图流攻略`}
                  onError={e => { advanceMediaElementFallback(e.currentTarget, comp.imageUrl || effectiveInfographicUrl); }}
                />
                <span className="wd-img-hint">点击放大查看高清大图（右键可另存）</span>
              </button>
            ) : (
              <div className="wd-infographic-empty">
                <Layers size={22} />
                <div>
                  <strong>需要发群聊或手机离线对照？</strong>
                  <p>点击右上角「生成高清 PRTS 一图流」，前端本地 1 秒直接排版导出，无需等待服务器传图。</p>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right Sticky Round Commander */}
        <aside className="wd-aside">
          <section className="wd-commander d-panel" aria-label="逐回合跟打指挥台">
            <div className="wd-cmd-head">
              <div className="chamfer-box">
                <small>当前回合</small>
                <strong>{String(round).padStart(2, '0')} <span>/ 15</span></strong>
              </div>
              <div className="wd-cmd-meta">
                <span className="d-tier">推荐 {pace.recommendedTier} 本</span>
                <div className="d-inline">
                  <button
                    type="button"
                    className="d-button d-small"
                    disabled={round <= 1}
                    onClick={() => onRound(Math.max(1, round - 1))}
                    aria-label="上一回合"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <button
                    type="button"
                    className="d-button d-small d-primary"
                    disabled={round >= 15}
                    onClick={() => onRound(Math.min(15, round + 1))}
                  >
                    <span>下一回合</span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </div>

            <div className="wd-cmd-instruction">
              <small>R{round} · {pace.activePhaseName || '运营指令'}</small>
              <p><DerivedText text={pace.currentAction || comp.strategistTip} /></p>
            </div>

            <div className="wd-pace-list" aria-label="R1到R15完整回合轴">
              {Array.from({ length: 15 }, (_, i) => i + 1).map(r => {
                const rPace = getRecommendedPaceForRound(comp, r);
                const isCur = r === round;
                return (
                  <button
                    key={r}
                    type="button"
                    className={`wd-pace-row${isCur ? ' is-active' : ''}`}
                    aria-pressed={isCur}
                    onClick={() => onRound(r)}
                  >
                    <span className="wd-pace-r">R{r}</span>
                    <span className="wd-pace-lv">{rPace.recommendedTier}本</span>
                    <span className="wd-pace-text">{rPace.currentAction || rPace.activePhaseName}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </aside>
      </div>

      {/* Full-Width Bottom Comments */}
      <section className="wd-comments-wrap d-panel" aria-label="阵容实战讨论区">
        {isLocalOnly ? (
          <div className="wd-local-draft-box">
            <div className="wd-local-draft-head">
              <div>
                <strong>阵容实战讨论区</strong>
                <span className="wd-local-badge">网页本地草稿 · 尚未公开</span>
              </div>
              {isDesktopViewport && (onEditWorkshop || onCloneToWorkshop) && (
                <button
                  type="button"
                  className="d-button d-small d-primary"
                  onClick={onEditWorkshop ?? onCloneToWorkshop}
                >
                  <Wrench size={13} />
                  <span>前往在线配阵发布到广场</span>
                </button>
              )}
            </div>
            <p className="wd-local-draft-note">
              当前为仅保存在浏览器本地的个人阵容草稿。点击「前往在线配阵发布到广场」并发布后，即可向全站玩家开放点赞、收藏与实战评论交流。
            </p>
          </div>
        ) : (
          <CompCommentsPanel
            compId={comp.cloudCompId || comp.id}
            session={plazaSession}
            onRequireAuth={onRequireAuth}
            onCommentCountChange={onCommentCountChange}
          />
        )}
      </section>

      {operatorDialog && (
        <DesktopDialog title={`${operatorDialog.name} · 干员与盟约详情`} onClose={() => setOperatorDialog(null)}>
          <OperatorDetails
            operator={operatorDialog}
            equipmentTips={comp.equipmentTips}
            compId={comp.id}
          />
        </DesktopDialog>
      )}
    </div>
  );
}
