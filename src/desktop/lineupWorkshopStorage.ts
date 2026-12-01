import { type WorkshopLineup } from './lineupWorkshopModel';

const DRAFT_KEY = 'stronghold.workshop.draft.v1';
const SAVED_KEY = 'stronghold.workshop.lineups.v1';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export interface WorkshopDraft { lineup: WorkshopLineup; savedAt: string }

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const string = (v: unknown): v is string => typeof v === 'string';
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(string);
const numberIn = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const safeKey = (v: unknown): v is string => string(v) && !!v.trim() && !['__proto__', 'constructor', 'prototype'].includes(v);
const fields = (v: Record<string, unknown>, keys: string[]) => keys.every(k => string(v[k]));
const optional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || check(v);
const unique = (values: unknown[]) => new Set(values).size === values.length;
function validUnit(u: unknown) {
  return record(u) && safeKey(u.opId) && numberIn(u.tier,1,6) && numberIn(u.skill,0,3)
    && typeof u.isCore === 'boolean' && strings(u.equips) && string(u.note);
}
function validFormation(f: unknown) {
  if (!record(f) || !safeKey(f.formationId) || !fields(f,['name','condition']) || !Array.isArray(f.placements)) return false;
  return f.placements.every(p => record(p) && safeKey(p.opId) && numberIn(p.x,0,9) && numberIn(p.y,0,5)
    && numberIn(p.order,1,Number.MAX_SAFE_INTEGER) && string(p.dir) && ['up','right','down','left'].includes(p.dir))
    && unique(f.placements.map(p => p.opId)) && unique(f.placements.map(p => p.order)) && unique(f.placements.map(p => p.x + ',' + p.y));
}
function validLineup(l: unknown): l is WorkshopLineup {
  if (!record(l) || l.schemaVersion !== 1 || !safeKey(l.id) || !fields(l,['seasonId','title','strategist','strategistNote','updatedAt'])
    || !string(l.category) || !['新手轮椅','进阶公式','高难上限'].includes(l.category) || !record(l.summary)
    || !fields(l.summary,['build','tempo','gear','referenceImageUrl'])
    || !optional(l.summary.referenceImageSource, v => v === 'auto' || v === 'custom')
    || !strings(l.prepZone)) return false;
  if (!Array.isArray(l.stages) || !numberIn(l.stages.length,1,15)) return false;
  let next = 1;
  for (const s of l.stages) {
    if (!record(s) || !safeKey(s.id) || !fields(s,['name','stageNote','gearNote']) || s.startRound !== next
      || !numberIn(s.endRound,next,15) || !numberIn(s.recommendedLevel,1,6) || !Array.isArray(s.units) || !s.units.every(validUnit)) return false;
    next = s.endRound + 1;
  }
  if (next !== 16 || !unique(l.stages.map(s => s.id))) return false;
  return Array.isArray(l.rounds) && l.rounds.length === 15 && l.rounds.every((r,i) => record(r) && r.round === i+1
    && numberIn(r.level,1,6) && string(r.instruction) && typeof r.isManual === 'boolean')
    && Array.isArray(l.alliances) && l.alliances.every(a => record(a) && safeKey(a.name) && numberIn(a.count,0,Number.MAX_SAFE_INTEGER) && typeof a.required === 'boolean')
    && record(l.mapPositions) && Object.entries(l.mapPositions).every(([id,forms]) => safeKey(id) && Array.isArray(forms)
      && forms.length <= 3 && forms.every(validFormation) && unique(forms.map(f => f.formationId)))
    && optional(l.allianceRequirements, v => record(v) && Object.entries(v).every(([k,b]) => safeKey(k) && typeof b === 'boolean'))
    && optional(l.author, v => record(v) && optional(v.deviceId,string) && optional(v.nickname,string))
    && optional(l.banPolicy, v => record(v) && typeof v.strictCoreOnly === 'boolean' && strings(v.criticalOperators) && strings(v.coreCovenants))
    && optional(l.coverOps, strings) && optional(l.source, v => v === 'local' || v === 'community');
}
export function parseImportedWorkshopLineupJson(json: string): WorkshopLineup {
  let value: unknown;
  try { value = JSON.parse(json); }
  catch { throw new Error('无法导入阵容：JSON 格式错误。'); }
  if (!validLineup(value)) throw new Error('无法导入阵容：版本或字段无效，请检查阶段、回合和站位数据。');
  return value;
}
export function exportWorkshopLineupJson(lineup: WorkshopLineup): string {
  try {
    if (validLineup(lineup)) return JSON.stringify(lineup, null, 2);
  } catch { /* 统一报告不可序列化的数据。 */ }
  throw new Error('无法导出阵容：阵容数据格式无效。');
}
export function loadWorkshopDraft(storage?: Store): WorkshopDraft | null {
  try {
    const value = JSON.parse((storage ?? localStorage).getItem(DRAFT_KEY) ?? 'null');
    return record(value) && string(value.savedAt) && validLineup(value.lineup) ? {savedAt: value.savedAt, lineup: value.lineup} : null;
  } catch { return null; }
}
export function saveWorkshopDraft(lineup: WorkshopLineup, storage?: Store): boolean {
  try {
    if (!validLineup(lineup)) return false;
    (storage ?? localStorage).setItem(DRAFT_KEY, JSON.stringify({lineup, savedAt: new Date().toISOString()}));
    return true;
  } catch { return false; }
}
export function clearWorkshopDraft(storage?: Store): boolean {
  try { (storage ?? localStorage).removeItem(DRAFT_KEY); return true; }
  catch { return false; }
}
function readSaved(storage: Store): WorkshopLineup[] {
  const items: unknown = JSON.parse(storage.getItem(SAVED_KEY) ?? '[]');
  if (!Array.isArray(items) || !items.every(validLineup)) throw new Error('本地阵容库格式无效');
  return items;
}
export function loadSavedWorkshopLineups(storage?: Store): WorkshopLineup[] {
  try { return readSaved(storage ?? localStorage); } catch { return []; }
}
export function upsertSavedWorkshopLineup(lineup: WorkshopLineup, storage?: Store): boolean {
  try {
    if (!validLineup(lineup)) return false;
    const store = storage ?? localStorage;
    const rest = readSaved(store).filter(item => item.id !== lineup.id);
    store.setItem(SAVED_KEY, JSON.stringify([{...lineup, updatedAt: new Date().toISOString()}, ...rest]));
    return true;
  } catch { return false; }
}
export function deleteSavedWorkshopLineup(id: string, storage?: Store): boolean {
  try {
    const store = storage ?? localStorage;
    store.setItem(SAVED_KEY, JSON.stringify(readSaved(store).filter(item => item.id !== id)));
    return true;
  } catch { return false; }
}
