// 青逝痕 Tenkinoko 制作

export type TacticalTextTone = 'plain' | 'danger' | 'quote' | 'timing' | 'action';

export interface TacticalTextSegment {
  text: string;
  tone: TacticalTextTone;
}

const TACTICAL_HIGHLIGHT_RE = new RegExp(
  [
    // 1. Critical prohibition / anti-throw redlines (clause-bounded)
    '((?:【禁忌】\\s*)?(?:低本)?(?:严禁|切忌|禁止|切勿|绝对不要|千万(?:不要|别)|谨防|勿对|勿将|防止(?:跨战斗)?吞装)[^，。；;！!）)—–]*|【禁忌】)',
    // 2. Quoted core operators / equipment / covenant combinations
    '([「【][^」】]{1,28}[」】])',
    // 3. Round, shop-tier transition & skill anchors
    '((?:(?:固定|最迟)\\s*)?(?:\\bR\\d{1,2}(?:[~～-]R?\\d{1,2})?\\b|第\\s*\\d{1,2}\\s*回合)(?:\\s*(?:直接|连|强制)?(?:升(?:到|至)?|上|停|保|锁)[一二三四五六1-6]本)?|(?:直接|立刻|准备|提前|强制|连)?(?:直跳|升(?:到|至)?|停)[一二三四五六1-6]+本|(?:准备|立刻|直接|提前|强制)上[一二三四五六1-6]本|[一二三四五六1-6]本(?:碰对子|直搜|稳场|连升)|[123一二三]\\s*技能)',
    // 4. High-priority tactical actions & key terms
    '(刚需|必买入|必买|立即买入|立刻买入|全力搜|必拿|绝对主输出|核心输出|主C|精锐化|精锐|三合一|变形同构体|留对子|碰对子|凑对碰|下掉模组|卸模组|防眩晕冻结|免疫眩晕|务必)',
  ].join('|'),
  'g',
);

export function tokenizeTacticalText(raw: string): TacticalTextSegment[] {
  if (!raw) return [];
  const out: TacticalTextSegment[] = [];
  let cursor = 0;
  TACTICAL_HIGHLIGHT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TACTICAL_HIGHLIGHT_RE.exec(raw)) !== null) {
    const start = match.index;
    const matched = match[0];
    if (!matched) {
      TACTICAL_HIGHLIGHT_RE.lastIndex += 1;
      continue;
    }
    if (start > cursor) {
      out.push({ text: raw.slice(cursor, start), tone: 'plain' });
    }
    const tone: TacticalTextTone = match[1]
      ? 'danger'
      : match[2]
        ? 'quote'
        : match[3]
          ? 'timing'
          : 'action';
    out.push({ text: matched, tone });
    cursor = start + matched.length;
  }
  if (cursor < raw.length) {
    out.push({ text: raw.slice(cursor), tone: 'plain' });
  }
  return out;
}
