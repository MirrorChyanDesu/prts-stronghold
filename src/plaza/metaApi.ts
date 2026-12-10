// 青逝痕 Tenkinoko 制作
import { ASSIST_OPERATORS } from '../data/assistOperators';
import { getPrimaryOperatorAvatar, resolveOperatorAvatars } from '../data/prtsAvatars';
import type { SeasonCatalog } from '../data/seasonCatalog';
import { CURRENT_SEQUENCE_ID, type CompSequenceId } from '../data/seasonMeta';
import { ALL_CORE_COVENANT_NAMES } from '../data/strongholdData';
import { FALLBACK_API_BASE, isLegacyAndroidLocalShell, PRIMARY_API_BASE } from '../shared/prtsEndpoints';

export type MetaSeasonId = CompSequenceId;
export type MetaPlayType = 'ally' | 'solo';
export type MetaWindow = '7d' | '14d' | '30d';
export type MetaLeaderboardTab = 'archetypes' | 'operators' | 'strategies';

export interface MetaOverview {
  totalMatches: number;
  totalSeats: number;
  clearRate: number;
  r14ClearRate: number | null;
  r15ClearRate: number | null;
  avgMaxRound: number;
  avgBossDamageShare: number;
  lowSample: boolean;
}

export interface MetaArchetypeRow {
  key: string;
  sampleCount: number;
  pickRate: number;
  clearRate: number;
  r14ClearRate: number | null;
  r15ClearRate: number | null;
  avgMaxRound: number;
  avgBossDamageShare: number;
  lowSample: boolean;
}

export interface MetaOperatorEquip {
  equipId: string;
  count: number;
  share: number;
}

export interface MetaOperatorRow {
  operatorId: string;
  sampleCount: number;
  pickRate: number;
  clearRate: number;
  r14ClearRate: number | null;
  r15ClearRate: number | null;
  avgBossDamageShare: number;
  topEquips: MetaOperatorEquip[];
  lowSample: boolean;
}

export interface MetaStrategyRow {
  strategyBandId: string;
  sampleCount: number;
  pickRate: number;
  clearRate: number;
  r14ClearRate: number | null;
  r15ClearRate: number | null;
  avgMaxRound: number;
  lowSample: boolean;
}

export interface MetaSummaryResponse {
  ok: boolean;
  season: MetaSeasonId;
  playType: MetaPlayType;
  difficulty: string;
  difficultyLabel: string;
  hasR14: boolean;
  hasR15: boolean;
  maxRounds: number;
  window: MetaWindow;
  windowDays: number;
  lowSampleThreshold: number;
  generatedAt: string;
  overview: MetaOverview;
  archetypes: MetaArchetypeRow[];
  operators: MetaOperatorRow[];
  strategies: MetaStrategyRow[];
}

export interface MetaDifficultyOption {
  id: string;
  label: string;
  maxRounds: number;
  hasR14: boolean;
  hasR15: boolean;
  hint: string;
}

export interface MetaPlazaJumpTarget {
  covenant?: string;
  query?: string;
}

export const META_LOW_SAMPLE_THRESHOLD = 30;
export const META_DEFAULT_TIMEOUT_MS = 10_000;
export const META_CACHE_SLOT_MINUTES = 30;
export const META_CACHE_SLOT_MS = META_CACHE_SLOT_MINUTES * 60_000;

export const META_EXCLUDED_NON_STANDARD_MODES: readonly string[] = [
  'mode_training_2',
  'mode_solo_stage',
];

export const META_PLAY_TYPE_OPTIONS: readonly { id: MetaPlayType; label: string }[] = [
  { id: 'ally', label: '同盟模拟' },
  { id: 'solo', label: '独立模拟' },
];

export const META_WINDOW_OPTIONS: readonly { id: MetaWindow; label: string }[] = [
  { id: '7d', label: '近 7 天' },
  { id: '14d', label: '近 14 天' },
  { id: '30d', label: '近 30 天' },
];

export const META_DIFFICULTY_OPTIONS: Record<MetaPlayType, readonly MetaDifficultyOption[]> = {
  ally: [
    { id: 'mode_multi_abyss', label: '终极模拟', maxRounds: 15, hasR14: true, hasR15: true, hint: '15 轮 · 含 R14/R15' },
    { id: 'mode_multi_hard', label: '绝境模拟', maxRounds: 15, hasR14: true, hasR15: true, hint: '15 轮 · 含 R14/R15' },
    { id: 'mode_multi_normal', label: '险境模拟', maxRounds: 15, hasR14: true, hasR15: true, hint: '15 轮 · 含 R14/R15' },
    { id: 'mode_multi_funny', label: '标准模拟', maxRounds: 14, hasR14: true, hasR15: false, hint: '最高 14 轮 · 无 R15' },
    { id: 'all', label: '全部同盟', maxRounds: 15, hasR14: true, hasR15: true, hint: '汇总全部同盟难度' },
  ],
  solo: [
    { id: 'solo_15_20', label: '规程等级15–20', maxRounds: 15, hasR14: true, hasR15: true, hint: '15 轮 · 含 R14/R15' },
    { id: 'solo_5_14', label: '规程等级5–14', maxRounds: 15, hasR14: true, hasR15: true, hint: '15 轮 · 含 R14/R15' },
    { id: 'solo_1_4', label: '规程等级1–4', maxRounds: 14, hasR14: true, hasR15: false, hint: '最高 14 轮 · 无 R15' },
    { id: 'mode_single_funny', label: '极速模拟', maxRounds: 9, hasR14: false, hasR15: false, hint: '9 轮 · 无 R14/R15' },
    { id: 'all', label: '全部独立', maxRounds: 15, hasR14: true, hasR15: true, hint: '汇总全部独立难度' },
  ],
};

const ENV_PLAZA_API_BASE = (
  typeof import.meta !== 'undefined'
    ? (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_PLAZA_API_BASE
    : undefined
)?.trim();

const ASSIST_NAME_BY_CHAR_ID: ReadonlyMap<string, string> = new Map(
  ASSIST_OPERATORS.map(([name, charId]) => [charId, name]),
);

const BOND_ID_FALLBACK: Readonly<Record<string, string>> = {
  yanShip: '炎',
  sargonShip: '萨尔贡',
  victoriaShip: '维多利亚',
  kjeragShip: '谢拉格',
  egirShip: '阿戈尔',
  siracusaShip: '叙拉古',
  kazimierzShip: '卡西米尔',
  ursusShip: '乌萨斯',
  iberiaShip: '伊比利亚',
  lethaniaShip: '莱塔尼亚',
  lateranoShip: '拉特兰',
  preciShip: '精准',
  swiftShip: '迅捷',
  skillfulShip: '灵巧',
  steadShip: '坚守',
  deputShip: '助力',
  visiShip: '远见',
  miraShip: '奇迹',
  investShip: '投资人',
  raidShip: '突袭',
  indomShip: '不屈',
  maniShip: '调和',
  soloShip: '独行',
  suntShip: '绝技',
  docShip: '聚合',
  arcaneShip: '奥术',
  emptyShip: '协防干员',
};

const STRATEGY_BAND_FALLBACK: Readonly<Record<string, { name: string; title?: string }>> = {
  band_amiya: { name: '阿米娅', title: '众志合一' },
  band_sarkazb: { name: '歌利亚', title: '坚不可摧' },
  band_emperor: { name: '大帝', title: '加急调派' },
  band_qalaisa: { name: '卡莱莎', title: '食腐之蝶' },
  band_kalts: { name: '凯尔希' },
  band_logos: { name: '逻各斯' },
  band_agoat: { name: '艾雅法拉' },
  band_mechan: { name: 'Mechanist' },
  band_duyaoy: { name: '杜遥夜' },
  band_jesca: { name: '杰西卡' },
  band_zumama: { name: '森蚺' },
  band_lisa: { name: '铃兰' },
  band_bison: { name: '拜松' },
  band_silent: { name: '赫默' },
  band_closure: { name: '可露希尔' },
  band_lin: { name: '林' },
  band_swire: { name: '诗怀雅' },
};

export function getDefaultDifficulty(playType: MetaPlayType): string {
  return playType === 'ally' ? 'mode_multi_abyss' : 'solo_15_20';
}

export function getDifficultyMeta(playType: MetaPlayType, difficulty: string): MetaDifficultyOption {
  const options = META_DIFFICULTY_OPTIONS[playType];
  return options.find(opt => opt.id === difficulty) ?? options[0];
}

export function isOfficialDifficulty(playType: MetaPlayType, difficulty: string): boolean {
  return META_DIFFICULTY_OPTIONS[playType].some(opt => opt.id === difficulty);
}

export function isExcludedNonStandardMode(modeId: string): boolean {
  return META_EXCLUDED_NON_STANDARD_MODES.includes(modeId.trim());
}

export function resolveMetaApiCandidates(baseUrlOverride?: string): string[] {
  if (baseUrlOverride) return [baseUrlOverride.replace(/\/+$/, '')];
  if (ENV_PLAZA_API_BASE) return [ENV_PLAZA_API_BASE.replace(/\/+$/, '')];
  if (isLegacyAndroidLocalShell()) return [FALLBACK_API_BASE];
  return [PRIMARY_API_BASE, FALLBACK_API_BASE];
}

export function getMetaCacheSlot(nowMs = Date.now()): string {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const aligned = Math.floor(safeNow / META_CACHE_SLOT_MS) * META_CACHE_SLOT_MS;
  const d = new Date(aligned);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}${mm}${dd}${hh}${mi}`;
}

export function buildMetaSummaryPath(params: {
  season?: MetaSeasonId;
  playType: MetaPlayType;
  difficulty: string;
  window?: MetaWindow;
  slot?: string;
}): string {
  const season = params.season ?? CURRENT_SEQUENCE_ID;
  const window = params.window ?? '7d';
  const query = new URLSearchParams({
    season,
    playType: params.playType,
    difficulty: params.difficulty,
    window,
  });
  const cleanSlot = params.slot?.trim();
  if (cleanSlot) query.set('slot', cleanSlot);
  return `/api/v1/meta/summary?${query.toString()}`;
}

export class MetaApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'MetaApiError';
    this.status = status;
    this.code = code;
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw signal.reason instanceof Error
      ? signal.reason
      : Object.assign(new Error('Aborted'), { name: 'AbortError' });
  }
}

async function fetchAttempt(
  url: string,
  attemptTimeoutMs: number,
  callerSignal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
  cacheMode?: RequestCache,
): Promise<{ ok: boolean; status: number; text: string }> {
  throwIfAborted(callerSignal);
  // Inner timeout controller stays isolated per base URL so a primary timeout never kills fallback retries.
  const attemptController = new AbortController();
  let timedOut = false;
  const onCallerAbort = () => attemptController.abort(callerSignal?.reason);
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    attemptController.abort(Object.assign(new Error(`Timeout after ${attemptTimeoutMs}ms`), { name: 'TimeoutError' }));
  }, attemptTimeoutMs);

  let resp: Response | undefined;
  try {
    resp = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      ...(cacheMode ? { cache: cacheMode } : {}),
      signal: attemptController.signal,
    });
    const text = typeof resp.text === 'function'
      ? await resp.text()
      : JSON.stringify(await resp.json());
    return { ok: resp.ok, status: resp.status, text };
  } catch (err) {
    void resp?.body?.cancel?.().catch(() => {});
    throwIfAborted(callerSignal);
    if (timedOut) {
      throw Object.assign(new Error(`请求超时（${attemptTimeoutMs}ms）`), { name: 'TimeoutError' });
    }
    throw err;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
}

export interface FetchMetaSummaryOptions {
  season?: MetaSeasonId;
  playType: MetaPlayType;
  difficulty: string;
  window?: MetaWindow;
  slot?: string;
  nowMs?: number;
  bypassBrowserCache?: boolean;
  baseUrl?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export async function fetchMetaSummary(options: FetchMetaSummaryOptions): Promise<MetaSummaryResponse> {
  const slot = options.slot ?? getMetaCacheSlot(options.nowMs);
  const path = buildMetaSummaryPath({
    season: options.season,
    playType: options.playType,
    difficulty: options.difficulty,
    window: options.window,
    slot,
  });
  const candidates = resolveMetaApiCandidates(options.baseUrl);
  const totalBudgetMs = Math.max(100, options.timeoutMs ?? META_DEFAULT_TIMEOUT_MS);
  const deadline = Date.now() + totalBudgetMs;
  const fetchImpl = options.fetchImpl ?? fetch;
  const cacheMode: RequestCache | undefined = options.bypassBrowserCache ? 'reload' : undefined;
  let lastError: MetaApiError | null = null;

  for (let i = 0; i < candidates.length; i++) {
    throwIfAborted(options.signal);
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw lastError ?? new MetaApiError('请求全服环境周报超时，请稍后重试', 0, 'timeout');
    }
    const hasNext = i < candidates.length - 1;
    const perAttemptMs = hasNext
      ? Math.max(1, Math.min(Math.ceil(remainingMs * 0.55), remainingMs))
      : remainingMs;
    const url = `${candidates[i]}${path}`;

    try {
      const resp = await fetchAttempt(url, perAttemptMs, options.signal, fetchImpl, cacheMode);
      if (!resp.ok) {
        let serverMsg = `请求失败（HTTP ${resp.status}）`;
        let serverCode = `http_${resp.status}`;
        try {
          const parsed = JSON.parse(resp.text) as { message?: string; error?: string };
          if (typeof parsed.message === 'string' && parsed.message.trim()) serverMsg = parsed.message.trim();
          if (typeof parsed.error === 'string' && parsed.error.trim()) serverCode = parsed.error.trim();
        } catch {
          // ignore non-JSON error body
        }
        const apiErr = new MetaApiError(serverMsg, resp.status, serverCode);
        if (hasNext && resp.status >= 500) {
          lastError = apiErr;
          continue;
        }
        throw apiErr;
      }

      let parsed: Partial<MetaSummaryResponse>;
      try {
        parsed = JSON.parse(resp.text) as Partial<MetaSummaryResponse>;
      } catch {
        const parseErr = new MetaApiError('服务返回数据格式异常，请稍后重试', 502, 'invalid_json');
        if (hasNext) {
          lastError = parseErr;
          continue;
        }
        throw parseErr;
      }
      if (!parsed || parsed.ok !== true || !parsed.overview) {
        throw new MetaApiError('服务返回数据不完整，请稍后重试', 502, 'invalid_payload');
      }
      return parsed as MetaSummaryResponse;
    } catch (err) {
      throwIfAborted(options.signal);
      if (err instanceof MetaApiError) {
        if (!hasNext || (err.status >= 400 && err.status < 500)) {
          throw err;
        }
        lastError = err;
        continue;
      }
      const msg = err instanceof Error && err.message ? err.message : '网络连接失败，请稍后重试';
      lastError = new MetaApiError(msg, 0, 'network_error');
      if (!hasNext) throw lastError;
    }
  }

  throw lastError ?? new MetaApiError('无法连接统计服务，请稍后重试', 0, 'network_error');
}

export function isLowSample(
  row: { sampleCount: number; lowSample?: boolean },
  threshold = META_LOW_SAMPLE_THRESHOLD,
): boolean {
  return Boolean(row.lowSample) || row.sampleCount < threshold;
}

export function sortMetaRows<T extends { sampleCount: number; lowSample?: boolean }>(
  rows: readonly T[],
  primaryMetric: (row: T) => number,
  secondaryMetric?: (row: T) => number,
  threshold = META_LOW_SAMPLE_THRESHOLD,
): T[] {
  return [...rows].sort((a, b) => {
    const aLow = isLowSample(a, threshold);
    const bLow = isLowSample(b, threshold);
    if (aLow !== bLow) return aLow ? 1 : -1;
    const pDiff = primaryMetric(b) - primaryMetric(a);
    if (Math.abs(pDiff) > 1e-9) return pDiff;
    if (secondaryMetric) {
      const sDiff = secondaryMetric(b) - secondaryMetric(a);
      if (Math.abs(sDiff) > 1e-9) return sDiff;
    }
    return b.sampleCount - a.sampleCount;
  });
}

export function formatRatePercent(rate: number | null | undefined, digits = 1): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return '—';
  const clamped = Math.max(0, Math.min(1, rate));
  return `${(clamped * 100).toFixed(digits)}%`;
}

export function formatRoundAvg(avg: number | null | undefined): string {
  if (avg === null || avg === undefined || !Number.isFinite(avg)) return '—';
  return `${avg.toFixed(1)} 轮`;
}

export interface MetaKpiDisplay {
  clearTitle: string;
  clearValue: string;
  clearSub: string;
  r15Title: string;
  r15Value: string;
  r15Sub: string;
  fourthTitle: string;
  fourthValue: string;
  fourthSub: string;
}

export function getMetaKpiDisplay(summary: MetaSummaryResponse): MetaKpiDisplay {
  const { overview, hasR14, hasR15, maxRounds, playType, difficultyLabel } = summary;
  const clearTitle = hasR14
    ? 'R14 通关率'
    : (maxRounds === 9 ? '9 轮通关率' : '通关率');
  const clearSource = hasR14 && overview.r14ClearRate !== null
    ? overview.r14ClearRate
    : overview.clearRate;
  const clearValue = overview.totalMatches > 0 ? formatRatePercent(clearSource) : '—';
  const clearSub = difficultyLabel || getDifficultyMeta(playType, summary.difficulty).label;

  const r15Title = hasR15 ? 'R15 通关率' : '本模式满轮上限';
  const r15Value = hasR15
    ? (overview.totalMatches > 0 ? formatRatePercent(overview.r15ClearRate) : '—')
    : (maxRounds === 9 ? '9 轮（极速）' : `${maxRounds} 轮（无 R15）`);
  const r15Sub = hasR15 ? '含 R15 决战轮次' : '该模式不计入 R15 统计';

  const fourthTitle = playType === 'ally' ? '场均首领削血' : '场均到达回合';
  const fourthValue = overview.totalMatches > 0
    ? (playType === 'ally'
      ? formatRatePercent(overview.avgBossDamageShare)
      : formatRoundAvg(overview.avgMaxRound))
    : '—';
  const fourthSub = playType === 'ally'
    ? (overview.totalMatches > 0 ? `场均到达 ${formatRoundAvg(overview.avgMaxRound)}` : '等待样本汇总')
    : (overview.totalMatches > 0 ? `场均首领削血 ${formatRatePercent(overview.avgBossDamageShare)}` : '等待样本汇总');

  return {
    clearTitle,
    clearValue,
    clearSub,
    r15Title,
    r15Value,
    r15Sub,
    fourthTitle,
    fourthValue,
    fourthSub,
  };
}

export function resolveArchetypeMeta(key: string, catalog?: SeasonCatalog | null): {
  name: string;
  isCore: boolean;
} {
  const trimmed = key.trim();
  const mapped = catalog?.bondIdToCovenant?.[trimmed]
    ?? BOND_ID_FALLBACK[trimmed]
    ?? trimmed;
  const clean = mapped.replace(/盟约$/u, '').trim() || trimmed;
  const isCore = (ALL_CORE_COVENANT_NAMES as readonly string[]).includes(clean);
  return { name: clean, isCore };
}

export function resolveOperatorMeta(operatorId: string, catalog?: SeasonCatalog | null): {
  name: string;
  avatarUrl: string | null;
  remoteAvatarUrl: string | null;
  tier?: string;
} {
  const cleanId = operatorId.trim();
  const mappedName = catalog?.charIdToOperator?.[cleanId]
    ?? ASSIST_NAME_BY_CHAR_ID.get(cleanId)
    ?? cleanId;
  const resolved = resolveOperatorAvatars(mappedName);
  const first = resolved[0];
  return {
    name: first?.cleanName || mappedName,
    avatarUrl: first?.avatarUrl ?? getPrimaryOperatorAvatar(mappedName),
    remoteAvatarUrl: first?.remoteAvatarUrl ?? null,
    tier: first?.canonicalTier,
  };
}

export function resolveEquipMeta(equipId: string, catalog?: SeasonCatalog | null): {
  id: string;
  trapId?: string;
  name: string;
} {
  const cleanId = equipId.trim();
  const matched = catalog?.equips.find(
    eq => eq.id === cleanId || eq.trapId === cleanId || eq.name === cleanId,
  );
  if (matched) {
    return { id: matched.id, trapId: matched.trapId, name: matched.name };
  }
  return {
    id: cleanId,
    trapId: cleanId.startsWith('trap_') ? cleanId : undefined,
    name: cleanId,
  };
}

export interface StrategyListEntry {
  name: string;
  title?: string;
  image?: string;
}

export function resolveStrategyMeta(
  strategyBandId: string,
  catalog?: SeasonCatalog | null,
  fallbackList?: readonly StrategyListEntry[],
): {
  name: string;
  title: string;
  displayName: string;
  image?: string;
} {
  const clean = strategyBandId.trim();
  if (!clean) {
    return { name: '未知策略家', title: '', displayName: '未知策略家' };
  }
  const catMatch = catalog?.strategists.find(
    s => s.id === clean || s.name === clean || s.title === clean,
  );
  if (catMatch) {
    return {
      name: catMatch.name,
      title: catMatch.title,
      displayName: catMatch.title ? `${catMatch.name} · ${catMatch.title}` : catMatch.name,
      image: catMatch.image,
    };
  }
  const fbMatch = fallbackList?.find(s => s.name === clean || s.title === clean);
  if (fbMatch) {
    return {
      name: fbMatch.name,
      title: fbMatch.title ?? '',
      displayName: fbMatch.title ? `${fbMatch.name} · ${fbMatch.title}` : fbMatch.name,
      image: fbMatch.image,
    };
  }
  const staticEntry = STRATEGY_BAND_FALLBACK[clean];
  if (staticEntry) {
    return {
      name: staticEntry.name,
      title: staticEntry.title ?? '',
      displayName: staticEntry.title ? `${staticEntry.name} · ${staticEntry.title}` : staticEntry.name,
    };
  }
  const numMatch = /^aceffect_band_(\d+)$/i.exec(clean);
  if (numMatch) {
    return {
      name: `策略分队 #${numMatch[1]}`,
      title: '',
      displayName: `策略分队 #${numMatch[1]}`,
    };
  }
  return { name: clean, title: '', displayName: clean };
}

export function buildArchetypePlazaTarget(key: string, catalog?: SeasonCatalog | null): MetaPlazaJumpTarget {
  const { name, isCore } = resolveArchetypeMeta(key, catalog);
  return isCore ? { covenant: name } : { query: name };
}

export function buildOperatorPlazaTarget(operatorId: string, catalog?: SeasonCatalog | null): MetaPlazaJumpTarget {
  const { name } = resolveOperatorMeta(operatorId, catalog);
  return { query: name };
}

export function buildStrategyPlazaTarget(
  strategyBandId: string,
  catalog?: SeasonCatalog | null,
  fallbackList?: readonly StrategyListEntry[],
): MetaPlazaJumpTarget {
  const { name } = resolveStrategyMeta(strategyBandId, catalog, fallbackList);
  return { query: name };
}

export function parsePlazaFilterQuery(search: string): { covenant: string; query: string } {
  const params = new URLSearchParams(search);
  return {
    covenant: params.get('covenant')?.trim() ?? '',
    query: params.get('q')?.trim() ?? '',
  };
}
