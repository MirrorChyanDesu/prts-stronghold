// 青逝痕 Tenkinoko 制作
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  CloudOff,
  CloudUpload,
  Copy,
  Download,
  FilePlus2,
  FolderOpen,
  Image as ImageIcon,
  Map as MapIcon,
  Plus,
  RotateCcw,
  Save,
  Search,
  Share2,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  getActiveSeasonCatalog,
  romanTiers,
  subscribeSeasonCatalog,
  type SeasonCatalog,
  type SeasonEquipEntry,
  type SeasonOperatorEntry,
} from '../data/seasonCatalog';
import { META_COMPS } from '../data/strongholdData';
import { reference } from '../components/referenceData';
import { OperatorAvatar } from '../components/OperatorAvatar';
import { DesktopDialog } from '../desktop/DesktopDialog';
import { EquipIcon } from '../desktop/EquipIcon';
import { TacticalBoard25D } from '../desktop/TacticalBoard25D';
import {
  addMapFormation,
  addUnitToStage,
  addWorkshopStage,
  computeLineupAlliances,
  copyUnitToNextStage,
  createDefaultWorkshopLineup,
  filterCatalogOperators,
  getDeployablePool,
  isTileDeployable,
  metaCompGuideToWorkshopLineup,
  placeUnitOnMap,
  recomputeDerivedRounds,
  removeStageUnit,
  removeUnitFromMap,
  removeWorkshopStage,
  resetWorkshopRoundToDerived,
  resolveEffectiveBanPolicy,
  setUnitDirectionOnMap,
  toggleAllianceRequired,
  toggleEquipOnUnit,
  togglePrepZoneUnit,
  updateStageMeta,
  updateStageUnit,
  updateWorkshopRound,
  validateWorkshopLineup,
  type WorkshopDifficulty,
  type WorkshopDirection,
  type WorkshopLineup,
  type WorkshopUnit,
  type WorkshopUnitElite,
  type WorkshopUnitModule,
  type WorkshopValidationIssue,
} from '../desktop/lineupWorkshopModel';
import {
  deleteSavedWorkshopLineup,
  loadSavedWorkshopLineups,
  loadWorkshopDraft,
  parseImportedWorkshopLineupJson,
  saveWorkshopDraft,
  upsertSavedWorkshopLineup,
} from '../desktop/lineupWorkshopStorage';
import {
  buildInfographicFilename,
  compressImageFileForStorage,
  downloadPngBlob,
  renderLineupInfographic,
  type RenderedInfographicResult,
} from '../desktop/lineupInfographic';
import { resolveLineupImageUrl, storeLineupImage, useResolvedLineupImage } from '../desktop/lineupImageStore';
import {
  decodeLineupShareCode,
  encodeLineupShareCode,
  formatShareCodeMessage,
  isShareCodeInput,
} from '../shared/lineupShareCode';
import {
  compressDataUrlToUploadBlob,
  deletePlazaComp,
  publishPlazaComp,
  updatePlazaComp,
  uploadPlazaMediaBlob,
  type PlazaCompRecord,
  type PlazaSession,
} from '../shared/plazaApi';

const CATEGORIES: readonly WorkshopDifficulty[] = ['新手轮椅', '进阶公式', '高难上限'];
const MODULE_OPTIONS: readonly { value: WorkshopUnitModule; label: string }[] = [
  { value: '', label: '模组默认' },
  { value: 'none', label: '卸模组' },
  { value: 'X', label: 'X 模组' },
  { value: 'Y', label: 'Y 模组' },
  { value: 'Δ', label: 'Δ 模组' },
];
const ELITE_OPTIONS: readonly { value: WorkshopUnitElite; label: string }[] = [
  { value: 0, label: '升阶默认' },
  { value: 1, label: '卡普通' },
  { value: 2, label: '需精锐' },
];

export interface WebLineupEditorProps {
  savedLineups: WorkshopLineup[];
  onSavedLineupsChange(lineups: WorkshopLineup[]): void;
  onGoToComp(compId: string): void;
  onOpenImage(url: string, title: string): void;
  editRequest?: { lineupId?: string; nonce: number } | null;
  plazaSession: PlazaSession | null;
  onRequireAuth(hint?: string): void;
  onPlazaCompPublished(item: PlazaCompRecord): void;
  onPlazaCompDeleted(compId: string): void;
}

function normalizeForSave(lineup: WorkshopLineup, stageId: string, catalog: SeasonCatalog): WorkshopLineup {
  const withRounds = recomputeDerivedRounds(lineup);
  const targetStage = withRounds.stages.find(s => s.id === stageId) ?? withRounds.stages.at(-1);
  return {
    ...withRounds,
    alliances: computeLineupAlliances(withRounds, targetStage?.id ?? '', catalog),
    updatedAt: new Date().toISOString(),
  };
}

export function WebLineupEditor({
  savedLineups,
  onSavedLineupsChange,
  onGoToComp,
  onOpenImage,
  editRequest,
  plazaSession,
  onRequireAuth,
  onPlazaCompPublished,
  onPlazaCompDeleted,
}: WebLineupEditorProps) {
  const [catalog, setCatalog] = useState<SeasonCatalog>(() => getActiveSeasonCatalog());
  useEffect(() => subscribeSeasonCatalog(() => setCatalog(getActiveSeasonCatalog())), []);

  const [lineup, setLineup] = useState<WorkshopLineup>(() => {
    const draft = loadWorkshopDraft();
    return draft ? recomputeDerivedRounds(draft.lineup) : createDefaultWorkshopLineup(getActiveSeasonCatalog());
  });
  const [activeStageId, setActiveStageId] = useState<string>(() => lineup.stages.at(-1)?.id ?? lineup.stages[0]?.id ?? '');
  const [activeSection, setActiveSection] = useState<'basic' | 'stages' | 'guide' | 'media'>('basic');
  const [roundsExpanded, setRoundsExpanded] = useState(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [activeMapId, setActiveMapId] = useState<string>(() => catalog.maps[0]?.id ?? '');
  const [selectedMapOpId, setSelectedMapOpId] = useState<string | null>(null);
  const [aimingMapOpId, setAimingMapOpId] = useState<string | null>(null);

  // Modals
  const [modal, setModal] = useState<
    null | 'opPicker' | 'equipPicker' | 'templates' | 'saved' | 'import' | 'strategies' | 'infographic' | 'errors'
  >(null);
  const [opPickerTarget, setOpPickerTarget] = useState<'stage' | 'prep'>('stage');
  const [equipTargetOpId, setEquipTargetOpId] = useState<string>('');
  const [opTierFilter, setOpTierFilter] = useState<number | 'assist' | undefined>(undefined);
  const [opCoreCov, setOpCoreCov] = useState('');
  const [opQuery, setOpQuery] = useState('');
  const [equipCat, setEquipCat] = useState<'全部' | '转职装备' | '核心装备'>('全部');
  const [equipQuery, setEquipQuery] = useState('');
  const [templateQuery, setTemplateQuery] = useState('');
  const [stratQuery, setStratQuery] = useState('');
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState('');
  const [validationIssues, setValidationIssues] = useState<WorkshopValidationIssue[]>([]);
  const [infographicResult, setInfographicResult] = useState<RenderedInfographicResult | null>(null);
  const [infographicBusy, setInfographicBusy] = useState(false);
  const [plazaBusy, setPlazaBusy] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'warn' | 'err' } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastEditNonceRef = useRef<number | null>(null);

  const notify = useCallback((msg: string, tone: 'ok' | 'warn' | 'err' = 'ok') => {
    setToast({ msg, tone });
    window.setTimeout(() => setToast(prev => (prev?.msg === msg ? null : prev)), 3000);
  }, []);

  // Load requested saved lineup
  useEffect(() => {
    if (!editRequest?.lineupId || lastEditNonceRef.current === editRequest.nonce) return;
    lastEditNonceRef.current = editRequest.nonce;
    const rawId = editRequest.lineupId.replace(/^workshop-/, '');
    const hit = savedLineups.find(l => l.id === editRequest.lineupId || l.id === rawId);
    if (hit) {
      const next = recomputeDerivedRounds(hit);
      setLineup(next);
      setActiveStageId(next.stages.at(-1)?.id ?? next.stages[0]?.id ?? '');
    }
  }, [editRequest, savedLineups]);

  // Auto-save draft
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveWorkshopDraft(lineup);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [lineup]);

  const applyEdit = useCallback((updater: (prev: WorkshopLineup) => WorkshopLineup) => {
    setLineup(prev => recomputeDerivedRounds(updater(prev)));
  }, []);

  const activeStage = useMemo(
    () => lineup.stages.find(s => s.id === activeStageId) ?? lineup.stages[0],
    [activeStageId, lineup.stages],
  );
  const activeStageIdx = lineup.stages.findIndex(s => s.id === activeStage?.id);
  const nextStage = activeStageIdx >= 0 ? lineup.stages[activeStageIdx + 1] : undefined;

  const stageAlliances = useMemo(
    () => (activeStage ? computeLineupAlliances(lineup, activeStage.id, catalog) : []),
    [activeStage, catalog, lineup],
  );

  const allLineupOps = useMemo(() => {
    const set = new Set<string>();
    for (const st of lineup.stages) {
      for (const u of st.units) set.add(u.opId);
    }
    for (const p of lineup.prepZone) set.add(p);
    return [...set];
  }, [lineup.prepZone, lineup.stages]);

  const effectiveBan = useMemo(() => resolveEffectiveBanPolicy(lineup), [lineup]);

  const filteredOps = useMemo(
    () => filterCatalogOperators(catalog, {
      tier: opTierFilter === 'assist' ? undefined : opTierFilter,
      pool: opTierFilter === 'assist' ? 'assist' : 'all',
      coreCovenant: opCoreCov || undefined,
      query: opQuery,
    }),
    [catalog, opCoreCov, opQuery, opTierFilter],
  );

  const equipByName = useMemo(
    () => new Map<string, SeasonEquipEntry>(catalog.equips.map(e => [e.name, e])),
    [catalog.equips],
  );

  const filteredEquips = useMemo(() => {
    const q = equipQuery.trim().toLowerCase();
    return catalog.equips.filter(eq => {
      if (equipCat !== '全部' && eq.category !== equipCat) return false;
      if (!q) return true;
      return eq.name.toLowerCase().includes(q)
        || (eq.covenant || '').toLowerCase().includes(q)
        || (eq.normalDesc || '').toLowerCase().includes(q);
    });
  }, [catalog.equips, equipCat, equipQuery]);

  const activeMap = useMemo(
    () => catalog.maps.find(m => m.id === activeMapId) ?? catalog.maps[0],
    [activeMapId, catalog.maps],
  );
  const activeFormation = useMemo(
    () => (activeMap ? lineup.mapPositions[activeMap.id]?.[0] : undefined),
    [activeMap, lineup.mapPositions],
  );
  const deployablePool = useMemo(() => getDeployablePool(lineup, catalog), [catalog, lineup]);
  const unitTiers = useMemo(() => {
    const map = new Map<string, string>();
    for (const st of lineup.stages) {
      for (const u of st.units) {
        if (!map.has(u.opId)) map.set(u.opId, romanTiers[u.tier - 1] ?? '');
      }
    }
    return map;
  }, [lineup.stages]);

  const resolvedRefImage = useResolvedLineupImage(lineup.summary.referenceImageUrl);

  const scrollToSection = (id: 'basic' | 'stages' | 'guide' | 'media') => {
    setActiveSection(id);
    document.getElementById(`we-sec-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSaveLocal = () => {
    const normalized = normalizeForSave(lineup, activeStage?.id ?? '', catalog);
    const res = validateWorkshopLineup(normalized);
    if (!res.valid) {
      setValidationIssues(res.issues);
      setModal('errors');
      return;
    }
    if (!upsertSavedWorkshopLineup(normalized)) {
      notify('本地保存失败，请检查浏览器存储空间', 'err');
      return;
    }
    onSavedLineupsChange(loadSavedWorkshopLineups());
    setLineup(normalized);
    notify('已保存到本机草稿库');
  };

  const handleCopyShare = async () => {
    const normalized = normalizeForSave(lineup, activeStage?.id ?? '', catalog);
    const res = validateWorkshopLineup(normalized);
    if (!res.valid) {
      setValidationIssues(res.issues);
      setModal('errors');
      return;
    }
    try {
      const code = await encodeLineupShareCode(normalized);
      await navigator.clipboard.writeText(formatShareCodeMessage(normalized, code));
      notify('已复制 PRTS1 分享码，可发群聊或导入桌面端');
    } catch {
      notify('复制分享码失败，请检查剪贴板权限', 'err');
    }
  };

  const handleRenderInfographic = async () => {
    if (infographicBusy) return;
    setInfographicBusy(true);
    try {
      const normalized = normalizeForSave(lineup, activeStage?.id ?? '', catalog);
      const rendered = await renderLineupInfographic(normalized);
      setInfographicResult(rendered);
      setModal('infographic');
    } catch {
      notify('一图流生成失败，请重试', 'err');
    } finally {
      setInfographicBusy(false);
    }
  };

  const handleUploadCustomImage = async (file: File) => {
    try {
      const compressed = await compressImageFileForStorage(file);
      const refUrl = await storeLineupImage(compressed);
      applyEdit(prev => ({
        ...prev,
        summary: { ...prev.summary, referenceImageUrl: refUrl, referenceImageSource: 'custom' },
      }));
      notify('已绑定自定义参考图（发布时将自动压至 300KB 内传至云端）');
    } catch {
      notify('图片读取或压缩失败，请更换 PNG/JPG/WebP', 'err');
    }
  };

  const handlePublish = async () => {
    if (plazaBusy) return;
    if (!plazaSession?.token) {
      onRequireAuth('登录社区账号后即可将阵容发布至全站广场，并支持随时原位更新');
      return;
    }
    const normalized = normalizeForSave(lineup, activeStage?.id ?? '', catalog);
    const res = validateWorkshopLineup(normalized);
    if (!res.valid) {
      setValidationIssues(res.issues);
      setModal('errors');
      return;
    }
    setPlazaBusy(true);
    try {
      let cloudImageUrl = '';
      const rawRef = normalized.summary.referenceImageUrl.trim();
      const isCustom = normalized.summary.referenceImageSource === 'custom'
        || (Boolean(rawRef) && normalized.summary.referenceImageSource !== 'auto');
      if (isCustom && rawRef) {
        if (rawRef.startsWith('https://cdn.arknightsprts.ggff.net/media/') || rawRef.startsWith('https://cdn.prts325.top/media/')) {
          cloudImageUrl = rawRef;
        } else {
          const dataUrl = await resolveLineupImageUrl(rawRef);
          if (dataUrl) {
            const blob = await compressDataUrlToUploadBlob(dataUrl);
            const up = await uploadPlazaMediaBlob(plazaSession.token, blob);
            cloudImageUrl = up.url;
          }
        }
      }
      const payload: WorkshopLineup = {
        ...normalized,
        summary: {
          ...normalized.summary,
          referenceImageUrl: cloudImageUrl,
          ...(cloudImageUrl ? { referenceImageSource: 'custom' as const } : {}),
        },
      };
      if (!cloudImageUrl) delete payload.summary.referenceImageSource;

      const isUpdate = Boolean(normalized.cloudCompId);
      const published = isUpdate
        ? await updatePlazaComp(plazaSession.token, normalized.cloudCompId!, payload)
        : await publishPlazaComp(plazaSession.token, payload);

      const linked: WorkshopLineup = {
        ...normalized,
        cloudCompId: published.item.id,
        updatedAt: published.item.updatedAt,
      };
      upsertSavedWorkshopLineup(linked);
      onSavedLineupsChange(loadSavedWorkshopLineups());
      setLineup(linked);
      onPlazaCompPublished(published.item);
      notify(isUpdate ? '已原位更新线上版本（保留原有赞与评论）' : '发布成功！已同步至全站阵容广场');
    } catch (err) {
      notify(err instanceof Error ? err.message : '发布失败，请稍后重试', 'err');
    } finally {
      setPlazaBusy(false);
    }
  };

  const handleUnpublish = async () => {
    if (plazaBusy || !lineup.cloudCompId) return;
    if (!plazaSession?.token) {
      onRequireAuth('请先登录原发布账号后再撤回线上版本');
      return;
    }
    const targetId = lineup.cloudCompId;
    setPlazaBusy(true);
    try {
      await deletePlazaComp(plazaSession.token, targetId);
      const next: WorkshopLineup = { ...lineup };
      delete next.cloudCompId;
      upsertSavedWorkshopLineup(next);
      onSavedLineupsChange(loadSavedWorkshopLineups());
      setLineup(next);
      onPlazaCompDeleted(targetId);
      notify('已从社区广场撤回（本地草稿保留）');
    } catch (err) {
      notify(err instanceof Error ? err.message : '撤回失败', 'err');
    } finally {
      setPlazaBusy(false);
    }
  };

  const handleImportSubmit = async () => {
    if (!importText.trim()) return;
    setImportError('');
    try {
      const parsed = isShareCodeInput(importText)
        ? await decodeLineupShareCode(importText, catalog.maps.map(m => m.id))
        : parseImportedWorkshopLineupJson(importText);
      const next = recomputeDerivedRounds(parsed);
      setLineup(next);
      setActiveStageId(next.stages.at(-1)?.id ?? next.stages[0]?.id ?? '');
      setImportText('');
      setModal(null);
      notify(`已载入阵容「${next.title || '未命名'}」`);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '解析失败');
    }
  };

  const handlePickOp = (op: SeasonOperatorEntry) => {
    if (opPickerTarget === 'prep') {
      applyEdit(prev => togglePrepZoneUnit(prev, op.name, activeStage?.id, catalog));
      notify(lineup.prepZone.includes(op.name) ? `已移出整备区：${op.name}` : `已加入整备区：${op.name}`);
      return;
    }
    if (!activeStage) return;
    const probe = addUnitToStage(lineup, activeStage.id, op.name, catalog);
    if (probe.duplicate) {
      notify(`${op.name} 已在当前阶段`, 'warn');
      return;
    }
    applyEdit(prev => addUnitToStage(prev, activeStage.id, op.name, catalog).lineup);
    notify(`已加入「${activeStage.name}」：${op.name}`);
  };

  const ensureFormationForActiveMap = () => {
    if (!activeMap) return;
    if (!lineup.mapPositions[activeMap.id]?.length) {
      applyEdit(prev => addMapFormation(prev, activeMap.id));
    }
  };

  const equipTargetUnit = activeStage?.units.find(u => u.opId === equipTargetOpId) ?? null;

  return (
    <div className="we-root">
      {/* Clean single sticky workspace bar */}
      <div className="we-topbar">
        <div className="we-topbar-left">
          <button
            type="button"
            className="d-button d-small"
            onClick={() => {
              const fresh = createDefaultWorkshopLineup(catalog);
              setLineup(fresh);
              setActiveStageId(fresh.stages[0]?.id ?? '');
              notify('已新建空白阵容');
            }}
          >
            <FilePlus2 size={13} />新建空白
          </button>
          <button type="button" className="d-button d-small" onClick={() => { setTemplateQuery(''); setModal('templates'); }}>
            <Copy size={13} />复刻公式 ({META_COMPS.length})
          </button>
          <button type="button" className="d-button d-small" onClick={() => setModal('saved')}>
            <FolderOpen size={13} />本地库 ({savedLineups.length})
          </button>
          <button type="button" className="d-button d-small" onClick={() => { setImportError(''); setModal('import'); }}>
            <Upload size={13} />导入分享码
          </button>
        </div>

        <div className="we-topbar-right">
          <button type="button" className="d-button d-small" disabled={infographicBusy} onClick={() => void handleRenderInfographic()}>
            <Sparkles size={13} />{infographicBusy ? '生成中…' : '导出一图流'}
          </button>
          <button type="button" className="d-button d-small" onClick={() => void handleCopyShare()}>
            <Share2 size={13} />分享码
          </button>
          <button type="button" className="d-button d-small" onClick={handleSaveLocal}>
            <Save size={13} />保存本地
          </button>
          <button
            type="button"
            className={`d-button d-small we-publish-btn${lineup.cloudCompId ? ' is-live' : ''}`}
            disabled={plazaBusy}
            onClick={() => void handlePublish()}
          >
            <CloudUpload size={13} />
            <span>{plazaBusy ? '同步中…' : lineup.cloudCompId ? '更新线上版本' : '发布到广场'}</span>
          </button>
        </div>
      </div>

      {toast && (
        <div className={`we-toast is-${toast.tone}`} role="status">
          {toast.tone === 'ok' ? <Check size={13} /> : <AlertTriangle size={13} />}
          <span>{toast.msg}</span>
        </div>
      )}

      <div className="we-layout">
        {/* Left Sticky Step Outline + Live Summary */}
        <aside className="we-sidebar">
          <nav className="we-steps d-panel" aria-label="配阵步骤导航">
            <div className="we-steps-title">配阵大纲</div>
            {([
              ['basic', '01', '基础信息 & 防 Ban'],
              ['stages', '02', `阶段编队 (${lineup.stages.length}段)`],
              ['guide', '03', '构筑出装 & 回合轴'],
              ['media', '04', '地图站位 & 一图流'],
            ] as const).map(([id, code, label]) => (
              <button
                key={id}
                type="button"
                className={`we-step-btn${activeSection === id ? ' is-active' : ''}`}
                onClick={() => scrollToSection(id)}
              >
                <span className="we-step-code">{code}</span>
                <span>{label}</span>
              </button>
            ))}
          </nav>

          <section className="we-summary-card d-panel">
            <div className="we-summary-head">
              <strong>当前阶段盟约</strong>
              <small>点击切换刚需</small>
            </div>
            <div className="we-cov-list">
              {stageAlliances.length === 0 ? (
                <span className="d-muted" style={{ fontSize: 12 }}>添加干员后自动计算激活盟约</span>
              ) : stageAlliances.map(al => (
                <button
                  key={al.name}
                  type="button"
                  className={`we-cov-pill${al.required ? ' is-req' : ''}`}
                  onClick={() => applyEdit(prev => toggleAllianceRequired({ ...prev, alliances: stageAlliances }, al.name))}
                >
                  <span>{al.count} {al.name}</span>
                  {al.required && <em>刚需</em>}
                </button>
              ))}
            </div>

            {lineup.cloudCompId && (
              <div className="we-cloud-box">
                <div className="we-cloud-badge">已发布至广场</div>
                <div className="we-cloud-links">
                  <button type="button" className="d-text-button" onClick={() => onGoToComp(lineup.cloudCompId!)}>
                    查看线上页 →
                  </button>
                  <button type="button" className="d-text-button we-danger-link" disabled={plazaBusy} onClick={() => void handleUnpublish()}>
                    <CloudOff size={11} />撤回发布
                  </button>
                </div>
              </div>
            )}
          </section>
        </aside>

        {/* Right Spacious Document-Style Editor Canvas */}
        <div className="we-canvas">
          {/* Section 01: Basic Info & Strategist & Ban Policy */}
          <section id="we-sec-basic" className="we-card d-panel">
            <header className="we-card-head">
              <div>
                <span className="we-sec-tag">STEP 01</span>
                <h2>基础信息、策略家与防 Ban 必留条件</h2>
              </div>
              <div className="we-diff-group" role="group" aria-label="难度分级">
                {CATEGORIES.map(cat => (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={lineup.category === cat}
                    onClick={() => applyEdit(prev => ({ ...prev, category: cat }))}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </header>

            <div className="we-form-grid">
              <label className="we-field we-span-2">
                <span>阵容标题（必填，2–40 字）</span>
                <input
                  type="text"
                  className="we-input we-title-input"
                  value={lineup.title}
                  maxLength={60}
                  onChange={e => applyEdit(prev => ({ ...prev, title: e.target.value }))}
                  placeholder="例如：森蚺沙砾机 · 不屈卡西（让人 3 秒看懂核心玩法）"
                />
              </label>

              <div className="we-field">
                <span>推荐策略家（选填）</span>
                <div className="we-strat-picker-row">
                  <input
                    type="text"
                    className="we-input"
                    value={lineup.strategist}
                    maxLength={60}
                    onChange={e => applyEdit(prev => ({ ...prev, strategist: e.target.value }))}
                    placeholder="如：森蚺 / 复奏 / 任意策略家"
                  />
                  <button type="button" className="d-button d-small" onClick={() => { setStratQuery(''); setModal('strategies'); }}>
                    图鉴选择
                  </button>
                </div>
              </div>

              <label className="we-field">
                <span>策略家 / 局外避坑短备注（如卸模组、带技能）</span>
                <input
                  type="text"
                  className="we-input"
                  value={lineup.strategistNote}
                  maxLength={200}
                  onChange={e => applyEdit(prev => ({ ...prev, strategistNote: e.target.value }))}
                  placeholder="例：砾进图前卸模组带 1 技能；R2 能守住再停二本"
                />
              </label>
            </div>

            {allLineupOps.length > 0 && (
              <div className="we-ban-policy">
                <div className="we-ban-policy-head">
                  <strong>防 Ban 核心必留干员（未 Ban 即 100% 可玩）</strong>
                  <span className="d-muted">勾选后会在一图流顶部醒目标注，仅关键干员或刚需盟约被 Ban 才扣分</span>
                </div>
                <div className="we-ban-op-chips">
                  {allLineupOps.map(opName => {
                    const selected = effectiveBan.criticalOperators.includes(opName);
                    return (
                      <button
                        key={opName}
                        type="button"
                        className={`we-ban-op-chip${selected ? ' is-core' : ''}`}
                        aria-pressed={selected}
                        onClick={() => applyEdit(prev => {
                          const base = resolveEffectiveBanPolicy(prev);
                          const nextOps = base.criticalOperators.includes(opName)
                            ? base.criticalOperators.filter(n => n !== opName)
                            : [...base.criticalOperators, opName];
                          return { ...prev, banPolicy: { ...base, criticalOperators: nextOps } };
                        })}
                      >
                        <OperatorAvatar name={opName} size="sm" showTier={false} />
                        <span>{opName}</span>
                        {selected && <Check size={11} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Section 02: Stage Roster Builder */}
          <section id="we-sec-stages" className="we-card d-panel">
            <header className="we-card-head">
              <div>
                <span className="we-sec-tag">STEP 02</span>
                <h2>阶段阵容与干员配装</h2>
              </div>
              <div className="d-inline">
                <button
                  type="button"
                  className="d-button d-small d-primary"
                  onClick={() => {
                    setOpPickerTarget('stage');
                    setOpTierFilter(undefined);
                    setOpCoreCov('');
                    setOpQuery('');
                    setModal('opPicker');
                  }}
                >
                  <Plus size={13} />添加干员
                </button>
                <button
                  type="button"
                  className="d-button d-small"
                  onClick={() => {
                    setOpPickerTarget('prep');
                    setOpTierFilter(undefined);
                    setOpCoreCov('');
                    setOpQuery('');
                    setModal('opPicker');
                  }}
                >
                  <Plus size={13} />整备区 ({lineup.prepZone.length})
                </button>
              </div>
            </header>

            {/* Stage Tabs */}
            <div className="we-stage-tabs">
              {lineup.stages.map((st, idx) => (
                <button
                  key={st.id}
                  type="button"
                  className={`we-stage-tab${st.id === activeStage?.id ? ' is-active' : ''}`}
                  onClick={() => setActiveStageId(st.id)}
                >
                  <strong>{st.name || `阶段 ${idx + 1}`}</strong>
                  <small>R{st.startRound}–R{st.endRound} · {st.recommendedLevel}本 · {st.units.length}人</small>
                </button>
              ))}
              {lineup.stages.length < 6 && (
                <button
                  type="button"
                  className="we-stage-add-btn"
                  onClick={() => {
                    if (!activeStage) return;
                    const probe = addWorkshopStage(lineup, activeStage.id, catalog);
                    if (probe.stages.length === lineup.stages.length) {
                      notify('当前阶段区间已无法继续拆分', 'warn');
                      return;
                    }
                    const created = probe.stages.find(s => !lineup.stages.some(o => o.id === s.id));
                    applyEdit(prev => addWorkshopStage(prev, activeStage.id, catalog));
                    if (created) setActiveStageId(created.id);
                  }}
                >
                  <Plus size={13} />拆分新阶段
                </button>
              )}
            </div>

            {activeStage && (
              <>
                <div className="we-stage-meta-bar">
                  <label className="we-inline-field">
                    <span>阶段名称</span>
                    <input
                      type="text"
                      className="we-input"
                      value={activeStage.name}
                      maxLength={40}
                      onChange={e => applyEdit(prev => updateStageMeta(prev, activeStage.id, { name: e.target.value }))}
                    />
                  </label>
                  <label className="we-inline-field is-compact">
                    <span>推荐本数</span>
                    <select
                      className="we-select"
                      value={activeStage.recommendedLevel}
                      onChange={e => applyEdit(prev => updateStageMeta(prev, activeStage.id, { recommendedLevel: Number(e.target.value) as 1 | 2 | 3 | 4 | 5 | 6 }))}
                    >
                      {[1, 2, 3, 4, 5, 6].map(lv => <option key={lv} value={lv}>{lv} 本</option>)}
                    </select>
                  </label>
                  <label className="we-inline-field is-compact">
                    <span>结束回合</span>
                    <select
                      className="we-select"
                      disabled={activeStageIdx === lineup.stages.length - 1}
                      value={activeStage.endRound}
                      onChange={e => applyEdit(prev => updateStageMeta(prev, activeStage.id, { endRound: Number(e.target.value) }))}
                    >
                      {Array.from({ length: 15 }, (_, i) => i + 1)
                        .filter(r => r >= activeStage.startRound && r <= 15)
                        .map(r => <option key={r} value={r}>R{r}</option>)}
                    </select>
                  </label>
                  {lineup.stages.length > 1 && (
                    <button
                      type="button"
                      className="d-button d-small we-danger-btn"
                      onClick={() => {
                        const fallback = lineup.stages[Math.max(0, activeStageIdx - 1)] ?? lineup.stages[1];
                        applyEdit(prev => removeWorkshopStage(prev, activeStage.id, catalog));
                        if (fallback) setActiveStageId(fallback.id);
                      }}
                    >
                      <Trash2 size={12} />删除阶段
                    </button>
                  )}
                </div>

                {/* Roster Grid */}
                <div className="we-roster-grid">
                  {activeStage.units.map(unit => {
                    const opMeta = catalog.operatorByName.get(unit.opId);
                    const skillCount = opMeta?.skillNames?.length || 3;
                    return (
                      <div key={unit.opId} className={`we-unit-card${unit.isCore ? ' is-core' : ''}`}>
                        <div className="we-unit-top">
                          <OperatorAvatar name={unit.opId} tier={romanTiers[unit.tier - 1]} size="sm" />
                          <div className="we-unit-id">
                            <strong>{unit.opId}</strong>
                            <span>{(opMeta?.covenants ?? []).slice(0, 2).join(' · ') || '自选干员'}</span>
                          </div>
                          <button
                            type="button"
                            className={`we-core-star${unit.isCore ? ' is-on' : ''}`}
                            title={unit.isCore ? '取消核心标记' : '设为阵容核心'}
                            onClick={() => applyEdit(prev => updateStageUnit(prev, activeStage.id, unit.opId, { isCore: !unit.isCore }, catalog))}
                          >
                            <Star size={13} fill={unit.isCore ? 'currentColor' : 'none'} />
                          </button>
                          <button
                            type="button"
                            className="we-unit-del"
                            title="移出本阶段"
                            onClick={() => applyEdit(prev => removeStageUnit(prev, activeStage.id, unit.opId, catalog))}
                          >
                            <X size={13} />
                          </button>
                        </div>

                        <div className="we-unit-controls">
                          <select
                            className="we-mini-select"
                            aria-label={`${unit.opId}技能`}
                            value={unit.skill}
                            onChange={e => applyEdit(prev => updateStageUnit(prev, activeStage.id, unit.opId, { skill: Number(e.target.value) as WorkshopUnit['skill'] }, catalog))}
                          >
                            <option value={0}>技能默认</option>
                            {Array.from({ length: Math.max(1, skillCount) }, (_, i) => i + 1).map(s => (
                              <option key={s} value={s}>{s} 技能</option>
                            ))}
                          </select>
                          <select
                            className="we-mini-select"
                            aria-label={`${unit.opId}模组`}
                            value={unit.module ?? ''}
                            onChange={e => applyEdit(prev => updateStageUnit(prev, activeStage.id, unit.opId, { module: e.target.value as WorkshopUnitModule }, catalog))}
                          >
                            {MODULE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                          <select
                            className="we-mini-select"
                            aria-label={`${unit.opId}升阶`}
                            value={unit.elite ?? 0}
                            onChange={e => applyEdit(prev => updateStageUnit(prev, activeStage.id, unit.opId, { elite: Number(e.target.value) as WorkshopUnitElite }, catalog))}
                          >
                            {ELITE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                        </div>

                        <div className="we-unit-equips">
                          {unit.equips.map(eqName => (
                            <button
                              key={eqName}
                              type="button"
                              className="we-eq-chip"
                              title="点击卸下装备"
                              onClick={() => applyEdit(prev => toggleEquipOnUnit(prev, activeStage.id, unit.opId, eqName, catalog))}
                            >
                              <EquipIcon trapId={equipByName.get(eqName)?.trapId} name={eqName} size={14} />
                              <span>{eqName}</span>
                              <X size={10} />
                            </button>
                          ))}
                          <button
                            type="button"
                            className="we-eq-add"
                            onClick={() => {
                              setEquipTargetOpId(unit.opId);
                              setEquipCat('全部');
                              setEquipQuery('');
                              setModal('equipPicker');
                            }}
                          >
                            + 装备
                          </button>
                        </div>

                        <div className="we-unit-foot">
                          <input
                            type="text"
                            className="we-mini-input"
                            value={unit.note}
                            maxLength={120}
                            onChange={e => applyEdit(prev => updateStageUnit(prev, activeStage.id, unit.opId, { note: e.target.value }, catalog))}
                            placeholder="定位 / 替代说明…"
                          />
                          {nextStage && (
                            <button
                              type="button"
                              className="we-copy-next"
                              title={`复制到「${nextStage.name}」`}
                              onClick={() => {
                                applyEdit(prev => copyUnitToNextStage(prev, activeStage.id, unit.opId, catalog));
                                notify(`已复制 ${unit.opId} 到下一阶段`);
                              }}
                            >
                              → 下阶段
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    className="we-add-unit-slot"
                    onClick={() => {
                      setOpPickerTarget('stage');
                      setOpTierFilter(undefined);
                      setOpCoreCov('');
                      setOpQuery('');
                      setModal('opPicker');
                    }}
                  >
                    <Plus size={22} />
                    <span>添加干员到「{activeStage.name}」</span>
                    <small>支持 143 常规干员 + 66 自选外援搜索多选</small>
                  </button>
                </div>

                {/* Prep Zone Row */}
                {lineup.prepZone.length > 0 && (
                  <div className="we-prep-row">
                    <strong>整备区留牌：</strong>
                    <div className="we-prep-chips">
                      {lineup.prepZone.map(opName => (
                        <button
                          key={opName}
                          type="button"
                          className="we-prep-chip"
                          title="点击移出整备区"
                          onClick={() => applyEdit(prev => togglePrepZoneUnit(prev, opName, activeStage.id, catalog))}
                        >
                          <OperatorAvatar name={opName} size="sm" showTier={false} />
                          <span>{opName}</span>
                          <X size={11} />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <label className="we-field" style={{ marginTop: 10 }}>
                  <span>「{activeStage.name}」阶段运营说明（首行将自动同步到对应回合指令）</span>
                  <textarea
                    className="we-textarea"
                    rows={2}
                    value={activeStage.stageNote}
                    onChange={e => applyEdit(prev => updateStageMeta(prev, activeStage.id, { stageNote: e.target.value }))}
                    placeholder="例如：R2 直接升二本搜砾，配折桠凑 2 不屈稳血"
                  />
                </label>
              </>
            )}
          </section>

          {/* Section 03: Guide Summary & R1-R15 Pace */}
          <section id="we-sec-guide" className="we-card d-panel">
            <header className="we-card-head">
              <div>
                <span className="we-sec-tag">STEP 03</span>
                <h2>构筑核心、出装指南与全回合节奏</h2>
              </div>
              <button
                type="button"
                className="d-button d-small"
                onClick={() => setRoundsExpanded(v => !v)}
              >
                {roundsExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <span>{roundsExpanded ? '收起 R1–R15 明细' : '展开微调 R1–R15 逐回合'}</span>
              </button>
            </header>

            <div className="we-form-grid">
              <label className="we-field">
                <span>构筑核心（一句话讲清赢法与联动）</span>
                <textarea
                  className="we-textarea"
                  rows={3}
                  value={lineup.summary.build}
                  onChange={e => applyEdit(prev => ({ ...prev, summary: { ...prev.summary, build: e.target.value } }))}
                  placeholder="例如：暴躁铁皮触发砾再部署，叠不屈与卡西米尔；先稳循环再补对空。"
                />
              </label>

              <label className="we-field">
                <span>节奏运营（几本停牌、几回合升本）</span>
                <textarea
                  className="we-textarea"
                  rows={3}
                  value={lineup.summary.tempo}
                  onChange={e => applyEdit(prev => ({ ...prev, summary: { ...prev.summary, tempo: e.target.value } }))}
                  placeholder="例如：二本停牌叠层，R9 升四本，R10 升五本找终场。"
                />
              </label>

              <label className="we-field we-span-2">
                <span>核心出装与避坑要点（自动匹配装备图标展示）</span>
                <textarea
                  className="we-textarea"
                  rows={3}
                  value={lineup.summary.gear}
                  onChange={e => applyEdit(prev => ({ ...prev, summary: { ...prev.summary, gear: e.target.value } }))}
                  placeholder="例如：砾专武红色注射器 + 不屈弹射器；无线电对讲机给铁皮，战力装给大丑。"
                />
              </label>
            </div>

            {roundsExpanded && (
              <div className="we-rounds-table">
                {lineup.rounds.map(r => (
                  <div key={r.round} className={`we-round-row${r.isManual ? ' is-manual' : ''}`}>
                    <span className="we-round-num">R{r.round}</span>
                    <select
                      className="we-mini-select"
                      value={r.level}
                      onChange={e => applyEdit(prev => updateWorkshopRound(prev, r.round, { level: Number(e.target.value) as 1 | 2 | 3 | 4 | 5 | 6 }))}
                    >
                      {[1, 2, 3, 4, 5, 6].map(lv => <option key={lv} value={lv}>{lv}本</option>)}
                    </select>
                    <input
                      type="text"
                      className="we-input"
                      value={r.instruction}
                      onChange={e => applyEdit(prev => updateWorkshopRound(prev, r.round, { instruction: e.target.value }))}
                      placeholder={`R${r.round} 操作要点`}
                    />
                    {r.isManual ? (
                      <button
                        type="button"
                        className="d-text-button"
                        title="恢复自动推导"
                        onClick={() => applyEdit(prev => resetWorkshopRoundToDerived(prev, r.round))}
                      >
                        <RotateCcw size={12} />
                      </button>
                    ) : (
                      <span className="we-derived-tag">推导</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Section 04: Optional 2.5D Map Placement & Infographic */}
          <section id="we-sec-media" className="we-card d-panel">
            <header className="we-card-head">
              <div>
                <span className="we-sec-tag">STEP 04 · 选填</span>
                <h2>官方战场 2.5D 站位与攻略图</h2>
              </div>
              <button
                type="button"
                className="d-button d-small"
                onClick={() => {
                  const next = !mapExpanded;
                  setMapExpanded(next);
                  if (next) ensureFormationForActiveMap();
                }}
              >
                <MapIcon size={13} />
                <span>{mapExpanded ? '收起站位棋盘' : '展开配置战场站位（选填）'}</span>
              </button>
            </header>

            {mapExpanded && activeMap && (
              <div className="we-map-editor">
                <div className="we-map-toolbar">
                  <select
                    className="we-select"
                    value={activeMap.id}
                    onChange={e => {
                      const nextId = e.target.value;
                      setActiveMapId(nextId);
                      setSelectedMapOpId(null);
                      setAimingMapOpId(null);
                      if (!lineup.mapPositions[nextId]?.length) {
                        applyEdit(prev => addMapFormation(prev, nextId));
                      }
                    }}
                  >
                    {catalog.maps.map(m => (
                      <option key={m.id} value={m.id}>
                        {m.name}（{m.isBossArena ? '领袖' : '常规'}）{(lineup.mapPositions[m.id]?.[0]?.placements.length ?? 0) > 0 ? ` · 已摆 ${lineup.mapPositions[m.id][0].placements.length} 人` : ''}
                      </option>
                    ))}
                  </select>
                  <span className="d-muted" style={{ fontSize: 12 }}>先点下方干员，再点棋盘可部署格即可放置；点已摆干员可调朝向</span>
                </div>

                <div className="we-map-pool">
                  {deployablePool.map(opName => {
                    const placed = activeFormation?.placements.some(p => p.opId === opName);
                    return (
                      <button
                        key={opName}
                        type="button"
                        className={`we-map-op-btn${selectedMapOpId === opName ? ' is-selected' : ''}${placed ? ' is-placed' : ''}`}
                        onClick={() => setSelectedMapOpId(prev => (prev === opName ? null : opName))}
                      >
                        <OperatorAvatar name={opName} size="sm" showTier={false} />
                        <span>{opName}</span>
                      </button>
                    );
                  })}
                </div>

                <TacticalBoard25D
                  map={activeMap}
                  placements={activeFormation?.placements ?? []}
                  catalog={catalog}
                  unitTiers={unitTiers}
                  interactive
                  selectedOpId={selectedMapOpId}
                  aimingOpId={aimingMapOpId}
                  onTileClick={(x, y, tileKind, existing) => {
                    if (existing) {
                      setAimingMapOpId(prev => (prev === existing.opId ? null : existing.opId));
                      return;
                    }
                    if (!selectedMapOpId || !isTileDeployable(tileKind)) return;
                    const formId = activeFormation?.formationId;
                    if (!formId) return;
                    applyEdit(prev => placeUnitOnMap(prev, activeMap.id, formId, selectedMapOpId, x, y, catalog));
                    setAimingMapOpId(selectedMapOpId);
                    setSelectedMapOpId(null);
                  }}
                  onSetDirection={(opId, dir: WorkshopDirection) => {
                    if (!activeFormation) return;
                    applyEdit(prev => setUnitDirectionOnMap(prev, activeMap.id, activeFormation.formationId, opId, dir));
                    setAimingMapOpId(null);
                  }}
                  onRemoveUnit={opId => {
                    if (!activeFormation) return;
                    applyEdit(prev => removeUnitFromMap(prev, activeMap.id, activeFormation.formationId, opId));
                    setAimingMapOpId(null);
                  }}
                  onCloseAiming={() => setAimingMapOpId(null)}
                />
              </div>
            )}

            <div className="we-media-row">
              <div className="we-media-info">
                <strong>一图流与参考图策略（零流量浪费）</strong>
                <p className="d-muted">
                  默认无需上传图片：玩家查看时自动按本阵容数据本地直出高清 PRTS 一图流；如你有额外手绘/标注图，可上传 1 张（发布时自动压至 300 KB 以内 WebP）。
                </p>
                <div className="d-inline">
                  <button type="button" className="d-button d-small d-primary" disabled={infographicBusy} onClick={() => void handleRenderInfographic()}>
                    <Sparkles size={13} />生成并预览 PRTS 一图流
                  </button>
                  <button type="button" className="d-button d-small" onClick={() => fileInputRef.current?.click()}>
                    <ImageIcon size={13} />上传自定义图（选填）
                  </button>
                  {resolvedRefImage && (
                    <button
                      type="button"
                      className="d-text-button"
                      onClick={() => applyEdit(prev => ({ ...prev, summary: { ...prev.summary, referenceImageUrl: '', referenceImageSource: undefined } }))}
                    >
                      清除自定义图
                    </button>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    hidden
                    onChange={e => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void handleUploadCustomImage(file);
                    }}
                  />
                </div>
              </div>
              {resolvedRefImage && (
                <button
                  type="button"
                  className="we-media-thumb"
                  onClick={() => onOpenImage(resolvedRefImage, lineup.title || '自定义攻略图')}
                >
                  <img src={resolvedRefImage} alt="自定义参考图" />
                </button>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Operator Picker Modal */}
      {modal === 'opPicker' && (
        <DesktopDialog
          title={opPickerTarget === 'prep' ? '选择整备区留牌干员' : `添加干员到「${activeStage?.name ?? '当前阶段'}」`}
          onClose={() => setModal(null)}
        >
          <div className="we-picker-modal">
            <div className="we-picker-filters">
              <div className="d-tabs">
                {(['全部', ...romanTiers, '外援'] as const).map((label, i) => {
                  const val: number | 'assist' | undefined = i === 0 ? undefined : label === '外援' ? 'assist' : i;
                  return (
                    <button key={label} type="button" aria-pressed={opTierFilter === val} onClick={() => setOpTierFilter(val)}>
                      {label}
                    </button>
                  );
                })}
              </div>
              <div className="we-picker-search-row">
                <select className="we-select" value={opCoreCov} onChange={e => setOpCoreCov(e.target.value)}>
                  <option value="">全部核心盟约</option>
                  {catalog.coreCovenants.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <label className="wp-search-box">
                  <Search size={13} />
                  <input
                    type="search"
                    autoFocus
                    value={opQuery}
                    onChange={e => setOpQuery(e.target.value)}
                    placeholder="搜干员名 / 拼音 / 盟约…"
                  />
                </label>
              </div>
            </div>
            <div className="we-picker-grid">
              {filteredOps.map(op => {
                const inTarget = opPickerTarget === 'prep'
                  ? lineup.prepZone.includes(op.name)
                  : activeStage?.units.some(u => u.opId === op.name);
                return (
                  <button
                    key={op.name}
                    type="button"
                    className={`we-pick-op${inTarget ? ' is-selected' : ''}`}
                    onClick={() => handlePickOp(op)}
                  >
                    <OperatorAvatar name={op.name} tier={op.tierRoman} size="sm" />
                    <div className="we-pick-op-info">
                      <strong>{op.name}</strong>
                      <span>{op.covenants.slice(0, 2).join(' · ')}</span>
                    </div>
                    {inTarget && <Check size={13} className="we-pick-check" />}
                  </button>
                );
              })}
            </div>
          </div>
        </DesktopDialog>
      )}

      {/* Equip Picker Modal */}
      {modal === 'equipPicker' && equipTargetUnit && activeStage && (
        <DesktopDialog title={`为 ${equipTargetUnit.opId} 选择装备`} onClose={() => setModal(null)}>
          <div className="we-picker-modal">
            <div className="we-picker-search-row">
              <div className="d-tabs">
                {(['全部', '转职装备', '核心装备'] as const).map(c => (
                  <button key={c} type="button" aria-pressed={equipCat === c} onClick={() => setEquipCat(c)}>{c}</button>
                ))}
              </div>
              <label className="wp-search-box">
                <Search size={13} />
                <input
                  type="search"
                  autoFocus
                  value={equipQuery}
                  onChange={e => setEquipQuery(e.target.value)}
                  placeholder="搜装备名 / 转职盟约…"
                />
              </label>
            </div>
            <div className="we-picker-grid">
              {filteredEquips.map(eq => {
                const mounted = equipTargetUnit.equips.includes(eq.name);
                return (
                  <button
                    key={eq.name}
                    type="button"
                    className={`we-pick-op${mounted ? ' is-selected' : ''}`}
                    onClick={() => applyEdit(prev => toggleEquipOnUnit(prev, activeStage.id, equipTargetUnit.opId, eq.name, catalog))}
                  >
                    <EquipIcon trapId={eq.trapId} name={eq.name} size={28} />
                    <div className="we-pick-op-info">
                      <strong>{eq.name}</strong>
                      <span>{eq.covenant ? `转职：${eq.covenant}` : eq.normalDesc?.slice(0, 22) || '战力装备'}</span>
                    </div>
                    {mounted && <Check size={13} className="we-pick-check" />}
                  </button>
                );
              })}
            </div>
          </div>
        </DesktopDialog>
      )}

      {/* Strategist Picker Modal */}
      {modal === 'strategies' && (
        <DesktopDialog title="选择推荐策略家" onClose={() => setModal(null)}>
          <div className="we-picker-modal">
            <label className="wp-search-box">
              <Search size={13} />
              <input
                type="search"
                autoFocus
                value={stratQuery}
                onChange={e => setStratQuery(e.target.value)}
                placeholder="搜策略家名或效果…"
              />
            </label>
            <div className="we-picker-grid">
              {reference.strategies
                .filter(s => !stratQuery.trim() || s.name.includes(stratQuery.trim()) || s.title.includes(stratQuery.trim()) || s.effect.includes(stratQuery.trim()))
                .map(s => (
                  <button
                    key={s.name}
                    type="button"
                    className={`we-pick-op${lineup.strategist.includes(s.name) ? ' is-selected' : ''}`}
                    onClick={() => {
                      applyEdit(prev => ({ ...prev, strategist: s.name }));
                      setModal(null);
                    }}
                  >
                    <img src={s.image} alt={s.name} className="we-strat-img" />
                    <div className="we-pick-op-info">
                      <strong>{s.name}</strong>
                      <span>{s.title}</span>
                    </div>
                  </button>
                ))}
            </div>
          </div>
        </DesktopDialog>
      )}

      {/* Clone Official Template Modal */}
      {modal === 'templates' && (
        <DesktopDialog title="复刻官方公式为草稿" onClose={() => setModal(null)}>
          <div className="we-picker-modal">
            <label className="wp-search-box">
              <Search size={13} />
              <input
                type="search"
                autoFocus
                value={templateQuery}
                onChange={e => setTemplateQuery(e.target.value)}
                placeholder="搜官方公式名 / 策略家 / 盟约…"
              />
            </label>
            <div className="we-list-modal">
              {META_COMPS.filter(c => !templateQuery.trim() || c.title.includes(templateQuery.trim()) || c.strategist.includes(templateQuery.trim()) || c.covenants.some(cv => cv.includes(templateQuery.trim()))).map(comp => (
                <button
                  key={comp.id}
                  type="button"
                  className="we-list-row"
                  onClick={() => {
                    const cloned = metaCompGuideToWorkshopLineup(comp, catalog);
                    cloned.title = `${comp.title} · 改`;
                    delete cloned.cloudCompId;
                    setLineup(recomputeDerivedRounds(cloned));
                    setActiveStageId(cloned.stages.at(-1)?.id ?? cloned.stages[0]?.id ?? '');
                    setModal(null);
                    notify(`已复刻「${comp.title}」`);
                  }}
                >
                  <div>
                    <strong>{comp.title}</strong>
                    <small>{comp.difficulty} · {comp.strategist}</small>
                  </div>
                  <span>复刻编辑 →</span>
                </button>
              ))}
            </div>
          </div>
        </DesktopDialog>
      )}

      {/* Saved Local Library Modal */}
      {modal === 'saved' && (
        <DesktopDialog title={`本地已保存阵容 (${savedLineups.length})`} onClose={() => setModal(null)}>
          <div className="we-list-modal">
            {savedLineups.length === 0 ? (
              <p className="d-muted">本地暂无已保存阵容，编辑完成后点击「保存本地」或「发布到广场」即可入库。</p>
            ) : savedLineups.map(item => (
              <div key={item.id} className="we-list-row">
                <button
                  type="button"
                  className="we-list-row-main"
                  onClick={() => {
                    const next = recomputeDerivedRounds(item);
                    setLineup(next);
                    setActiveStageId(next.stages.at(-1)?.id ?? next.stages[0]?.id ?? '');
                    setModal(null);
                  }}
                >
                  <strong>{item.title || '未命名阵容'}</strong>
                  <small>{item.category} · {item.cloudCompId ? '已发布广场' : '仅本地'}</small>
                </button>
                <button
                  type="button"
                  className="d-icon"
                  title="删除本地记录"
                  onClick={() => {
                    deleteSavedWorkshopLineup(item.id);
                    onSavedLineupsChange(loadSavedWorkshopLineups());
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        </DesktopDialog>
      )}

      {/* Import Share Code Modal */}
      {modal === 'import' && (
        <DesktopDialog title="导入 PRTS1 分享码 / JSON" onClose={() => setModal(null)}>
          <textarea
            className="we-textarea"
            rows={5}
            value={importText}
            onChange={e => { setImportText(e.target.value); setImportError(''); }}
            placeholder="粘贴 PRTS1-... 分享码或 JSON"
          />
          {importError && <p role="alert" style={{ color: '#ff9690', margin: '6px 0 0' }}>{importError}</p>}
          <div className="d-inline" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
            <button type="button" className="d-button" onClick={() => setModal(null)}>取消</button>
            <button type="button" className="d-button d-primary" onClick={() => void handleImportSubmit()}>载入编辑</button>
          </div>
        </DesktopDialog>
      )}

      {/* Validation Errors Modal */}
      {modal === 'errors' && (
        <DesktopDialog title="发布 / 保存前请先补齐以下必填项" onClose={() => setModal(null)}>
          <ul className="we-error-list">
            {validationIssues.map((iss, i) => <li key={i}>{iss.message}</li>)}
          </ul>
          <div className="d-inline" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
            <button type="button" className="d-button d-primary" onClick={() => setModal(null)}>去修改</button>
          </div>
        </DesktopDialog>
      )}

      {/* Infographic Preview Modal */}
      {modal === 'infographic' && infographicResult && (
        <DesktopDialog title="PRTS 高清一图流预览" onClose={() => setModal(null)}>
          <div className="we-info-modal">
            <img src={infographicResult.previewDataUrl} alt="一图流预览" />
            <div className="d-inline" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="d-button d-primary"
                onClick={() => downloadPngBlob(infographicResult.pngBlob, buildInfographicFilename(lineup.title))}
              >
                <Download size={13} />下载高清 PNG
              </button>
            </div>
          </div>
        </DesktopDialog>
      )}
    </div>
  );
}
