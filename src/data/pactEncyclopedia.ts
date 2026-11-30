// 青逝痕 Tenkinoko 制作
import rawData from './pactEncyclopediaData.json';

export interface PactOperator {
  id: string;
  charId: string;
  name: string;
  tier: number;
  price: number;
  skillIndex: number;
  bonds: string[];
  triggerKind: string;
  triggerWhen: string;
  triggerLabel: string;
  normalDesc: string;
  eliteDesc: string;
  isHidden: boolean;
}

export interface PactCovenant {
  id: string;
  name: string;
  kind: 'core' | 'sub';
  activeCount: number;
  isActiveInDeck: boolean;
  formula: string;
  officialDesc: string;
  operatorCount: number;
}

export interface PactWeapon {
  id: string;
  trapId: string;
  name: string;
  tier: number;
  price: number;
  itemType: string;
  giveBond: string;
  canGiveBond: boolean;
  normalDesc: string;
  eliteDesc: string;
  hideInShop: boolean;
}

export interface PactStrategy {
  id: string;
  name: string;
  title: string;
  hp: number;
  bandType: string;
  relateBonds: string[];
  effect: string;
  image: string;
}

export interface PactBoss {
  bossId: string;
  enemyId: string;
  name: string;
  isHidden: boolean;
  baseStats: { hp: number; atk: number; def: number; res: number } | null;
  hpByMode: {
    abyss: number;
    hard: number;
    normal: number;
    single20: number;
    single15: number;
  };
}

export interface PactEnemy {
  id: string;
  name: string;
  hp: number;
  atk: number;
  def: number;
  res: number;
  isBoss: boolean;
  specialType: string;
  hasPortrait: boolean;
}

export interface PactEncyclopediaDataset {
  version: string;
  operators: PactOperator[];
  covenants: PactCovenant[];
  weapons: PactWeapon[];
  strategies: PactStrategy[];
  bosses: PactBoss[];
  enemies: PactEnemy[];
}

export const PACT_ENCYCLOPEDIA = rawData as PactEncyclopediaDataset;
export const PACT_OPERATORS: readonly PactOperator[] = PACT_ENCYCLOPEDIA.operators;
export const PACT_COVENANTS: readonly PactCovenant[] = PACT_ENCYCLOPEDIA.covenants;
export const PACT_WEAPONS: readonly PactWeapon[] = PACT_ENCYCLOPEDIA.weapons;
export const PACT_STRATEGIES: readonly PactStrategy[] = PACT_ENCYCLOPEDIA.strategies;
export const PACT_BOSSES: readonly PactBoss[] = PACT_ENCYCLOPEDIA.bosses;
export const PACT_ENEMIES: readonly PactEnemy[] = PACT_ENCYCLOPEDIA.enemies;

export const ROMAN_TIER: Record<number, string> = {
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
  5: 'V',
  6: 'VI',
};

export interface OperatorFilterOptions {
  selectedBonds: string[];
  matchMode: 'and' | 'or';
  query: string;
  triggerKind: string;
  tier: number | 'all';
  excludeBanned: boolean;
  bannedCovenants: string[];
  onlyCompNames?: Set<string> | null;
  sortBy: 'tier' | 'name' | 'comp';
  compNames?: Set<string>;
}

export function filterPactOperators(
  operators: readonly PactOperator[],
  options: OperatorFilterOptions,
): PactOperator[] {
  const q = options.query.trim().toLowerCase();
  const bannedSet = options.excludeBanned && options.bannedCovenants.length > 0
    ? new Set(options.bannedCovenants)
    : null;

  const filtered = operators.filter((op) => {
    if (options.tier !== 'all' && op.tier !== options.tier) return false;
    if (options.triggerKind !== '全部' && op.triggerKind !== options.triggerKind) return false;
    if (options.onlyCompNames && !options.onlyCompNames.has(op.name)) return false;

    if (bannedSet && op.bonds.length > 0 && op.bonds.every((b) => bannedSet.has(b))) {
      return false;
    }

    if (options.selectedBonds.length > 0) {
      if (options.matchMode === 'and') {
        if (!options.selectedBonds.every((b) => op.bonds.includes(b))) return false;
      } else {
        if (!options.selectedBonds.some((b) => op.bonds.includes(b))) return false;
      }
    }

    if (q) {
      const hay = `${op.name} ${op.bonds.join(' ')} ${op.triggerLabel} ${op.normalDesc} ${op.eliteDesc}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  if (options.sortBy === 'name') {
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
  }
  if (options.sortBy === 'comp' && options.compNames && options.compNames.size > 0) {
    return [...filtered].sort((a, b) => {
      const ca = options.compNames!.has(a.name) ? 1 : 0;
      const cb = options.compNames!.has(b.name) ? 1 : 0;
      if (ca !== cb) return cb - ca;
      return a.tier - b.tier;
    });
  }
  return filtered;
}

export function filterPactWeapons(
  weapons: readonly PactWeapon[],
  options: {
    query: string;
    scope: 'all' | 'transfer' | 'recipe' | 'upgradable';
    tier: number | 'all';
    bond: string;
    recipeNames: Set<string>;
    excludeBanned: boolean;
    bannedCovenants: string[];
  },
): PactWeapon[] {
  const q = options.query.trim().toLowerCase();
  const bannedSet = options.excludeBanned && options.bannedCovenants.length > 0
    ? new Set(options.bannedCovenants)
    : null;

  return weapons.filter((w) => {
    if (options.tier !== 'all' && w.tier !== options.tier) return false;
    if (options.scope === 'transfer' && !w.giveBond) return false;
    if (options.scope === 'recipe' && !options.recipeNames.has(w.name)) return false;
    if (options.scope === 'upgradable' && !w.eliteDesc) return false;
    if (options.bond !== '全部' && w.giveBond !== options.bond) return false;
    if (bannedSet && w.giveBond && bannedSet.has(w.giveBond)) return false;
    if (q) {
      const hay = `${w.name} ${w.giveBond} ${w.normalDesc} ${w.eliteDesc}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function filterPactStrategies(
  strategies: readonly PactStrategy[],
  options: { query: string; scope: 'all' | 'general' | 'bond'; bond: string },
): PactStrategy[] {
  const q = options.query.trim().toLowerCase();
  return strategies.filter((s) => {
    if (options.scope === 'general' && s.relateBonds.length > 0) return false;
    if (options.scope === 'bond' && s.relateBonds.length === 0) return false;
    if (options.bond !== '全部' && !s.relateBonds.includes(options.bond)) return false;
    if (q) {
      const hay = `${s.name} ${s.title} ${s.relateBonds.join(' ')} ${s.effect}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function filterPactEnemies(
  enemies: readonly PactEnemy[],
  options: {
    query: string;
    scope: 'all' | 'boss' | string;
    sortBy: 'hp' | 'atk' | 'def' | 'res';
  },
): PactEnemy[] {
  const q = options.query.trim().toLowerCase();
  const filtered = enemies.filter((e) => {
    if (options.scope === 'boss' && !e.isBoss) return false;
    if (options.scope !== 'all' && options.scope !== 'boss' && e.specialType !== options.scope) return false;
    if (q) {
      const hay = `${e.name} ${e.specialType} ${e.id}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  return [...filtered].sort((a, b) => b[options.sortBy] - a[options.sortBy]);
}
