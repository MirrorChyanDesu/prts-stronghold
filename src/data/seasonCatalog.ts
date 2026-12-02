import reference from './operatorReference.json';
import officialBattlefields from './officialBattlefields.json';
import { ASSIST_OPERATORS } from './assistOperators';
import { PACT_COVENANTS, PACT_OPERATORS, PACT_STRATEGIES, PACT_WEAPONS } from './pactEncyclopedia';
import { ALL_CORE_COVENANT_NAMES, ALL_SUB_COVENANT_NAMES, TACTICAL_MAPS, TRANSFER_ITEM_RECIPES, type TileKind } from './strongholdData';

export type CompSequenceId = 'seq1' | 'seq0';
export const CURRENT_SEASON_ID = 'act3autochess-v3_1_1';
export const CURRENT_SEQUENCE_ID: CompSequenceId = 'seq1';
export const SEQUENCE_OPTIONS: readonly { id: CompSequenceId; label: string; badge: string; seasonLabel: string }[] = [
  { id: 'seq1', label: '序列 I', badge: '最新', seasonLabel: '卫戍协议 V3_1_1' },
  { id: 'seq0', label: '序列 0', badge: '历史', seasonLabel: '卫戍协议 V3_1' },
];

export function resolveCompSequence(seasonId?: string | null): CompSequenceId {
  return /v3_1_1|seq1/i.test(seasonId ?? '') ? 'seq1' : 'seq0';
}

export interface SeasonOperatorEntry {
  name: string; charId: string; tier: number; tierRoman: 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI';
  price: number; covenants: string[]; defaultSkill: 1 | 2 | 3; skillNames: string[];
  normal: string; elite: string; triggerLabel: string; elevation: 'ground' | 'high' | 'both';
  searchKeys: string; retired?: boolean; isAssist?: boolean;
}
export interface SeasonEquipEntry {
  id: string; trapId: string; name: string; tier: number; price: number;
  category: '转职装备' | '核心装备'; covenant?: string; recipeText?: string; normalDesc: string; eliteDesc: string;
}
export interface SeasonStrategistEntry {
  id: string; name: string; title: string; bandType: string; relateBonds: string[]; effect: string; image: string;
}
export type OfficialTileFeatureKind = 'platform' | 'infection' | 'mire' | 'duel' | 'speedup' | 'crate' | 'stairs' | 'wall';
export interface OfficialTileFeature { kind: OfficialTileFeatureKind; label: string }
export type BoardQuad = readonly [readonly [number, number], readonly [number, number], readonly [number, number], readonly [number, number]];
export interface SeasonMapEntry {
  id: string; name: string; shortName: string; region: string; imageUrl: string; isBossArena: boolean; tiles: TileKind[][];
  bossDangerZone?: { minX: number; maxX: number; minZ: number; maxZ: number };
  code?: string;
  midImageUrl?: string;
  midTiles?: TileKind[][];
  hasMidDiff?: boolean;
  specialTileLabel?: string;
  tileFeatures?: Record<string, OfficialTileFeature>;
  midTileFeatures?: Record<string, OfficialTileFeature>;
  imageWidth?: number;
  imageHeight?: number;
  boardQuad?: BoardQuad;
  midBoardQuad?: BoardQuad;
}
export interface SeasonDataPatch {
  seasonId?: string; seasonLabel?: string; bondIdToCovenant?: Record<string, string>; charIdToOperator?: Record<string, string>;
  covenantThresholds?: Record<string, number>; operators?: Record<string, Partial<SeasonOperatorEntry>>;
  retiredOperators?: string[]; equips?: SeasonEquipEntry[]; strategists?: SeasonStrategistEntry[];
}
export interface SeasonCatalog {
  seasonId: string; seasonLabel: string; coreCovenants: readonly string[]; subCovenants: readonly string[];
  bondIdToCovenant: Record<string, string>; charIdToOperator: Record<string, string>; covenantThresholds: Record<string, number>;
  operators: SeasonOperatorEntry[]; operatorByName: ReadonlyMap<string, SeasonOperatorEntry>;
  equips: SeasonEquipEntry[]; strategists: SeasonStrategistEntry[]; maps: SeasonMapEntry[];
}

export const romanTiers = ['I', 'II', 'III', 'IV', 'V', 'VI'] as const;

// 同一汉字只需收录一次；多音字按干员名发音覆盖。
const readings = `
折zhe 桠ya 艾ai 丝si 黛dai 尔er 幽you 灵ling 鲨sha 野ye 鬃zong 慕mu 斯si 角jiao 峰feng 灰hui
喉hou 深shen 靛dian 卡ka 达da 摆bai 渡du 人ren 夏xia 栎li 杰jie 克ke 霜shuang 叶ye 拜bai 松song
褐he 果guo 烈lie 陨yun 星xing 拉la 普pu 兰lan 德de 地di 折zhe 光guang 蓝lan 毒du 泡pao 莎suo
草cao 雪xue 猎lie 砾li 复fu 奏zou 奥ao 塔ta 哈ha 洛luo 云yun 迹ji 蛇she 屠tu 箱xiang 波bo
登deng 可ke 承cheng 曦xi 格ge 雷lei 伊yi 锡xi 宴yan 桥qiao 矩ju 极ji 瑰gui 盐yan 真zhen 理li
铸zhu 铁tie 源yuan 安an 哲zhe 车che 尼ni 涅nie 利li 乌wu 啾jiu 海hai 沫mo 旅lv 骨gu 风feng
絮xu 耶ye 初chu 巡xun 蒂di 瑕xia 忍ren 冬dong 伺si 夜ye 水shui 灯deng 心xin 空kong 弦xian 吉ji
桑sang 罗luo 比bi 菈la 有you 历li 阵zhen 锐rui 枪qiang 芬fen 凯kai 瑟se 琳lin 盟meng 约yue 辅fu
助zhu 干gan 员yuan 丸wan 至zhi 简jian 佳jia 青qing 枳zhi 黑hei 键jian 雅ya 法fa 赫he 维wei 温wen
流liu 明ming 余yu 森sen 蚺ran 知zhi 归gui 溟ming 月yue 远yuan 牙ya 玛ma 恩en 纳na 涤di 火huo
西xi 白bai 斥chi 罪zui 霍huo 山shan 淬cui 羽yu 默mo 莺ying 仇qiu 异yi 客ke 洁jie 莉li 娜na
华hua 寒han 檀tan 纯chun 烬jin 怒nu 潮chao 凛lin 丽li 妮ni 棘ji 刺ci 黍shu 佩pei 圣sheng 聆ling
御yu 银yin 歌ge 蕾lei 娅ya 薇wei 铃ling 贝bei 内nei 多duo 亚ya 迷mi 迭die 香xiang 隐yin 来lai
希xi 塞sai 溯su 老lao 鲤li 露lu 暴bao 躁zao 皮pi 鸿hong 焰yan 尾wei 冻dong 河he 阿a 米mi
引yin 烛zhu 煌huang 浊zhuo 莱lai 门men 耀ya 骑qi 士shi 临lin 荒huang 芜wu 酒jiu 神shen 逻luo 各ge
言yan 芙fu 遥yao 魔mo 王wang 史shi 特te 锏jian 机ji 械xie 师shi 夕xi 缪miu 赛sai 思si 帕pa
赤chi 刃ren 霄xiao 陈chen 假jia 日ri 威wei 龙long 什shi 戴dai 仁ren 图tu 重chong 岳yue 令ling 年nian
林lin 望wang 左zuo 乐le 熊xiong 斩zhan 业ye 司si 霆ting 惊jing 蛰zhe 琅lang 诗shi 怀huai 百bai 炼lian
嘉jia 缇ti 笛di 推tui 进jin 之zhi 琴qin 柳liu 号hao 澄cheng 闪shan 傀kui 影ying 缄jian 萨sa 予yu
愿yuan 早zao 国guo 度du 止zhi 颂song 新xin 能neng 天tian 使shi 菲fei 梅mei 莫mo 提ti 马ma 塑su
送song 葬zang 信xin 仰yang 搅jiao 拌ban 衡heng 托tuo 电dian 弧hu 纶lun 泥ni 岩yan 弑shi 君jun 者zhe
苇wei 死si 芒mang 丰feng 珊shan 麦mai 伦lun 萝luo 响xiang 石shi 刻ke 俄e 柏bo 谬miu 因yin 嵯cuo 峨e
麒qi 麟lin 刀dao 川chuan 祥xiang 子zi 结jie 城cheng 狐hu 梓zi 截jie 镜jing 匠jiang
`;
const pinyin = new Map(readings.trim().split(/\s+/).map(pair => [pair[0], pair.slice(1)]));
const aliases: Record<string, string> = {
  艾雅法拉: '小羊 xy xiaoyang', 纯烬艾雅法拉: '奶羊 ny naiyang', 塞雷娅: '塞爹 sd saidie',
  罗比菈塔: '罗比 lb luobi', 史尔特尔: '42', 逻各斯: 'logos', 凛御银灰: '银灰 yh yinhui 异银灰',
  玛恩纳: '叔叔 ss shushu', 砾: 'ml li', '“暴躁铁皮”': '大丑 dc dachou 暴躁铁皮',
  陈: '老陈 lc laochen', 维什戴尔: 'ew wsde 维神', 赤刃明霄陈: '火陈 hc huochen 异格陈',
  假日威龙陈: '水陈 sc shuichen', 缄默德克萨斯: '异德 yd yide 德狗', 焰影苇草: '苇草 wc weicao 异苇草',
  麒麟R夜刀: '夜刀 yd yedao 怪猎夜刀', 新约能天使: '异能 新能 圣能 xnts', 能天使: '阿能 an aneng',
  凯尔希: 'kex m3', '凯尔希·思衡托': '异凯 思衡托', 伊内丝: 'yns 14', 阿斯卡纶: 'askl',
  提丰: 'tf', 塑心: 'sx 阿尔图罗', 圣约送葬人: '圣葬 sz shengzang', 斩业星熊: '异星熊 斩星熊',
  重岳: '大哥 dg dage', 丰川祥子: '祥子 大祥老师 xj', 结城理: 'p3 jcl', 信仰搅拌机: '搅拌机 帕特里奇昂',
  伊芙利特: '小火龙 xhl', 推进之王: '推王 tw', 琳琅诗怀雅: '异怀雅 水怀雅', 百炼嘉维尔: '水嘉 嘉维尔',
  诗怀雅: '大小姐 shy shihuaiya', 截云: 'jy jieyun', 镜匠: 'jj jingjiang', 莫菲丝: 'mfs mofeisi',
  '盟约·辅助干员': 'pith 辅助干员',
};
function searchIndex(name: string, charId: string, extra: string) {
  const syllables = [...name].filter(c => /[\p{L}\p{N}]/u.test(c)).map(c => pinyin.get(c) ?? c);
  return [name, charId, syllables.join(''), syllables.map(s => s[0]).join(''), Object.hasOwn(aliases,name) ? aliases[name] : '', extra].join(' ').toLowerCase();
}

function elevation(trait: string): SeasonOperatorEntry['elevation'] {
  if (/全部位|可以放置于远程位/.test(trait)) return 'both';
  const branch = trait.match(/描述\s+(\S+)/)?.[1] ?? '';
  return /^(速射手|秘术师|驭械术师|护佑者|行医|炮手|凝滞师|本源术师|链愈师|猎手|扩散术师|散射手|投掷手|炼金师|战术家|攻城手|群愈师|链术师|神射手|阵法术师|守望者|削弱者|回环射手|巫役|中坚术师|疗养师|医师|重射手|吟游者)$/.test(branch) ? 'high' : 'ground';
}

const abilities: Record<string, { skills: {name: string}[]; trait: string[] }> = reference.abilities;
const baselineOperators: SeasonOperatorEntry[] = PACT_OPERATORS.map(op => {
  const ability = abilities[op.name.replace(/[“”]/g, '')];
  return {
    name: op.name, charId: op.charId, tier: op.tier, tierRoman: romanTiers[op.tier - 1], price: op.price,
    covenants: op.bonds, defaultSkill: Math.max(1, Math.min(3, op.skillIndex)) as 1 | 2 | 3,
    skillNames: ability?.skills.map(s => s.name) ?? [], elevation: elevation(ability?.trait.join(' ') ?? ''),
    normal: op.normalDesc, elite: op.eliteDesc, triggerLabel: op.triggerLabel, searchKeys: '',
  };
});
const assistOperators: SeasonOperatorEntry[] = ASSIST_OPERATORS.map(([name, charId, tier, covenant, elevation]) => ({
  name, charId, tier, tierRoman: romanTiers[tier - 1], price: tier, covenants: [covenant], elevation,
  isAssist: true, defaultSkill: 3, skillNames: abilities[name]?.skills.map(s => s.name) ?? [],
  normal: '自选外援（V/VI阶自选编队可用）：无专属卫戍特质，按自身势力归属核心盟约或协防干员。',
  elite: '精锐状态仅提升基础属性与技能等级，无专属卫戍特质。', triggerLabel: '自选外援', searchKeys: '',
}));
const baselineEquips: SeasonEquipEntry[] = PACT_WEAPONS.map(w => {
  const recipe = TRANSFER_ITEM_RECIPES.find(r => r.baseEquipmentName === w.name);
  return {
    id: w.id, trapId: w.trapId, name: w.name, tier: w.tier, price: w.price, normalDesc: w.normalDesc, eliteDesc: w.eliteDesc,
    category: w.canGiveBond || w.giveBond ? '转职装备' : '核心装备', covenant: w.giveBond || undefined,
    recipeText: recipe && `变形同构体 + ${recipe.baseEquipmentName} → ${recipe.targetCovenant}转职。\n${recipe.tacticalNote}`,
  };
});
function mergeEntries<T extends {id: string}>(base: readonly T[], overlay: readonly T[] = []): T[] {
  return structuredClone([...new Map([...base, ...overlay].map(item => [item.id, item])).values()]);
}
export function buildSeasonCatalog(patch: SeasonDataPatch | null = {}): SeasonCatalog {
  const p = patch ?? {};
  const byName = new Map([...baselineOperators, ...assistOperators].map(op => [op.name, op]));
  for (const [key, update] of Object.entries(p.operators ?? {})) {
    const previous = byName.get(key);
    const name = update.name ?? previous?.name ?? key;
    const tier = update.tier ?? previous?.tier ?? 1;
    if (name !== key) byName.delete(key);
    byName.set(name, {
      charId: '', price: 0, covenants: [], defaultSkill: 1, skillNames: [], normal: '', elite: '', triggerLabel: '',
      elevation: 'both', searchKeys: '', ...previous, ...update, name, tier,
      tierRoman: update.tierRoman ?? romanTiers[tier - 1],
    });
  }
  const retired = new Set(p.retiredOperators);
  const operators = Array.from(byName.values(), op => ({
    ...op, covenants: [...op.covenants], skillNames: [...op.skillNames], searchKeys: searchIndex(op.name, op.charId, op.searchKeys),
    retired: retired.has(op.name) || retired.has(op.charId) || op.retired,
  }));
  return {
    seasonId: p.seasonId ?? CURRENT_SEASON_ID, seasonLabel: p.seasonLabel ?? SEQUENCE_OPTIONS[0].seasonLabel,
    coreCovenants: [...ALL_CORE_COVENANT_NAMES], subCovenants: [...ALL_SUB_COVENANT_NAMES],
    bondIdToCovenant: {...Object.fromEntries(PACT_COVENANTS.map(c => [c.id, c.name])), ...p.bondIdToCovenant},
    charIdToOperator: {...Object.fromEntries(operators.filter(op => op.charId).map(op => [op.charId, op.name])), ...p.charIdToOperator},
    covenantThresholds: {...Object.fromEntries(PACT_COVENANTS.map(c => [c.name, c.activeCount])), ...p.covenantThresholds},
    operators, operatorByName: new Map(operators.map(op => [op.name, op])),
    equips: mergeEntries(baselineEquips, p.equips), strategists: mergeEntries<SeasonStrategistEntry>(PACT_STRATEGIES, p.strategists),
    maps: officialBattlefields.battlefields.map(map => structuredClone({
      ...map,
      isBossArena: true,
      tiles: map.tiles as TileKind[][],
      midTiles: map.midTiles as TileKind[][],
      tileFeatures: map.tileFeatures as unknown as Record<string, OfficialTileFeature>,
      midTileFeatures: map.midTileFeatures as unknown as Record<string, OfficialTileFeature>,
      imageWidth: officialBattlefields.imageWidth,
      imageHeight: officialBattlefields.imageHeight,
      boardQuad: (map.boardQuad ?? officialBattlefields.boardQuad) as unknown as BoardQuad,
      midBoardQuad: (map.midBoardQuad ?? map.boardQuad ?? officialBattlefields.boardQuad) as unknown as BoardQuad,
    })),
  };
}

let active: SeasonCatalog;
let patchKey = 'null';
const listeners = new Set<() => void>();
type JsonObject = Record<string, unknown>;
const object = (v: unknown): v is JsonObject => !!v && typeof v === 'object' && !Array.isArray(v);
const string = (v: unknown) => typeof v === 'string';
const strings = (v: unknown) => Array.isArray(v) && v.every(string);
const integer = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const tier = (v: unknown) => integer(v) && Number(v) >= 1 && Number(v) <= 6;
const dictionary = (v: unknown, valid: (v: unknown) => boolean) => object(v) && Object.values(v).every(valid);
function validPatch(v: unknown): v is SeasonDataPatch {
  if (!object(v)) return false;
  const optional = (o: JsonObject, k: string, test: (v: unknown) => boolean) => o[k] === undefined || test(o[k]);
  const operator = (o: unknown) => object(o)
    && ['name','charId','normal','elite','triggerLabel','searchKeys'].every(k => optional(o,k,string))
    && ['skillNames','covenants'].every(k => optional(o,k,strings))
    && optional(o,'price',integer) && optional(o,'tier',tier) && optional(o,'tierRoman',r => romanTiers.some(t => t === r))
    && optional(o,'defaultSkill',s => [1,2,3].some(n => n === s)) && optional(o,'retired',r => typeof r === 'boolean')
    && optional(o,'isAssist',v => typeof v === 'boolean')
    && optional(o,'elevation',e => ['ground','high','both'].some(t => t === e));
  const equip = (e: unknown) => object(e) && ['id','name','trapId','normalDesc','eliteDesc'].every(k => string(e[k]))
    && integer(e.price) && tier(e.tier) && (e.category === '转职装备' || e.category === '核心装备')
    && optional(e,'covenant',string) && optional(e,'recipeText',string);
  const strategist = (s: unknown) => object(s) && ['id','name','title','bandType','effect','image'].every(k => string(s[k])) && strings(s.relateBonds);
  return ['seasonId','seasonLabel'].every(k => optional(v,k,string))
    && ['bondIdToCovenant','charIdToOperator'].every(k => optional(v,k,d => dictionary(d,string)))
    && optional(v,'covenantThresholds',d => dictionary(d,integer)) && optional(v,'operators',d => dictionary(d,operator))
    && optional(v,'retiredOperators',strings) && optional(v,'equips',a => Array.isArray(a) && a.every(equip))
    && optional(v,'strategists',a => Array.isArray(a) && a.every(strategist));
}
export function getActiveSeasonCatalog() { return active ??= buildSeasonCatalog(); }
export function applyRuntimeSeasonPatch(activeData: Record<string, unknown> | null | undefined): SeasonCatalog {
  const patch = activeData?.seasonPatch;
  if (patch != null && !validPatch(patch)) return getActiveSeasonCatalog();
  const key = JSON.stringify(patch ?? null);
  if (key !== patchKey) {
    active = buildSeasonCatalog(patch as SeasonDataPatch | undefined);
    patchKey = key;
    for (const listener of listeners) listener();
  }
  return getActiveSeasonCatalog();
}
export function subscribeSeasonCatalog(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

type UpdateSnapshot = {activeData: Record<string, unknown> | null};
export function connectSeasonCatalog(bridge: {
  getState(): Promise<UpdateSnapshot>;
  onState(callback: (state: UpdateSnapshot) => void): () => void;
}) {
  let awaitingInitial = true;
  const unsubscribe = bridge.onState(state => {
    awaitingInitial = false;
    applyRuntimeSeasonPatch(state.activeData);
  });
  void bridge.getState().then(state => {
    if (awaitingInitial) applyRuntimeSeasonPatch(state.activeData);
  }).catch(() => {});
  return () => { awaitingInitial = false; unsubscribe(); };
}
