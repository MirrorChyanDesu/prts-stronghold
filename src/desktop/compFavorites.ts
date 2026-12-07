import { buildOperatorSearchIndex, matchesOperatorQuery } from '../data/operatorSearchAlias';
import type { MetaCompGuide } from '../data/strongholdData';
import { resolveCompSequence, type CompSequenceId } from '../data/seasonMeta';
import { matchesCovenantQuery, type CompBanEvaluation } from '../utils/tacticalLogic';

const FAVORITES_KEY = 'stronghold.comp.favorites.v1';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type CompSourceTag = 'local' | 'online' | 'favorite';
export type CompSortMode = 'fit' | 'likes' | 'comments' | 'date';

export interface CompSourceFilterState {
  all: boolean;
  tags: CompSourceTag[];
}

export const DEFAULT_SOURCE_FILTER: CompSourceFilterState = { all: true, tags: [] };

export function loadFavoriteCompIds(storage?: Store): string[] {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return [];
    const parsed: unknown = JSON.parse(store.getItem(FAVORITES_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))];
  } catch {
    return [];
  }
}

export function saveFavoriteCompIds(ids: readonly string[], storage?: Store): string[] {
  const unique = [...new Set(ids.filter(id => typeof id === 'string' && id.trim().length > 0))];
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    store?.setItem(FAVORITES_KEY, JSON.stringify(unique));
  } catch {
    // 忽略本地存储写入失败
  }
  return unique;
}

export function setFavoriteCompId(compId: string, active: boolean, storage?: Store): string[] {
  const current = loadFavoriteCompIds(storage);
  const without = current.filter(id => id !== compId);
  const next = active ? [compId, ...without] : without;
  return saveFavoriteCompIds(next, storage);
}

export function toggleFavoriteCompId(compId: string, storage?: Store): string[] {
  const current = loadFavoriteCompIds(storage);
  const next = current.includes(compId)
    ? current.filter(id => id !== compId)
    : [compId, ...current];
  return saveFavoriteCompIds(next, storage);
}

export function toggleCompSourceFilter(
  _current: CompSourceFilterState,
  clicked: 'all' | CompSourceTag,
): CompSourceFilterState {
  if (clicked === 'all') {
    return { all: true, tags: [] };
  }
  return { all: false, tags: [clicked] };
}

export function resolveCompSourceKind(comp: Pick<MetaCompGuide, 'id' | 'sourceKind'>): 'builtin' | 'custom' | 'plaza' {
  if (comp.sourceKind === 'plaza') return 'plaza';
  if (comp.sourceKind === 'custom' || comp.id.startsWith('workshop-')) return 'custom';
  return 'builtin';
}

const operatorSearchIndexCache = new Map<string, string>();
function getOperatorSearchIndex(name: string): string {
  let cached = operatorSearchIndexCache.get(name);
  if (cached === undefined) {
    cached = buildOperatorSearchIndex(name, '', '');
    operatorSearchIndexCache.set(name, cached);
  }
  return cached;
}

function matchesSearchQuery(comp: MetaCompGuide, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const kind = resolveCompSourceKind(comp);
  if (q === '自建' && kind === 'custom') return true;
  if (q === '本地' && kind !== 'plaza') return true;
  if (q === '线上' && kind === 'plaza') return true;
  if (comp.title.toLowerCase().includes(q)) return true;
  if (comp.subtitle.toLowerCase().includes(q)) return true;
  if (comp.strategist.toLowerCase().includes(q)) return true;
  if (comp.covenants.some(c => c.toLowerCase().includes(q) || matchesCovenantQuery(c, q))) return true;
  if (comp.cardCovenants?.some(c => c.toLowerCase().includes(q) || matchesCovenantQuery(c, q))) return true;
  const combinedCovenants = [...comp.covenants, ...(comp.cardCovenants ?? [])].join(' ');
  if (combinedCovenants && matchesCovenantQuery(combinedCovenants, q)) return true;
  if (comp.coverOps?.some(op => matchesOperatorQuery(getOperatorSearchIndex(op), q))) return true;
  for (const phase of comp.phases) {
    if (phase.fieldOperators.some(op => matchesOperatorQuery(getOperatorSearchIndex(op.name), q))) return true;
    if (phase.benchOperators.some(op => matchesOperatorQuery(getOperatorSearchIndex(op.name), q))) return true;
  }
  return false;
}

export interface FilterAndSortOptions {
  sequence?: CompSequenceId | 'all';
  difficulty: string;
  sourceFilter: CompSourceFilterState;
  sortMode: CompSortMode;
  searchQuery?: string;
  favoriteIds: ReadonlySet<string>;
}

export function filterAndSortEvaluations(
  evaluations: readonly CompBanEvaluation[],
  options: FilterAndSortOptions,
): CompBanEvaluation[] {
  const { difficulty, sourceFilter, sortMode, searchQuery = '', favoriteIds } = options;

  const filtered = evaluations.filter(ev => {
    const comp = ev.comp;
    if (options.sequence && options.sequence !== 'all' && resolveCompSequence(comp.seasonId) !== options.sequence) return false;
    if (difficulty !== '全部' && comp.difficulty !== difficulty) {
      return false;
    }
    if (!sourceFilter.all && sourceFilter.tags.length > 0) {
      const kind = resolveCompSourceKind(comp);
      const matchesLocal = sourceFilter.tags.includes('local') && kind !== 'plaza';
      const matchesOnline = sourceFilter.tags.includes('online') && kind === 'plaza';
      const matchesFav = sourceFilter.tags.includes('favorite') && favoriteIds.has(comp.id);
      if (!matchesLocal && !matchesOnline && !matchesFav) {
        return false;
      }
    }
    return matchesSearchQuery(comp, searchQuery);
  });

  if (sortMode === 'fit') {
    return [...filtered].sort((a, b) => b.score - a.score || (b.comp.likeCount ?? 0) - (a.comp.likeCount ?? 0));
  }

  return [...filtered].sort((a, b) => {
    if (sortMode === 'likes') {
      const diff = (b.comp.likeCount ?? 0) - (a.comp.likeCount ?? 0);
      if (diff !== 0) return diff;
    } else if (sortMode === 'comments') {
      const diff = (b.comp.commentCount ?? 0) - (a.comp.commentCount ?? 0);
      if (diff !== 0) return diff;
    } else if (sortMode === 'date') {
      const ta = a.comp.updatedAt ? Date.parse(a.comp.updatedAt) || 0 : 0;
      const tb = b.comp.updatedAt ? Date.parse(b.comp.updatedAt) || 0 : 0;
      if (tb !== ta) return tb - ta;
    }
    return b.score - a.score || (b.comp.likeCount ?? 0) - (a.comp.likeCount ?? 0);
  });
}
