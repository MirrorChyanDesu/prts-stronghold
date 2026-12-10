// 青逝痕 Tenkinoko 制作
// Anonymous, zero-PII settled match summary reporter for `/api/v1/meta/submit`.
// Default ON with no blocking popup; silently drops on network failure without retry loops.

import { ALL_CORE_COVENANT_NAMES } from '../data/strongholdData';
import { resolveUniequipModule } from '../data/uniequipModuleMap';
import type { MobileCaptureState } from '../mobile/MobileCapturePanel';
import {
  submitAnonymousMetaTelemetry,
  type AnonymousMetaCoreOperator,
  type AnonymousMetaSubmitPayload,
  type AnonymousMetaSubmitResponse,
} from '../shared/plazaApi';
import { REPORT_SEATS, type BattleReport, type ReportSeat } from './battleReportData';
import { isCombatRound } from './battleReportExport';
import { recordStorageId, type ReportRecord } from './battleReports';
import {
  extractActivatedBonds,
  inferModeId,
  isEligibleCareerReport,
  modeHasR15,
  resolveCareerSequence,
  resolveReportSelfSeat,
} from './careerLedger';
import { computeBossAttribution } from './bossAttribution';
import { isSoloMode } from './combatTelemetry';

const ENABLED_STORAGE_KEY = 'prts:meta-telemetry-enabled:v1';
const SOLO_SALT_STORAGE_KEY = 'prts:meta-solo-salt:v1';
const SUBMITTED_KEYS_STORAGE_KEY = 'prts:meta-submitted:v1';
const MAX_SUBMITTED_KEYS = 400;

const ALLOWED_ALLY_MODES = new Set([
  'mode_multi_abyss',
  'mode_multi_hard',
  'mode_multi_normal',
  'mode_multi_funny',
]);
const EXCLUDED_MODES = new Set(['mode_training_2', 'mode_solo_stage']);
const CORE_COVENANT_SET = new Set<string>(ALL_CORE_COVENANT_NAMES);
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f-\x9f]/g;

function cleanText(raw: string | null | undefined, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(CONTROL_CHAR_RE, '').trim().slice(0, maxLen);
}

export function isValidMetaModeForPlayType(modeId: string, playType: 'ally' | 'solo'): boolean {
  if (!modeId || EXCLUDED_MODES.has(modeId)) return false;
  if (playType === 'ally') return ALLOWED_ALLY_MODES.has(modeId);
  return modeId === 'mode_single_funny' || /^mode_single_([1-9]|1\d|20)$/.test(modeId);
}

/**
 * Default ON without requiring any confirmation dialog or checkbox.
 * Remains overridable only if explicitly toggled to '0'/'false' in localStorage.
 */
export function isMetaTelemetryEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    const raw = localStorage.getItem(ENABLED_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return true;
}

export function setMetaTelemetryEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(ENABLED_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function getOrCreateSoloDeviceSalt(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = localStorage.getItem(SOLO_SALT_STORAGE_KEY);
      if (existing && /^[0-9a-f]{16,64}$/i.test(existing)) return existing.toLowerCase();
    }
  } catch {
    // ignore
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const salt = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SOLO_SALT_STORAGE_KEY, salt);
    }
  } catch {
    // ignore
  }
  return salt;
}

function readSubmittedKeyList(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(SUBMITTED_KEYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
  } catch {
    return [];
  }
}

export function hasMetaMatchSubmitted(key: string): boolean {
  if (!key) return false;
  return readSubmittedKeyList().includes(key);
}

export function markMetaMatchSubmitted(key: string): void {
  if (!key) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const prev = readSubmittedKeyList().filter(item => item !== key);
    prev.unshift(key);
    localStorage.setItem(SUBMITTED_KEYS_STORAGE_KEY, JSON.stringify(prev.slice(0, MAX_SUBMITTED_KEYS)));
  } catch {
    // ignore quota errors
  }
}

// Pure-JS SHA-256 fallback for environments where WebCrypto subtle is unavailable (e.g. non-secure HTTP)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256SyncHex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (v: number, n: number) => (v >>> n) | (v << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map(v => v.toString(16).padStart(8, '0'))
    .join('');
}

export async function sha256Hex32(input: string): Promise<string> {
  try {
    if (typeof globalThis.crypto?.subtle?.digest === 'function') {
      const data = new TextEncoder().encode(input);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
      const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
      return hex.slice(0, 32);
    }
  } catch {
    // fall through to pure-JS SHA-256
  }
  return sha256SyncHex(input).slice(0, 32);
}

function clampUnitShare(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(1, Math.round(value * 10_000) / 10_000);
}

function resolveReportMaxRound(report: BattleReport): number {
  const roundNums = report.rounds.map(r => r.number).filter(n => Number.isFinite(n) && n >= 1);
  const maxCombat = report.rounds.filter(isCombatRound).reduce((m, r) => Math.max(m, r.number), 0);
  const maxDefeated = report.defeatedBossRounds.reduce((m, n) => Math.max(m, n), 0);
  const rawMax = Math.max(
    maxCombat,
    maxDefeated,
    roundNums.length > 0 ? Math.max(...roundNums) : 0,
    report.current ?? 0,
  );
  return Math.max(0, Math.min(20, Math.trunc(rawMax)));
}

/**
 * Determines whether a live match has reached an unambiguous terminal state
 * (final boss cleared or player eliminated) without prematurely firing at R14
 * on a 15-round mode where the player may continue into R15.
 */
export function isReportTerminalForMeta(
  report: BattleReport | null | undefined,
  selfSeatOverride?: ReportSeat | null,
): boolean {
  if (!report) return false;
  const modeId = inferModeId(report.mode, report.difficulty);
  if (!modeId || EXCLUDED_MODES.has(modeId)) return false;
  const maxRound = resolveReportMaxRound(report);
  if (maxRound < 3) return false;

  if (modeId === 'mode_single_funny') {
    if (report.defeatedBossRounds.includes(9)) return true;
  } else if (modeHasR15(modeId)) {
    if (report.defeatedBossRounds.includes(15)) return true;
  } else {
    if (report.defeatedBossRounds.includes(14)) return true;
  }

  const selfSeat = selfSeatOverride !== undefined ? selfSeatOverride : resolveReportSelfSeat(report);
  if (selfSeat !== null && report.eliminated[selfSeat] !== undefined) {
    return true;
  }
  return false;
}

function computePerOperatorBossShares(report: BattleReport, selfSeat: ReportSeat): Map<string, number> {
  const result = new Map<string, number>();
  const bossRounds = report.rounds.filter(
    r => report.bossRounds.includes(r.number) || r.bossOfficial.length > 0 || r.bossUplinkRows.length > 0,
  );
  if (bossRounds.length === 0) return result;

  // Prefer the final boss round (R15 if present with hits, else R14 / R9)
  const solo = isSoloMode(inferModeId(report.mode, report.difficulty));
  const sorted = [...bossRounds].sort((a, b) => b.number - a.number);
  for (const round of sorted) {
    const attr = computeBossAttribution({
      report,
      round,
      roundNo: round.number,
      solo,
      selfSeat: report.self,
      normalizeOpName: n => n,
      resolveOwner: () => undefined,
    });
    const teamTotal = attr.teamTotalDamage > 0
      ? attr.teamTotalDamage
      : Object.values(round.bossDamage).reduce((s, v) => s + (v > 0 ? v : 0), 0);
    if (teamTotal <= 0) continue;

    const opDamage = new Map<string, number>();
    const hits = round.bossOfficial.length > 0 ? round.bossOfficial : round.bossUplinkRows;
    for (const hit of hits) {
      if (hit.seat !== selfSeat || !Number.isFinite(hit.damage) || hit.damage <= 0) continue;
      if (hit.charId === '__env__' || hit.identifier === -1) continue;
      const key = cleanText(hit.charId || hit.operatorName, 48);
      if (!key) continue;
      opDamage.set(key, (opDamage.get(key) ?? 0) + hit.damage);
    }
    if (opDamage.size > 0) {
      for (const [k, dmg] of opDamage.entries()) {
        result.set(k, clampUnitShare(dmg / teamTotal));
      }
      return result;
    }
  }
  return result;
}

function extractCoreOperators(report: BattleReport, selfSeat: ReportSeat): AnonymousMetaCoreOperator[] {
  const lineup = report.lineups[selfSeat];
  const bossShares = computePerOperatorBossShares(report, selfSeat);

  // Build equip lookup by instId & identifier from SeatLineup.equips
  const equipByKey = new Map<number, string>();
  if (lineup?.equips) {
    for (const eq of lineup.equips) {
      const label = cleanText(eq.trapId || eq.chessId || eq.name, 48);
      if (!label) continue;
      if (Number.isFinite(eq.instId)) equipByKey.set(eq.instId, label);
      if (Number.isFinite(eq.identifier)) equipByKey.set(eq.identifier, label);
    }
  }

  // Build squad meta lookup (skillIndex / uniequipId)
  const squadMeta = new Map<string, { skillIndex?: number; uniequipId?: string }>();
  if (lineup?.squad) {
    for (const slot of lineup.squad) {
      const cid = cleanText(slot.charId, 48);
      if (!cid) continue;
      squadMeta.set(cid, { skillIndex: slot.skillIndex, uniequipId: slot.uniequipId });
    }
  }

  interface Candidate {
    operatorId: string;
    skillIndex?: number;
    moduleType?: string;
    equips: string[];
    bossDamageShare: number;
    isGolden: boolean;
    tier: number;
  }

  const byOpId = new Map<string, Candidate>();
  const register = (cand: Candidate) => {
    const prev = byOpId.get(cand.operatorId);
    if (!prev) {
      byOpId.set(cand.operatorId, cand);
      return;
    }
    if (cand.bossDamageShare > prev.bossDamageShare) prev.bossDamageShare = cand.bossDamageShare;
    if (cand.isGolden) prev.isGolden = true;
    if (cand.tier > prev.tier) prev.tier = cand.tier;
    if (!prev.skillIndex && cand.skillIndex) prev.skillIndex = cand.skillIndex;
    if (!prev.moduleType && cand.moduleType) prev.moduleType = cand.moduleType;
    for (const eq of cand.equips) {
      if (prev.equips.length < 3 && !prev.equips.includes(eq)) prev.equips.push(eq);
    }
  };

  const resolveModuleType = (rawUniequip?: string): string | undefined => {
    const clean = cleanText(rawUniequip, 48);
    if (!clean) return undefined;
    const mapped = resolveUniequipModule(clean);
    if (mapped && mapped !== 'none') return mapped;
    return clean.length <= 24 ? clean : undefined;
  };

  if (lineup && lineup.deployed.length > 0) {
    for (const unit of lineup.deployed) {
      const opId = cleanText(unit.charId || unit.name, 48);
      if (!opId || opId.startsWith('trap_')) continue;
      const sm = squadMeta.get(opId);
      const rawSkill = unit.skillIndex ?? sm?.skillIndex;
      const skillIndex = typeof rawSkill === 'number' && Number.isInteger(rawSkill) && rawSkill >= 1 && rawSkill <= 3
        ? rawSkill
        : undefined;
      const moduleType = resolveModuleType(unit.uniequipId || sm?.uniequipId);
      const equips: string[] = [];
      for (const eid of unit.equipIds ?? []) {
        const mapped = equipByKey.get(eid);
        if (mapped && equips.length < 3 && !equips.includes(mapped)) equips.push(mapped);
      }
      const share = bossShares.get(opId) ?? bossShares.get(cleanText(unit.name, 48)) ?? 0;
      register({
        operatorId: opId,
        skillIndex,
        moduleType,
        equips,
        bossDamageShare: share,
        isGolden: Boolean(unit.isGolden),
        tier: Number.isFinite(unit.tier) ? unit.tier : 1,
      });
    }
  } else if (report.roundLineups) {
    // Fallback to latest compact round snapshot
    const roundKeys = Object.keys(report.roundLineups).map(Number).filter(Number.isFinite).sort((a, b) => b - a);
    for (const rk of roundKeys) {
      const compact = report.roundLineups[rk]?.[selfSeat];
      if (!compact || compact.deployed.length === 0) continue;
      for (const unit of compact.deployed) {
        const opId = cleanText(unit.charId || unit.name, 48);
        if (!opId || opId.startsWith('trap_')) continue;
        const equips = [...new Set((unit.equipNames ?? []).map(n => cleanText(n, 48)).filter(Boolean))].slice(0, 3);
        const share = bossShares.get(opId) ?? bossShares.get(cleanText(unit.name, 48)) ?? 0;
        register({
          operatorId: opId,
          equips,
          bossDamageShare: share,
          isGolden: Boolean(unit.isGolden),
          tier: Number.isFinite(unit.tier) ? unit.tier : 1,
        });
      }
      break;
    }
  }

  // Ensure top boss-damage operators from official hits are also represented even if sold right before settle
  for (const [opId, share] of bossShares.entries()) {
    if (share <= 0 || byOpId.has(opId) || opId.startsWith('trap_')) continue;
    const sm = squadMeta.get(opId);
    const rawSkill = sm?.skillIndex;
    const skillIndex = typeof rawSkill === 'number' && Number.isInteger(rawSkill) && rawSkill >= 1 && rawSkill <= 3
      ? rawSkill
      : undefined;
    register({
      operatorId: opId,
      skillIndex,
      moduleType: resolveModuleType(sm?.uniequipId),
      equips: [],
      bossDamageShare: share,
      isGolden: false,
      tier: 6,
    });
  }

  const ranked = [...byOpId.values()]
    .sort((a, b) =>
      (b.bossDamageShare - a.bossDamageShare)
      || (Number(b.isGolden) - Number(a.isGolden))
      || (b.tier - a.tier)
      || (b.equips.length - a.equips.length)
      || a.operatorId.localeCompare(b.operatorId))
    .slice(0, 6);

  // Cap combined bossDamageShare to <= 1 to match server seatDamageShare invariant cleanly
  let runningShare = 0;
  return ranked.map(item => {
    const allowed = Math.max(0, 1 - runningShare);
    const share = clampUnitShare(Math.min(item.bossDamageShare, allowed));
    runningShare += share;
    const out: AnonymousMetaCoreOperator = { operatorId: item.operatorId };
    if (item.skillIndex !== undefined) out.skillIndex = item.skillIndex;
    if (item.moduleType) out.moduleType = item.moduleType;
    if (item.equips.length > 0) out.equips = item.equips.slice(0, 3);
    if (share > 0) out.bossDamageShare = share;
    return out;
  });
}

function resolvePrimaryArchetype(report: BattleReport, selfSeat: ReportSeat): string {
  const bonds = extractActivatedBonds(report, selfSeat);
  if (bonds.length === 0) return '';
  const core = bonds.find(b => b.isPrimary || CORE_COVENANT_SET.has(b.name));
  return cleanText((core ?? bonds[0]).name, 64);
}

export async function buildAnonymousMetaPayloadFromRecord(
  entry: ReportRecord,
  options?: { soloSalt?: string },
): Promise<AnonymousMetaSubmitPayload | null> {
  const report = entry.report;
  if (!isEligibleCareerReport(report, entry.key)) return null;

  const modeId = inferModeId(report.mode, report.difficulty);
  const playType: 'ally' | 'solo' = isSoloMode(modeId) ? 'solo' : 'ally';
  if (!isValidMetaModeForPlayType(modeId, playType)) return null;

  const maxRound = resolveReportMaxRound(report);
  if (maxRound < 2) return null;

  const selfSeat = resolveReportSelfSeat(report);
  if (selfSeat === null) return null;

  const primaryArchetype = resolvePrimaryArchetype(report, selfSeat);
  if (!primaryArchetype) return null;

  const endedAt = Number.isFinite(entry.seenAt) && entry.seenAt > 0 ? Math.trunc(entry.seenAt) : Date.now();
  const catalogVersion = resolveCareerSequence(report, endedAt);
  const hasR15 = modeHasR15(modeId);
  const clearedR15 = hasR15 && report.defeatedBossRounds.includes(15);
  const clearedR14 = modeId === 'mode_single_funny'
    ? report.defeatedBossRounds.includes(9)
    : (report.defeatedBossRounds.includes(14) || clearedR15);

  const stageId = cleanText(report.stageId, 48);
  const boss = cleanText(report.boss, 64);
  const bansSig = [
    ...[...(report.bannedCovenants ?? [])].map(s => cleanText(s, 24)).filter(Boolean).sort(),
    ...[...(report.bannedCharIds ?? [])].map(s => cleanText(s, 32)).filter(Boolean).sort(),
  ].join(',');

  // Zero-PII deterministic dedupe hash:
  // - Ally matches share identical matchDedupeHash across all 4 teammates (no player names/UIDs)
  // - Solo matches include a random per-device salt so distinct solo players never collide
  let matchSeed: string;
  if (playType === 'ally') {
    const window30m = Math.floor(endedAt / 1_800_000);
    matchSeed = `ally|${catalogVersion}|${modeId}|${stageId}|${boss}|${bansSig}|${window30m}`;
  } else {
    const salt = options?.soloSalt ?? getOrCreateSoloDeviceSalt();
    const recId = cleanText(recordStorageId(entry), 64);
    const window1m = Math.floor(endedAt / 60_000);
    matchSeed = `solo|${salt}|${recId}|${catalogVersion}|${modeId}|${stageId}|${boss}|${window1m}`;
  }

  const matchDedupeHash = await sha256Hex32(matchSeed);
  const seatDedupeHash = await sha256Hex32(`${matchSeed}|seat:${selfSeat}`);

  const lineup = report.lineups[selfSeat];
  const strategyBandId = cleanText(lineup?.skillId || lineup?.strategist, 48);
  const coreOperators = extractCoreOperators(report, selfSeat);

  const payload: AnonymousMetaSubmitPayload = {
    matchDedupeHash,
    seatDedupeHash,
    catalogVersion,
    playType,
    modeId,
    maxRound,
    clearedR14,
    clearedR15,
    primaryArchetype,
  };
  if (strategyBandId) payload.strategyBandId = strategyBandId;
  if (coreOperators.length > 0) payload.coreOperators = coreOperators;
  return payload;
}

export async function buildAnonymousMetaPayloadFromMobileCapture(
  cap: MobileCaptureState,
  startedAt: number,
  options?: { soloSalt?: string },
): Promise<AnonymousMetaSubmitPayload | null> {
  const anyCap = cap as MobileCaptureState & { mode?: string; modeId?: string; stageId?: string; difficulty?: string; catalogVersion?: string };
  const rawMode = cleanText(anyCap.modeId || anyCap.mode, 40);
  const modeId = inferModeId(rawMode, anyCap.difficulty);
  if (!modeId) return null;
  const playType: 'ally' | 'solo' = isSoloMode(modeId) ? 'solo' : 'ally';
  if (!isValidMetaModeForPlayType(modeId, playType)) return null;

  const maxRound = Math.max(0, Math.min(20, Math.trunc(cap.round || 0)));
  if (maxRound < 3) return null;

  const seats = Array.isArray(cap.seats) ? cap.seats : [];
  const selfSeatObj = seats.find(s => s.isSelf) ?? seats.find(s => s.seat === cap.selfSeat);
  const selfSeat = selfSeatObj?.seat ?? (REPORT_SEATS.includes(cap.selfSeat as ReportSeat) ? (cap.selfSeat as ReportSeat) : null);
  if (!selfSeat) return null;

  const activeBonds = (selfSeatObj?.bonds ?? [])
    .filter(b => b.active || (b.stacks ?? 0) > 0 || (b.count ?? 0) >= 2)
    .sort((a, b) => (Number(CORE_COVENANT_SET.has(b.name)) - Number(CORE_COVENANT_SET.has(a.name))) || ((b.stacks ?? 0) - (a.stacks ?? 0)) || (b.count - a.count));
  const primaryArchetype = cleanText(activeBonds[0]?.name, 64);
  if (!primaryArchetype) return null;

  const endedAt = cap.updatedAt > 0 ? Math.trunc(cap.updatedAt) : Date.now();
  const catalogVersion: 'seq0' | 'seq1' = anyCap.catalogVersion === 'seq0' || anyCap.catalogVersion === 'act3autochess-v3_1'
    ? 'seq0'
    : 'seq1';
  const bossDefeated = Boolean(cap.boss && cap.boss.maxHp > 0 && cap.boss.hp <= 0);
  const hasR15 = modeHasR15(modeId);
  const clearedR15 = hasR15 && maxRound >= 15 && bossDefeated;
  const clearedR14 = modeId === 'mode_single_funny'
    ? (maxRound >= 9 && bossDefeated)
    : (clearedR15 || maxRound >= 15 || (maxRound >= 14 && bossDefeated));

  const stageId = cleanText(anyCap.stageId, 48);
  const boss = cleanText(cap.boss?.name || cap.boss?.enemyId, 64);
  const bansSig = [...(cap.bannedCovenants ?? [])].map(s => cleanText(s, 24)).filter(Boolean).sort().join(',');

  const matchSeed = playType === 'ally'
    ? `ally|${catalogVersion}|${modeId}|${stageId}|${boss}|${bansSig}|${Math.floor(endedAt / 1_800_000)}`
    : `solo|${options?.soloSalt ?? getOrCreateSoloDeviceSalt()}|m${cap.matchSerial}|${Math.trunc(startedAt)}|${catalogVersion}|${modeId}`;

  const matchDedupeHash = await sha256Hex32(matchSeed);
  const seatDedupeHash = await sha256Hex32(`${matchSeed}|seat:${selfSeat}`);

  return {
    matchDedupeHash,
    seatDedupeHash,
    catalogVersion,
    playType,
    modeId,
    maxRound,
    clearedR14,
    clearedR15,
    primaryArchetype,
  };
}

export async function sendAnonymousMetaPayloadOnce(
  dedupeKey: string,
  payload: AnonymousMetaSubmitPayload,
  submitImpl: (p: AnonymousMetaSubmitPayload) => Promise<AnonymousMetaSubmitResponse> = submitAnonymousMetaTelemetry,
): Promise<boolean> {
  if (!isMetaTelemetryEnabled()) return false;
  if (!dedupeKey || hasMetaMatchSubmitted(dedupeKey)) return false;
  try {
    const res = await submitImpl(payload);
    if (res && res.ok) {
      markMetaMatchSubmitted(dedupeKey);
      return true;
    }
    return false;
  } catch {
    // Silent drop on network/server failure: never block gameplay or spin retries
    return false;
  }
}
