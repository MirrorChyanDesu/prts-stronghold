import { getPrimaryOperatorAvatar } from '../data/prtsAvatars';
import {
  getActiveSeasonCatalog,
  romanTiers,
  type BoardQuad,
  type SeasonCatalog,
} from '../data/seasonCatalog';
import { resolveEquipIconIndex } from './EquipIcon';
import atlasMeta from './equipPortraits.json';
import { resolveLineupImageUrl } from './lineupImageStore';
import {
  filterDisplayAlliances,
  formatUnitEliteLabel,
  formatUnitModuleLabel,
  getAssistOnlyAllianceNames,
  getDefaultCardCovenantNames,
  isActivatedAlliance,
  isTileDeployable,
  recomputeDerivedRounds,
  resolveEffectiveBanPolicy,
  terminalAllianceStageId,
  type WorkshopDirection,
  type WorkshopLineup,
  type WorkshopRound,
  type WorkshopStage,
} from './lineupWorkshopModel';
import { getConfiguredWorkshopMaps } from './WorkshopMapPreview';

export type InfographicPaceMode = 'compact' | 'full';

export interface InfographicRenderOptions {
  paceMode?: InfographicPaceMode;
  includeMap?: boolean;
  selectedMapId?: string;
  showWarningBar?: boolean;
  customWarningText?: string;
}

export interface RenderedInfographicResult {
  pngBlob: Blob;
  previewDataUrl: string;
  storageDataUrl: string;
  width: number;
  height: number;
  pixelRatio: number;
  usedSafeVectorFallback: boolean;
}

export interface StageDiffInfo {
  added: ReadonlySet<string>;
  removed: readonly string[];
}

export interface MatchedEquipmentItem {
  name: string;
  iconName: string;
  iconIndex?: number;
  trapId?: string;
}

export interface CompactPaceMilestone {
  roundLabel: string;
  levelLabel: string;
  isLevelUp: boolean;
  action: string;
}

const TIER_COLORS: readonly string[] = [
  '#94a3b8', // I
  '#34d399', // II
  '#38bdf8', // III
  '#c084fc', // IV
  '#facc15', // V
  '#fb7185', // VI
];

const LOGICAL_WIDTH = 1240;
const EXPORT_PIXEL_RATIO = 2;
const PADDING_X = 40;
const CONTENT_WIDTH = LOGICAL_WIDTH - PADDING_X * 2;
const FONT_FAMILY = '"MiSans", -apple-system, BlinkMacSystemFont, "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei UI", sans-serif';
const STORAGE_MAX_WIDTH = 1600;
const STORAGE_TARGET_BYTES = 650_000;

const INTERNAL_PREFIX_RE = /(?:【推导】|\[推导\]|（推导）|\(推导\))\s*/g;
const PREP_WARNING_RE = /(?:切忌|千万别|千万不|严禁|错题本|翻车|禁给|不要把|不要给|别急着|避坑|纠错|卸模组|下掉模组|拆模组|开局前|进图前|局外(?:带|切|换|卸)|卡普通)/;
const STAGE_PREFIX_RE = /^(?:\d+\s*[·.、]\s*\d+\s*[-~～至]\s*\d+\s*回合[^：:·\n]{0,28}\s*[·：:]\s*|(?:阶段\s*\d+|第\s*\d+\s*阶段)\s*[·：:]\s*)/;
const NO_LINE_START_RE = /^[」』）】》〉〕〗｝\])）,，.。;；:：!！?？、…·—～~%‰°℃]$/;
const NO_LINE_END_RE = /^[「『（【《〈〔〖｛\[(“‘]$/;
const WRAP_TOKEN_RE = /[A-Za-z0-9]+(?:[._'%+\-/:][A-Za-z0-9]+)*%?|./gu;

export function cleanMd(text: string): string {
  return text
    .replace(/\[([^\]\n]+)\]\(https?:\/\/[^)\s]+\)/g, '$1')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
    .replace(/__([^_\n]+?)__/g, '$1')
    .replace(/`([^`\n]+?)`/g, '$1')
    .replace(/~~([^~\n]+?)~~/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/[（(][^（）()]*\bFireShot\b[^（）()]*[）)]/gi, '')
    .replace(/\bFireShot\s*[\d/、,\s-]*(?:[（(][^（）()]*[）)])?\s*/gi, '')
    .trim();
}

function formatLocalDateYmd(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const DEFAULT_BOARD_QUAD: BoardQuad = [
  [225, 134],
  [798, 134],
  [855, 326],
  [182, 326],
];

const EQUIP_ALIAS_TO_ICON: Readonly<Record<string, string>> = {
  红色注射器: '浓缩嗅盐',
  红针: '浓缩嗅盐',
  注射器: '浓缩嗅盐',
  无线电对讲机: '简易通讯机',
  对讲机: '简易通讯机',
  博士玩偶: '精打细算玩偶',
  阿米娅玩偶: '见钱眼开玩偶',
  变形同构体: '变形同构体',
  同构体: '变形同构体',
  不屈弹射器: '不屈弹射器',
  弹射器: '不屈弹射器',
  维式重锤: '维式重锤',
  重锤: '维式重锤',
  精准狙击镜: '精准狙击镜',
  狙击镜: '精准狙击镜',
  灵巧涡轮手套: '灵巧涡轮手套',
  涡轮手套: '灵巧涡轮手套',
  炎国短刀: '炎国短刀',
  短刀: '炎国短刀',
  谢拉格不融冰: '谢拉格不融冰',
  不融冰: '谢拉格不融冰',
  乌萨斯呼吸器: '乌萨斯呼吸器',
  呼吸器: '乌萨斯呼吸器',
};

function safeSlug(raw: string): string {
  const cleaned = stripInternalPrefixes(raw).replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '');
  return (cleaned || 'prts-lineup').slice(0, 48).replace(/-+$/g, '') || 'prts-lineup';
}

export function buildInfographicFilename(title: string): string {
  return `${safeSlug(title)}-一图流攻略.png`;
}

export function stripInternalPrefixes(text: string): string {
  return text.replace(INTERNAL_PREFIX_RE, '').replace(/\n{3,}/g, '\n\n').trim();
}

export function normalizeDisplayPunctuation(text: string): string {
  return text
    .replace(/\s+([，,。；;：:！!？?、）】》」』])/g, '$1')
    .replace(/([（【《「『])\s+/g, '$1')
    .replace(/[！!。．?？,，、；;]+([；;])/g, '$1')
    .replace(/([；;])[！!。．?？,，、；;]+/g, '$1')
    .replace(/[，,、]+([。！？!?])/g, '$1')
    .replace(/([。！？!?])[，,、]+/g, '$1')
    .replace(/([。，、；：])\1+/g, '$1')
    .replace(/！{2,}/g, '！')
    .replace(/？{2,}/g, '？');
}

function cleanDisplayText(text: string): string {
  return normalizeDisplayPunctuation(cleanMd(stripInternalPrefixes(text)));
}

interface PrepWarningCandidate {
  text: string;
  isStructured: boolean;
  opName: string;
  topics: Set<string>;
}

function detectPrepWarningTopics(text: string): Set<string> {
  const topics = new Set<string>();
  if (/(?:卸模组|下掉模组|拆模组|不带模组|带[XYZΔ]模)/i.test(text)) topics.add('module');
  if (/(?:卡普通|不要精锐|不精锐|精锐)/.test(text)) topics.add('elite');
  if (/(?:带\s*[123]\s*技能|[123]\s*技能)/.test(text)) topics.add('skill');
  if (/(?:绑定|别给|禁给|不要给|装备|注射器|红针|弹射器|重锤|对讲机|手套|狙击镜|短刀|不融冰|呼吸器)/.test(text)) {
    topics.add('equip');
  }
  return topics;
}

function detectPrepWarningOperator(text: string, sortedOpNames: readonly string[]): string {
  const prefixMatch = /^([^\s：:，,、]{1,10})\s*[：:]/.exec(text);
  if (prefixMatch && sortedOpNames.includes(prefixMatch[1])) {
    return prefixMatch[1];
  }
  for (const name of sortedOpNames) {
    if (text.includes(name)) return name;
  }
  return '';
}

function normalizeWarningKey(text: string): string {
  return text
    .replace(/下掉模组|拆模组/g, '卸模组')
    .replace(/[\s，,。；;：:！!？?、·\-—()（）【】[\]]+/g, '')
    .toLowerCase();
}

export function extractPrepWarning(
  lineup: Pick<WorkshopLineup, 'stages' | 'summary' | 'strategistNote'>
): string {
  const opNames = [...new Set(lineup.stages.flatMap(s => s.units.map(u => u.opId)).filter(Boolean))]
    .sort((a, b) => b.length - a.length);
  const candidates: PrepWarningCandidate[] = [];
  const pushCandidate = (rawText: string, isStructured: boolean, explicitOp = '') => {
    const text = rawText.replace(/[。；;！!？?，,、]+$/g, '').trim();
    if (!text) return;
    const opName = explicitOp || detectPrepWarningOperator(text, opNames);
    candidates.push({
      text,
      isStructured,
      opName,
      topics: detectPrepWarningTopics(text),
    });
  };

  const seenUnitKeys = new Set<string>();
  for (const stage of lineup.stages) {
    for (const u of stage.units) {
      const modLabel = formatUnitModuleLabel(u.module);
      const eliteLabel = formatUnitEliteLabel(u.elite);
      if (!modLabel && !eliteLabel) continue;
      const key = `${u.opId}:${modLabel}:${eliteLabel}:${u.skill}`;
      if (seenUnitKeys.has(key)) continue;
      seenUnitKeys.add(key);
      const skillText = u.skill ? `带${u.skill}技能` : '';
      const details = [modLabel, eliteLabel, skillText].filter(Boolean).join('、');
      if (details) pushCandidate(`${u.opId}：${details}`, true, u.opId);
    }
  }
  const collect = (raw?: string, opPrefix?: string) => {
    if (!raw) return;
    const cleaned = cleanDisplayText(raw);
    for (const part of cleaned.split(/[\n。；;!！]+/)) {
      // 严禁剥离行首数字，仅剥离行首项目符号，避免把「2技能」砍成「技能」
      const sentence = part.replace(/^[•·\-*\s]+/, '').trim();
      if (!sentence || sentence.length < 4 || sentence.length > 64) continue;
      if (!PREP_WARNING_RE.test(sentence)) continue;
      if (opPrefix && !sentence.includes(opPrefix)) {
        pushCandidate(`${opPrefix}：${sentence}`, false, opPrefix);
      } else {
        pushCandidate(sentence, false, opPrefix || '');
      }
    }
  };
  collect(lineup.stages[0]?.stageNote);
  collect(lineup.summary.build);
  collect(lineup.strategistNote);
  collect(lineup.stages[0]?.gearNote);
  collect(lineup.summary.gear);
  for (const stage of lineup.stages) {
    for (const u of stage.units) {
      if (u.note && PREP_WARNING_RE.test(u.note)) {
        collect(u.note, u.opId);
      }
    }
  }

  // Semantic deduplication: collapse repeated notes targeting the same operator & prep topic,
  // keeping the single most informative entry per (operator, topic-group).
  const deduped: PrepWarningCandidate[] = [];
  const scoreCandidate = (c: PrepWarningCandidate) =>
    c.topics.size * 100 + (c.isStructured ? 25 : 0) + Math.min(c.text.length, 48);

  for (const cand of candidates) {
    const candKey = normalizeWarningKey(cand.text);
    const dupIdx = deduped.findIndex(existing => {
      const exKey = normalizeWarningKey(existing.text);
      if (exKey === candKey) return true;
      if (cand.opName && existing.opName === cand.opName) {
        if (cand.topics.size > 0 && existing.topics.size > 0) {
          for (const t of cand.topics) {
            if (existing.topics.has(t)) return true;
          }
        }
        if (exKey.includes(candKey) || candKey.includes(exKey)) return true;
      }
      if (!cand.opName && !existing.opName) {
        if (exKey.includes(candKey) || candKey.includes(exKey)) return true;
      }
      return false;
    });
    if (dupIdx === -1) {
      deduped.push(cand);
    } else if (scoreCandidate(cand) > scoreCandidate(deduped[dupIdx])) {
      deduped[dupIdx] = cand;
    }
  }

  return normalizeDisplayPunctuation(deduped.slice(0, 3).map(c => c.text).join('；'));
}

export function computeStageDiffs(stages: readonly WorkshopStage[]): StageDiffInfo[] {
  return stages.map((stage, idx) => {
    if (idx === 0) {
      return { added: new Set<string>(), removed: [] };
    }
    const prevIds = new Set(stages[idx - 1].units.map(u => u.opId));
    const currIds = new Set(stage.units.map(u => u.opId));
    const added = new Set(stage.units.filter(u => !prevIds.has(u.opId)).map(u => u.opId));
    const removed = [...new Set(stages[idx - 1].units.filter(u => !currIds.has(u.opId)).map(u => u.opId))];
    return { added, removed };
  });
}

export function matchCoreEquipments(
  lineup: Pick<WorkshopLineup, 'summary' | 'stages'>,
  catalog = getActiveSeasonCatalog()
): MatchedEquipmentItem[] {
  const equipByName = new Map(catalog.equips.map(e => [e.name, e]));
  const atlasNames = atlasMeta.names as string[];
  const explicitUnitEquips = lineup.stages.flatMap(s => s.units.flatMap(u => u.equips));
  const corpus = [
    lineup.summary.gear,
    ...lineup.stages.map(s => s.gearNote),
    ...lineup.stages.flatMap(s => s.units.map(u => `${u.equips.join(' ')} ${u.note}`)),
    lineup.summary.build,
  ].join('\n');

  const results: MatchedEquipmentItem[] = [];
  const byEntityKey = new Map<string, MatchedEquipmentItem>();
  const byIconIndex = new Map<number, MatchedEquipmentItem>();
  const addMatch = (rawDisplayName: string, iconTargetName: string) => {
    const cleanDisplay = rawDisplayName.replace(/★$/, '').trim();
    if (!cleanDisplay) return;
    const cleanTarget = iconTargetName.replace(/★$/, '').trim() || cleanDisplay;
    const canonicalEquip = equipByName.get(cleanTarget) ?? equipByName.get(cleanDisplay);
    const trapId = canonicalEquip?.trapId;
    const resolvedIconName = canonicalEquip?.name ?? cleanTarget;
    const iconIndex = resolveEquipIconIndex(trapId, resolvedIconName) ?? resolveEquipIconIndex(undefined, cleanDisplay);
    // 简称（如 弹射器 / 短刀 / 重锤）直接归一化为规范装备全称；
    // 保留惯用别称（如 红针 / 无线电对讲机），若同实体又命中规范全称则自动升级为规范全称。
    const preferredName =
      canonicalEquip && canonicalEquip.name.includes(cleanDisplay)
        ? canonicalEquip.name
        : cleanDisplay;
    const isPreferredCanonical = Boolean(canonicalEquip && preferredName === canonicalEquip.name);
    const entityKey = trapId
      ? `trap:${trapId}`
      : iconIndex !== undefined
        ? `idx:${iconIndex}`
        : `name:${resolvedIconName}`;

    const existing = byEntityKey.get(entityKey) ?? (iconIndex !== undefined ? byIconIndex.get(iconIndex) : undefined);
    if (existing) {
      const existingIsCanonical = equipByName.has(existing.name);
      if (
        (isPreferredCanonical && !existingIsCanonical)
        || (isPreferredCanonical === existingIsCanonical && preferredName.length > existing.name.length)
      ) {
        existing.name = preferredName;
      }
      if (!existing.trapId && trapId) existing.trapId = trapId;
      if (existing.iconIndex === undefined && iconIndex !== undefined) existing.iconIndex = iconIndex;
      byEntityKey.set(entityKey, existing);
      if (iconIndex !== undefined) byIconIndex.set(iconIndex, existing);
      return;
    }

    const item: MatchedEquipmentItem = {
      name: preferredName,
      iconName: resolvedIconName,
      iconIndex,
      ...(trapId ? { trapId } : {}),
    };
    byEntityKey.set(entityKey, item);
    if (iconIndex !== undefined) byIconIndex.set(iconIndex, item);
    results.push(item);
  };

  for (const eq of explicitUnitEquips) {
    const clean = eq.replace(/★$/, '').trim();
    if (!clean) continue;
    const mapped = EQUIP_ALIAS_TO_ICON[clean] ?? clean;
    addMatch(clean, mapped);
  }

  const candidateTerms = new Map<string, string>();
  for (const e of catalog.equips) candidateTerms.set(e.name, e.name);
  for (const name of atlasNames) {
    if (name.length >= 3 && !candidateTerms.has(name)) candidateTerms.set(name, name);
  }
  for (const [alias, target] of Object.entries(EQUIP_ALIAS_TO_ICON)) {
    candidateTerms.set(alias, target);
  }

  const sortedTerms = [...candidateTerms.entries()].sort((a, b) => b[0].length - a[0].length);
  let remainingCorpus = corpus;
  for (const [term, iconTarget] of sortedTerms) {
    if (term.length < 2) continue;
    if (remainingCorpus.includes(term)) {
      addMatch(term, iconTarget);
      remainingCorpus = remainingCorpus.split(term).join(' ');
    }
  }
  return results.slice(0, 8);
}

export function buildCompactPaceMilestones(rounds: readonly WorkshopRound[]): CompactPaceMilestone[] {
  const ordered = [...rounds].sort((a, b) => a.round - b.round);
  if (ordered.length === 0) return [];
  const groups: WorkshopRound[][] = [];
  for (const r of ordered) {
    const prev = groups.at(-1);
    if (prev && prev[0].level === r.level) {
      prev.push(r);
    } else {
      groups.push([r]);
    }
  }

  return groups.map((group, idx) => {
    const first = group[0];
    const last = group[group.length - 1];
    const roundLabel = first.round === last.round ? `R${first.round}` : `R${first.round}–R${last.round}`;
    const prevLevel = idx > 0 ? groups[idx - 1][0].level : first.level;
    const isLevelUp = idx > 0 && first.level > prevLevel;
    const levelLabel = isLevelUp ? `${prevLevel}→${first.level}本` : idx === 0 ? `开局 ${first.level}本` : `停 ${first.level}本`;

    const actions: string[] = [];
    for (const r of group) {
      const cleaned = cleanDisplayText(r.instruction).replace(/[。；;！!？?，,、]+$/g, '').trim();
      if (cleaned && !actions.some(a => a === cleaned || (cleaned.length >= 6 && a.includes(cleaned)))) {
        actions.push(cleaned);
      }
    }
    return {
      roundLabel,
      levelLabel,
      isLevelUp,
      action: normalizeDisplayPunctuation(actions.slice(0, 2).join('；')) || `保持 ${first.level} 本按节奏发育`,
    };
  });
}

function splitLongTokenByWidth(
  ctx: Pick<CanvasRenderingContext2D, 'measureText'>,
  token: string,
  maxWidth: number,
): string[] {
  const chars = [...token];
  const chunks: string[] = [];
  let buf = '';
  for (const ch of chars) {
    if (buf && ctx.measureText(buf + ch).width > maxWidth) {
      chunks.push(buf);
      buf = ch;
    } else {
      buf += ch;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

export function wrapTextAll(
  ctx: Pick<CanvasRenderingContext2D, 'measureText'>,
  text: string,
  maxWidth: number,
): string[] {
  const normalized = cleanDisplayText(text).replace(/\r/g, '');
  const paragraphs = normalized.split('\n').map(s => s.trim()).filter(Boolean);
  if (paragraphs.length === 0) return [];
  const lines: string[] = [];

  for (const rawPara of paragraphs) {
    const para = rawPara.replace(/^[，,、；;：:。！？!?]+/, '').trim();
    if (!para) continue;
    const rawTokens = para.match(WRAP_TOKEN_RE) ?? [...para];
    const tokens: string[] = [];
    for (const tok of rawTokens) {
      if (tok.length > 1 && ctx.measureText(tok).width > maxWidth) {
        tokens.push(...splitLongTokenByWidth(ctx, tok, maxWidth));
      } else {
        tokens.push(tok);
      }
    }

    const paraLines: string[] = [];
    let lineTokens: string[] = [];
    let current = '';

    for (const tok of tokens) {
      if (!current && tok === ' ') continue;
      if (!current && NO_LINE_START_RE.test(tok)) {
        if (paraLines.length > 0) {
          paraLines[paraLines.length - 1] += tok;
        }
        continue;
      }
      const test = current + tok;
      if (ctx.measureText(test).width > maxWidth && current) {
        if (NO_LINE_START_RE.test(tok)) {
          // 避头点处理：右引号/右括号/标点（含连续多个如 ）！/」；）不孤立出现在行首，连同前一个正文词元一并带到下行
          let cut = lineTokens.length;
          while (cut > 0 && NO_LINE_START_RE.test(lineTokens[cut - 1])) {
            cut -= 1;
          }
          if (cut > 1) {
            cut -= 1; // 带上紧邻标点前的 1 个正文词元
            while (cut > 1 && NO_LINE_END_RE.test(lineTokens[cut - 1])) {
              cut -= 1; // 避免把孤立左括号/左引号留在上一行行尾
            }
            const carriedTokens = lineTokens.slice(cut);
            const prevTokens = lineTokens.slice(0, cut);
            const prevLine = prevTokens.join('').trimEnd();
            const nextRun = carriedTokens.join('') + tok;
            if (prevLine && ctx.measureText(nextRun).width <= maxWidth) {
              paraLines.push(prevLine);
              lineTokens = [...carriedTokens, tok];
              current = nextRun;
              continue;
            }
          }
          // 极端情况：无法借字时宁可附在本行尾，也绝不让右括号/标点孤立占行首
          lineTokens.push(tok);
          current = lineTokens.join('');
          continue;
        }

        // 避尾点处理：行尾孤立左括号/左引号随下个词元一并换行
        if (lineTokens.length > 1 && NO_LINE_END_RE.test(lineTokens[lineTokens.length - 1])) {
          const carriedOpen = lineTokens.pop()!;
          const prevLine = lineTokens.join('').trimEnd();
          if (prevLine && ctx.measureText(carriedOpen + tok).width <= maxWidth) {
            paraLines.push(prevLine);
            lineTokens = [carriedOpen, tok];
            current = carriedOpen + tok;
            continue;
          }
          lineTokens.push(carriedOpen);
        }

        paraLines.push(current.trimEnd());
        if (tok === ' ') {
          lineTokens = [];
          current = '';
        } else {
          lineTokens = [tok];
          current = tok;
        }
      } else {
        lineTokens.push(tok);
        current = test;
      }
    }
    if (current.trim()) paraLines.push(current.trimEnd());

    // 尾行单字孤儿均衡：若最后一行剥离尾部标点后仅剩单个汉字（如「器」「唤」），从上一行末尾顺移 1 个正文词元凑齐至少 2 字
    if (paraLines.length >= 2) {
      const last = paraLines[paraLines.length - 1];
      const lastCore = last.replace(/[」』）】》〉〕〗｝\])）,，.。;；:：!！?？、…·—～~%‰°℃]+$/g, '');
      if (/^[\u4e00-\u9fff]$/.test(lastCore)) {
        const prev = paraLines[paraLines.length - 2];
        const prevTokens = prev.match(WRAP_TOKEN_RE) ?? [...prev];
        if (prevTokens.length >= 4) {
          let cut = prevTokens.length - 1;
          while (cut > 2 && NO_LINE_START_RE.test(prevTokens[cut])) {
            cut -= 1;
          }
          while (cut > 2 && NO_LINE_END_RE.test(prevTokens[cut - 1])) {
            cut -= 1;
          }
          const moved = prevTokens.slice(cut).join('');
          const nextPrev = prevTokens.slice(0, cut).join('').trimEnd();
          const nextLast = moved + last;
          if (
            nextPrev.length >= 2 &&
            nextLast.length >= 2 &&
            !NO_LINE_START_RE.test(nextLast[0]) &&
            !NO_LINE_END_RE.test(nextPrev[nextPrev.length - 1]) &&
            ctx.measureText(nextLast).width <= maxWidth
          ) {
            paraLines[paraLines.length - 2] = nextPrev;
            paraLines[paraLines.length - 1] = nextLast;
          }
        }
      }
    }

    lines.push(...paraLines);
  }
  return lines;
}

function buildUnitCardSubText(
  u: WorkshopStage['units'][number],
  covLine: string,
): string {
  const skillText = u.skill ? `${u.skill}技能` : '';
  const modText = formatUnitModuleLabel(u.module);
  const eliteText = formatUnitEliteLabel(u.elite);
  const existingTags = new Set([skillText, modText, eliteText].filter(Boolean));
  const seen = new Set<string>();
  const parts: string[] = [];
  const pushUnique = (raw: string) => {
    const t = raw.trim();
    if (!t) return;
    const norm = t.replace(/\s+/g, '');
    if (seen.has(norm)) return;
    seen.add(norm);
    parts.push(t);
  };

  if (skillText) pushUnique(skillText);
  if (modText) pushUnique(modText);
  if (eliteText) pushUnique(eliteText);

  if (u.equips.length > 0) {
    const eqStr = u.equips.map(e => cleanDisplayText(e)).filter(Boolean).join('、');
    if (eqStr) pushUnique(eqStr);
  } else if (u.note) {
    const cleanedNote = cleanDisplayText(u.note);
    const rawSegs = cleanedNote.split(/[\n·|｜]+/).map(s => s.trim()).filter(Boolean);
    for (const seg of rawSegs) {
      let s = seg;
      if (skillText) {
        s = s
          .replace(new RegExp(`^(?:带\\s*)?${u.skill}\\s*技能(?:\\s*[，,、/·]\\s*|$)`), '')
          .replace(new RegExp(`([，,、/·])\\s*(?:带\\s*)?${u.skill}\\s*技能(?=[，,、/·]|\\s|$)`, 'g'), '')
          .replace(new RegExp(`(?:^|\\s+)(?:带\\s*)?${u.skill}\\s*技能(?=\\s|$)`, 'g'), '')
          .replace(/^[，,、/·\s]+|[，,、/·\s]+$/g, '')
          .replace(/\s+([，,。；;：:！!？?、])/g, '$1')
          .trim();
      }
      const onlySkillMatch = /^(?:带\s*)?([123])\s*技能$/.exec(s);
      if (onlySkillMatch) {
        const canonical = `${onlySkillMatch[1]}技能`;
        if (seen.has(canonical)) continue;
        s = canonical;
      }
      if (!s || existingTags.has(s)) continue;
      pushUnique(s);
    }
  }

  return parts.join(' · ') || (covLine ? '' : '常规配装');
}

function formatCoreGearSummary(
  rawGear: string,
  stages: readonly WorkshopStage[],
  catalog: SeasonCatalog,
): string {
  const cleanedRaw = cleanDisplayText(rawGear);
  const stageNames = stages.map(s => s.name.trim()).filter(Boolean).sort((a, b) => b.length - a.length);
  const stageOpNames = new Set(stages.flatMap(s => s.units.map(u => u.opId)));
  const coreOpNames = new Set(stages.flatMap(s => s.units.filter(u => u.isCore).map(u => u.opId)));
  const normKey = (s: string) => s.replace(/[\s，,。；;：:！!？?、·\-—()（）【】[\]]+/g, '').toLowerCase();
  const stageGearNotesNorm = stages
    .map(s => cleanDisplayText(s.gearNote))
    .filter(Boolean)
    .flatMap(note => [note, ...note.split(/\n+/)])
    .map(normKey)
    .filter(k => k.length >= 4);
  const isDupOfStageGearNote = (line: string): boolean => {
    const k = normKey(line);
    if (k.length < 4) return false;
    return stageGearNotesNorm.some(sn => sn === k || (k.length >= 6 && sn.includes(k)));
  };
  const cardEquipByOp = new Map<string, Set<string>>();
  for (const s of stages) {
    for (const u of s.units) {
      const set = cardEquipByOp.get(u.opId) ?? new Set<string>();
      for (const eq of u.equips) {
        const cleanEq = cleanDisplayText(eq);
        if (cleanEq) set.add(cleanEq);
      }
      cardEquipByOp.set(u.opId, set);
    }
  }

  const stripStagePrefix = (line: string): string => {
    let out = line.trim();
    for (const sName of stageNames) {
      if (out.startsWith(sName)) {
        const rest = out.slice(sName.length).replace(/^\s*[·：:]\s*/, '').trim();
        if (rest && rest !== out) {
          out = rest;
          break;
        }
      }
    }
    return out.replace(STAGE_PREFIX_RE, '').trim();
  };

  const globalLines: string[] = [];
  const seenGlobalNorm = new Set<string>();
  const opGearMap = new Map<string, string[]>();
  let skippedStageDupCount = 0;

  for (const rawLine of cleanedRaw.split('\n')) {
    const line = stripStagePrefix(rawLine);
    if (!line) continue;
    if (isDupOfStageGearNote(line)) {
      skippedStageDupCount += 1;
      continue;
    }
    const opMatch = /^([^：:\n]{1,12})[：:]\s*(.+)$/.exec(line);
    if (opMatch) {
      const opName = opMatch[1].trim();
      const desc = opMatch[2].trim();
      const isKnownOp = stageOpNames.has(opName) || catalog.operatorByName.has(opName);
      if (isKnownOp && desc) {
        const bucket = opGearMap.get(opName) ?? [];
        const items = desc.split(/[、，,·/]+/).map(x => x.trim()).filter(Boolean);
        if (items.length > 1 && items.every(x => x.length <= 14)) {
          for (const item of items) {
            if (!bucket.includes(item)) bucket.push(item);
          }
        } else if (!bucket.includes(desc)) {
          bucket.push(desc);
        }
        opGearMap.set(opName, bucket);
        continue;
      }
    }
    const lineNorm = normKey(line);
    if (!lineNorm || seenGlobalNorm.has(lineNorm)) continue;
    if (lineNorm.length >= 8 && [...seenGlobalNorm].some(existing => existing.includes(lineNorm))) continue;
    seenGlobalNorm.add(lineNorm);
    globalLines.push(line);
  }

  const opEntries = [...opGearMap.entries()].sort((a, b) => {
    const aCore = coreOpNames.has(a[0]) ? 1 : 0;
    const bCore = coreOpNames.has(b[0]) ? 1 : 0;
    return bCore - aCore;
  });

  const filteredOpLines: string[] = [];
  for (const [opName, items] of opEntries) {
    const cardEquips = cardEquipByOp.get(opName);
    const isExactCardDup = Boolean(
      cardEquips
      && cardEquips.size > 0
      && items.length > 0
      && items.every(item => cardEquips.has(item)),
    );
    // 若上方干员卡已完整列出且已有全局出装思路或阶段装备要点，则仅保留核心干员聚合行，剔除冗余逐人倾倒
    if (isExactCardDup && (globalLines.length > 0 || skippedStageDupCount > 0) && !coreOpNames.has(opName)) {
      continue;
    }
    filteredOpLines.push(`${opName}：${items.join('、')}`);
  }

  const merged = [
    ...globalLines,
    ...(filteredOpLines.length > 0 ? filteredOpLines.slice(0, globalLines.length > 0 ? 4 : 6) : []),
  ];
  if (merged.length > 0) {
    return normalizeDisplayPunctuation(merged.join('\n'));
  }
  if (skippedStageDupCount > 0) {
    const coreCardLines = [...cardEquipByOp.entries()]
      .filter(([op, eqs]) => coreOpNames.has(op) && eqs.size > 0)
      .slice(0, 4)
      .map(([op, eqs]) => `${op}：${[...eqs].join('、')}`);
    if (coreCardLines.length > 0) {
      return normalizeDisplayPunctuation(`核心配装详见各阶段要点，重点成型如下：\n${coreCardLines.join('\n')}`);
    }
    return '各阶段详细装备分配已列于上方「装备要点」与干员卡片，按实际来装优先供给核心输出。';
  }
  return '优先合成主 C 核心输出装与关键转职装备。';
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill?: string | CanvasGradient,
  stroke?: string,
  lineWidth = 1
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function createQuadProjector(quad: BoardQuad) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = quad;
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dy1 * dx2;
  const g = (sx * dy2 - sy * dx2) / det;
  const h = (dx1 * sy - dy1 * sx) / det;
  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + h * x3;
  const c = x0;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + h * y3;
  const f = y0;
  return (u: number, v: number): [number, number] => {
    const denom = g * u + h * v + 1;
    return [(a * u + b * v + c) / denom, (d * u + e * v + f) / denom];
  };
}

function loadSafeImage(url: string, timeoutMs = 3500): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    let settled = false;
    const finish = (value: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    if (!url.startsWith('data:') && !url.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => finish(img.naturalWidth > 0 ? img : null);
    img.onerror = () => finish(null);
    img.src = url;
  });
}

function resolveEquipAtlasImageUrl(): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const probe = document.createElement('span');
    probe.className = 'd-equip-sprite';
    probe.style.position = 'fixed';
    probe.style.left = '-9999px';
    probe.style.visibility = 'hidden';
    document.body.appendChild(probe);
    const bg = window.getComputedStyle(probe).backgroundImage;
    probe.remove();
    const m = /url\(["']?([^"')]+)["']?\)/.exec(bg ?? '');
    return m?.[1] ?? null;
  } catch {
    return null;
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, body] = dataUrl.split(',');
  const mimeMatch = /^data:([^;]+);base64$/i.exec(header ?? '');
  const mime = mimeMatch?.[1] ?? 'image/png';
  const binary = atob(body ?? '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function canvasToBlobSafe(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob | null> {
  return new Promise(resolve => {
    try {
      canvas.toBlob(blob => {
        if (blob && blob.size > 0) {
          resolve(blob);
          return;
        }
        try {
          const dataUrl = canvas.toDataURL(mime, quality);
          resolve(dataUrl.startsWith('data:') ? dataUrlToBlob(dataUrl) : null);
        } catch {
          resolve(null);
        }
      }, mime, quality);
    } catch {
      try {
        const dataUrl = canvas.toDataURL(mime, quality);
        resolve(dataUrl.startsWith('data:') ? dataUrlToBlob(dataUrl) : null);
      } catch {
        resolve(null);
      }
    }
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('图片编码失败'));
    reader.readAsDataURL(blob);
  });
}

export async function compressCanvasForStorage(canvas: HTMLCanvasElement): Promise<string> {
  const scale = Math.min(1, STORAGE_MAX_WIDTH / Math.max(1, canvas.width));
  const target = document.createElement('canvas');
  target.width = Math.max(1, Math.round(canvas.width * scale));
  target.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = target.getContext('2d');
  if (!ctx) throw new Error('无法创建图片压缩上下文');
  ctx.fillStyle = '#0d1016';
  ctx.fillRect(0, 0, target.width, target.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, target.width, target.height);

  for (const [mime, qualities] of [
    ['image/webp', [0.9, 0.84, 0.76, 0.66]],
    ['image/jpeg', [0.88, 0.78, 0.68]],
  ] as const) {
    for (const q of qualities) {
      const dataUrl = target.toDataURL(mime, q);
      if (dataUrl.startsWith(`data:${mime}`) && (dataUrl.length <= STORAGE_TARGET_BYTES || q === qualities[qualities.length - 1])) {
        return dataUrl;
      }
    }
  }
  return target.toDataURL('image/png');
}

export async function compressImageFileForStorage(file: Blob): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadSafeImage(objectUrl, 6000);
    if (!img) throw new Error('无法解析该图片文件，请改用 PNG / JPG / WebP 格式');
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, STORAGE_MAX_WIDTH / Math.max(1, img.naturalWidth));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法初始化图片处理上下文');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await compressCanvasForStorage(canvas);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function extractInfographicSections(
  lineup: WorkshopLineup,
  options: InfographicRenderOptions = {},
  catalog: SeasonCatalog = getActiveSeasonCatalog()
) {
  const derived = recomputeDerivedRounds(lineup);
  const terminalId = terminalAllianceStageId(derived);
  const assistOnlyNames = terminalId ? getAssistOnlyAllianceNames(derived, terminalId, catalog) : new Set<string>();
  const displayAlliances = filterDisplayAlliances(derived.alliances, catalog, { includeRequired: true, assistOnlyNames });
  const hiddenAssistBonds = new Set(
    derived.alliances
      .filter(a => !isActivatedAlliance(a, catalog) && assistOnlyNames.has(a.name))
      .map(a => a.name),
  );
  const banPolicy = resolveEffectiveBanPolicy(derived);
  const allianceByName = new Map(displayAlliances.map(a => [a.name, a]));
  const rawPickedNames = banPolicy.coreCovenants.length > 0
    ? banPolicy.coreCovenants
    : getDefaultCardCovenantNames({ ...derived, alliances: displayAlliances }, 4);
  const filteredPickedNames = rawPickedNames.filter(name => !hiddenAssistBonds.has(name) && allianceByName.has(name));
  const pickedNames = filteredPickedNames.length > 0
    ? filteredPickedNames
    : getDefaultCardCovenantNames({ ...derived, alliances: displayAlliances }, 4);
  const coreAlliances = pickedNames
    .map(name => allianceByName.get(name))
    .filter((a): a is NonNullable<typeof a> => Boolean(a))
    .slice(0, 4);

  const stageDiffs = computeStageDiffs(derived.stages);
  const autoWarning = extractPrepWarning(derived);
  const warningText = options.showWarningBar === false
    ? ''
    : (options.customWarningText !== undefined ? options.customWarningText.trim() : autoWarning);

  const configuredMaps = options.includeMap === false
    ? []
    : getConfiguredWorkshopMaps(derived.mapPositions, catalog);
  const activeMapEntry = (options.selectedMapId
    ? configuredMaps.find(m => m.map.id === options.selectedMapId)
    : undefined) ?? configuredMaps[0] ?? null;

  return {
    title: cleanDisplayText(derived.title) || '未命名战术阵容',
    category: derived.category,
    strategist: cleanDisplayText(derived.strategist) || '任意策略家',
    strategistNote: cleanDisplayText(derived.strategistNote),
    warningText: cleanDisplayText(warningText),
    coreAlliances,
    criticalOperators: banPolicy.criticalOperators.map(opId => ({
      opId,
      tierRoman: romanTiers[(derived.stages.flatMap(s => s.units).find(u => u.opId === opId)?.tier ?? catalog.operatorByName.get(opId)?.tier ?? 1) - 1] ?? 'I',
    })),
    stages: derived.stages.map((stage, idx) => ({
      ...stage,
      stageNote: cleanDisplayText(stage.stageNote),
      gearNote: cleanDisplayText(stage.gearNote),
      addedOps: stageDiffs[idx].added,
      removedOps: stageDiffs[idx].removed,
      units: stage.units.map(u => ({
        ...u,
        note: cleanDisplayText(u.note),
      })),
    })),
    prepZone: derived.prepZone,
    build: cleanDisplayText(derived.summary.build) || '围绕核心干员与刚需盟约展开，按经济与血量灵活升本。',
    tempo: cleanDisplayText(derived.summary.tempo) || '前期保血搜对子，关键节点稳定升本补齐阵容。',
    gear: formatCoreGearSummary(derived.summary.gear, derived.stages, catalog),
    matchedEquips: matchCoreEquipments(derived, catalog),
    mapEntry: activeMapEntry,
    paceMode: options.paceMode ?? ('compact' as const),
    milestones: buildCompactPaceMilestones(derived.rounds),
    rounds: derived.rounds.map(r => ({
      ...r,
      instruction: cleanDisplayText(r.instruction) || '按节奏稳步发育',
    })),
  };
}

function adaptiveColumns(unitCount: number): number {
  if (unitCount <= 3) return 3;
  if (unitCount === 4) return 4;
  if (unitCount === 5) return 5;
  if (unitCount === 6) return 3;
  if (unitCount <= 8) return 4;
  return 5;
}

interface UnitCardNameLayout {
  belowBadges: boolean;
  fontSize: number;
  lines: string[];
  extraNameH: number;
}

function computeUnitCardNameLayout(
  ctx: CanvasRenderingContext2D,
  opId: string,
  cardW: number,
  avSize: number,
  isCore: boolean,
  isAdded: boolean,
): UnitCardNameLayout {
  const txOffset = 10 + avSize + 10;
  let badgeRightOffset = cardW - 8;
  let badgeLeftOffset = cardW - 10;
  if (isCore) {
    badgeLeftOffset = badgeRightOffset - 36;
    badgeRightOffset -= 40;
  }
  if (isAdded) {
    badgeLeftOffset = badgeRightOffset - 36;
  }
  const availNameW = Math.max(48, badgeLeftOffset - txOffset - 6);

  for (let fontSize = 15.5; fontSize >= 11; fontSize -= 0.5) {
    ctx.font = `700 ${fontSize}px ${FONT_FAMILY}`;
    if (ctx.measureText(opId).width <= availNameW) {
      return { belowBadges: false, fontSize, lines: [opId], extraNameH: 0 };
    }
  }

  const fullAvailW = Math.max(48, cardW - 10 - txOffset);
  for (let fontSize = 15.5; fontSize >= 11; fontSize -= 0.5) {
    ctx.font = `700 ${fontSize}px ${FONT_FAMILY}`;
    if (ctx.measureText(opId).width <= fullAvailW) {
      return { belowBadges: true, fontSize, lines: [opId], extraNameH: 15 };
    }
  }

  ctx.font = `700 11px ${FONT_FAMILY}`;
  const lines = wrapTextAll(ctx, opId, fullAvailW);
  return {
    belowBadges: true,
    fontSize: 11,
    lines,
    extraNameH: 15 + Math.max(0, lines.length - 1) * 15,
  };
}

export function computeTitleLayout(
  ctx: CanvasRenderingContext2D,
  title: string,
  category: string,
  strategist: string,
): {
  fontSize: number;
  lines: string[];
  diffW: number;
  stratText: string;
  stratW: number;
  stratFontSize: number;
  stratLines: string[];
  stratOnNextLine: boolean;
  stratPillH: number;
  inlineCapsules: boolean;
  extraH: number;
} {
  ctx.font = `700 13.5px ${FONT_FAMILY}`;
  const diffW = ctx.measureText(category).width + 20;
  const stratText = `策略家：${strategist}`;
  const baseStratW = ctx.measureText(stratText).width + 20;
  const maxHeaderW = CONTENT_WIDTH - 22 - 16;
  const availWithCapsules = Math.max(240, maxHeaderW - (16 + diffW + 10 + baseStratW));

  let fontSize = 34;
  while (fontSize > 20) {
    ctx.font = `800 ${fontSize}px ${FONT_FAMILY}`;
    if (ctx.measureText(title).width <= availWithCapsules) break;
    fontSize -= 1;
  }

  let stratFontSize = 13.5;
  let stratW = baseStratW;
  let stratLines = [stratText];
  let stratOnNextLine = false;
  let stratPillH = 26;

  const computeWrappedStrat = () => {
    stratOnNextLine = true;
    for (const fs of [13.5, 12.5, 11.5]) {
      ctx.font = `700 ${fs}px ${FONT_FAMILY}`;
      const w = ctx.measureText(stratText).width + 20;
      if (w <= maxHeaderW) {
        stratFontSize = fs;
        stratW = w;
        stratLines = [stratText];
        stratPillH = 26;
        return;
      }
    }
    stratFontSize = 12;
    ctx.font = `700 ${stratFontSize}px ${FONT_FAMILY}`;
    stratLines = wrapTextAll(ctx, stratText, maxHeaderW - 20);
    stratW = Math.min(maxHeaderW, Math.max(...stratLines.map(l => ctx.measureText(l).width)) + 20);
    stratPillH = 8 + stratLines.length * 18;
  };

  ctx.font = `800 ${fontSize}px ${FONT_FAMILY}`;
  const singleW = ctx.measureText(title).width;
  if (singleW <= maxHeaderW) {
    const inlineCapsules = singleW + 16 + diffW + 10 + baseStratW <= maxHeaderW;
    if (!inlineCapsules && diffW + 10 + baseStratW > maxHeaderW) {
      computeWrappedStrat();
    }
    const extraStratH = stratOnNextLine ? stratPillH + 6 : 0;
    return {
      fontSize,
      lines: [title],
      diffW,
      stratText,
      stratW,
      stratFontSize,
      stratLines,
      stratOnNextLine,
      stratPillH,
      inlineCapsules,
      extraH: (inlineCapsules ? 0 : 36) + extraStratH,
    };
  }

  const lines = wrapTextAll(ctx, title, maxHeaderW);
  if (diffW + 10 + baseStratW > maxHeaderW) {
    computeWrappedStrat();
  }
  const extraStratH = stratOnNextLine ? stratPillH + 6 : 0;
  return {
    fontSize,
    lines,
    diffW,
    stratText,
    stratW,
    stratFontSize,
    stratLines,
    stratOnNextLine,
    stratPillH,
    inlineCapsules: false,
    extraH: Math.max(0, lines.length - 1) * 26 + 36 + extraStratH,
  };
}

const DIR_GLYPHS: Record<WorkshopDirection, string> = {
  up: '▲',
  right: '▶',
  down: '▼',
  left: '◀',
};

async function paintInfographicCanvas(
  lineup: WorkshopLineup,
  options: InfographicRenderOptions,
  avatars: ReadonlyMap<string, HTMLImageElement | null> | null,
  mapImg: HTMLImageElement | null,
  equipAtlasImg: HTMLImageElement | null
): Promise<HTMLCanvasElement> {
  const catalog = getActiveSeasonCatalog();
  const data = extractInfographicSections(lineup, options, catalog);
  if (typeof document !== 'undefined' && document.fonts?.load) {
    const sample = JSON.stringify(data);
    try {
      await Promise.all([
        document.fonts.load('400 15px "MiSans"', sample),
        document.fonts.load('700 16px "MiSans"', sample),
      ]);
    } catch {
      // Fall back to already-registered fonts if a slice fails to load.
    }
  }

  const mCanvas = document.createElement('canvas');
  mCanvas.width = LOGICAL_WIDTH;
  mCanvas.height = 400;
  const mctx = mCanvas.getContext('2d');
  if (!mctx) throw new Error('当前环境不支持 Canvas 2D 渲染');

  // 1. Measure all dynamic sections without ANY truncation
  const titleLayout = computeTitleLayout(mctx, data.title, data.category, data.strategist);
  mctx.font = `15px ${FONT_FAMILY}`;
  const strategistNoteLines = data.strategistNote ? wrapTextAll(mctx, data.strategistNote, CONTENT_WIDTH - 48) : [];
  const headerH = 104 + titleLayout.extraH + (strategistNoteLines.length > 0 ? strategistNoteLines.length * 22 + 10 : 12);

  mctx.font = `700 14.5px ${FONT_FAMILY}`;
  const warningLines = data.warningText ? wrapTextAll(mctx, data.warningText, CONTENT_WIDTH - 190) : [];
  const warningH = warningLines.length > 0 ? Math.max(44, 18 + warningLines.length * 21) : 0;

  // Top split strip height (Left: Core alliances | Right: Unbanned critical ops)
  const banOpsCount = data.criticalOperators.length;
  const topStripH = banOpsCount > 4 ? 76 : 62;

  // Stages adaptive measurement
  const stageLayouts = data.stages.map((stage, stageIdx) => {
    const showPrepInsideEarly = stageIdx === 0 && stage.units.length === 5 && data.prepZone.length > 0;
    const cols = adaptiveColumns(stage.units.length);
    const cardGap = 12;
    const cardW = (CONTENT_WIDTH - 36 - cardGap * (cols - 1)) / cols;
    const isDense5Col = cols === 5;
    const avSize = isDense5Col ? 48 : 56;

    // Measure every unit card's lines & compute tallest card per grid row
    const unitSpecs = stage.units.map(u => {
      const isAdded = stage.addedOps.has(u.opId);
      const nameLayout = computeUnitCardNameLayout(mctx, u.opId, cardW, avSize, u.isCore, isAdded);
      const covLine = (catalog.operatorByName.get(u.opId)?.covenants ?? []).slice(0, 2).join(' · ');
      const subText = buildUnitCardSubText(u, covLine);
      mctx.font = `13px ${FONT_FAMILY}`;
      const subMaxW = cardW - (isDense5Col ? 18 : 24 + avSize);
      const subLines = subText ? wrapTextAll(mctx, subText, Math.max(100, subMaxW)) : [];
      const extraH = nameLayout.extraNameH;
      const multiLinePad = subLines.length >= 2 ? 6 : 0;
      const denseSubStartY = Math.max(avSize + 26, (covLine ? 68 : 52) + extraH);
      const normalSubStartY = (covLine ? 68 : 51) + extraH;
      const baseH = isDense5Col
        ? Math.max(
            88,
            subLines.length > 0
              ? denseSubStartY + (subLines.length - 1) * 18 + 16 + multiLinePad
              : 62 + extraH + (covLine ? 16 : 0) + 12,
          )
        : Math.max(
            88,
            subLines.length > 0
              ? normalSubStartY + (subLines.length - 1) * 18 + 16 + multiLinePad
              : 54 + extraH + (covLine ? 18 : 0) + 12,
          );
      return { unit: u, isAdded, nameLayout, subLines, covLine, cardH: baseH };
    });

    const rows: { specs: typeof unitSpecs; rowH: number }[] = [];
    for (let i = 0; i < unitSpecs.length; i += cols) {
      const slice = unitSpecs.slice(i, i + cols);
      const rowH = Math.max(88, ...slice.map(x => x.cardH));
      rows.push({ specs: slice, rowH });
    }
    const gridH = rows.length > 0
      ? rows.reduce((sum, r) => sum + r.rowH, 0) + Math.max(0, rows.length - 1) * 10
      : 32;

    mctx.font = `14px ${FONT_FAMILY}`;
    const noteLines = [stage.stageNote, stage.gearNote ? `装备要点：${stage.gearNote}` : '']
      .filter(Boolean)
      .flatMap(t => wrapTextAll(mctx, t, CONTENT_WIDTH - 40));

    const headerRemovedText = stage.removedOps.length > 0 ? `换下：${stage.removedOps.join('、')}` : '';
    const height = 46 + 10 + gridH
      + (noteLines.length > 0 ? 10 + noteLines.length * 21 : 0)
      + (showPrepInsideEarly ? 56 : 0)
      + 12;
    return { stage, cols, cardGap, cardW, isDense5Col, avSize, rows, noteLines, headerRemovedText, showPrepInsideEarly, height };
  });

  const usedInlinePrep = stageLayouts.some(l => l.showPrepInsideEarly);
  const prepStripH = !usedInlinePrep && data.prepZone.length > 0 ? 64 : 0;

  // Dual column Strategy (47% Build+Tempo | 53% Equip Icon Wall + Gear Notes)
  const leftW = Math.round((CONTENT_WIDTH - 16) * 0.47);
  const rightW = CONTENT_WIDTH - 16 - leftW;
  mctx.font = `14.5px ${FONT_FAMILY}`;
  const buildLines = wrapTextAll(mctx, data.build, leftW - 36);
  const tempoLines = wrapTextAll(mctx, data.tempo, leftW - 36);
  const leftColH = 54 + buildLines.length * 22 + 34 + tempoLines.length * 22 + 18;

  const equipIconRows = data.matchedEquips.length > 0 ? Math.ceil(data.matchedEquips.length / 4) : 0;
  const equipWallH = equipIconRows > 0 ? equipIconRows * 46 + 14 : 0;
  const gearLines = wrapTextAll(mctx, data.gear, rightW - 36);
  const rightColH = 50 + equipWallH + gearLines.length * 22 + 18;
  const strategyH = Math.max(leftColH, rightColH);

  // Embedded Map section (optional)
  const mapBlockH = data.mapEntry && mapImg ? 386 : 0;

  // Pace Axis (compact milestones OR full R1–R15)
  let paceHeaderH = 44;
  let paceRows: { cells: { label: string; badge: string; highlight: boolean; lines: string[] }[]; rowH: number }[] = [];
  if (data.paceMode === 'compact') {
    const mCols = 2;
    const mCellW = (CONTENT_WIDTH - 36 - 12) / mCols;
    mctx.font = `14px ${FONT_FAMILY}`;
    const built = data.milestones.map(m => ({
      label: m.roundLabel,
      badge: m.levelLabel,
      highlight: m.isLevelUp,
      lines: wrapTextAll(mctx, m.action, mCellW - 24),
    }));
    for (let i = 0; i < built.length; i += mCols) {
      const slice = built.slice(i, i + mCols);
      const rowH = Math.max(66, 36 + Math.max(...slice.map(c => c.lines.length)) * 20 + 12);
      paceRows.push({ cells: slice, rowH });
    }
  } else {
    const rCols = 3;
    const rCellW = (CONTENT_WIDTH - 36 - 20) / rCols;
    mctx.font = `13.5px ${FONT_FAMILY}`;
    const built = data.rounds.slice(0, 15).map(r => ({
      label: `R${r.round}`,
      badge: `${r.level}本`,
      highlight: r.isManual,
      lines: wrapTextAll(mctx, r.instruction, rCellW - 20),
    }));
    for (let i = 0; i < built.length; i += rCols) {
      const slice = built.slice(i, i + rCols);
      const rowH = Math.max(68, 34 + Math.max(...slice.map(c => c.lines.length)) * 19 + 12);
      paceRows.push({ cells: slice, rowH });
    }
  }
  const paceH = paceHeaderH + paceRows.reduce((s, r) => s + r.rowH + 10, 0) + 12;

  const footerH = 48;
  const totalHeight = 28
    + headerH + 12
    + (warningH > 0 ? warningH + 12 : 0)
    + topStripH + 14
    + stageLayouts.reduce((s, l) => s + l.height + 12, 0)
    + (prepStripH > 0 ? prepStripH + 12 : 0)
    + strategyH + 14
    + (mapBlockH > 0 ? mapBlockH + 14 : 0)
    + paceH + 14
    + footerH + 18;

  // 2. Create 2x HiDPI Canvas
  const canvas = document.createElement('canvas');
  canvas.width = LOGICAL_WIDTH * EXPORT_PIXEL_RATIO;
  canvas.height = totalHeight * EXPORT_PIXEL_RATIO;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 2x 高清一图流画布');
  ctx.scale(EXPORT_PIXEL_RATIO, EXPORT_PIXEL_RATIO);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Background & crisp grid
  const bgGrad = ctx.createLinearGradient(0, 0, 0, totalHeight);
  bgGrad.addColorStop(0, '#090c12');
  bgGrad.addColorStop(1, '#101521');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, LOGICAL_WIDTH, totalHeight);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx < LOGICAL_WIDTH; gx += 48) {
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, totalHeight); ctx.stroke();
  }
  for (let gy = 0; gy < totalHeight; gy += 48) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(LOGICAL_WIDTH, gy); ctx.stroke();
  }

  let cursorY = 28;

  // Header
  drawRoundedRect(ctx, PADDING_X, cursorY, CONTENT_WIDTH, headerH, 8, '#131823', '#2d3748', 1.5);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(PADDING_X, cursorY, 6, headerH);

  ctx.font = `700 12.5px ${FONT_FAMILY}`;
  ctx.fillStyle = '#facc15';
  ctx.fillText('PRTS STRONGHOLD // 卫戍协议一图流攻略', PADDING_X + 22, cursorY + 28);

  const localDate = formatLocalDateYmd();
  const dateText = `更新 ${localDate}`;
  ctx.font = `12.5px ${FONT_FAMILY}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(dateText, PADDING_X + CONTENT_WIDTH - ctx.measureText(dateText).width - 20, cursorY + 28);

  const titleX = PADDING_X + 22;
  const titleBaseY = cursorY + 72 - Math.round((34 - titleLayout.fontSize) * 0.3);
  ctx.font = `800 ${titleLayout.fontSize}px ${FONT_FAMILY}`;
  titleLayout.lines.forEach((line, i) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillText(line, titleX, titleBaseY + i * 26);
  });

  const line0W = ctx.measureText(titleLayout.lines[0] ?? '').width;
  const diffW = titleLayout.diffW;
  const stratW = titleLayout.stratW;
  ctx.font = `700 13.5px ${FONT_FAMILY}`;
  if (titleLayout.inlineCapsules) {
    const badgeStartX = titleX + line0W + 16;
    drawRoundedRect(ctx, badgeStartX, cursorY + 46, diffW, 28, 4, 'rgba(250, 204, 21, 0.16)', '#facc15', 1);
    ctx.fillStyle = '#facc15';
    ctx.fillText(data.category, badgeStartX + 10, cursorY + 65);

    const stratX = badgeStartX + diffW + 10;
    drawRoundedRect(ctx, stratX, cursorY + 46, stratW, 28, 4, 'rgba(56, 189, 248, 0.14)', 'rgba(56, 189, 248, 0.45)', 1);
    ctx.fillStyle = '#bae6fd';
    ctx.fillText(titleLayout.stratText, stratX + 10, cursorY + 65);
  } else {
    const badgeY = titleBaseY + Math.max(0, titleLayout.lines.length - 1) * 26 + 12;
    drawRoundedRect(ctx, titleX, badgeY, diffW, 26, 4, 'rgba(250, 204, 21, 0.16)', '#facc15', 1);
    ctx.fillStyle = '#facc15';
    ctx.fillText(data.category, titleX + 10, badgeY + 18);

    ctx.font = `700 ${titleLayout.stratFontSize}px ${FONT_FAMILY}`;
    if (!titleLayout.stratOnNextLine) {
      const stratX = titleX + diffW + 10;
      drawRoundedRect(ctx, stratX, badgeY, stratW, 26, 4, 'rgba(56, 189, 248, 0.14)', 'rgba(56, 189, 248, 0.45)', 1);
      ctx.fillStyle = '#bae6fd';
      ctx.fillText(titleLayout.stratText, stratX + 10, badgeY + 18);
    } else {
      const stratY = badgeY + 32;
      drawRoundedRect(ctx, titleX, stratY, stratW, titleLayout.stratPillH, 4, 'rgba(56, 189, 248, 0.14)', 'rgba(56, 189, 248, 0.45)', 1);
      titleLayout.stratLines.forEach((line, idx) => {
        ctx.fillStyle = '#bae6fd';
        ctx.fillText(line, titleX + 10, stratY + 18 + idx * 18);
      });
    }
  }

  if (strategistNoteLines.length > 0) {
    ctx.font = `14.5px ${FONT_FAMILY}`;
    strategistNoteLines.forEach((line, i) => {
      ctx.fillStyle = '#d8dee9';
      ctx.fillText(line, PADDING_X + 22, cursorY + 106 + titleLayout.extraH + i * 22);
    });
  }
  cursorY += headerH + 12;

  // Prep Warning Bar
  if (warningH > 0) {
    drawRoundedRect(ctx, PADDING_X, cursorY, CONTENT_WIDTH, warningH, 6, '#281b07', '#f59e0b', 1.5);
    drawRoundedRect(ctx, PADDING_X + 12, cursorY + 9, 134, 26, 4, '#f59e0b');
    ctx.font = `800 12.5px ${FONT_FAMILY}`;
    ctx.fillStyle = '#11161f';
    ctx.fillText('▲ 局外防翻车提示', PADDING_X + 21, cursorY + 27);

    ctx.font = `700 14.5px ${FONT_FAMILY}`;
    ctx.fillStyle = '#fef3c7';
    warningLines.forEach((line, i) => {
      ctx.fillText(line, PADDING_X + 160, cursorY + 27 + i * 21);
    });
    cursorY += warningH + 12;
  }

  // Top Split Strip: Left (Core Covenants) | Right (未Ban即玩 Critical Operators with Avatars)
  const splitLeftW = Math.round(CONTENT_WIDTH * 0.48);
  const splitRightW = CONTENT_WIDTH - splitLeftW - 12;
  drawRoundedRect(ctx, PADDING_X, cursorY, splitLeftW, topStripH, 7, '#121722', '#263042', 1);
  drawRoundedRect(ctx, PADDING_X + splitLeftW + 12, cursorY, splitRightW, topStripH, 7, '#111a24', '#243b4a', 1);

  ctx.font = `700 13px ${FONT_FAMILY}`;
  ctx.fillStyle = '#facc15';
  ctx.fillText('核心盟约', PADDING_X + 16, cursorY + (topStripH / 2 + 5));
  let covX = PADDING_X + 86;
  const covY = cursorY + (topStripH - 30) / 2;
  for (const a of data.coreAlliances) {
    const label = `${a.count}${a.name}${a.required ? ' · 刚需' : ''}`;
    ctx.font = a.required ? `700 13px ${FONT_FAMILY}` : `500 13px ${FONT_FAMILY}`;
    const cw = ctx.measureText(label).width + 18;
    if (covX + cw > PADDING_X + splitLeftW - 12) break;
    drawRoundedRect(ctx, covX, covY, cw, 30, 4, a.required ? 'rgba(250, 204, 21, 0.16)' : 'rgba(148, 163, 184, 0.12)', a.required ? '#eab308' : '#475569', 1);
    ctx.fillStyle = a.required ? '#fde047' : '#e2e8f0';
    ctx.fillText(label, covX + 9, covY + 20);
    covX += cw + 8;
  }
  if (data.coreAlliances.length === 0) {
    ctx.font = `13px ${FONT_FAMILY}`;
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('无硬性盟约限制', covX, cursorY + (topStripH / 2 + 5));
  }

  const rightBoxX = PADDING_X + splitLeftW + 12;
  ctx.font = `700 13px ${FONT_FAMILY}`;
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('未Ban即玩', rightBoxX + 14, cursorY + (topStripH / 2 + 5));
  let critX = rightBoxX + 90;
  const critY = cursorY + (topStripH - 34) / 2;
  for (const c of data.criticalOperators) {
    ctx.font = `700 13px ${FONT_FAMILY}`;
    const nameW = ctx.measureText(c.opId).width;
    const pillW = 36 + nameW + 12;
    if (critX + pillW > rightBoxX + splitRightW - 10) break;
    drawRoundedRect(ctx, critX, critY, pillW, 34, 4, '#0d131d', '#334155', 1);
    const av = avatars?.get(c.opId) ?? null;
    drawRoundedRect(ctx, critX + 4, critY + 4, 26, 26, 3, '#1e293b', '#eab308', 1.2);
    if (av) {
      ctx.drawImage(av, critX + 5, critY + 5, 24, 24);
    } else {
      ctx.font = `700 13px ${FONT_FAMILY}`;
      ctx.fillStyle = '#facc15';
      ctx.fillText(c.opId.slice(0, 1), critX + 11, critY + 22);
    }
    ctx.font = `700 13px ${FONT_FAMILY}`;
    ctx.fillStyle = '#f1f5f9';
    ctx.fillText(c.opId, critX + 35, critY + 22);
    critX += pillW + 7;
  }
  if (data.criticalOperators.length === 0) {
    ctx.font = `13px ${FONT_FAMILY}`;
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('未绑定特定必留核心干员', critX, cursorY + (topStripH / 2 + 5));
  }
  cursorY += topStripH + 14;

  // Stages
  for (let stageIndex = 0; stageIndex < stageLayouts.length; stageIndex++) {
    const layout = stageLayouts[stageIndex];
    const { stage, cols, cardGap, cardW, isDense5Col, avSize, rows, noteLines, headerRemovedText, showPrepInsideEarly, height } = layout;
    drawRoundedRect(ctx, PADDING_X, cursorY, CONTENT_WIDTH, height, 8, '#131823', '#273142', 1);
    drawRoundedRect(ctx, PADDING_X, cursorY, CONTENT_WIDTH, 42, 8, '#1a2232');

    ctx.font = `800 16.5px ${FONT_FAMILY}`;
    ctx.fillStyle = '#facc15';
    ctx.fillText(stage.name, PADDING_X + 18, cursorY + 27);

    const stageMeta = `${stage.startRound}~${stage.endRound}回合 · 推荐 ${stage.recommendedLevel} 本 · ${stage.units.length}人`;
    ctx.font = `600 13px ${FONT_FAMILY}`;
    ctx.fillStyle = '#cbd5e1';
    const metaW = ctx.measureText(stageMeta).width;
    ctx.fillText(stageMeta, PADDING_X + CONTENT_WIDTH - metaW - 18, cursorY + 26);

    if (headerRemovedText) {
      ctx.font = `600 12.5px ${FONT_FAMILY}`;
      const remW = ctx.measureText(headerRemovedText).width;
      const remX = PADDING_X + CONTENT_WIDTH - metaW - remW - 34;
      if (remX > PADDING_X + 260) {
        drawRoundedRect(ctx, remX - 8, cursorY + 10, remW + 16, 22, 4, 'rgba(251, 113, 133, 0.16)', 'rgba(251, 113, 133, 0.5)', 1);
        ctx.fillStyle = '#fecdd3';
        ctx.fillText(headerRemovedText, remX, cursorY + 25);
      }
    }

    let rowY = cursorY + 52;
    const startX = PADDING_X + 18;
    if (rows.length === 0) {
      const hasPriorUnits = stageLayouts.slice(0, stageIndex).some(l => l.stage.units.length > 0);
      ctx.font = `13.5px ${FONT_FAMILY}`;
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(
        stageIndex === 0
          ? '本阶段暂未配置固定干员，可按发牌灵活抓低费守线卡过渡'
          : !hasPriorUnits
            ? '本阶段暂未配置固定干员，可按发牌灵活抓战力卡补位过渡'
            : '本阶段暂无独立上阵变动，沿用前一阶段配置平稳发育',
        startX,
        rowY + 18,
      );
      rowY += 32;
    }
    for (const row of rows) {
      row.specs.forEach((spec, colIdx) => {
        const u = spec.unit;
        const cx = startX + colIdx * (cardW + cardGap);
        const tierColor = TIER_COLORS[Math.max(0, Math.min(5, u.tier - 1))];
        const strokeColor = u.isCore ? '#eab308' : '#2d3748';
        drawRoundedRect(ctx, cx, rowY, cardW, row.rowH, 6, '#0e121b', strokeColor, u.isCore ? 1.5 : 1);

        const isAdded = spec.isAdded;
        const avX = cx + 10;
        const avY = rowY + 11;
        const av = avatars?.get(u.opId) ?? null;
        drawRoundedRect(ctx, avX, avY, avSize, avSize, 5, '#1e2636', tierColor, 2);
        if (av) {
          ctx.save();
          ctx.beginPath();
          ctx.roundRect?.(avX + 2, avY + 2, avSize - 4, avSize - 4, 4);
          if (!ctx.roundRect) ctx.rect(avX + 2, avY + 2, avSize - 4, avSize - 4);
          ctx.clip();
          ctx.drawImage(av, avX + 2, avY + 2, avSize - 4, avSize - 4);
          ctx.restore();
        } else {
          ctx.font = `700 20px ${FONT_FAMILY}`;
          ctx.fillStyle = tierColor;
          const ch = u.opId.slice(0, 1);
          ctx.fillText(ch, avX + (avSize - ctx.measureText(ch).width) / 2, avY + avSize * 0.65);
        }

        const tierRoman = romanTiers[u.tier - 1] ?? 'I';
        drawRoundedRect(ctx, avX - 2, avY - 2, 20, 17, 3, '#0b0e14', tierColor, 1);
        ctx.font = `700 10.5px ${FONT_FAMILY}`;
        ctx.fillStyle = tierColor;
        ctx.fillText(tierRoman, avX - 2 + (20 - ctx.measureText(tierRoman).width) / 2, avY + 10);

        // Badges on top-right: 核心 / 新上
        const { nameLayout } = spec;
        const badgeY = nameLayout.belowBadges ? rowY + 7 : rowY + 9;
        const badgeH = nameLayout.belowBadges ? 18 : 19;
        const badgeTextY = nameLayout.belowBadges ? rowY + 20 : rowY + 22;
        let badgeRight = cx + cardW - 8;
        let badgeLeftX = cx + cardW - 10;
        if (u.isCore) {
          badgeLeftX = badgeRight - 36;
          drawRoundedRect(ctx, badgeLeftX, badgeY, 36, badgeH, 3, '#facc15');
          ctx.font = `800 11px ${FONT_FAMILY}`;
          ctx.fillStyle = '#0f172a';
          ctx.fillText('核心', badgeRight - 29, badgeTextY);
          badgeRight -= 40;
        }
        if (isAdded) {
          badgeLeftX = badgeRight - 36;
          drawRoundedRect(ctx, badgeLeftX, badgeY, 36, badgeH, 3, '#10b981');
          ctx.font = `800 11px ${FONT_FAMILY}`;
          ctx.fillStyle = '#062016';
          ctx.fillText('新上', badgeRight - 29, badgeTextY);
        }

        const tx = avX + avSize + 10;
        const availNameW = Math.max(48, badgeLeftX - tx - 6);
        let drawFontSize = nameLayout.fontSize;
        if (!nameLayout.belowBadges) {
          while (drawFontSize > 11) {
            ctx.font = `700 ${drawFontSize}px ${FONT_FAMILY}`;
            if (ctx.measureText(u.opId).width <= availNameW) break;
            drawFontSize -= 0.5;
          }
        }
        ctx.font = `700 ${drawFontSize}px ${FONT_FAMILY}`;
        const nameBaseY = nameLayout.belowBadges
          ? rowY + 41
          : rowY + 30 - Math.round((15.5 - drawFontSize) * 0.25);
        nameLayout.lines.forEach((line, ni) => {
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(line, tx, nameBaseY + ni * 15);
        });

        const extraH = nameLayout.extraNameH;
        // 统一所有列数下的干员卡纵向信息次序：名称 → 盟约（上）→ 技能/装备与备注（下）
        if (spec.covLine) {
          ctx.font = `12px ${FONT_FAMILY}`;
          ctx.fillStyle = '#93c5fd';
          ctx.fillText(spec.covLine, tx, rowY + 49 + extraH);
        }
        if (spec.subLines.length > 0) {
          ctx.font = `13px ${FONT_FAMILY}`;
          const subX = isDense5Col ? cx + 10 : tx;
          const subStartY = isDense5Col
            ? rowY + Math.max(avSize + 26, (spec.covLine ? 68 : 52) + extraH)
            : rowY + (spec.covLine ? 68 : 51) + extraH;
          spec.subLines.forEach((line, li) => {
            ctx.fillStyle = '#e2e8f0';
            ctx.fillText(line, subX, subStartY + li * 18);
          });
        }
      });
      rowY += row.rowH + 10;
    }

    if (noteLines.length > 0) {
      ctx.font = `14px ${FONT_FAMILY}`;
      ctx.fillStyle = '#e5e7eb';
      noteLines.forEach((line, i) => {
        ctx.fillText(line, startX, rowY + 8 + i * 21);
      });
      rowY += noteLines.length * 21 + 10;
    }

    if (showPrepInsideEarly) {
      drawRoundedRect(ctx, startX, rowY + 2, CONTENT_WIDTH - 36, 44, 5, '#0e131d', '#2d3b52', 1);
      ctx.font = `700 13px ${FONT_FAMILY}`;
      ctx.fillStyle = '#facc15';
      ctx.fillText('整备区留牌', startX + 12, rowY + 29);
      let px = startX + 94;
      for (const opName of data.prepZone) {
        const av = avatars?.get(opName) ?? null;
        ctx.font = `700 13px ${FONT_FAMILY}`;
        const pw = 32 + ctx.measureText(opName).width + 12;
        if (px + pw > PADDING_X + CONTENT_WIDTH - 24) break;
        drawRoundedRect(ctx, px, rowY + 8, pw, 32, 4, '#161e2e', '#3b4a63', 1);
        drawRoundedRect(ctx, px + 4, rowY + 11, 26, 26, 3, '#0b0e14', '#60a5fa', 1);
        if (av) ctx.drawImage(av, px + 5, rowY + 12, 24, 24);
        ctx.fillStyle = '#f1f5f9';
        ctx.fillText(opName, px + 34, rowY + 28);
        px += pw + 8;
      }
    }

    void cols;
    cursorY += height + 12;
  }

  // Standalone visual PrepZone strip if not embedded inside stage 0
  if (prepStripH > 0) {
    drawRoundedRect(ctx, PADDING_X, cursorY, CONTENT_WIDTH, prepStripH, 7, '#121722', '#263042', 1);
    ctx.font = `700 14px ${FONT_FAMILY}`;
    ctx.fillStyle = '#facc15';
    ctx.fillText('整备区关键留牌', PADDING_X + 18, cursorY + 37);
    let px = PADDING_X + 138;
    for (const opName of data.prepZone) {
      const av = avatars?.get(opName) ?? null;
      ctx.font = `700 13.5px ${FONT_FAMILY}`;
      const pw = 36 + ctx.measureText(opName).width + 14;
      if (px + pw > PADDING_X + CONTENT_WIDTH - 16) break;
      drawRoundedRect(ctx, px, cursorY + 14, pw, 36, 5, '#0d131d', '#334155', 1);
      drawRoundedRect(ctx, px + 5, cursorY + 18, 28, 28, 3, '#1e293b', '#60a5fa', 1);
      if (av) {
        ctx.drawImage(av, px + 6, cursorY + 19, 26, 26);
      } else {
        ctx.fillStyle = '#93c5fd';
        ctx.fillText(opName.slice(0, 1), px + 12, cursorY + 37);
      }
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(opName, px + 38, cursorY + 37);
      px += pw + 10;
    }
    cursorY += prepStripH + 12;
  }

  // Balanced Dual-Column Strategy + Core Equipment Icon Wall
  const leftX = PADDING_X;
  const rightX = PADDING_X + leftW + 16;
  drawRoundedRect(ctx, leftX, cursorY, leftW, strategyH, 8, '#131823', '#273142', 1);
  drawRoundedRect(ctx, rightX, cursorY, rightW, strategyH, 8, '#131823', '#273142', 1);

  // Left: 构筑核心 + 节奏运营
  ctx.fillStyle = '#facc15';
  ctx.fillRect(leftX + 16, cursorY + 18, 4, 18);
  ctx.font = `800 16.5px ${FONT_FAMILY}`;
  ctx.fillText('构筑核心', leftX + 28, cursorY + 33);
  ctx.font = `14.5px ${FONT_FAMILY}`;
  ctx.fillStyle = '#e5e7eb';
  buildLines.forEach((line, i) => {
    ctx.fillText(line, leftX + 18, cursorY + 58 + i * 22);
  });

  const tempoHeaderY = cursorY + 58 + buildLines.length * 22 + 12;
  ctx.strokeStyle = '#242e3f';
  ctx.beginPath(); ctx.moveTo(leftX + 16, tempoHeaderY - 8); ctx.lineTo(leftX + leftW - 16, tempoHeaderY - 8); ctx.stroke();
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(leftX + 16, tempoHeaderY + 2, 4, 18);
  ctx.font = `800 16.5px ${FONT_FAMILY}`;
  ctx.fillText('节奏运营', leftX + 28, tempoHeaderY + 17);
  ctx.font = `14.5px ${FONT_FAMILY}`;
  ctx.fillStyle = '#e5e7eb';
  tempoLines.forEach((line, i) => {
    ctx.fillText(line, leftX + 18, tempoHeaderY + 42 + i * 22);
  });

  // Right: 核心出装 (Icon Wall + Full Notes)
  ctx.fillStyle = '#34d399';
  ctx.fillRect(rightX + 16, cursorY + 18, 4, 18);
  ctx.font = `800 16.5px ${FONT_FAMILY}`;
  ctx.fillText('核心出装', rightX + 28, cursorY + 33);

  let gearTextY = cursorY + 56;
  if (data.matchedEquips.length > 0) {
    const eCols = 4;
    const eGap = 8;
    const eCardW = (rightW - 36 - eGap * (eCols - 1)) / eCols;
    const atlasCols = atlasMeta.columns || 12;
    const atlasRows = atlasMeta.rows || 12;
    data.matchedEquips.forEach((eq, idx) => {
      const col = idx % eCols;
      const row = Math.floor(idx / eCols);
      const ex = rightX + 18 + col * (eCardW + eGap);
      const ey = cursorY + 50 + row * 44;
      drawRoundedRect(ctx, ex, ey, eCardW, 38, 5, '#0d121c', '#2b3b4e', 1);
      drawRoundedRect(ctx, ex + 5, ey + 5, 28, 28, 4, '#1a2333', '#34d399', 1);
      if (equipAtlasImg && eq.iconIndex !== undefined) {
        const sw = equipAtlasImg.naturalWidth / atlasCols;
        const sh = equipAtlasImg.naturalHeight / atlasRows;
        const sx = (eq.iconIndex % atlasCols) * sw;
        const sy = Math.floor(eq.iconIndex / atlasCols) * sh;
        ctx.drawImage(equipAtlasImg, sx, sy, sw, sh, ex + 6, ey + 6, 26, 26);
      } else {
        ctx.font = `700 12px ${FONT_FAMILY}`;
        ctx.fillStyle = '#34d399';
        ctx.fillText(eq.name.slice(0, 1), ex + 13, ey + 24);
      }
      ctx.font = `700 12.5px ${FONT_FAMILY}`;
      ctx.fillStyle = '#f1f5f9';
      let label = eq.name;
      const maxEW = eCardW - 42;
      while (ctx.measureText(label).width > maxEW && label.length > 3) {
        label = label.slice(0, -1);
      }
      ctx.fillText(label, ex + 37, ey + 24);
    });
    gearTextY += equipWallH - 4;
  }

  ctx.font = `14.5px ${FONT_FAMILY}`;
  ctx.fillStyle = '#e5e7eb';
  gearLines.forEach((line, i) => {
    ctx.fillText(line, rightX + 18, gearTextY + i * 22);
  });
  cursorY += strategyH + 14;

  // Optional Embedded Tactical Map
  if (mapBlockH > 0 && data.mapEntry && mapImg) {
    const { map, formations } = data.mapEntry;
    const formation = formations[0];
    drawRoundedRect(ctx, PADDING_X, cursorY, CONTENT_WIDTH, mapBlockH, 8, '#131823', '#2d3b52', 1);
    ctx.font = `800 16px ${FONT_FAMILY}`;
    ctx.fillStyle = '#facc15';
    ctx.fillText(`核心站位图 · ${map.name}（${formation.name}）`, PADDING_X + 18, cursorY + 29);

    const drawMapW = 580;
    const drawMapH = Math.round((512 / 910) * drawMapW);
    const mapX = PADDING_X + 18;
    const mapY = cursorY + 42;
    drawRoundedRect(ctx, mapX, mapY, drawMapW, drawMapH, 5, '#090d14', '#334155', 1);
    ctx.drawImage(mapImg, mapX, mapY, drawMapW, drawMapH);

    const quad = map.boardQuad ?? DEFAULT_BOARD_QUAD;
    const project = createQuadProjector(quad);
    const sxScale = drawMapW / (map.imageWidth || 910);
    const syScale = drawMapH / (map.imageHeight || 512);
    const toCanvasPt = (u: number, v: number): [number, number] => {
      const [px, py] = project(u, v);
      return [mapX + px * sxScale, mapY + py * syScale];
    };

    // Draw deployable grid lightly
    for (let y = 0; y < map.tiles.length; y++) {
      for (let x = 0; x < (map.tiles[y]?.length ?? 0); x++) {
        const kind = map.tiles[y][x];
        if (!isTileDeployable(kind)) continue;
        const pts = [
          toCanvasPt((x + 0.06) / 10, (y + 0.06) / 4),
          toCanvasPt((x + 0.94) / 10, (y + 0.06) / 4),
          toCanvasPt((x + 0.94) / 10, (y + 0.94) / 4),
          toCanvasPt((x + 0.06) / 10, (y + 0.94) / 4),
        ];
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        pts.slice(1).forEach(pt => ctx.lineTo(pt[0], pt[1]));
        ctx.closePath();
        ctx.fillStyle = kind === 'special' ? 'rgba(250, 204, 21, 0.22)' : 'rgba(52, 211, 153, 0.16)';
        ctx.fill();
        ctx.strokeStyle = kind === 'special' ? 'rgba(250, 204, 21, 0.72)' : 'rgba(52, 211, 153, 0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Draw placed operators
    for (const p of formation.placements) {
      const [cx, cy] = toCanvasPt((p.x + 0.5) / 10, (p.y + 0.5) / 4);
      const unitTier = lineup.stages.flatMap(s => s.units).find(u => u.opId === p.opId)?.tier ?? catalog.operatorByName.get(p.opId)?.tier ?? 4;
      const tColor = TIER_COLORS[Math.max(0, Math.min(5, unitTier - 1))];
      const av = avatars?.get(p.opId) ?? null;
      drawRoundedRect(ctx, cx - 15, cy - 15, 30, 30, 4, '#0d131d', tColor, 2);
      if (av) ctx.drawImage(av, cx - 13, cy - 13, 26, 26);
      ctx.font = `700 12px ${FONT_FAMILY}`;
      ctx.fillStyle = '#facc15';
      const arrowOffset: Record<WorkshopDirection, [number, number]> = {
        up: [cx - 6, cy - 18],
        right: [cx + 16, cy + 4],
        down: [cx - 6, cy + 26],
        left: [cx - 26, cy + 4],
      };
      const [ax, ay] = arrowOffset[p.dir];
      ctx.fillText(DIR_GLYPHS[p.dir], ax, ay);
    }

    // Right legend of ordered placements
    const legX = mapX + drawMapW + 18;
    const legW = CONTENT_WIDTH - 36 - drawMapW - 18;
    ctx.font = `700 13.5px ${FONT_FAMILY}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`站位顺位与朝向（${formation.placements.length} 人）`, legX, mapY + 18);

    const colCoords = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
    const dirNames: Record<WorkshopDirection, string> = { up: '朝上', right: '朝右', down: '朝下', left: '朝左' };
    formation.placements.slice(0, 8).forEach((p, idx) => {
      const ly = mapY + 32 + idx * 36;
      drawRoundedRect(ctx, legX, ly, legW, 31, 4, '#0d121c', '#253145', 1);
      const av = avatars?.get(p.opId) ?? null;
      drawRoundedRect(ctx, legX + 4, ly + 4, 23, 23, 3, '#1e293b', '#facc15', 1);
      if (av) ctx.drawImage(av, legX + 5, ly + 5, 21, 21);
      ctx.font = `700 13px ${FONT_FAMILY}`;
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(`${p.order}. ${p.opId}`, legX + 34, ly + 20);
      const posStr = `${colCoords[p.x] ?? p.x}${p.y + 1} · ${dirNames[p.dir]}`;
      ctx.font = `600 12.5px ${FONT_FAMILY}`;
      ctx.fillStyle = '#facc15';
      ctx.fillText(posStr, legX + legW - ctx.measureText(posStr).width - 10, ly + 20);
    });
    cursorY += mapBlockH + 14;
  }

  // Pace Axis (Compact milestones or Full R1–R15)
  drawRoundedRect(ctx, PADDING_X, cursorY, CONTENT_WIDTH, paceH, 8, '#121722', '#273142', 1);
  ctx.font = `800 16.5px ${FONT_FAMILY}`;
  ctx.fillStyle = '#facc15';
  ctx.fillText(data.paceMode === 'compact' ? '核心升本与运营节奏轴' : 'R1–R15 完整逐回合节拍表', PADDING_X + 18, cursorY + 29);

  let pY = cursorY + paceHeaderH;
  const pCols = data.paceMode === 'compact' ? 2 : 3;
  const pGap = data.paceMode === 'compact' ? 12 : 10;
  const pCellW = (CONTENT_WIDTH - 36 - pGap * (pCols - 1)) / pCols;
  for (const row of paceRows) {
    row.cells.forEach((cell, cIdx) => {
      const rx = PADDING_X + 18 + cIdx * (pCellW + pGap);
      const bg = cell.highlight ? 'rgba(250, 204, 21, 0.08)' : '#0d121c';
      const stroke = cell.highlight ? '#ca8a04' : '#243042';
      drawRoundedRect(ctx, rx, pY, pCellW, row.rowH, 6, bg, stroke, cell.highlight ? 1.5 : 1);

      ctx.font = `800 14px ${FONT_FAMILY}`;
      ctx.fillStyle = '#facc15';
      ctx.fillText(cell.label, rx + 12, pY + 23);

      ctx.font = `700 12px ${FONT_FAMILY}`;
      const bW = ctx.measureText(cell.badge).width + 14;
      drawRoundedRect(ctx, rx + pCellW - bW - 10, pY + 8, bW, 21, 4, cell.highlight ? '#facc15' : 'rgba(56, 189, 248, 0.16)');
      ctx.fillStyle = cell.highlight ? '#0f172a' : '#7dd3fc';
      ctx.fillText(cell.badge, rx + pCellW - bW - 3, pY + 23);

      ctx.font = `${data.paceMode === 'compact' ? 14 : 13.5}px ${FONT_FAMILY}`;
      ctx.fillStyle = '#e5e7eb';
      cell.lines.forEach((line, li) => {
        ctx.fillText(line, rx + 12, pY + 46 + li * 20);
      });
    });
    pY += row.rowH + 10;
  }
  cursorY += paceH + 14;

  // Clean Community Footer
  ctx.font = `600 13px ${FONT_FAMILY}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(cleanDisplayText(`PRTS 卫戍终端 · Stronghold Protocol // 一图流攻略    更新：${localDate}`), PADDING_X, cursorY + 18);

  return canvas;
}

export async function renderLineupInfographic(
  lineup: WorkshopLineup,
  options: InfographicRenderOptions = {}
): Promise<RenderedInfographicResult> {
  const catalog = getActiveSeasonCatalog();
  const sections = extractInfographicSections(lineup, options, catalog);
  const uniqueOps = [
    ...new Set([
      ...lineup.stages.flatMap(s => s.units.map(u => u.opId)),
      ...lineup.prepZone,
      ...sections.criticalOperators.map(c => c.opId),
      ...(sections.mapEntry?.formations[0]?.placements.map(p => p.opId) ?? []),
    ]),
  ];

  const [avatarEntries, mapImg, equipAtlasImg] = await Promise.all([
    Promise.all(uniqueOps.map(async opId => {
      const url = getPrimaryOperatorAvatar(opId);
      const img = url ? await loadSafeImage(url) : null;
      return [opId, img] as const;
    })),
    sections.mapEntry?.map.imageUrl ? loadSafeImage(sections.mapEntry.map.imageUrl) : Promise.resolve(null),
    (() => {
      const url = resolveEquipAtlasImageUrl();
      return url ? loadSafeImage(url) : Promise.resolve(null);
    })(),
  ]);
  const avatarMap = new Map(avatarEntries);

  let canvas = await paintInfographicCanvas(lineup, options, avatarMap, mapImg, equipAtlasImg);
  let pngBlob = await canvasToBlobSafe(canvas, 'image/png');
  let usedSafeVectorFallback = false;

  if (!pngBlob) {
    usedSafeVectorFallback = true;
    canvas = await paintInfographicCanvas(lineup, options, null, null, null);
    pngBlob = await canvasToBlobSafe(canvas, 'image/png');
  }
  if (!pngBlob) {
    throw new Error('一图流图片导出失败，请检查当前运行环境的 Canvas 支持');
  }

  const [previewDataUrl, storageDataUrl] = await Promise.all([
    blobToDataUrl(pngBlob),
    compressCanvasForStorage(canvas),
  ]);

  return {
    pngBlob,
    previewDataUrl,
    storageDataUrl,
    width: canvas.width,
    height: canvas.height,
    pixelRatio: EXPORT_PIXEL_RATIO,
    usedSafeVectorFallback,
  };
}

export async function exportDataUrlAsPngBlob(dataUrl: string): Promise<Blob> {
  const resolved = await resolveLineupImageUrl(dataUrl);
  if (!resolved) throw new Error('无法读取当前图片数据');
  if (resolved.startsWith('data:image/png')) return dataUrlToBlob(resolved);
  const img = await loadSafeImage(resolved, 5000);
  if (!img) throw new Error('无法转换当前图片为 PNG');
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化 PNG 转换画布');
  ctx.drawImage(img, 0, 0);
  const blob = await canvasToBlobSafe(canvas, 'image/png');
  if (!blob) throw new Error('PNG 导出失败');
  return blob;
}

export function downloadPngBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function copyPngBlobToClipboard(blob: Blob): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
      return { ok: false, error: '当前运行环境不支持写入图片剪贴板，请直接点击下载 PNG' };
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '复制图片到剪贴板失败' };
  }
}
