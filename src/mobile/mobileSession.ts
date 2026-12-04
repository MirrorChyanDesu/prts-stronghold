// 青逝痕 Tenkinoko 制作
import { ALL_CORE_COVENANT_NAMES, ALL_SUB_COVENANT_NAMES, BAN_SENSITIVE_OPERATORS, META_COMPS } from '../data/strongholdData';
import type { BanPickState } from '../utils/tacticalLogic';
import { parseCovenantScan, type CovenantScan } from './covenantScan';

export type MobileStep = 'ban' | 'plans' | 'guide' | 'report' | 'library';
export type OperatorOwnership = 'owned' | 'elite';

export interface MobileSession {
  step: MobileStep;
  bans: BanPickState;
  compId: string | null;
  rounds: Record<string, number>;
  /** 每套阵容已抓干员打卡（owned=已到手，elite=已精锐）；开新局自动清空 */
  ownedOperators?: Record<string, Record<string, OperatorOwnership>>;
  scanId?: string;
  scanComplete?: boolean;
  confirmedCovenants?: string[];
  captureMatchSerial?: number;
  captureRound?: number;
  liveRound?: number;
}

export const MOBILE_SESSION_KEY = 'prts_mobile_match_v1';
export const MOBILE_FAVORITES_KEY = 'prts_mobile_favorites_v1';

export const emptySession = (): MobileSession => ({
  step: 'ban',
  bans: { bannedCovenants: [], bannedOperators: [] },
  compId: null,
  rounds: {},
  ownedOperators: {},
});

const compIds = new Set(META_COMPS.map(comp => comp.id));
const DYNAMIC_COMP_ID_PATTERN = /^(?:plaza|share|custom|workshop|lineup|user|imported|cmp|comp)-[A-Za-z0-9._-]{2,80}$/;
const covenantNames = new Set<string>([...ALL_CORE_COVENANT_NAMES, ...ALL_SUB_COVENANT_NAMES]);
const operatorNames = new Set<string>(BAN_SENSITIVE_OPERATORS.map(op => op.name));

export function isAcceptableCompId(id: unknown): id is string {
  if (typeof id !== 'string') return false;
  if (id.length === 0 || id.length > 96 || id.trim() !== id) return false;
  return compIds.has(id) || DYNAMIC_COMP_ID_PATTERN.test(id);
}

export function restoreFavorites(raw: string | null): string[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id): id is string => isAcceptableCompId(id)))];
  } catch {
    return [];
  }
}

export function toggleFavoriteId(favorites: string[], compId: string): string[] {
  if (!isAcceptableCompId(compId)) return favorites;
  return favorites.includes(compId) ? favorites.filter(id => id !== compId) : [compId, ...favorites];
}

export function nextOwnershipState(current: OperatorOwnership | undefined): OperatorOwnership | undefined {
  if (!current) return 'owned';
  if (current === 'owned') return 'elite';
  return undefined;
}

export function restoreSession(raw: string | null): MobileSession {
  const fallback = emptySession();
  try {
    const value = JSON.parse(raw || 'null');
    if (!value || typeof value !== 'object') return fallback;
    const filterNames = (items: unknown, names: Set<string>): string[] => Array.isArray(items)
      ? [...new Set(items.filter((name): name is string => typeof name === 'string' && names.has(name)))] : [];
    const rounds: Record<string, number> = {};
    for (const [id, round] of Object.entries(value.rounds || {})) {
      if (isAcceptableCompId(id) && typeof round === 'number' && Number.isFinite(round)) rounds[id] = Math.max(1, Math.min(15, Math.trunc(round)));
    }
    const ownedOperators: Record<string, Record<string, OperatorOwnership>> = {};
    if (value.ownedOperators && typeof value.ownedOperators === 'object') {
      for (const [cid, entries] of Object.entries(value.ownedOperators as Record<string, unknown>)) {
        if (!isAcceptableCompId(cid) || !entries || typeof entries !== 'object') continue;
        const clean: Record<string, OperatorOwnership> = {};
        for (const [opName, st] of Object.entries(entries as Record<string, unknown>)) {
          if (typeof opName === 'string' && opName.trim() && (st === 'owned' || st === 'elite')) {
            clean[opName.trim()] = st;
          }
        }
        if (Object.keys(clean).length > 0) ownedOperators[cid] = clean;
      }
    }
    const compId = isAcceptableCompId(value.compId) ? value.compId : null;
    const step = ['ban', 'plans', 'guide', 'report', 'library'].includes(value.step) ? value.step : 'ban';
    const captureMatchSerial = typeof value.captureMatchSerial === 'number' && Number.isFinite(value.captureMatchSerial) && value.captureMatchSerial >= 1
      ? Math.trunc(value.captureMatchSerial)
      : undefined;
    const captureRound = typeof value.captureRound === 'number' && Number.isFinite(value.captureRound)
      ? Math.max(1, Math.min(15, Math.trunc(value.captureRound)))
      : undefined;
    const liveRound = typeof value.liveRound === 'number' && Number.isFinite(value.liveRound)
      ? Math.max(1, Math.min(15, Math.trunc(value.liveRound)))
      : undefined;
    return {
      step: step === 'guide' && !compId ? 'plans' : step,
      compId,
      rounds,
      ownedOperators,
      ...(captureMatchSerial ? { captureMatchSerial } : {}),
      ...(captureRound ? { captureRound } : {}),
      ...(liveRound ? { liveRound } : {}),
      ...(typeof value.scanId === 'string'
        ? {
            scanId: value.scanId,
            scanComplete: value.scanComplete === true,
            confirmedCovenants: value.scanComplete === true ? [...covenantNames] : filterNames(value.confirmedCovenants, covenantNames),
          }
        : {}),
      bans: {
        bannedCovenants: filterNames(value.bans?.bannedCovenants, covenantNames),
        bannedOperators: filterNames(value.bans?.bannedOperators, operatorNames),
      },
    };
  } catch {
    return fallback;
  }
}

export type MobileAction =
  | { type: 'applyScan'; scan: CovenantScan }
  | { type: 'applyLanSync'; bannedCovenants: string[]; round: number; selectedCompId?: string }
  | { type: 'applyCaptureSync'; matchSerial: number; bansConfirmed: boolean; bannedCovenants: string[]; round: number }
  | { type: 'ban'; group: keyof BanPickState; name: string }
  | { type: 'step'; step: MobileStep }
  | { type: 'choose'; id: string }
  | { type: 'round'; round: number }
  | { type: 'toggleOwned'; compId: string; name: string }
  | { type: 'clearOwned'; compId: string }
  | { type: 'clearBans' }
  | { type: 'newMatch' };

function sameStringArray(a: readonly string[] | undefined, b: readonly string[]): boolean {
  if (!a) return b.length === 0;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function mobileReducer(state: MobileSession, action: MobileAction): MobileSession {
  switch (action.type) {
    case 'applyScan': {
      const scan = parseCovenantScan(JSON.stringify(action.scan));
      if (!scan?.id || scan.id === state.scanId || !['ready', 'incomplete'].includes(scan.status) || !scan.seenCovenants.length) return state;
      const next = scan.status === 'ready' ? emptySession() : state;
      return {
        ...next,
        step: 'ban',
        scanId: scan.id,
        scanComplete: scan.complete,
        confirmedCovenants: [...covenantNames].filter(name => scan.seenCovenants.includes(name)),
        bans: { ...next.bans, bannedCovenants: scan.bannedCovenants },
      };
    }
    case 'applyLanSync': {
      const cleanBans = [...new Set(action.bannedCovenants.filter(name => covenantNames.has(name)))];
      const clampedRound = Math.max(1, Math.min(15, Math.trunc(action.round || 1)));
      const isLanNewMatch = clampedRound === 1 && (state.liveRound ?? 0) > 2;
      const seedRounds = isLanNewMatch ? {} : state.rounds;
      const nextLiveRound = action.round >= 1 ? clampedRound : state.liveRound;
      const nextCompId = state.compId || (action.selectedCompId && isAcceptableCompId(action.selectedCompId) ? action.selectedCompId : null);
      const roundChanged = Boolean(nextCompId && seedRounds[nextCompId] !== clampedRound);
      const nextRounds = roundChanged && nextCompId ? { ...seedRounds, [nextCompId]: clampedRound } : seedRounds;
      const applyBans = cleanBans.length > 0;
      const bansSame = !applyBans || sameStringArray(state.bans.bannedCovenants, cleanBans);
      const scanSame = !applyBans || (
        state.scanId === 'lan-sync'
        && state.scanComplete === true
        && (state.confirmedCovenants?.length ?? 0) === covenantNames.size
      );
      if (!isLanNewMatch && nextCompId === state.compId && nextRounds === state.rounds && nextLiveRound === state.liveRound && bansSame && scanSame) {
        return state;
      }
      const nextBans = applyBans
        ? (bansSame ? state.bans : { ...state.bans, bannedCovenants: cleanBans })
        : state.bans;
      return {
        ...state,
        compId: nextCompId,
        rounds: nextRounds,
        ...(nextLiveRound ? { liveRound: nextLiveRound } : {}),
        ...(applyBans
          ? {
              scanId: 'lan-sync',
              scanComplete: true,
              confirmedCovenants: scanSame && state.confirmedCovenants ? state.confirmedCovenants : [...covenantNames],
              bans: nextBans,
            }
          : {}),
      };
    }
    case 'applyCaptureSync': {
      const nextMatchSerial = Math.max(1, Math.trunc(action.matchSerial || 1));
      const scanId = `vpn-${nextMatchSerial}`;
      const isNewVpnMatch = state.captureMatchSerial !== undefined
        ? state.captureMatchSerial !== nextMatchSerial
        : Boolean(state.scanId && state.scanId.startsWith('vpn-') && state.scanId !== scanId);
      const base = isNewVpnMatch ? emptySession() : state;
      const cleanBans = [...new Set(action.bannedCovenants.filter(name => covenantNames.has(name)))];
      const clampedRound = action.round >= 1 ? Math.max(1, Math.min(15, Math.trunc(action.round))) : 0;
      const enteringFirstVpnCombat = !base.captureRound && clampedRound >= 1;
      const seedRounds = enteringFirstVpnCombat ? {} : base.rounds;
      const nextCaptureRound = clampedRound > 0 ? clampedRound : base.captureRound;
      const nextLiveRound = clampedRound > 0 ? clampedRound : base.liveRound;
      const roundChanged = Boolean(base.compId && clampedRound > 0 && seedRounds[base.compId] !== clampedRound);
      const nextRounds = roundChanged && base.compId
        ? { ...seedRounds, [base.compId]: clampedRound }
        : seedRounds;
      const bansSame = !action.bansConfirmed || sameStringArray(base.bans.bannedCovenants, cleanBans);
      const scanSame = !action.bansConfirmed || (
        base.scanId === scanId
        && base.scanComplete === true
        && (base.confirmedCovenants?.length ?? 0) === covenantNames.size
      );
      if (
        !isNewVpnMatch
        && !enteringFirstVpnCombat
        && base.captureMatchSerial === nextMatchSerial
        && nextRounds === base.rounds
        && nextCaptureRound === base.captureRound
        && nextLiveRound === base.liveRound
        && bansSame
        && scanSame
      ) {
        return state;
      }
      const nextBans = action.bansConfirmed
        ? (bansSame ? base.bans : { ...base.bans, bannedCovenants: cleanBans })
        : base.bans;
      return {
        ...base,
        captureMatchSerial: nextMatchSerial,
        rounds: nextRounds,
        ...(nextCaptureRound ? { captureRound: nextCaptureRound } : {}),
        ...(nextLiveRound ? { liveRound: nextLiveRound } : {}),
        ...(action.bansConfirmed
          ? {
              scanId,
              scanComplete: true,
              confirmedCovenants: scanSame && base.confirmedCovenants ? base.confirmedCovenants : [...covenantNames],
              bans: nextBans,
            }
          : {}),
      };
    }
    case 'ban': {
      const list = state.bans[action.group];
      const known = action.group === 'bannedCovenants' ? covenantNames : operatorNames;
      if (!known.has(action.name)) return state;
      const confirmed = action.group === 'bannedCovenants' && state.scanId
        ? [...new Set([...(state.confirmedCovenants || []), action.name])] : state.confirmedCovenants;
      return {
        ...state,
        ...(confirmed ? { confirmedCovenants: confirmed, scanComplete: confirmed.length === covenantNames.size } : {}),
        bans: { ...state.bans, [action.group]: list.includes(action.name) ? list.filter(name => name !== action.name) : [...list, action.name] },
      };
    }
    case 'step': return { ...state, step: action.step === 'guide' && !state.compId ? 'plans' : action.step };
    case 'choose': {
      if (!isAcceptableCompId(action.id)) return state;
      const liveRound = Math.max(
        state.liveRound && state.liveRound >= 1 ? state.liveRound : 0,
        state.captureRound && state.captureRound >= 1 ? state.captureRound : 0,
      );
      const existingRound = state.rounds[action.id] || 0;
      const nextRounds = liveRound > 0 && existingRound < liveRound
        ? { ...state.rounds, [action.id]: liveRound }
        : state.rounds;
      return { ...state, step: 'guide', compId: action.id, rounds: nextRounds };
    }
    case 'round': {
      if (!Number.isFinite(action.round)) return state;
      const clamped = Math.max(1, Math.min(15, Math.trunc(action.round)));
      return {
        ...state,
        liveRound: clamped,
        ...(state.compId ? { rounds: { ...state.rounds, [state.compId]: clamped } } : {}),
      };
    }
    case 'toggleOwned': {
      if (!isAcceptableCompId(action.compId) || !action.name.trim()) return state;
      const key = action.name.trim();
      const prevAll = state.ownedOperators || {};
      const prevComp = { ...(prevAll[action.compId] || {}) };
      const next = nextOwnershipState(prevComp[key]);
      if (next) prevComp[key] = next;
      else delete prevComp[key];
      return { ...state, ownedOperators: { ...prevAll, [action.compId]: prevComp } };
    }
    case 'clearOwned': {
      const prevAll = { ...(state.ownedOperators || {}) };
      delete prevAll[action.compId];
      return { ...state, ownedOperators: prevAll };
    }
    case 'clearBans': return { ...state, scanId: undefined, scanComplete: undefined, confirmedCovenants: undefined, bans: emptySession().bans };
    case 'newMatch': return emptySession();
  }
}
