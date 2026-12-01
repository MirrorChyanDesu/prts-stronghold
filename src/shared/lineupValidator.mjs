const LEGACY_IMAGE_PREFIXES = ['/assets/community/', '/assets/aegir-guide/', '/assets/aistudio/'];
const VALID_MODULES = new Set(['', 'none', 'X', 'Y', 'Δ']);

export function sanitizeLegacyReferenceImageUrl(url) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (LEGACY_IMAGE_PREFIXES.some(prefix => trimmed.startsWith(prefix))) {
    return '';
  }
  return trimmed;
}

export function sanitizeWorkshopLineupLegacyImages(lineup) {
  const currentUrl = lineup.summary.referenceImageUrl;
  const nextUrl = sanitizeLegacyReferenceImageUrl(currentUrl);
  if (nextUrl === currentUrl) {
    return { lineup, changed: false };
  }
  const nextSummary = {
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

const record = v => !!v && typeof v === 'object' && !Array.isArray(v);
const string = v => typeof v === 'string';
const strings = v => Array.isArray(v) && v.every(string);
const numberIn = (v, min, max) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const safeKey = v => string(v) && !!v.trim() && !['__proto__', 'constructor', 'prototype'].includes(v);
const fields = (v, keys) => keys.every(k => string(v[k]));
const optional = (v, check) => v === undefined || check(v);
const unique = values => new Set(values).size === values.length;

function validUnit(u) {
  return (
    record(u) &&
    safeKey(u.opId) &&
    numberIn(u.tier, 1, 6) &&
    numberIn(u.skill, 0, 3) &&
    optional(u.module, v => string(v) && VALID_MODULES.has(v)) &&
    optional(u.elite, v => numberIn(v, 0, 2)) &&
    typeof u.isCore === 'boolean' &&
    strings(u.equips) &&
    string(u.note)
  );
}

function validFormation(f) {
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
    unique(f.placements.map(p => `${p.x},${p.y}`))
  );
}

export function validLineup(l) {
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
