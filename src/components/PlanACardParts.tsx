// 青逝痕 Tenkinoko 制作
import { useState } from 'react';
import { resolveOperatorAvatars, type OperatorTier } from '../data/prtsAvatars';
import type { SeasonCatalog, SeasonOperatorEntry } from '../data/seasonCatalog';

export interface PrimaryPortraitCandidate {
  isSingle: boolean;
  cleanName: string;
  urls: string[];
  canonicalTier?: OperatorTier;
}

const stripQuotes = (raw: string) => raw.replace(/["“”'‘’「」『』]/g, '').trim();

/**
 * Resolves whether an operator label points to a single operator portrait with local/remote URLs.
 */
export function getPrimaryPortraitCandidate(rawName: string): PrimaryPortraitCandidate {
  const resolved = resolveOperatorAvatars(rawName);
  const primary = resolved[0];
  const urls = [primary?.avatarUrl, primary?.remoteAvatarUrl].filter(
    (u, idx, arr): u is string => Boolean(u) && arr.indexOf(u) === idx,
  );
  return {
    isSingle: resolved.length === 1 && urls.length > 0,
    cleanName: primary?.cleanName || stripQuotes(rawName) || rawName,
    urls,
    canonicalTier: primary?.canonicalTier,
  };
}

/**
 * Matches a SeasonCatalog operator entry while normalizing quoted names like “暴躁铁皮”
 * without leaking generic placeholder aliases onto unrelated operator pools.
 */
export function findCatalogOperator(
  rawName: string,
  catalog: SeasonCatalog,
  cleanName?: string,
): SeasonOperatorEntry | undefined {
  const unquoted = stripQuotes(rawName);
  const direct =
    catalog.operatorByName.get(rawName)
    ?? catalog.operatorByName.get(unquoted)
    ?? catalog.operatorByName.get(`“${unquoted}”`)
    ?? catalog.operatorByName.get(catalog.charIdToOperator[rawName]);
  if (direct) return direct;
  if (cleanName && cleanName === unquoted) {
    return catalog.operatorByName.get(cleanName) ?? catalog.operatorByName.get(`“${cleanName}”`);
  }
  return undefined;
}

/**
 * Full-bleed Plan A left portrait with automatic local -> remote -> monogram fallback.
 */
export function PlanAPortrait({
  name,
  wrapperClassName,
  imgClassName,
  fallbackClassName,
  loading = 'lazy',
}: {
  name: string;
  wrapperClassName: string;
  imgClassName: string;
  fallbackClassName: string;
  loading?: 'lazy' | 'eager';
}) {
  const candidate = getPrimaryPortraitCandidate(name);
  const key = `${name}|${candidate.urls.join('|')}`;
  const [stage, setStage] = useState<{ key: string; idx: number }>({ key, idx: 0 });
  const idx = stage.key === key ? stage.idx : 0;
  const src = candidate.urls[idx] ?? null;

  return (
    <span className={wrapperClassName} aria-hidden="true">
      {src ? (
        <img
          src={src}
          alt=""
          loading={loading}
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          className={imgClassName}
          onError={() => setStage({ key, idx: idx + 1 })}
        />
      ) : (
        <span className={fallbackClassName}>{candidate.cleanName.slice(0, 1) || '?'}</span>
      )}
    </span>
  );
}

/**
 * Dual-color covenant capsules (core Endfield yellow vs. sub PRTS cyan).
 */
export function PlanACovenantPills({
  covenants,
  coreCovenants,
  containerClassName,
  pillClassName,
}: {
  covenants: readonly string[];
  coreCovenants: readonly string[];
  containerClassName: string;
  pillClassName: string;
}) {
  if (!covenants.length) return null;
  const coreSet = new Set(coreCovenants);
  return (
    <span className={containerClassName}>
      {covenants.map(cov => (
        <span
          key={cov}
          className={`${pillClassName} ${coreSet.has(cov) ? 'is-core' : 'is-sub'}`}
        >
          {cov}
        </span>
      ))}
    </span>
  );
}
