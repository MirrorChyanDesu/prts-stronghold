// 青逝痕 Tenkinoko 制作
import { useSyncExternalStore } from 'react';
import { getActiveSeasonCatalog, subscribeSeasonCatalog } from '../data/seasonCatalog';
import { loadoutTags, type GuideOperator } from '../mobile/guideContent';
import { recommendedSkill } from './guidePresentation';
import { OperatorAvatar } from './OperatorAvatar';
import {
  findCatalogOperator,
  getPrimaryPortraitCandidate,
  PlanACovenantPills,
  PlanAPortrait,
} from './PlanACardParts';

export function TacticalOperatorCard({ operator, compId, className = '', onClick, focused = false }: {
  operator: GuideOperator; compId: string; className?: string; onClick(): void; focused?: boolean;
}) {
  const { name, role, note } = operator;
  const catalog = useSyncExternalStore(subscribeSeasonCatalog, getActiveSeasonCatalog, getActiveSeasonCatalog);
  const portrait = getPrimaryPortraitCandidate(name);
  const tier = portrait.canonicalTier || operator.tier;
  const catalogEntry = portrait.isSingle
    ? findCatalogOperator(name, catalog, portrait.cleanName)
    : undefined;
  const covenants = catalogEntry?.covenants ?? [];
  const skill = recommendedSkill(compId, name);
  const tag = loadoutTags(operator)[0];
  const usage = [skill && (!tag || !tag.includes(`${skill}技能`)) ? `${skill}技能` : '', tag].filter(Boolean).join(' · ')
    || note?.split(/[，；。]/)[0] || '';
  return <button
    type="button"
    className={`ak-operator-card ${className}${focused ? ' is-focused' : ''}`}
    data-tier={tier}
    data-long-name={name.length >= 5 || undefined}
    data-has-portrait={portrait.isSingle ? 'true' : undefined}
    data-assist={catalogEntry?.isAssist ? 'true' : undefined}
    aria-label={`查看${name}详情`}
    onClick={onClick}
  >
    <div className="ak-operator-art">
      {portrait.isSingle && (
        <PlanAPortrait
          name={name}
          wrapperClassName="ak-operator-plan-a-portrait"
          imgClassName="ak-operator-plan-a-img"
          fallbackClassName="ak-operator-plan-a-fallback"
        />
      )}
      <OperatorAvatar className="ak-operator-avatar" name={name} tier={tier} size="sm" showName={false} />
      {tier && <span className="ak-operator-tier">{tier}</span>}
    </div>
    <span className="ak-operator-caption">
      <span className="ak-operator-heading">
        {tier && <span className="ak-operator-tier-inline">{tier}</span>}
        <strong>{name}</strong>
        {catalogEntry?.isAssist === true && <span className="ak-assist-badge">外援</span>}
      </span>
      <PlanACovenantPills
        covenants={covenants}
        coreCovenants={catalog.coreCovenants}
        containerClassName="ak-operator-covenants"
        pillClassName="ak-cov-pill"
      />
      <small>{role}</small>
      {usage && <em>{usage}</em>}
    </span>
  </button>;
}
