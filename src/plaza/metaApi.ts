// 青逝痕 Tenkinoko 制作
import { ASSIST_OPERATORS } from '../data/assistOperators';
import { getPrimaryOperatorAvatar, resolveOperatorAvatars } from '../data/prtsAvatars';
import type { SeasonCatalog } from '../data/seasonCatalog';
import { CURRENT_SEQUENCE_ID, type CompSequenceId } from '../data/seasonMeta';
import { ALL_CORE_COVENANT_NAMES } from '../data/strongholdData';
import { FALLBACK_API_BASE, isLegacyAndroidLocalShell, PRIMARY_API_BASE } from '../shared/prtsEndpoints';

export type MetaSeasonId = CompSequenceId;
export type MetaPlayType = 'ally' | 'solo';
export type MetaWindow = '30d' | 'all';
export type MetaLeaderboardTab = 'archetypes' | 'operators' | 'strategies';
export type MetaSortKey = 'pickRate' | 'clearRate' | 'r15ClearRate';
export type MetaSortDirection = 'desc' | 'asc';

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
  windowDays: number | null;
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

export const META_WINDOW_OPTIONS: readonly { id: MetaWindow; label: string; title: string }[] = [
  { id: '30d', label: '近 30 天', title: '仅汇总最近 30 天内的全服统计样本' },
  { id: 'all', label: '全部时间', title: '汇总当前所选序列的全部历史统计样本' },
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

export const STRATEGY_EFFECT_TO_BAND: Readonly<Record<string, string>> = {
  aceffect_band_7: 'band_sarkazb',
  aceffect_band_8: 'band_lmlee',
  aceffect_band_9: 'band_clementia',
  aceffect_band_10: 'band_emperor',
  aceffect_band_11: 'band_qalaisa',
  aceffect_band_12: 'band_weakness',
  aceffect_band_13: 'band_damaztic',
  aceffect_band_14: 'band_pith',
  aceffect_band_15: 'band_cannot',
  aceffect_band_16: 'band_ducklord',
  aceffect_band_17: 'band_ioleta',
  aceffect_band_18: 'band_jesica',
  aceffect_band_19: 'band_fang',
  aceffect_band_20: 'band_mlynar',
  aceffect_band_22: 'band_amiya',
  aceffect_band_29: 'band_pepe',
  aceffect_band_30: 'band_harold',
  aceffect_band_31: 'band_takecare',
  aceffect_band_32: 'band_takecare',
  aceffect_band_33: 'band_takecare',
  aceffect_band_37: 'band_shield',
  aceffect_band_38: 'band_shield',
  aceffect_band_53: 'band_rich',
  aceffect_band_54: 'band_rich',
  aceffect_band_55: 'band_rich',
  aceffect_band_61: 'band_amedic',
  aceffect_band_62: 'band_kazimier',
  aceffect_band_65: 'band_siracusa',
  aceffect_band_66: 'band_victoria',
  aceffect_band_67: 'band_egir',
  aceffect_band_68: 'band_egir',
  aceffect_band_69: 'band_sargon',
  aceffect_band_70: 'band_lethania',
  aceffect_band_71: 'band_ursus',
  aceffect_band_72: 'band_random',
  aceffect_band_73: 'band_price',
  aceffect_band_74: 'band_support',
  aceffect_band_75: 'band_closeout',
  aceffect_band_76: 'band_bonus',
  aceffect_band_77: 'band_smith',
  aceffect_band_78: 'band_equipment',
  aceffect_band_79: 'band_yan',
  aceffect_band_80: 'band_fund',
  aceffect_band_81: 'band_kjerag',
  aceffect_band_82: 'band_bond',
  aceffect_band_83: 'band_yan2',
  aceffect_band_84: 'band_iberia',
  aceffect_band_85: 'band_iberia',
  aceffect_band_86: 'band_pudd',
  aceffect_band_87: 'band_limit',
  aceffect_band_88: 'band_jenga',
  aceffect_band_89: 'band_jenga',
  aceffect_band_90: 'band_prepfin',
  aceffect_band_91: 'band_breakaway',
  aceffect_band_92: 'band_transfer',
  aceffect_band_93: 'band_protect',
  aceffect_band_94: 'band_protect',
  aceffect_band_96: 'band_copy',
  aceffect_band_97: 'band_gain',
  aceffect_band_98: 'band_substitute',
  aceffect_band_99: 'band_upgrade',
  aceffect_band_100: 'band_treasure',
  aceffect_band_101: 'band_survive',
  aceffect_band_102: 'band_evolve',
  aceffect_band_103: 'band_mech',
  aceffect_band_104: 'band_kjerag2',
  aceffect_band_105: 'band_sell',
  aceffect_band_106: 'band_high',
  aceffect_band_107: 'band_dance',
  aceffect_band_108: 'band_dance',
  aceffect_band_109: 'band_dance',
  aceffect_band_110: 'band_dance',
  aceffect_band_111: 'band_mess',
  aceffect_band_112: 'band_mess',
  band_mechan: 'band_equipment',
  band_duyaoy: 'band_yan',
  band_jesca: 'band_jesica',
  band_zumama: 'band_mech',
  band_lisa: 'band_gain',
  band_bison: 'band_closeout',
  band_swire: 'band_rich',
};

const STRATEGY_BAND_FALLBACK: Readonly<Record<string, { name: string; title?: string }>> = {
  band_amiya: { name: '阿米娅', title: '众志合一' },
  band_sarkazb: { name: '歌利亚', title: '坚不可摧' },
  band_emperor: { name: '大帝', title: '加急调派' },
  band_qalaisa: { name: '卡莱莎', title: '食腐之蝶' },
  band_ioleta: { name: '伊奥莱塔·罗素', title: '统御号令' },
  band_survive: { name: '百炼嘉维尔', title: '意志鼓舞' },
  band_price: { name: '天空盒', title: '内部货源' },
  band_transfer: { name: '风丸', title: '纸片替身' },
  band_dance: { name: '妮芙', title: '溃心领域' },
  band_copy: { name: '夕', title: '幻画为真' },
  band_jenga: { name: '但书', title: '条文修正' },
  band_evolve: { name: '大嘴莫布', title: '全场聚焦' },
  band_jesica: { name: '杰西卡', title: '集结指示' },
  band_takecare: { name: '华法琳', title: '重点监护' },
  band_shield: { name: '桑葚', title: '药枚实验' },
  band_smith: { name: '奥达', title: '全力熔铸' },
  band_weakness: { name: '陈', title: '以己之长' },
  band_lmlee: { name: '老鲤', title: '得闲饮茶' },
  band_fang: { name: '芬', title: '协力共进' },
  band_amedic: { name: 'Touch', title: '外勤医疗' },
  band_mech: { name: '森蚺', title: '暴躁铁皮' },
  band_treasure: { name: '寻宝人', title: '宝藏探机' },
  band_upgrade: { name: '缪尔赛思', title: '至纯凝结' },
  band_breakaway: { name: 'Misery', title: '消解空间' },
  band_damaztic: { name: '“变形者集群”', title: '变形同构' },
  band_fund: { name: '小贾斯汀', title: '私募基金' },
  band_gain: { name: '铃兰', title: '御守之力' },
  band_prepfin: { name: '苏苏洛', title: '强制休整' },
  band_mess: { name: '昆图斯', title: '不稳定要素' },
  band_protect: { name: '信仰搅拌机', title: '献身护卫' },
  band_random: { name: '“追随者们”', title: '好多委托！' },
  band_cannot: { name: '坎诺特', title: '利滚利' },
  band_ducklord: { name: '鸭爵', title: '“神秘顾客”' },
  band_rich: { name: '琳琅诗怀雅', title: '最佳品味' },
  band_substitute: { name: '巫恋', title: '替身娃娃' },
  band_sell: { name: '三船光平', title: '东之极道' },
  band_support: { name: '雅拉', title: '人才锁定' },
  band_high: { name: '渡桥', title: '专享情报' },
  band_equipment: { name: 'Mechanist', title: '精巧设计' },
  band_pudd: { name: '布丁', title: '电气化！' },
  band_closeout: { name: '拜松', title: '打包速递' },
  band_pith: { name: 'Pith', title: '优等生' },
  band_limit: { name: '坚雷', title: '正直教官' },
  band_bonus: { name: '复奏', title: '二重奏' },
  band_yan2: { name: '望', title: '黑白相易' },
  band_yan: { name: '杜遥夜', title: '广交豪杰' },
  band_sargon: { name: '娜仁图亚', title: '沙洲梦魇' },
  band_pepe: { name: '佩佩', title: '博学多通' },
  band_victoria: { name: '洛洛', title: '自发制造' },
  band_harold: { name: '哈洛德', title: '人才盲盒' },
  band_egir: { name: '歌蕾蒂娅', title: '猎人战法' },
  band_clementia: { name: '克莱门莎', title: '崇高牺牲' },
  band_kazimier: { name: '焰尾', title: '骑士团长' },
  band_mlynar: { name: '玛恩纳', title: '业务指标' },
  band_kjerag2: { name: '耶拉', title: '不融信念' },
  band_kjerag: { name: '休露丝', title: '雪域礼赠' },
  band_siracusa: { name: '裁度', title: '量体裁衣' },
  band_bond: { name: '贾维', title: '团伙行动' },
  band_lethania: { name: '车尔尼', title: '流动乐章' },
  band_ursus: { name: '怒潮凛冬', title: '无惧风雪' },
  band_iberia: { name: '引星棘刺', title: '出航时刻' },
  band_kalts: { name: '凯尔希' },
  band_logos: { name: '逻各斯' },
  band_agoat: { name: '艾雅法拉' },
  band_silent: { name: '赫默' },
  band_closure: { name: '可露希尔' },
  band_lin: { name: '林' },
};

export function canonicalizeStrategyBandId(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  return Object.prototype.hasOwnProperty.call(STRATEGY_EFFECT_TO_BAND, lower)
    ? STRATEGY_EFFECT_TO_BAND[lower]
    : clean;
}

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
  const window = params.window ?? '30d';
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
  direction: MetaSortDirection = 'desc',
): T[] {
  const dir = direction === 'asc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const aLow = isLowSample(a, threshold);
    const bLow = isLowSample(b, threshold);
    if (aLow !== bLow) return aLow ? 1 : -1;
    const pDiff = (primaryMetric(b) - primaryMetric(a)) * dir;
    if (Math.abs(pDiff) > 1e-9) return pDiff;
    if (secondaryMetric) {
      const sDiff = (secondaryMetric(b) - secondaryMetric(a)) * dir;
      if (Math.abs(sDiff) > 1e-9) return sDiff;
    }
    return (b.sampleCount - a.sampleCount) * dir;
  });
}

export interface MetaSortableRow {
  sampleCount: number;
  pickRate: number;
  clearRate: number;
  r14ClearRate: number | null;
  r15ClearRate: number | null;
  lowSample?: boolean;
}

export function sortMetaLeaderboardRows<T extends MetaSortableRow>(
  rows: readonly T[],
  sortKey: MetaSortKey,
  options?: {
    hasR14?: boolean;
    hasR15?: boolean;
    threshold?: number;
    direction?: MetaSortDirection;
  },
): T[] {
  const hasR14 = options?.hasR14 ?? true;
  const hasR15 = options?.hasR15 ?? true;
  const threshold = options?.threshold ?? META_LOW_SAMPLE_THRESHOLD;
  const direction = options?.direction ?? 'desc';
  const mainClear = (row: T) => (hasR14 && row.r14ClearRate !== null ? row.r14ClearRate : row.clearRate);

  if (sortKey === 'pickRate') {
    return sortMetaRows(rows, row => row.pickRate, mainClear, threshold, direction);
  }
  if (sortKey === 'r15ClearRate' && hasR15) {
    return sortMetaRows(
      rows,
      row => (row.r15ClearRate !== null ? row.r15ClearRate : -1),
      row => row.pickRate,
      threshold,
      direction,
    );
  }
  return sortMetaRows(rows, mainClear, row => row.pickRate, threshold, direction);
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

function stripOuterQuotes(value: string): string {
  return value.replace(/^[“”"'「」『』]+|[“”"'「」『』]+$/g, '').trim();
}

function matchesStrategyEntry(entry: { name: string; title?: string }, candidate: string): boolean {
  if (entry.name === candidate || (entry.title && entry.title === candidate)) return true;
  const normCandidate = stripOuterQuotes(candidate);
  const normName = stripOuterQuotes(entry.name);
  if (normName && normName === normCandidate) return true;
  if (entry.title) {
    if (candidate === `${entry.name}·${entry.title}` || candidate === `${entry.name} · ${entry.title}`) {
      return true;
    }
    const normTitle = stripOuterQuotes(entry.title);
    if (normCandidate === `${normName}·${normTitle}` || normCandidate === `${normName} · ${normTitle}`) {
      return true;
    }
  }
  return false;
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
  const canonicalId = canonicalizeStrategyBandId(clean);

  const catMatch = catalog?.strategists.find(
    s => s.id === canonicalId || s.id === clean || matchesStrategyEntry(s, clean),
  );
  if (catMatch) {
    return {
      name: catMatch.name,
      title: catMatch.title,
      displayName: catMatch.name,
      image: catMatch.image,
    };
  }

  const staticEntry = STRATEGY_BAND_FALLBACK[canonicalId] ?? STRATEGY_BAND_FALLBACK[clean];
  if (staticEntry) {
    const fbForStatic = fallbackList?.find(
      s => matchesStrategyEntry(s, staticEntry.name)
        || (staticEntry.title ? matchesStrategyEntry(s, staticEntry.title) : false),
    );
    const title = staticEntry.title ?? fbForStatic?.title ?? '';
    return {
      name: staticEntry.name,
      title,
      displayName: staticEntry.name,
      image: fbForStatic?.image,
    };
  }

  const fbMatch = fallbackList?.find(s => matchesStrategyEntry(s, clean));
  if (fbMatch) {
    return {
      name: fbMatch.name,
      title: fbMatch.title ?? '',
      displayName: fbMatch.name,
      image: fbMatch.image,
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
  return { query: stripOuterQuotes(name) || name };
}

export function parsePlazaFilterQuery(search: string): { covenant: string; query: string } {
  const params = new URLSearchParams(search);
  return {
    covenant: params.get('covenant')?.trim() ?? '',
    query: params.get('q')?.trim() ?? '',
  };
}
