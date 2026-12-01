import {
  sanitizeLegacyReferenceImageUrl,
  sanitizeWorkshopLineupLegacyImages as sanitizeWorkshopLineupLegacyImagesRaw,
  validLineup as validLineupRaw,
} from './lineupValidator.mjs';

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

export { sanitizeLegacyReferenceImageUrl };

export function sanitizeWorkshopLineupLegacyImages(lineup: WorkshopLineup): {
  lineup: WorkshopLineup;
  changed: boolean;
} {
  return sanitizeWorkshopLineupLegacyImagesRaw(lineup) as {
    lineup: WorkshopLineup;
    changed: boolean;
  };
}

export function validLineup(l: unknown): l is WorkshopLineup {
  return validLineupRaw(l);
}
