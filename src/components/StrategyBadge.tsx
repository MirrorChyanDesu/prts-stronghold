// 青逝痕 Tenkinoko 制作
import { REFERENCE_DATE, strategiesFor } from '../data/operatorReferenceMeta';
import './reference.css';

function formatStrategyEffect(raw: string): string {
  return raw
    .replace(/(初始生命值\s*\d+)\s*(?=(?:被动效果|拖拽使用|点击使用|第\d+回合解锁|消耗资金|调度中心等级|[^\s·]))/g, '$1 · ')
    .replace(/(解锁)\s*(?=(?:被动效果|拖拽使用|点击使用))/g, '$1 · ')
    .replace(/([）)\d%])\s*(?=(?:第[\d、]+回合时|调度中心等级达到|消耗资金达到|拖拽使用|点击使用|被动效果|初始解锁))/g, '$1 · ')
    .replace(/([^\s·（(])\s*(?=<(?:在场\d+名|[^<>]{1,12}>(?:：|效果替换)))/g, '$1 · ')
    .replace(/([^\s·。；;])\s+(?=(?:初始解锁|通关|多场模拟|单场模拟|累计|[^\s]{1,28}解锁$))/g, '$1 · ')
    .replace(/\s*·\s*·\s*/g, ' · ')
    .trim();
}

export function StrategyBadge({ text, detailed = false, compact = false }: { text: string; detailed?: boolean; compact?: boolean }) {
  const strategies = strategiesFor(text);
  const label = compact
    ? (strategies.length > 0 ? strategies.map(s => s.name).join(' / ') : (text.split(/\s*[·(（/／]\s*/)[0]?.trim() || text))
    : text;
  return <span className={`strategy-badge ${detailed ? 'is-detailed' : ''}`}>
    <span className="strategy-heading" title={text}><span className="strategy-faces">{strategies.map(strategy => <img key={strategy.name} src={strategy.image} alt={`${strategy.name}策略头像`} title={`${strategy.name} · ${strategy.title}`} />)}</span><span>{label}</span></span>
    {detailed && strategies.map(strategy => <span className="strategy-effect" key={strategy.name}><strong>{strategy.name} · {strategy.title}</strong><span>{formatStrategyEffect(strategy.effect)}</span></span>)}
    {detailed && strategies.length > 0 && <small className="reference-caption">PRTS 盟约记录快照 · {REFERENCE_DATE}；与游戏不同时以本局为准。</small>}
  </span>;
}
