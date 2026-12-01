export type WorkshopDifficulty = '新手轮椅' | '进阶公式' | '高难上限';
export type WorkshopDirection = 'up' | 'right' | 'down' | 'left';
export type WorkshopUnitModule = '' | 'none' | 'X' | 'Y' | 'Δ';
export type WorkshopUnitElite = 0 | 1 | 2;

export interface WorkshopUnit {
  opId: string;
  tier: number;
  skill: 0 | 1 | 2 | 3;
  module?: WorkshopUnitModule;
  elite?: WorkshopUnitElite;
  isCore: boolean;
  equips: string[];
  note: string;
}

export interface WorkshopStage {
  id: string;
  name: string;
  startRound: number;
  endRound: number;
  recommendedLevel: number;
  stageNote: string;
  gearNote: string;
  units: WorkshopUnit[];
}

export interface WorkshopRound {
  round: number;
  level: number;
  instruction: string;
  isManual: boolean;
}

export interface WorkshopAlliance {
  name: string;
  count: number;
  required: boolean;
}

export interface WorkshopBanPolicy {
  strictCoreOnly: boolean;
  criticalOperators: string[];
  coreCovenants: string[];
}

export interface WorkshopPlacement {
  opId: string;
  x: number;
  y: number;
  dir: WorkshopDirection;
  order: number;
}

export interface WorkshopFormation {
  formationId: string;
  name: string;
  condition: string;
  placements: WorkshopPlacement[];
}

export interface WorkshopLineup {
  id: string;
  schemaVersion: 1;
  seasonId: string;
  title: string;
  category: WorkshopDifficulty;
  strategist: string;
  strategistNote: string;
  summary: {
    build: string;
    tempo: string;
    gear: string;
    referenceImageUrl: string;
    referenceImageSource?: 'auto' | 'custom';
  };
  alliances: WorkshopAlliance[];
  stages: WorkshopStage[];
  prepZone: string[];
  rounds: WorkshopRound[];
  mapPositions: Record<string, WorkshopFormation[]>;
  coverOps?: string[];
  source?: 'local' | 'community';
  origin?: 'local' | 'plaza' | 'builtin';
  cloudCompId?: string;
  likeCount?: number;
  commentCount?: number;
  favoriteCount?: number;
  author?: { deviceId?: string; nickname?: string };
  updatedAt: string;
  /** 跨阶段切换或人数降为零后，仍记住作者显式指定的权重。 */
  allianceRequirements?: Record<string, boolean>;
  banPolicy?: WorkshopBanPolicy;
}

const LEGACY_IMAGE_PREFIXES = ['/assets/community/', '/assets/aegir-guide/', '/assets/aistudio/'] as const;

export function sanitizeLegacyReferenceImageUrl(url: string): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (LEGACY_IMAGE_PREFIXES.some(prefix => trimmed.startsWith(prefix))) {
    return '';
  }
  return trimmed;
}

export function sanitizeWorkshopLineupLegacyImages(lineup: WorkshopLineup): {
  lineup: WorkshopLineup;
  changed: boolean;
} {
  const currentUrl = lineup.summary.referenceImageUrl;
  const nextUrl = sanitizeLegacyReferenceImageUrl(currentUrl);
  if (nextUrl === currentUrl) {
    return { lineup, changed: false };
  }
  const nextSummary: WorkshopLineup['summary'] = {
    build: lineup.summary.build,
    tempo: lineup.summary.tempo,
    gear: lineup.summary.gear,
    referenceImageUrl: nextUrl,
  };
  if (nextUrl && lineup.summary.referenceImageSource) {
    nextSummary.referenceImageSource = lineup.summary.referenceImageSource;
  }
  return {
    lineup: {
      ...lineup,
      summary: nextSummary,
    },
    changed: true,
  };
}

const VALID_MODULES = new Set<WorkshopUnitModule>(['', 'none', 'X', 'Y', 'Δ']);

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const string = (v: unknown): v is string => typeof v === 'string';
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(string);
const numberIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const safeKey = (v: unknown): v is string =>
  string(v) && !!v.trim() && !['__proto__', 'constructor', 'prototype'].includes(v);
const fields = (v: Record<string, unknown>, keys: string[]) => keys.every(k => string(v[k]));
const optional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || check(v);
const unique = (values: unknown[]) => new Set(values).size === values.length;

function validUnit(u: unknown): u is WorkshopUnit {
  return (
    record(u) &&
    safeKey(u.opId) &&
    numberIn(u.tier, 1, 6) &&
    numberIn(u.skill, 0, 3) &&
    optional(u.module, v => string(v) && VALID_MODULES.has(v as WorkshopUnitModule)) &&
    optional(u.elite, v => numberIn(v, 0, 2)) &&
    typeof u.isCore === 'boolean' &&
    strings(u.equips) &&
    string(u.note)
  );
}

function validFormation(f: unknown): f is WorkshopFormation {
  if (!record(f) || !safeKey(f.formationId) || !fields(f, ['name', 'condition']) || !Array.isArray(f.placements)) {
    return false;
  }
  return (
    f.placements.every(
      p =>
        record(p) &&
        safeKey(p.opId) &&
        numberIn(p.x, 0, 9) &&
        numberIn(p.y, 0, 5) &&
        numberIn(p.order, 1, Number.MAX_SAFE_INTEGER) &&
        string(p.dir) &&
        ['up', 'right', 'down', 'left'].includes(p.dir),
    ) &&
    unique(f.placements.map(p => p.opId)) &&
    unique(f.placements.map(p => p.order)) &&
    unique(f.placements.map(p => p.x + ',' + p.y))
  );
}

export function validLineup(l: unknown): l is WorkshopLineup {
  if (
    !record(l) ||
    l.schemaVersion !== 1 ||
    !safeKey(l.id) ||
    !fields(l, ['seasonId', 'title', 'strategist', 'strategistNote', 'updatedAt']) ||
    !string(l.category) ||
    !['新手轮椅', '进阶公式', '高难上限'].includes(l.category) ||
    !record(l.summary) ||
    !fields(l.summary, ['build', 'tempo', 'gear', 'referenceImageUrl']) ||
    !optional(l.summary.referenceImageSource, v => v === 'auto' || v === 'custom') ||
    !strings(l.prepZone)
  ) {
    return false;
  }
  if (!Array.isArray(l.stages) || !numberIn(l.stages.length, 1, 15)) return false;
  let next = 1;
  for (const s of l.stages) {
    if (
      !record(s) ||
      !safeKey(s.id) ||
      !fields(s, ['name', 'stageNote', 'gearNote']) ||
      s.startRound !== next ||
      !numberIn(s.endRound, next, 15) ||
      !numberIn(s.recommendedLevel, 1, 6) ||
      !Array.isArray(s.units) ||
      !s.units.every(validUnit)
    ) {
      return false;
    }
    next = s.endRound + 1;
  }
  if (next !== 16 || !unique(l.stages.map(s => s.id))) return false;
  return (
    Array.isArray(l.rounds) &&
    l.rounds.length === 15 &&
    l.rounds.every((r, i) => record(r) && r.round === i + 1 && numberIn(r.level, 1, 6) && string(r.instruction) && typeof r.isManual === 'boolean') &&
    Array.isArray(l.alliances) &&
    l.alliances.every(a => record(a) && safeKey(a.name) && numberIn(a.count, 0, Number.MAX_SAFE_INTEGER) && typeof a.required === 'boolean') &&
    record(l.mapPositions) &&
    Object.entries(l.mapPositions).every(
      ([id, forms]) => safeKey(id) && Array.isArray(forms) && forms.length <= 3 && forms.every(validFormation) && unique(forms.map(f => f.formationId)),
    ) &&
    optional(l.allianceRequirements, v => record(v) && Object.entries(v).every(([k, b]) => safeKey(k) && typeof b === 'boolean')) &&
    optional(l.author, v => record(v) && optional(v.deviceId, string) && optional(v.nickname, string)) &&
    optional(l.banPolicy, v => record(v) && typeof v.strictCoreOnly === 'boolean' && strings(v.criticalOperators) && strings(v.coreCovenants)) &&
    optional(l.coverOps, strings) &&
    optional(l.source, v => v === 'local' || v === 'community') &&
    optional(l.origin, v => v === 'local' || v === 'plaza' || v === 'builtin') &&
    optional(l.cloudCompId, string) &&
    optional(l.likeCount, v => numberIn(v, 0, Number.MAX_SAFE_INTEGER)) &&
    optional(l.commentCount, v => numberIn(v, 0, Number.MAX_SAFE_INTEGER)) &&
    optional(l.favoriteCount, v => numberIn(v, 0, Number.MAX_SAFE_INTEGER))
  );
}
