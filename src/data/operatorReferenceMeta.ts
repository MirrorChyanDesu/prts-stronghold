// 青逝痕 Tenkinoko 制作
import reference from './operatorReference.json';

export type OperatorElevation = 'ground' | 'high' | 'both';

export interface ReferenceStrategyEntry {
  name: string;
  title: string;
  effect: string;
  image: string;
}

export interface OperatorCatalogMeta {
  skillNames: string[];
  elevation: OperatorElevation;
}

const HIGH_GROUND_BRANCH_RE = /^(速射手|秘术师|驭械术师|护佑者|行医|炮手|凝滞师|本源术师|链愈师|猎手|扩散术师|散射手|投掷手|炼金师|战术家|攻城手|群愈师|链术师|神射手|阵法术师|守望者|削弱者|回环射手|巫役|中坚术师|疗养师|医师|重射手|吟游者)$/;

export function computeOperatorElevation(trait: string): OperatorElevation {
  if (/全部位|可以放置于远程位/.test(trait)) return 'both';
  const branch = trait.match(/描述\s+(\S+)/)?.[1] ?? '';
  return HIGH_GROUND_BRANCH_RE.test(branch) ? 'high' : 'ground';
}

export const REFERENCE_DATE: string = reference.date;
export const REFERENCE_STRATEGIES: readonly ReferenceStrategyEntry[] = reference.strategies;

export const OPERATOR_CATALOG_META: Readonly<Record<string, OperatorCatalogMeta>> = Object.fromEntries(
  Object.entries(reference.abilities as Record<string, { skills?: { name: string }[]; trait?: string[] }>).map(
    ([name, ability]) => [
      name,
      {
        skillNames: ability?.skills?.map(s => s.name) ?? [],
        elevation: computeOperatorElevation(ability?.trait?.join(' ') ?? ''),
      },
    ],
  ),
);

export function strategiesFor(text: string): ReferenceStrategyEntry[] {
  // 括号内旧备注不作为发起人；“变形者集群(复奏)”不能匹配成两种策略。
  let remaining = text.replace(/[（(][^）)]*[）)]/g, '');
  return [...REFERENCE_STRATEGIES]
    .sort((a, b) => b.name.length - a.name.length)
    .filter(strategy => {
      if (!remaining.includes(strategy.name)) return false;
      remaining = remaining.replaceAll(strategy.name, '');
      return true;
    });
}
