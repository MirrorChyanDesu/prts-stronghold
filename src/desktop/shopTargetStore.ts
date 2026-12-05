// 青逝痕 Tenkinoko 制作
import { PRODUCT_BRAND } from '../brand/productBrand';
import { PACT_ALL_OPERATORS, PACT_WEAPONS, type PactOperator, type PactWeapon } from '../data/pactEncyclopedia';
import type { MetaCompGuide } from '../data/strongholdData';
import type { WorkshopLineup, WorkshopStage, WorkshopUnit } from '../shared/lineupSchema';
import type { BattleReport } from './battleReportData';
import {
  buildDeckMatchKey,
  hasPersistedWishlist,
  readPersistedWishlist,
  WISHLIST_STORAGE_PREFIX,
  writePersistedWishlist,
  type PersistedWishlist,
} from './BattleReportDeckPool';
import {
  buildStaticCompGuideTacticalBrief,
  type GuideFeaturedLoadoutItem,
} from './compGuideTacticalBrief';
import { normalizeOperatorName } from './covenantBonds';
import {
  clampUiScalePercent,
  getShopSlotCounts,
  normalizeSlotOrderMode,
  resolveVisualShopSlots,
  type ShopSlotLayoutHint,
  type ShopSlotOrderMode,
} from './shopOverlayGeometry';

export type ShopTargetTier = 'key' | 'track' | 'hold';

export interface ShopTargetEntry {
  id: string;
  kind: 'operator' | 'equip';
  name: string;
  tier: number;
  mode: ShopTargetTier;
}

export interface ResolvedShopTargetEntry extends ShopTargetEntry {
  source: 'comp' | 'custom' | 'wishlist';
}

export interface ShopTargetPreset {
  id: string;
  name: string;
  entries: ShopTargetEntry[];
  covenants: string[];
}

export interface ShopTargetCompOverride {
  customEntries: ShopTargetEntry[];
  mutedIds: string[];
  covenants: string[];
}

export interface ShopTargetUserState {
  customEntries: ShopTargetEntry[];
  mutedIds: string[];
  covenants: string[];
  presets: ShopTargetPreset[];
  compOverrides?: Record<string, ShopTargetCompOverride>;
}

export interface ShopOverlayPrefs {
  enabled: boolean;
  uiScale: number;
  autoTriple: boolean;
  stopOnGold: boolean;
  showSubtag: boolean;
  suggestUpgrade: boolean;
  slotOrderMode: ShopSlotOrderMode;
  shortcut: string;
}

export type ShopOverlayMarkerTier = 'triple' | 'key' | 'track' | 'covenant' | 'hold';

export interface ShopOverlayCardMarker {
  visualSlot: number;
  kind: 'operator' | 'equip';
  name: string;
  tier: ShopOverlayMarkerTier;
  badge: string;
  subtag: string;
}

export interface GameOverlayRenderPayload {
  matchKey: string;
  active: boolean;
  shopMarkers: ShopOverlayCardMarker[];
  upgradeTargetLevel: number | null;
  totalSlots: number;
  uiScale: number;
}

export interface GameOverlayViewportState {
  clientSource: 'pc' | 'mumu' | 'ldplayer' | 'none';
  x: number;
  y: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  foreground: boolean;
  prtsFocused: boolean;
  occluded: boolean;
  dragging: boolean;
}

export interface GameOverlayBridgeState {
  available: boolean;
  reason?: string;
  safeGpu: boolean;
  enabled: boolean;
  shortcut: string;
  uiScale: number;
  autoTriple: boolean;
  stopOnGold: boolean;
  showSubtag: boolean;
  suggestUpgrade: boolean;
  slotOrderMode: ShopSlotOrderMode;
  prefs?: ShopOverlayPrefs;
  visible: boolean;
  hasVisibleContent: boolean;
  calibrationPreview: boolean;
  dragging: boolean;
  foreground?: boolean;
  prtsFocused?: boolean;
  occluded?: boolean;
  clientSource?: 'pc' | 'mumu' | 'ldplayer' | 'none';
  viewportWidth?: number;
  viewportHeight?: number;
  bounds?: { x: number; y: number; width: number; height: number } | null;
  shortcutAvailable?: boolean;
}

export interface GameOverlayPayloadPush {
  payload: GameOverlayRenderPayload | null;
  viewport?: GameOverlayViewportState | null;
  clientSource?: 'pc' | 'mumu' | 'ldplayer' | 'none';
  viewportWidth?: number;
  viewportHeight?: number;
  prefs?: ShopOverlayPrefs;
  dragging?: boolean;
  calibrationPreview?: boolean;
  visible?: boolean;
  updatedAt?: number;
}

export interface GameOverlayBridge {
  getState(): Promise<GameOverlayBridgeState>;
  updatePrefs(patch: Partial<ShopOverlayPrefs>): Promise<GameOverlayBridgeState>;
  syncPayload(payload: GameOverlayRenderPayload | null): Promise<GameOverlayBridgeState>;
  triggerCalibration(durationMs?: number | boolean): Promise<GameOverlayBridgeState>;
  onState(callback: (state: GameOverlayBridgeState) => void): () => void;
  onPayload(callback: (push: GameOverlayPayloadPush | GameOverlayRenderPayload | null) => void): () => void;
}

export const SHOP_TARGETS_STORAGE_KEY = 'prts:shop-targets:v1';
export const SHOP_OVERLAY_PREFS_STORAGE_KEY = 'prts:shop-overlay-prefs:v1';
export const SHOP_TARGETS_CHANGE_EVENT = 'prts-shop-targets-change';
export const MAX_SHOP_TARGET_PRESETS = 4;
export const MAX_SHOP_TARGET_ENTRIES = 24;
const MAX_COMP_DERIVED_EQUIPS = 4;

export const DEFAULT_SHOP_OVERLAY_PREFS: Readonly<ShopOverlayPrefs> = Object.freeze({
  enabled: true,
  uiScale: 100,
  autoTriple: true,
  stopOnGold: true,
  showSubtag: true,
  suggestUpgrade: true,
  slotOrderMode: 'auto',
  shortcut: 'Alt+S',
});

export function getGameOverlayBridge(): GameOverlayBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  const api = (window as unknown as { electronAPI?: { gameOverlay?: GameOverlayBridge } }).electronAPI;
  return api?.gameOverlay;
}

// ---------- Static Catalog Indexes (lightweight; never imports operatorReference.json) ----------

const cleanEquipName = (raw: string): string => raw.replace(/★$/g, '').replace(/[“”"'「」\s]/g, '').trim();

const OP_BY_CHAR_ID = new Map<string, PactOperator>();
const OP_BY_NORM_NAME = new Map<string, PactOperator>();
for (const op of PACT_ALL_OPERATORS) {
  if (op.charId && !OP_BY_CHAR_ID.has(op.charId)) OP_BY_CHAR_ID.set(op.charId, op);
  const norm = normalizeOperatorName(op.name);
  if (norm && !OP_BY_NORM_NAME.has(norm)) OP_BY_NORM_NAME.set(norm, op);
}

const WEAPON_BY_TRAP_ID = new Map<string, PactWeapon>();
const WEAPON_BY_CLEAN_NAME = new Map<string, PactWeapon>();
for (const weapon of PACT_WEAPONS) {
  if (weapon.trapId && !WEAPON_BY_TRAP_ID.has(weapon.trapId)) WEAPON_BY_TRAP_ID.set(weapon.trapId, weapon);
  const clean = cleanEquipName(weapon.name);
  if (clean) {
    const existing = WEAPON_BY_CLEAN_NAME.get(clean);
    if (!existing || (existing.name.endsWith('★') && !weapon.name.endsWith('★'))) {
      WEAPON_BY_CLEAN_NAME.set(clean, weapon);
    }
  }
}

const WEAPONS_LONGEST_FIRST: readonly { cleanName: string; weapon: PactWeapon }[] = [...WEAPON_BY_CLEAN_NAME.entries()]
  .map(([cleanName, weapon]) => ({ cleanName, weapon }))
  .sort((a, b) => b.cleanName.length - a.cleanName.length);

const ROMAN_TO_TIER: Readonly<Record<string, number>> = {
  I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6,
  '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6,
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6,
};

function parseTierNumber(raw?: string | number | null, fallback = 1): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(1, Math.min(6, Math.trunc(raw)));
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim().toUpperCase();
    if (Object.hasOwn(ROMAN_TO_TIER, trimmed)) return ROMAN_TO_TIER[trimmed];
    const m = /([1-6]|VI|IV|V|III|II|I|[一二三四五六])/.exec(trimmed);
    if (m && Object.hasOwn(ROMAN_TO_TIER, m[1])) return ROMAN_TO_TIER[m[1]];
  }
  return fallback;
}

function resolveCatalogOperator(nameOrId: string): PactOperator | undefined {
  if (!nameOrId) return undefined;
  const byId = OP_BY_CHAR_ID.get(nameOrId);
  if (byId) return byId;
  const norm = normalizeOperatorName(nameOrId);
  return norm ? OP_BY_NORM_NAME.get(norm) : undefined;
}

function resolveCatalogWeapon(trapIdOrName: string): PactWeapon | undefined {
  if (!trapIdOrName) return undefined;
  const byId = WEAPON_BY_TRAP_ID.get(trapIdOrName);
  if (byId) return byId;
  const clean = cleanEquipName(trapIdOrName);
  return clean ? WEAPON_BY_CLEAN_NAME.get(clean) : undefined;
}

// ---------- Normalization & Local Persistence ----------

function normalizeTargetTier(raw: unknown): ShopTargetTier {
  if (raw === 'key' || raw === 'hold') return raw;
  return 'track';
}

function sanitizeTargetEntry(raw: unknown): ShopTargetEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const kind = obj.kind === 'equip' ? 'equip' : 'operator';
  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 80) : '';
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 80) : '';
  if (!id && !name) return null;
  const tier = parseTierNumber(typeof obj.tier === 'number' || typeof obj.tier === 'string' ? obj.tier : 1, 1);
  return {
    id: id || (kind === 'operator' ? normalizeOperatorName(name) : cleanEquipName(name)),
    kind,
    name: name || id,
    tier,
    mode: normalizeTargetTier(obj.mode),
  };
}

function dedupeTargetEntries(entries: readonly ShopTargetEntry[], limit = MAX_SHOP_TARGET_ENTRIES): ShopTargetEntry[] {
  const out: ShopTargetEntry[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const key = `${entry.kind}:${entry.id}`;
    if (!entry.id || seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
    if (out.length >= limit) break;
  }
  return out;
}

function sanitizePreset(raw: unknown): ShopTargetPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : '';
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 32) : '';
  if (!id || !name) return null;
  const entries = Array.isArray(obj.entries)
    ? dedupeTargetEntries(obj.entries.flatMap(item => sanitizeTargetEntry(item) ?? []), MAX_SHOP_TARGET_ENTRIES)
    : [];
  const covenants = Array.isArray(obj.covenants)
    ? [...new Set(obj.covenants.filter((c): c is string => typeof c === 'string' && c.trim().length > 0).map(c => c.trim()))]
    : [];
  return { id, name, entries, covenants };
}

export function createEmptyShopTargetUserState(): ShopTargetUserState {
  return {
    customEntries: [],
    mutedIds: [],
    covenants: [],
    presets: [],
  };
}

export function normalizeShopTargetUserState(raw: unknown): ShopTargetUserState {
  if (!raw || typeof raw !== 'object') return createEmptyShopTargetUserState();
  const obj = raw as Record<string, unknown>;
  const customEntries = Array.isArray(obj.customEntries)
    ? dedupeTargetEntries(obj.customEntries.flatMap(item => sanitizeTargetEntry(item) ?? []), MAX_SHOP_TARGET_ENTRIES)
    : [];
  const mutedIds = Array.isArray(obj.mutedIds)
    ? [...new Set(obj.mutedIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map(s => s.trim()))].slice(0, 48)
    : [];
  const covenants = Array.isArray(obj.covenants)
    ? [...new Set(obj.covenants.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map(s => s.trim()))].slice(0, 12)
    : [];
  const presets = Array.isArray(obj.presets)
    ? obj.presets.flatMap(item => sanitizePreset(item) ?? []).slice(0, MAX_SHOP_TARGET_PRESETS)
    : [];
  const rawOverrides = obj.compOverrides && typeof obj.compOverrides === 'object' && !Array.isArray(obj.compOverrides)
    ? (obj.compOverrides as Record<string, unknown>)
    : null;
  let compOverrides: Record<string, ShopTargetCompOverride> | undefined;
  if (rawOverrides) {
    const cleanOverrides: Record<string, ShopTargetCompOverride> = {};
    let count = 0;
    for (const [rawKey, rawVal] of Object.entries(rawOverrides)) {
      if (count >= 24) break;
      const compKey = rawKey.trim().slice(0, 80);
      if (!compKey || !rawVal || typeof rawVal !== 'object') continue;
      const ov = rawVal as Record<string, unknown>;
      const ovEntries = Array.isArray(ov.customEntries)
        ? dedupeTargetEntries(ov.customEntries.flatMap(item => sanitizeTargetEntry(item) ?? []), MAX_SHOP_TARGET_ENTRIES)
        : [];
      const ovMuted = Array.isArray(ov.mutedIds)
        ? [...new Set(ov.mutedIds.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map(s => s.trim()))].slice(0, 48)
        : [];
      const ovCovs = Array.isArray(ov.covenants)
        ? [...new Set(ov.covenants.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).map(s => s.trim()))].slice(0, 12)
        : [];
      if (ovEntries.length > 0 || ovMuted.length > 0 || ovCovs.length > 0) {
        cleanOverrides[compKey] = {
          customEntries: ovEntries,
          mutedIds: ovMuted,
          covenants: ovCovs,
        };
        count++;
      }
    }
    if (count > 0) compOverrides = cleanOverrides;
  }
  return compOverrides
    ? { customEntries, mutedIds, covenants, presets, compOverrides }
    : { customEntries, mutedIds, covenants, presets };
}

export function normalizeShopOverlayPrefs(
  raw: unknown,
  fallback: ShopOverlayPrefs = DEFAULT_SHOP_OVERLAY_PREFS,
): ShopOverlayPrefs {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const shortcut = typeof src.shortcut === 'string' && src.shortcut.trim()
    ? src.shortcut.trim().slice(0, 48)
    : fallback.shortcut;
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : fallback.enabled,
    uiScale: clampUiScalePercent(typeof src.uiScale === 'number' ? src.uiScale : fallback.uiScale),
    autoTriple: typeof src.autoTriple === 'boolean' ? src.autoTriple : fallback.autoTriple,
    stopOnGold: typeof src.stopOnGold === 'boolean' ? src.stopOnGold : fallback.stopOnGold,
    showSubtag: typeof src.showSubtag === 'boolean' ? src.showSubtag : fallback.showSubtag,
    suggestUpgrade: typeof src.suggestUpgrade === 'boolean' ? src.suggestUpgrade : fallback.suggestUpgrade,
    slotOrderMode: src.slotOrderMode !== undefined
      ? normalizeSlotOrderMode(src.slotOrderMode)
      : fallback.slotOrderMode,
    shortcut,
  };
}

export function dispatchShopTargetsChanged(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(SHOP_TARGETS_CHANGE_EVENT));
  } catch {
    // ignore in minimal environments
  }
}

export function readShopTargetUserState(): ShopTargetUserState {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(SHOP_TARGETS_STORAGE_KEY);
      if (raw) return normalizeShopTargetUserState(JSON.parse(raw));
    }
  } catch {
    // ignore storage errors
  }
  return createEmptyShopTargetUserState();
}

export function writeShopTargetUserState(next: ShopTargetUserState): ShopTargetUserState {
  const clean = normalizeShopTargetUserState(next);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SHOP_TARGETS_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // ignore storage errors
  }
  dispatchShopTargetsChanged();
  return clean;
}

export function readLocalShopOverlayPrefs(): ShopOverlayPrefs {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(SHOP_OVERLAY_PREFS_STORAGE_KEY);
      if (raw) return normalizeShopOverlayPrefs(JSON.parse(raw), DEFAULT_SHOP_OVERLAY_PREFS);
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_SHOP_OVERLAY_PREFS };
}

export function writeLocalShopOverlayPrefs(patch: Partial<ShopOverlayPrefs>): ShopOverlayPrefs {
  const current = readLocalShopOverlayPrefs();
  const next = normalizeShopOverlayPrefs({ ...current, ...patch }, current);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SHOP_OVERLAY_PREFS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage errors
  }
  dispatchShopTargetsChanged();
  return next;
}

export function subscribeShopTargets(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (ev: StorageEvent) => {
    if (
      !ev.key
      || ev.key === SHOP_TARGETS_STORAGE_KEY
      || ev.key === SHOP_OVERLAY_PREFS_STORAGE_KEY
      || ev.key.startsWith(WISHLIST_STORAGE_PREFIX)
    ) {
      onChange();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(SHOP_TARGETS_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(SHOP_TARGETS_CHANGE_EVENT, onChange);
  };
}

// ---------- Bidirectional Sync with BattleReportDeckPool Wishlist ----------

export interface WishlistSyncOptions {
  addEntry?: Pick<ShopTargetEntry, 'id' | 'kind'>;
  addEntries?: readonly Pick<ShopTargetEntry, 'id' | 'kind'>[];
  removeEntry?: Pick<ShopTargetEntry, 'id' | 'kind'>;
  replaceWithEntries?: readonly Pick<ShopTargetEntry, 'id' | 'kind'>[];
  clearAll?: boolean;
}

export function syncWishlistWithShopTargets(
  matchKey: string | undefined | null,
  options: WishlistSyncOptions,
): PersistedWishlist | null {
  if (!matchKey || matchKey === 'none') return null;

  if (options.clearAll) {
    const empty: PersistedWishlist = { chars: [], traps: [] };
    writePersistedWishlist(matchKey, empty);
    dispatchShopTargetsChanged();
    return empty;
  }

  if (options.replaceWithEntries) {
    const chars = [...new Set(
      options.replaceWithEntries.filter(e => e.kind === 'operator' && e.id).map(e => e.id),
    )];
    const traps = [...new Set(
      options.replaceWithEntries.filter(e => e.kind === 'equip' && e.id).map(e => e.id),
    )];
    const next: PersistedWishlist = { chars, traps };
    writePersistedWishlist(matchKey, next);
    dispatchShopTargetsChanged();
    return next;
  }

  const current = readPersistedWishlist(matchKey, true);
  let chars = [...current.chars];
  let traps = [...current.traps];
  let changed = false;

  const toAdd = [
    ...(options.addEntry ? [options.addEntry] : []),
    ...(options.addEntries ?? []),
  ];
  for (const item of toAdd) {
    if (!item.id) continue;
    if (item.kind === 'operator') {
      if (!chars.includes(item.id)) {
        chars.push(item.id);
        changed = true;
      }
    } else if (!traps.includes(item.id)) {
      traps.push(item.id);
      changed = true;
    }
  }

  if (options.removeEntry?.id) {
    if (options.removeEntry.kind === 'operator') {
      const filtered = chars.filter(id => id !== options.removeEntry!.id);
      if (filtered.length !== chars.length) {
        chars = filtered;
        changed = true;
      }
    } else {
      const filtered = traps.filter(id => id !== options.removeEntry!.id);
      if (filtered.length !== traps.length) {
        traps = filtered;
        changed = true;
      }
    }
  }

  const next: PersistedWishlist = { chars, traps };
  if (changed) {
    writePersistedWishlist(matchKey, next);
    dispatchShopTargetsChanged();
  }
  return next;
}

export function seedWishlistFromShopTargets(
  matchKey: string | undefined | null,
  userState?: ShopTargetUserState,
): PersistedWishlist | null {
  if (!matchKey || matchKey === 'none') return null;
  if (hasPersistedWishlist(matchKey)) return null;
  const state = userState ?? readShopTargetUserState();
  if (!state.customEntries.length) return null;
  const chars = [...new Set(
    state.customEntries.filter(e => e.kind === 'operator' && e.id).map(e => e.id),
  )];
  const traps = [...new Set(
    state.customEntries.filter(e => e.kind === 'equip' && e.id).map(e => e.id),
  )];
  if (!chars.length && !traps.length) return null;
  const seeded: PersistedWishlist = { chars, traps };
  writePersistedWishlist(matchKey, seeded);
  return seeded;
}

export function onDeckPoolToggleWish(
  kind: 'operator' | 'equip',
  id: string,
  name: string,
  tier: number,
  added: boolean,
  options?: { compTargetIds?: ReadonlySet<string> | readonly string[] },
): ShopTargetUserState {
  const cleanId = id.trim();
  const cleanName = (name || cleanId).trim();
  const state = readShopTargetUserState();
  if (!cleanId && !cleanName) return state;

  if (added) {
    if (!cleanId || !state.mutedIds.includes(cleanId)) return state;
    return writeShopTargetUserState({
      ...state,
      mutedIds: state.mutedIds.filter(m => m !== cleanId),
    });
  }

  const candidate = {
    id: cleanId,
    kind,
    name: cleanName,
    tier: parseTierNumber(tier, 1),
  };
  const nextCustom = state.customEntries.filter(e => !entryMatchesTarget(e, candidate));
  const compSet = options?.compTargetIds
    ? (options.compTargetIds instanceof Set ? options.compTargetIds : new Set(options.compTargetIds))
    : null;
  const shouldMute = Boolean(cleanId && compSet?.has(cleanId) && !state.mutedIds.includes(cleanId));
  const nextMuted = shouldMute ? [...state.mutedIds, cleanId] : state.mutedIds;

  if (nextCustom.length === state.customEntries.length && nextMuted.length === state.mutedIds.length) {
    return state;
  }
  return writeShopTargetUserState({
    ...state,
    customEntries: nextCustom,
    mutedIds: nextMuted,
  });
}

export function onDeckPoolClearAllWish(
  compTargetIds?: ReadonlySet<string> | readonly string[],
): ShopTargetUserState {
  const state = readShopTargetUserState();
  const extraMuted = compTargetIds
    ? [...compTargetIds].filter(id => Boolean(id) && !state.mutedIds.includes(id))
    : [];
  const nextMuted = extraMuted.length > 0 ? [...state.mutedIds, ...extraMuted] : state.mutedIds;
  if (state.customEntries.length === 0 && extraMuted.length === 0) {
    return state;
  }
  return writeShopTargetUserState({
    ...state,
    customEntries: [],
    mutedIds: nextMuted,
  });
}

// ---------- High-Level Mutations ----------

export function nextShopTargetTier(mode: ShopTargetTier, kind: 'operator' | 'equip' = 'operator'): ShopTargetTier {
  if (mode === 'track') return 'key';
  if (mode === 'key') return kind === 'operator' ? 'hold' : 'track';
  return 'track';
}

function entryMatchesTarget(a: Pick<ShopTargetEntry, 'id' | 'kind' | 'name'>, b: Pick<ShopTargetEntry, 'id' | 'kind' | 'name'>): boolean {
  if (a.kind !== b.kind) return false;
  if (a.id && b.id && a.id === b.id) return true;
  if (a.kind === 'operator') {
    const na = normalizeOperatorName(a.name);
    const nb = normalizeOperatorName(b.name);
    return Boolean(na && nb && na === nb);
  }
  const ca = cleanEquipName(a.name);
  const cb = cleanEquipName(b.name);
  return Boolean(ca && cb && ca === cb);
}

function getCompTargetOverride(state: ShopTargetUserState, compId: string): ShopTargetCompOverride {
  const existing = state.compOverrides?.[compId];
  if (!existing) {
    return { customEntries: [], mutedIds: [], covenants: [] };
  }
  return {
    customEntries: existing.customEntries,
    mutedIds: existing.mutedIds,
    covenants: existing.covenants,
  };
}

function withCompTargetOverride(
  state: ShopTargetUserState,
  compId: string,
  override: ShopTargetCompOverride,
): ShopTargetUserState {
  const nextOverrides: Record<string, ShopTargetCompOverride> = { ...(state.compOverrides ?? {}) };
  if (
    override.customEntries.length === 0
    && override.mutedIds.length === 0
    && override.covenants.length === 0
  ) {
    delete nextOverrides[compId];
  } else {
    nextOverrides[compId] = override;
  }
  return {
    ...state,
    compOverrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
  };
}

export function resetCompTargetOverrides(compId: string): ShopTargetUserState {
  const cleanId = compId.trim();
  const state = readShopTargetUserState();
  if (!cleanId || !state.compOverrides?.[cleanId]) {
    return state;
  }
  const nextOverrides = { ...state.compOverrides };
  delete nextOverrides[cleanId];
  return writeShopTargetUserState({
    ...state,
    compOverrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
  });
}

export function toggleShopTargetEntry(
  candidate: Omit<ShopTargetEntry, 'mode'> & { mode?: ShopTargetTier },
  options?: {
    matchKey?: string;
    compDerivedIds?: ReadonlySet<string>;
    isCurrentlyActive?: boolean;
    compId?: string;
  },
): ShopTargetUserState {
  const state = readShopTargetUserState();
  const compId = options?.compId?.trim() || '';
  const isCompDerived = Boolean(options?.compDerivedIds?.has(candidate.id));

  if (compId) {
    const ov = getCompTargetOverride(state, compId);
    const existsInCustom = ov.customEntries.some(e => entryMatchesTarget(e, candidate));
    const isMuted = ov.mutedIds.includes(candidate.id);
    const shouldRemove = options?.isCurrentlyActive ?? (existsInCustom || (isCompDerived && !isMuted));

    if (shouldRemove) {
      return removeOrMuteShopTarget(candidate, {
        matchKey: options?.matchKey,
        isCompDerived,
        compId,
      });
    }

    const nextMuted = ov.mutedIds.filter(id => id !== candidate.id);
    let nextCustom = ov.customEntries;
    if (!isCompDerived && !existsInCustom) {
      nextCustom = dedupeTargetEntries([
        ...ov.customEntries,
        {
          id: candidate.id,
          kind: candidate.kind,
          name: candidate.name,
          tier: parseTierNumber(candidate.tier, 1),
          mode: candidate.mode ?? 'track',
        },
      ]);
    }
    return writeShopTargetUserState(withCompTargetOverride(state, compId, {
      ...ov,
      mutedIds: nextMuted,
      customEntries: nextCustom,
    }));
  }

  const existsInCustom = state.customEntries.some(e => entryMatchesTarget(e, candidate));
  const isMuted = state.mutedIds.includes(candidate.id);
  const shouldRemove = options?.isCurrentlyActive ?? (existsInCustom || (isCompDerived && !isMuted));

  if (shouldRemove) {
    return removeOrMuteShopTarget(candidate, {
      matchKey: options?.matchKey,
      isCompDerived,
    });
  }

  const nextMuted = state.mutedIds.filter(id => id !== candidate.id);
  let nextCustom = state.customEntries;
  if (!isCompDerived && !existsInCustom) {
    nextCustom = dedupeTargetEntries([
      ...state.customEntries,
      {
        id: candidate.id,
        kind: candidate.kind,
        name: candidate.name,
        tier: parseTierNumber(candidate.tier, 1),
        mode: candidate.mode ?? 'track',
      },
    ]);
  }
  const saved = writeShopTargetUserState({
    ...state,
    mutedIds: nextMuted,
    customEntries: nextCustom,
  });
  syncWishlistWithShopTargets(options?.matchKey, { addEntry: candidate });
  return saved;
}

export function cycleShopTargetMode(
  entry: ShopTargetEntry,
  options?: { matchKey?: string; compId?: string },
): ShopTargetUserState {
  const state = readShopTargetUserState();
  const compId = options?.compId?.trim() || '';
  const nextMode = nextShopTargetTier(entry.mode, entry.kind);

  if (compId) {
    const ov = getCompTargetOverride(state, compId);
    const exists = ov.customEntries.some(e => entryMatchesTarget(e, entry));
    const nextCustom = exists
      ? ov.customEntries.map(e => (entryMatchesTarget(e, entry) ? { ...e, mode: nextMode } : e))
      : dedupeTargetEntries([
          ...ov.customEntries,
          {
            id: entry.id,
            kind: entry.kind,
            name: entry.name,
            tier: parseTierNumber(entry.tier, 1),
            mode: nextMode,
          },
        ]);
    return writeShopTargetUserState(withCompTargetOverride(state, compId, {
      ...ov,
      mutedIds: ov.mutedIds.filter(id => id !== entry.id),
      customEntries: nextCustom,
    }));
  }

  const exists = state.customEntries.some(e => entryMatchesTarget(e, entry));
  const nextCustom = exists
    ? state.customEntries.map(e => (entryMatchesTarget(e, entry) ? { ...e, mode: nextMode } : e))
    : dedupeTargetEntries([
        ...state.customEntries,
        {
          id: entry.id,
          kind: entry.kind,
          name: entry.name,
          tier: parseTierNumber(entry.tier, 1),
          mode: nextMode,
        },
      ]);
  const saved = writeShopTargetUserState({
    ...state,
    mutedIds: state.mutedIds.filter(id => id !== entry.id),
    customEntries: nextCustom,
  });
  syncWishlistWithShopTargets(options?.matchKey, { addEntry: entry });
  return saved;
}

export function removeOrMuteShopTarget(
  entry: Pick<ShopTargetEntry, 'id' | 'kind' | 'name'>,
  options?: { matchKey?: string; isCompDerived?: boolean; compId?: string },
): ShopTargetUserState {
  const state = readShopTargetUserState();
  const compId = options?.compId?.trim() || '';

  if (compId) {
    const ov = getCompTargetOverride(state, compId);
    const nextCustom = ov.customEntries.filter(e => !entryMatchesTarget(e, entry));
    const nextMuted = options?.isCompDerived && entry.id && !ov.mutedIds.includes(entry.id)
      ? [...ov.mutedIds, entry.id]
      : ov.mutedIds;
    return writeShopTargetUserState(withCompTargetOverride(state, compId, {
      ...ov,
      customEntries: nextCustom,
      mutedIds: nextMuted,
    }));
  }

  const nextCustom = state.customEntries.filter(e => !entryMatchesTarget(e, entry));
  const nextMuted = options?.isCompDerived && entry.id && !state.mutedIds.includes(entry.id)
    ? [...state.mutedIds, entry.id]
    : state.mutedIds;
  const saved = writeShopTargetUserState({
    ...state,
    customEntries: nextCustom,
    mutedIds: nextMuted,
  });
  syncWishlistWithShopTargets(options?.matchKey, { removeEntry: entry });
  return saved;
}

export function toggleShopTargetCovenant(
  covenant: string,
  options?: { compId?: string },
): ShopTargetUserState {
  const clean = covenant.trim();
  const state = readShopTargetUserState();
  if (!clean) return state;
  const compId = options?.compId?.trim() || '';
  if (compId) {
    const ov = getCompTargetOverride(state, compId);
    const nextCovenants = ov.covenants.includes(clean)
      ? ov.covenants.filter(c => c !== clean)
      : [...ov.covenants, clean];
    return writeShopTargetUserState(withCompTargetOverride(state, compId, {
      ...ov,
      covenants: nextCovenants,
    }));
  }
  const nextCovenants = state.covenants.includes(clean)
    ? state.covenants.filter(c => c !== clean)
    : [...state.covenants, clean];
  return writeShopTargetUserState({
    ...state,
    covenants: nextCovenants,
  });
}

export function resetShopTargetOverrides(
  matchKey?: string,
  options?: { compId?: string },
): ShopTargetUserState {
  const compId = options?.compId?.trim() || '';
  if (compId) {
    return resetCompTargetOverrides(compId);
  }
  const state = readShopTargetUserState();
  const saved = writeShopTargetUserState({
    ...state,
    customEntries: [],
    mutedIds: [],
  });
  syncWishlistWithShopTargets(matchKey, { clearAll: true });
  return saved;
}

export function clearAllShopTargets(matchKey?: string): ShopTargetUserState {
  const state = readShopTargetUserState();
  const saved = writeShopTargetUserState({
    ...state,
    customEntries: [],
    mutedIds: [],
    covenants: [],
  });
  syncWishlistWithShopTargets(matchKey, { clearAll: true });
  return saved;
}

export function saveShopTargetPreset(
  rawName: string,
  entries: readonly ShopTargetEntry[],
  covenants: readonly string[],
): ShopTargetUserState {
  const name = rawName.trim().slice(0, 28);
  const state = readShopTargetUserState();
  if (!name) return state;
  const id = `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const preset: ShopTargetPreset = {
    id,
    name,
    entries: dedupeTargetEntries(entries, MAX_SHOP_TARGET_ENTRIES),
    covenants: [...new Set(covenants.filter(Boolean))],
  };
  const nextPresets = [...state.presets.slice(0, MAX_SHOP_TARGET_PRESETS - 1), preset];
  return writeShopTargetUserState({
    ...state,
    presets: nextPresets,
  });
}

export function applyShopTargetPreset(presetId: string, matchKey?: string): ShopTargetUserState {
  const state = readShopTargetUserState();
  const preset = state.presets.find(p => p.id === presetId);
  if (!preset) return state;
  const saved = writeShopTargetUserState({
    ...state,
    customEntries: dedupeTargetEntries(preset.entries, MAX_SHOP_TARGET_ENTRIES),
    mutedIds: [],
    covenants: [...preset.covenants],
  });
  syncWishlistWithShopTargets(matchKey, { replaceWithEntries: saved.customEntries });
  return saved;
}

export function deleteShopTargetPreset(presetId: string): ShopTargetUserState {
  const state = readShopTargetUserState();
  return writeShopTargetUserState({
    ...state,
    presets: state.presets.filter(p => p.id !== presetId),
  });
}

export function collectBoardTrackableOperators(
  report: BattleReport | null | undefined,
  options?: { nonGoldenOnly?: boolean },
): ShopTargetEntry[] {
  if (!report) return [];
  const selfSeat = report.self ?? (report.deckPool?.isSingle ? 1 : null);
  if (selfSeat === null) return [];
  const lineup = report.lineups[selfSeat];
  if (!lineup) return [];
  const allUnits = [...lineup.deployed, ...lineup.bench];
  if (!allUnits.length) return [];

  const goldenKeys = new Set<string>();
  for (const unit of allUnits) {
    if (unit.isGolden) {
      if (unit.charId) goldenKeys.add(unit.charId);
      const norm = normalizeOperatorName(unit.name);
      if (norm) goldenKeys.add(norm);
    }
  }

  const pickFrom = (skipGold: boolean): ShopTargetEntry[] => {
    const out: ShopTargetEntry[] = [];
    const seen = new Set<string>();
    for (const unit of allUnits) {
      const norm = normalizeOperatorName(unit.name);
      const cat = resolveCatalogOperator(unit.charId || unit.name);
      const id = unit.charId || cat?.charId || norm;
      if (!id || seen.has(id)) continue;
      if (skipGold && (unit.isGolden || goldenKeys.has(id) || (norm && goldenKeys.has(norm)))) continue;
      seen.add(id);
      out.push({
        id,
        kind: 'operator',
        name: cat?.name || unit.name || id,
        tier: parseTierNumber(unit.tier || cat?.tier, 1),
        mode: 'track',
      });
    }
    return out;
  };

  if (options?.nonGoldenOnly) {
    return pickFrom(true);
  }
  const nonGold = pickFrom(true);
  return nonGold.length > 0 ? nonGold : pickFrom(false);
}

export function trackBoardNonGoldenOperators(
  report: BattleReport | null | undefined,
  options?: { matchKey?: string; nonGoldenOnly?: boolean; compId?: string },
): ShopTargetUserState {
  const state = readShopTargetUserState();
  const boardEntries = collectBoardTrackableOperators(report, { nonGoldenOnly: options?.nonGoldenOnly });
  if (!boardEntries.length) return state;

  const compId = options?.compId?.trim() || '';
  const boardIds = new Set(boardEntries.map(e => e.id));

  if (compId) {
    const ov = getCompTargetOverride(state, compId);
    const existingCustom = [...ov.customEntries];
    for (const item of boardEntries) {
      if (!existingCustom.some(e => entryMatchesTarget(e, item))) {
        existingCustom.push(item);
      }
    }
    return writeShopTargetUserState(withCompTargetOverride(state, compId, {
      ...ov,
      mutedIds: ov.mutedIds.filter(id => !boardIds.has(id)),
      customEntries: dedupeTargetEntries(existingCustom, MAX_SHOP_TARGET_ENTRIES),
    }));
  }

  const existingCustom = [...state.customEntries];
  const added: ShopTargetEntry[] = [];
  for (const item of boardEntries) {
    if (!existingCustom.some(e => entryMatchesTarget(e, item))) {
      existingCustom.push(item);
      added.push(item);
    }
  }
  const saved = writeShopTargetUserState({
    ...state,
    mutedIds: state.mutedIds.filter(id => !boardIds.has(id)),
    customEntries: dedupeTargetEntries(existingCustom, MAX_SHOP_TARGET_ENTRIES),
  });
  if (added.length > 0 || boardEntries.length > 0) {
    syncWishlistWithShopTargets(options?.matchKey, { addEntries: boardEntries });
  }
  return saved;
}

// ---------- Lineup Auto-Derivation ----------

function resolveCompPhaseForRound(comp: MetaCompGuide, currentRound: number): {
  phaseIndex: number;
  recommendedTier: number;
} {
  const clampedRound = Math.max(1, Math.min(15, Math.trunc(Number.isFinite(currentRound) ? currentRound : 1)));
  let matchedPace = comp.roundPace[0];
  for (const step of comp.roundPace) {
    if (clampedRound >= step.round) {
      matchedPace = step;
    }
  }

  let phaseIndex = comp.phases.findIndex(phase => {
    const range = phase.rounds.match(/^(\d+)\s*[~～-]\s*(\d+)(?:回合)?/);
    return Boolean(
      range
      && clampedRound >= Number(range[1])
      && (clampedRound <= Number(range[2]) || phase.rounds.includes('及之后')),
    );
  });

  if (phaseIndex < 0) {
    for (let i = comp.phases.length - 1; i >= 0; i--) {
      const start = comp.phases[i].rounds.match(/^(\d+)\s*[~～-]/);
      if (start && clampedRound >= Number(start[1])) {
        phaseIndex = i;
        break;
      }
    }
  }
  if (phaseIndex < 0) phaseIndex = 0;

  const phaseTier = comp.phases[phaseIndex]?.shopTier
    ? parseTierNumber(comp.phases[phaseIndex].shopTier, 1)
    : 1;

  return {
    phaseIndex,
    recommendedTier: matchedPace ? parseTierNumber(matchedPace.tier, phaseTier) : phaseTier,
  };
}

export function resolveCompRecommendedTier(
  comp: MetaCompGuide | null | undefined,
  round: number,
  workshopLineup?: WorkshopLineup | null,
): number | null {
  if (!comp) return null;
  const clampedRound = Math.max(1, Math.min(15, Math.trunc(Number.isFinite(round) ? round : 1)));
  if (comp.roundPace && comp.roundPace.length > 0) {
    return resolveCompPhaseForRound(comp, clampedRound).recommendedTier;
  }
  if (workshopLineup?.rounds && workshopLineup.rounds.length > 0) {
    let matched = workshopLineup.rounds[0];
    for (const r of workshopLineup.rounds) {
      if (clampedRound >= r.round) matched = r;
    }
    if (matched) return parseTierNumber(matched.level, 1);
  }
  if (comp.phases.length > 0) {
    return resolveCompPhaseForRound(comp, clampedRound).recommendedTier;
  }
  return null;
}

export function isOperatorBlockedByBans(
  nameOrId: string,
  bannedCovSet: ReadonlySet<string>,
  bannedOpSet: ReadonlySet<string>,
  explicitCovenants?: readonly string[],
): boolean {
  const norm = normalizeOperatorName(nameOrId);
  const cat = resolveCatalogOperator(nameOrId);
  if (
    (norm && bannedOpSet.has(norm))
    || bannedOpSet.has(nameOrId)
    || (cat?.charId && bannedOpSet.has(cat.charId))
    || (cat?.name && bannedOpSet.has(normalizeOperatorName(cat.name)))
  ) {
    return true;
  }
  const bonds = explicitCovenants && explicitCovenants.length > 0 ? explicitCovenants : (cat?.bonds ?? []);
  if (bonds.length > 0 && bannedCovSet.size > 0 && bonds.every(b => bannedCovSet.has(b))) {
    return true;
  }
  return false;
}

function findWorkshopStageForRound(
  workshopLineup: WorkshopLineup | null | undefined,
  round: number,
  phaseIndex: number,
): WorkshopStage | undefined {
  if (!workshopLineup?.stages?.length) return undefined;
  return workshopLineup.stages.find(s => s.startRound <= round && round <= s.endRound)
    ?? workshopLineup.stages[phaseIndex]
    ?? workshopLineup.stages[0];
}

export interface DeriveCompShopTargetsInput {
  comp?: MetaCompGuide | null;
  hasExplicitComp?: boolean;
  round?: number;
  bannedCovenants?: readonly string[];
  bannedOperators?: readonly string[];
  workshopLineup?: WorkshopLineup | null;
  featuredLoadouts?: readonly GuideFeaturedLoadoutItem[];
  productMode?: 'full' | 'telemetry';
}

/**
 * Automatically derives shop targets for an explicitly followed comp guide.
 * MUST return empty unless `hasExplicitComp === true && productMode === 'full'`.
 */
export function deriveCompShopTargets(input: DeriveCompShopTargetsInput): ShopTargetEntry[] {
  const productMode = input.productMode ?? PRODUCT_BRAND.mode;
  if (!input.hasExplicitComp || productMode !== 'full' || !input.comp) {
    return [];
  }

  const { comp, workshopLineup, featuredLoadouts } = input;
  const round = Math.max(1, Math.min(15, Math.trunc(Number.isFinite(input.round ?? 1) ? (input.round ?? 1) : 1)));
  const bannedCovSet = new Set((input.bannedCovenants ?? []).filter(Boolean));
  const bannedOpSet = new Set(
    (input.bannedOperators ?? []).flatMap(raw => {
      const norm = normalizeOperatorName(raw);
      return norm && norm !== raw ? [raw, norm] : [raw];
    }).filter(Boolean),
  );

  const { phaseIndex } = comp.phases.length > 0
    ? resolveCompPhaseForRound(comp, round)
    : { phaseIndex: 0 };
  const activePhase = comp.phases[phaseIndex];
  const activeWorkshopStage = findWorkshopStageForRound(workshopLineup, round, phaseIndex);
  const activeStageIdx = activeWorkshopStage && workshopLineup?.stages?.length
    ? Math.max(0, workshopLineup.stages.indexOf(activeWorkshopStage))
    : 0;

  // Build sets of key operators & hold (elite === 1) operators across current + later phases
  const keyNormNames = new Set<string>();
  const holdNormNames = new Set<string>();
  const earlierPhaseOps = new Set<string>();
  const currentAndFuturePhaseOps = new Set<string>();
  const registerName = (target: Set<string>, raw?: string) => {
    if (!raw) return;
    const norm = normalizeOperatorName(raw);
    if (norm) target.add(norm);
    const cat = resolveCatalogOperator(raw);
    if (cat?.charId) target.add(cat.charId);
    if (cat?.name) target.add(normalizeOperatorName(cat.name));
  };
  const hasNameInSet = (set: ReadonlySet<string>, raw?: string): boolean => {
    if (!raw) return false;
    const norm = normalizeOperatorName(raw);
    if (norm && set.has(norm)) return true;
    const cat = resolveCatalogOperator(raw);
    if (cat?.charId && set.has(cat.charId)) return true;
    if (cat?.name && set.has(normalizeOperatorName(cat.name))) return true;
    return false;
  };

  for (let i = 0; i < comp.phases.length; i++) {
    const phase = comp.phases[i];
    const bucket = i < phaseIndex ? earlierPhaseOps : currentAndFuturePhaseOps;
    for (const op of phase.fieldOperators) registerName(bucket, op.name);
    for (const op of phase.benchOperators) registerName(bucket, op.name);
  }
  if (workshopLineup?.stages?.length) {
    for (let i = 0; i < workshopLineup.stages.length; i++) {
      const bucket = i < activeStageIdx ? earlierPhaseOps : currentAndFuturePhaseOps;
      for (const unit of workshopLineup.stages[i].units) registerName(bucket, unit.opId);
    }
  }

  const shouldIncludeKeyRef = (raw?: string): boolean => {
    if (!raw) return false;
    if (comp.phases.length === 0) return true;
    if (hasNameInSet(currentAndFuturePhaseOps, raw)) return true;
    if (hasNameInSet(earlierPhaseOps, raw)) return false;
    return false;
  };

  for (const name of comp.coverOps ?? []) {
    if (shouldIncludeKeyRef(name)) registerName(keyNormNames, name);
  }
  for (const name of comp.banPolicy?.criticalOperators ?? []) {
    if (shouldIncludeKeyRef(name)) registerName(keyNormNames, name);
  }

  for (let i = phaseIndex; i < comp.phases.length; i++) {
    const phase = comp.phases[i];
    for (const op of phase.fieldOperators) {
      if (/核心|主C/.test(op.role || '')) {
        registerName(keyNormNames, op.name);
      }
    }
  }

  const inspectWorkshopUnit = (unit: WorkshopUnit, includeHold: boolean) => {
    if (unit.isCore) registerName(keyNormNames, unit.opId);
    if (includeHold && unit.elite === 1) registerName(holdNormNames, unit.opId);
  };

  if (workshopLineup?.stages?.length) {
    for (let i = activeStageIdx; i < workshopLineup.stages.length; i++) {
      const stage = workshopLineup.stages[i];
      const isCurrentStage = stage === activeWorkshopStage;
      for (const unit of stage.units) {
        inspectWorkshopUnit(unit, isCurrentStage);
      }
    }
  }

  const operatorEntries = new Map<string, ShopTargetEntry>();

  const addOperator = (rawName: string, rawTier: string | number | undefined, preferredMode: ShopTargetTier) => {
    if (!rawName || !rawName.trim()) return;
    if (isOperatorBlockedByBans(rawName, bannedCovSet, bannedOpSet)) return;
    const cat = resolveCatalogOperator(rawName);
    const norm = normalizeOperatorName(rawName);
    const id = cat?.charId || norm;
    if (!id) return;
    const canonicalName = cat?.name || rawName.trim();
    const tier = parseTierNumber(cat?.tier ?? rawTier, 1);

    const isKey = keyNormNames.has(id) || (norm ? keyNormNames.has(norm) : false) || preferredMode === 'key';
    const isHold = holdNormNames.has(id) || (norm ? holdNormNames.has(norm) : false) || preferredMode === 'hold';
    const mode: ShopTargetTier = isKey ? 'key' : isHold ? 'hold' : 'track';

    const existing = operatorEntries.get(id);
    if (!existing) {
      operatorEntries.set(id, { id, kind: 'operator', name: canonicalName, tier, mode });
    } else if (existing.mode !== 'key' && mode === 'key') {
      operatorEntries.set(id, { ...existing, mode: 'key' });
    } else if (existing.mode === 'track' && mode === 'hold') {
      operatorEntries.set(id, { ...existing, mode: 'hold' });
    }
  };

  // Current phase field & bench operators
  if (activePhase) {
    for (const op of activePhase.fieldOperators) {
      const roleKey = /核心|主C/.test(op.role || '');
      addOperator(op.name, op.tier, roleKey ? 'key' : 'track');
    }
    for (const op of activePhase.benchOperators) {
      addOperator(op.name, op.tier, 'track');
    }
  }

  // Current workshop stage units (in case workshopLineup holds extra units or elite === 1 metadata)
  if (activeWorkshopStage) {
    for (const unit of activeWorkshopStage.units) {
      const mode: ShopTargetTier = unit.isCore ? 'key' : unit.elite === 1 ? 'hold' : 'track';
      addOperator(unit.opId, unit.tier, mode);
    }
  }

  // Lookahead core operators in later phases & current/later coverOps / criticalOperators
  for (let i = phaseIndex + 1; i < comp.phases.length; i++) {
    for (const op of comp.phases[i].fieldOperators) {
      if (/核心|主C/.test(op.role || '')) {
        addOperator(op.name, op.tier, 'key');
      }
    }
  }
  for (const name of comp.coverOps ?? []) {
    if (shouldIncludeKeyRef(name)) addOperator(name, undefined, 'key');
  }
  for (const name of comp.banPolicy?.criticalOperators ?? []) {
    if (shouldIncludeKeyRef(name)) addOperator(name, undefined, 'key');
  }
  if (workshopLineup?.stages?.length) {
    for (let i = activeStageIdx + 1; i < workshopLineup.stages.length; i++) {
      for (const unit of workshopLineup.stages[i].units) {
        if (unit.isCore) addOperator(unit.opId, unit.tier, 'key');
      }
    }
  }

  // Equipment derivation: stage-scoped featuredLoadouts + active stage notes/units, capped at max 4 non-hideInShop items
  const resolvedFeaturedLoadouts: readonly GuideFeaturedLoadoutItem[] = featuredLoadouts !== undefined
    ? featuredLoadouts
    : (comp.phases.length > 0
      ? buildStaticCompGuideTacticalBrief({
          comp,
          phaseIndex,
          bans: {
            bannedCovenants: [...bannedCovSet],
            bannedOperators: [...(input.bannedOperators ?? [])],
          },
          evaluation: {
            comp,
            status: 'optimal',
            statusLabel: '',
            score: 100,
            blockedReasons: [],
            safeHighlights: [],
            pivotAdvice: '',
          },
        }).featuredLoadouts
      : []);

  const matchedEquips: { weapon: PactWeapon; priority: number; order: number }[] = [];
  const seenEquipIds = new Set<string>();
  const pushEquip = (trapIdOrName: string, priority: number, order: number) => {
    const weapon = resolveCatalogWeapon(trapIdOrName);
    if (!weapon || weapon.hideInShop) return;
    const key = weapon.trapId || cleanEquipName(weapon.name);
    if (!key || seenEquipIds.has(key)) return;
    seenEquipIds.add(key);
    matchedEquips.push({ weapon, priority, order });
  };

  const extractLongestWeaponHits = (text: string): { weapon: PactWeapon; cleanName: string; pos: number }[] => {
    let remainingText = text;
    if (!remainingText) return [];
    const textHits: { weapon: PactWeapon; cleanName: string; pos: number }[] = [];
    for (const { cleanName, weapon } of WEAPONS_LONGEST_FIRST) {
      const pos = remainingText.indexOf(cleanName);
      if (pos < 0) continue;
      // Consume longest keyword first to prevent substring false positives (e.g. 终极维式重锤 vs 维式重锤)
      remainingText = remainingText.replaceAll(cleanName, ' '.repeat(cleanName.length));
      if (weapon.hideInShop) continue;
      textHits.push({ weapon, cleanName, pos });
    }
    textHits.sort((a, b) => a.pos - b.pos);
    return textHits;
  };

  const scanTextForEquips = (text: string, priority: number, limit?: number) => {
    const textHits = extractLongestWeaponHits(text);
    const cappedHits = limit !== undefined ? textHits.slice(0, limit) : textHits;
    for (let i = 0; i < cappedHits.length; i++) {
      pushEquip(cappedHits[i].weapon.trapId || cappedHits[i].weapon.name, priority, i);
    }
  };

  if (resolvedFeaturedLoadouts.length > 0) {
    const isAutoBrief = featuredLoadouts === undefined;
    const compTextForValidation = isAutoBrief
      ? [
          comp.coreHighlight,
          ...(comp.equipmentTips ?? []),
          ...comp.phases.flatMap(p => [
            ...p.keyActions,
            ...p.fieldOperators.map(o => o.note ?? ''),
            ...p.benchOperators.map(o => o.note ?? ''),
          ]),
        ].filter(Boolean).join('\n')
      : '';
    const longestCompHits = isAutoBrief ? extractLongestWeaponHits(compTextForValidation) : [];
    const longestCompPosByClean = new Map(longestCompHits.map(h => [h.cleanName, h.pos]));

    let idx = 0;
    const selectedLoadouts = resolvedFeaturedLoadouts.filter((item, i) => item.stageBound || i < 3);
    // Include any 4th auto-brief loadout only if an earlier transfer was rejected as a false substring match
    const candidateLoadouts = isAutoBrief ? resolvedFeaturedLoadouts : selectedLoadouts;
    let acceptedCompLevel = 0;

    for (const item of candidateLoadouts) {
      if (!item.stageBound && acceptedCompLevel >= 3 && !isAutoBrief) continue;
      const priority = item.stageBound ? 0 : 1;
      if (item.kind === 'transfer') {
        const cleanBase = cleanEquipName(item.baseEquipName);
        const explicitTransfer = !isAutoBrief
          || compTextForValidation.includes(`${item.targetCovenant}转`)
          || compTextForValidation.includes(`转${item.targetCovenant}`)
          || compTextForValidation.includes('变形同构体')
          || compTextForValidation.includes('转职');

        if (isAutoBrief && !explicitTransfer && cleanBase && !longestCompPosByClean.has(cleanBase)) {
          // Reject false substring match (e.g. 维式重锤 inside 终极维式重锤) and prefer the true superstring weapon
          const superHit = longestCompHits.find(h => h.cleanName.includes(cleanBase) && h.cleanName !== cleanBase);
          if (superHit) {
            pushEquip(superHit.weapon.trapId || superHit.weapon.name, priority, superHit.pos);
            if (!item.stageBound) acceptedCompLevel++;
          }
          continue;
        }
        const order = isAutoBrief && cleanBase && longestCompPosByClean.has(cleanBase)
          ? longestCompPosByClean.get(cleanBase)!
          : idx++;
        pushEquip(item.baseTrapId || item.baseEquipName, priority, order);
        if (explicitTransfer) {
          pushEquip('变形同构体', priority, order + 0.5);
        }
        if (!item.stageBound) acceptedCompLevel++;
      } else {
        const cleanName = cleanEquipName(item.name);
        if (!item.stageBound && acceptedCompLevel >= 3) continue;
        const order = isAutoBrief && cleanName && longestCompPosByClean.has(cleanName)
          ? longestCompPosByClean.get(cleanName)!
          : idx++;
        pushEquip(item.trapId || item.name, priority, order);
        if (!item.stageBound) acceptedCompLevel++;
      }
    }
  }

  // Workshop stage unit equips
  if (activeWorkshopStage) {
    let idx = 0;
    for (const unit of activeWorkshopStage.units) {
      for (const eqName of unit.equips) {
        pushEquip(eqName, unit.isCore ? 1 : 2, idx++);
      }
    }
  }

  // Stage-scoped operator notes & gearNote (never scans full multi-phase equipmentTips wall unless fallback needed)
  const stageNotesCorpus = [
    ...(activePhase?.fieldOperators.map(o => o.note ?? '') ?? []),
    ...(activePhase?.benchOperators.map(o => o.note ?? '') ?? []),
    activeWorkshopStage?.gearNote ?? '',
  ].filter(Boolean).join('\n');
  if (stageNotesCorpus) {
    scanTextForEquips(stageNotesCorpus, 2);
  }

  // Fallback: only if featuredLoadouts + active stage notes yielded 0 equips, pick at most top 2 from equipmentTips
  if (matchedEquips.length === 0 && comp.equipmentTips?.length) {
    scanTextForEquips(comp.equipmentTips.filter(Boolean).join('\n'), 2, 2);
  }

  matchedEquips.sort((a, b) => a.priority - b.priority || a.order - b.order);

  const equipEntries: ShopTargetEntry[] = matchedEquips.slice(0, MAX_COMP_DERIVED_EQUIPS).map((item, idx) => ({
    id: item.weapon.trapId || cleanEquipName(item.weapon.name),
    kind: 'equip',
    name: item.weapon.name.replace(/★$/, '').trim(),
    tier: parseTierNumber(item.weapon.tier, 1),
    mode: idx < 2 ? 'key' : 'track',
  }));

  // Order: key operators -> key equips -> track/hold operators -> track equips
  const opsList = [...operatorEntries.values()];
  const ordered: ShopTargetEntry[] = [
    ...opsList.filter(e => e.mode === 'key'),
    ...equipEntries.filter(e => e.mode === 'key'),
    ...opsList.filter(e => e.mode !== 'key'),
    ...equipEntries.filter(e => e.mode !== 'key'),
  ];

  return dedupeTargetEntries(ordered, MAX_SHOP_TARGET_ENTRIES);
}

// ---------- Merging Comp + User Custom + Match Wishlist ----------

export function mergeShopTargets(
  compEntries: readonly ShopTargetEntry[],
  userState: ShopTargetUserState,
  wishlist?: PersistedWishlist | null,
  report?: BattleReport | null,
  options?: { hasExplicitComp?: boolean; compId?: string },
): ResolvedShopTargetEntry[] {
  const scopedCompId = options?.hasExplicitComp && options?.compId ? options.compId.trim() : '';
  const compOverride = scopedCompId ? userState.compOverrides?.[scopedCompId] : undefined;
  const mutedSet = new Set(scopedCompId ? (compOverride?.mutedIds ?? []) : userState.mutedIds);
  const activeCustomEntries = scopedCompId ? (compOverride?.customEntries ?? []) : userState.customEntries;
  const result: ResolvedShopTargetEntry[] = [];
  const indexByKey = new Map<string, number>();

  const keyOf = (kind: 'operator' | 'equip', id: string) => `${kind}:${id}`;

  // 1. Auto-derived comp entries (excluding muted)
  for (const entry of compEntries) {
    if (mutedSet.has(entry.id)) continue;
    const k = keyOf(entry.kind, entry.id);
    if (indexByKey.has(k)) continue;
    indexByKey.set(k, result.length);
    result.push({ ...entry, source: 'comp' });
  }

  // 2. User custom entries (scoped to compOverride when following an explicit comp, else freestyle global)
  for (const custom of activeCustomEntries) {
    const matchIdx = result.findIndex(item => entryMatchesTarget(item, custom));
    if (matchIdx >= 0) {
      result[matchIdx] = { ...result[matchIdx], mode: custom.mode };
      continue;
    }
    const k = keyOf(custom.kind, custom.id);
    if (indexByKey.has(k)) continue;
    indexByKey.set(k, result.length);
    result.push({ ...custom, source: 'custom' });
  }

  // 3. Per-match DeckPool wishlist entries (Freestyle / Lite only — never contaminates explicit comp targets)
  if (!scopedCompId && wishlist) {
    const poolOps = report?.deckPool?.operators ?? [];
    const poolEquips = report?.deckPool?.equips ?? [];

    for (const charId of wishlist.chars) {
      if (!charId || mutedSet.has(charId)) continue;
      if (result.some(e => e.kind === 'operator' && e.id === charId)) continue;
      const poolOp = poolOps.find(o => o.charId === charId);
      const catOp = OP_BY_CHAR_ID.get(charId);
      const name = poolOp?.name || catOp?.name || charId;
      const tier = parseTierNumber(poolOp?.tier ?? catOp?.tier, 1);
      if (result.some(e => e.kind === 'operator' && normalizeOperatorName(e.name) === normalizeOperatorName(name))) {
        continue;
      }
      result.push({ id: charId, kind: 'operator', name, tier, mode: 'track', source: 'wishlist' });
    }

    for (const trapId of wishlist.traps) {
      if (!trapId || mutedSet.has(trapId)) continue;
      if (result.some(e => e.kind === 'equip' && e.id === trapId)) continue;
      const poolEq = poolEquips.find(eq => eq.trapId === trapId);
      const catEq = WEAPON_BY_TRAP_ID.get(trapId);
      const name = (poolEq?.name || catEq?.name || trapId).replace(/★$/, '').trim();
      const tier = parseTierNumber(poolEq?.tier ?? catEq?.tier, 1);
      if (result.some(e => e.kind === 'equip' && cleanEquipName(e.name) === cleanEquipName(name))) {
        continue;
      }
      result.push({ id: trapId, kind: 'equip', name, tier, mode: 'track', source: 'wishlist' });
    }
  }

  return result.slice(0, MAX_SHOP_TARGET_ENTRIES);
}

// ---------- Game Overlay Render Payload Builder ----------

const slotLayoutHintByMatch = new Map<string, ShopSlotLayoutHint>();

export function resetSlotLayoutHintCache(): void {
  slotLayoutHintByMatch.clear();
}

export interface BuildGameOverlayPayloadInput {
  report?: BattleReport | null;
  live: boolean;
  prefs: ShopOverlayPrefs;
  targets: readonly ShopTargetEntry[];
  covenants?: readonly string[];
  hasExplicitComp?: boolean;
  comp?: MetaCompGuide | null;
  round?: number;
  workshopLineup?: WorkshopLineup | null;
  bannedOperators?: readonly string[];
  bannedCovenants?: readonly string[];
  prevSlotLayoutHint?: ShopSlotLayoutHint;
  productMode?: 'full' | 'telemetry';
}

export function buildGameOverlayPayload(input: BuildGameOverlayPayloadInput): GameOverlayRenderPayload {
  const { report, live, prefs, targets } = input;
  const matchKey = buildDeckMatchKey(report);
  const uiScale = clampUiScalePercent(prefs.uiScale);
  const selfSeat = report ? (report.self ?? (report.deckPool?.isSingle ? 1 : null)) : null;
  const selfLineup = selfSeat !== null ? report?.lineups?.[selfSeat] : undefined;
  const selfShopGoods = selfLineup?.shopGoods ?? [];
  const liveShopLevel = selfLineup?.shopLevel ?? 1;
  const slotCounts = getShopSlotCounts(report?.mode, liveShopLevel);

  // Strictly inactive unless enabled + live + prep phase + non-empty shop shelf
  if (!prefs.enabled || !live || !report || report.livePhase !== 'prep' || selfShopGoods.length === 0) {
    return {
      matchKey,
      active: false,
      shopMarkers: [],
      upgradeTargetLevel: null,
      totalSlots: slotCounts.totalSlots,
      uiScale,
    };
  }

  const prevHint = input.prevSlotLayoutHint !== undefined
    ? input.prevSlotLayoutHint
    : (slotLayoutHintByMatch.get(matchKey) ?? null);
  const { items: visualGoods, nextHint } = resolveVisualShopSlots(
    selfShopGoods,
    slotCounts,
    selfLineup?.goodsType ?? 0,
    prefs.slotOrderMode,
    prevHint,
  );
  if (input.prevSlotLayoutHint === undefined && nextHint) {
    slotLayoutHintByMatch.set(matchKey, nextHint);
  }

  // Count owned normal & golden operators on self deployed + bench
  const ownedNormalByChar = new Map<string, number>();
  const ownedNormalByName = new Map<string, number>();
  const ownedGoldenByChar = new Map<string, number>();
  const ownedGoldenByName = new Map<string, number>();

  for (const unit of [...(selfLineup?.deployed ?? []), ...(selfLineup?.bench ?? [])]) {
    const norm = normalizeOperatorName(unit.name);
    if (unit.isGolden) {
      if (unit.charId) ownedGoldenByChar.set(unit.charId, (ownedGoldenByChar.get(unit.charId) ?? 0) + 1);
      if (norm) ownedGoldenByName.set(norm, (ownedGoldenByName.get(norm) ?? 0) + 1);
    } else {
      if (unit.charId) ownedNormalByChar.set(unit.charId, (ownedNormalByChar.get(unit.charId) ?? 0) + 1);
      if (norm) ownedNormalByName.set(norm, (ownedNormalByName.get(norm) ?? 0) + 1);
    }
  }

  // Count owned equips on self lineup
  const ownedEquipByTrap = new Map<string, number>();
  const ownedEquipByName = new Map<string, number>();
  for (const eq of selfLineup?.equips ?? []) {
    const clean = cleanEquipName(eq.name);
    if (eq.trapId) ownedEquipByTrap.set(eq.trapId, (ownedEquipByTrap.get(eq.trapId) ?? 0) + 1);
    if (clean) ownedEquipByName.set(clean, (ownedEquipByName.get(clean) ?? 0) + 1);
  }

  // Pool remaining & covenant lookup for operators
  const poolOpByChar = new Map<string, { remaining: number; covenants: string[] }>();
  const poolOpByName = new Map<string, { remaining: number; covenants: string[] }>();
  for (const op of report.deckPool?.operators ?? []) {
    const info = { remaining: op.remaining, covenants: op.covenants };
    if (op.charId) poolOpByChar.set(op.charId, info);
    const norm = normalizeOperatorName(op.name);
    if (norm) poolOpByName.set(norm, info);
  }

  const squadByChar = new Map<string, { covenants: string[]; isBanned: boolean }>();
  const squadByName = new Map<string, { covenants: string[]; isBanned: boolean }>();
  for (const sq of selfLineup?.squad ?? []) {
    const info = { covenants: sq.covenants, isBanned: sq.isBanned };
    if (sq.charId) squadByChar.set(sq.charId, info);
    const norm = normalizeOperatorName(sq.name);
    if (norm) squadByName.set(norm, info);
  }

  const bannedCovSet = new Set<string>([
    ...(report.bannedCovenants ?? []),
    ...(input.bannedCovenants ?? []),
  ].filter(Boolean));
  const bannedOpSet = new Set<string>(
    (input.bannedOperators ?? []).flatMap(raw => {
      const norm = normalizeOperatorName(raw);
      return norm && norm !== raw ? [raw, norm] : [raw];
    }).filter(Boolean),
  );
  const selectedCovenants = (input.covenants ?? []).filter(c => Boolean(c) && !bannedCovSet.has(c));

  const formatSubtag = (ownedNormal: number, poolRemaining?: number): string => {
    if (!prefs.showSubtag) return '';
    const parts: string[] = [];
    if (ownedNormal > 0) parts.push(`已有${ownedNormal}`);
    if (poolRemaining !== undefined) parts.push(`余${poolRemaining}`);
    return parts.join(' · ');
  };

  const trackBadge = input.hasExplicitComp ? '🎯 阵容目标' : '🎯 目标抓牌';
  const shopMarkers: ShopOverlayCardMarker[] = [];

  for (const { good, visualSlot } of visualGoods) {
    if (good.kind === 'equip') {
      const cleanName = cleanEquipName(good.name);
      const target = targets.find(t =>
        t.kind === 'equip'
        && ((good.trapId && t.id === good.trapId) || (cleanName && cleanEquipName(t.name) === cleanName)),
      );
      if (!target) continue;
      const ownedEquip = Math.max(
        good.trapId ? (ownedEquipByTrap.get(good.trapId) ?? 0) : 0,
        cleanName ? (ownedEquipByName.get(cleanName) ?? 0) : 0,
      );
      const tier: ShopOverlayMarkerTier = target.mode === 'key' ? 'key' : 'track';
      const badge = target.mode === 'key' ? '★ 必拿核心' : trackBadge;
      shopMarkers.push({
        visualSlot,
        kind: 'equip',
        name: good.name,
        tier,
        badge,
        subtag: formatSubtag(ownedEquip, undefined),
      });
      continue;
    }

    // Operator shelf card
    const normName = normalizeOperatorName(good.name);
    const ownedNormal = Math.max(
      good.charId ? (ownedNormalByChar.get(good.charId) ?? 0) : 0,
      normName ? (ownedNormalByName.get(normName) ?? 0) : 0,
    );
    const ownedGolden = Math.max(
      good.charId ? (ownedGoldenByChar.get(good.charId) ?? 0) : 0,
      normName ? (ownedGoldenByName.get(normName) ?? 0) : 0,
    );

    // Suppress operator marker when already golden and stopOnGold is enabled
    if (prefs.stopOnGold && ownedGolden >= 1) continue;

    const poolInfo = (good.charId ? poolOpByChar.get(good.charId) : undefined)
      ?? (normName ? poolOpByName.get(normName) : undefined);
    const squadInfo = (good.charId ? squadByChar.get(good.charId) : undefined)
      ?? (normName ? squadByName.get(normName) : undefined);
    const catOp = resolveCatalogOperator(good.charId || good.name);
    const opCovenants = poolInfo?.covenants?.length
      ? poolInfo.covenants
      : squadInfo?.covenants?.length
        ? squadInfo.covenants
        : (catOp?.bonds ?? []);

    const target = targets.find(t =>
      t.kind === 'operator'
      && ((good.charId && t.id === good.charId) || (normName && normalizeOperatorName(t.name) === normName)),
    );

    const subtag = formatSubtag(ownedNormal, poolInfo?.remaining);

    if (target) {
      let tier: ShopOverlayMarkerTier;
      let badge: string;
      if (target.mode === 'hold' && ownedNormal >= 2) {
        tier = 'hold';
        badge = '🔒 卡普勿合';
      } else if (prefs.autoTriple && ownedNormal >= 2 && target.mode !== 'hold') {
        tier = 'triple';
        badge = '🔥 差1精锐!';
      } else if (target.mode === 'key') {
        tier = 'key';
        badge = '★ 必拿核心';
      } else {
        tier = 'track';
        badge = trackBadge;
      }
      shopMarkers.push({
        visualSlot,
        kind: 'operator',
        name: good.name,
        tier,
        badge,
        subtag,
      });
      continue;
    }

    // Non-targeted operator: skip if banned
    const isBanned = Boolean(squadInfo?.isBanned)
      || isOperatorBlockedByBans(good.charId || good.name, bannedCovSet, bannedOpSet, opCovenants);
    if (isBanned) continue;

    // Non-targeted, non-banned, non-golden operator sharing any selected covenant
    // (autoTriple upgrades ONLY targeted or selected-covenant operators — never unrelated board cards!)
    if (ownedGolden === 0 && selectedCovenants.length > 0 && opCovenants.length > 0) {
      const matchedCov = selectedCovenants.find(cov => opCovenants.includes(cov));
      if (matchedCov) {
        const isTriple = prefs.autoTriple && ownedNormal >= 2;
        shopMarkers.push({
          visualSlot,
          kind: 'operator',
          name: good.name,
          tier: isTriple ? 'triple' : 'covenant',
          badge: isTriple ? '🔥 差1精锐!' : `⚡ 凑·${matchedCov}`,
          subtag,
        });
      }
    }
  }

  // Upgrade suggestion (Full mode + explicit comp + suggestUpgrade enabled + recommendedTier > liveShopLevel)
  const productMode = input.productMode ?? PRODUCT_BRAND.mode;
  let upgradeTargetLevel: number | null = null;
  if (productMode === 'full' && prefs.suggestUpgrade && input.hasExplicitComp && input.comp) {
    const effectiveRound = input.round ?? report.current ?? selfLineup?.round ?? 1;
    const recommendedTier = resolveCompRecommendedTier(input.comp, effectiveRound, input.workshopLineup);
    if (recommendedTier !== null && recommendedTier > liveShopLevel) {
      upgradeTargetLevel = recommendedTier;
    }
  }

  return {
    matchKey,
    active: shopMarkers.length > 0 || upgradeTargetLevel !== null,
    shopMarkers,
    upgradeTargetLevel,
    totalSlots: slotCounts.totalSlots,
    uiScale,
  };
}
