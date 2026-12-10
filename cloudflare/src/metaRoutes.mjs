import { hashClientIp } from './cryptoAuth.mjs';

const privateHeaders = { 'Cache-Control': 'private, no-store' };
const publicHeaders = { 'Cache-Control': 'public, max-age=60, s-maxage=1800, must-revalidate' };
const emptyPublicHeaders = { 'Cache-Control': 'public, max-age=60, s-maxage=300, must-revalidate' };
const DAY_MS = 86_400_000;
const LOW_SAMPLE_THRESHOLD = 30;
const MAX_RANKING_ROWS = 200;

const DIFFICULTY_META = {
  ally: {
    mode_multi_abyss: { label: '终极模拟', maxRounds: 15, hasR14: true, hasR15: true },
    mode_multi_hard: { label: '绝境模拟', maxRounds: 15, hasR14: true, hasR15: true },
    mode_multi_normal: { label: '险境模拟', maxRounds: 15, hasR14: true, hasR15: true },
    mode_multi_funny: { label: '标准模拟', maxRounds: 14, hasR14: true, hasR15: false },
  },
  solo: {
    solo_15_20: { label: '规程等级15–20', maxRounds: 15, hasR14: true, hasR15: true },
    solo_5_14: { label: '规程等级5–14', maxRounds: 15, hasR14: true, hasR15: true },
    solo_1_4: { label: '规程等级1–4', maxRounds: 14, hasR14: true, hasR15: false },
    mode_single_funny: { label: '极速模拟', maxRounds: 9, hasR14: false, hasR15: false },
  },
};

const TOP_KEYS = new Set([
  'matchDedupeHash',
  'seatDedupeHash',
  'catalogVersion',
  'playType',
  'modeId',
  'maxRound',
  'clearedR14',
  'clearedR15',
  'strategyBandId',
  'primaryArchetype',
  'coreOperators',
]);
const OP_KEYS = new Set(['operatorId', 'skillIndex', 'moduleType', 'equips', 'bossDamageShare']);
const EXCLUDED_MODES = new Set(['mode_training_2', 'mode_solo_stage']);

function bucketFor(mode, play) {
  if (typeof mode !== 'string' || !Object.hasOwn(DIFFICULTY_META, play)) return null;
  if (mode.startsWith('mode_') && Object.hasOwn(DIFFICULTY_META[play], mode)) return mode;
  const match = play === 'solo' && /^mode_single_([1-9]|1\d|20)$/.exec(mode);
  if (!match) return null;
  const level = Number(match[1]);
  return level >= 15 ? 'solo_15_20' : level >= 5 ? 'solo_5_14' : 'solo_1_4';
}

class InvalidPayloadError extends Error {}

function check(valid, error = 'invalid_field') {
  if (!valid) throw new InvalidPayloadError(error);
}

function checkAllowedKeys(value, allowed) {
  check(Boolean(value) && typeof value === 'object' && !Array.isArray(value));
  check(Object.keys(value).every(key => allowed.has(key)), 'unexpected_field');
}

function readCleanString(value, min, max) {
  check(typeof value === 'string' && !/[\x00-\x1f\x7f-\x9f]/.test(value));
  const trimmed = value.trim();
  check(trimmed.length >= min && trimmed.length <= max);
  return trimmed;
}

function isIntInRange(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

async function readJsonBody(request) {
  const limit = 16_384;
  const contentLen = request.headers.get('Content-Length');
  if (contentLen !== null) {
    const parsedLen = Number(contentLen);
    check(Number.isFinite(parsedLen) && parsedLen <= limit, 'body_too_large');
  }
  const reader = request.body?.getReader();
  check(Boolean(reader), 'invalid_json');
  const buf = new Uint8Array(limit);
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > limit) {
      await reader.cancel();
      throw new InvalidPayloadError('body_too_large');
    }
    buf.set(value, offset);
    offset += value.length;
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(0, offset)));
  } catch {
    throw new InvalidPayloadError('invalid_json');
  }
}

function normalizeSubmitPayload(input) {
  checkAllowedKeys(input, TOP_KEYS);
  for (const hash of [input.matchDedupeHash, input.seatDedupeHash]) {
    check(typeof hash === 'string' && /^[0-9a-f]{32,64}$/i.test(hash));
  }
  const { playType, modeId, maxRound, clearedR14, clearedR15 } = input;
  const season =
    input.catalogVersion === 'act3autochess-v3_1_1'
      ? 'seq1'
      : input.catalogVersion === 'act3autochess-v3_1'
        ? 'seq0'
        : input.catalogVersion;
  check(season === 'seq0' || season === 'seq1');
  check(playType === 'ally' || playType === 'solo');
  check(typeof modeId === 'string' && /^[a-z0-9_]{3,40}$/.test(modeId));
  check(isIntInRange(maxRound, 1, 20) && typeof clearedR14 === 'boolean' && typeof clearedR15 === 'boolean');

  const archetype = readCleanString(input.primaryArchetype, 1, 64);
  const strategy = readCleanString(input.strategyBandId === undefined ? '' : input.strategyBandId, 0, 48);
  const ops = input.coreOperators === undefined ? [] : input.coreOperators;
  check(Array.isArray(ops) && ops.length <= 6);

  const seenOps = new Set();
  const dims = [];
  let totalBossDamageShare = 0;
  for (const op of ops) {
    checkAllowedKeys(op, OP_KEYS);
    const id = readCleanString(op.operatorId, 1, 48);
    if (op.skillIndex !== undefined) check(isIntInRange(op.skillIndex, 1, 3));
    if (op.moduleType !== undefined) readCleanString(op.moduleType, 0, 24);
    const share = op.bossDamageShare === undefined ? 0 : op.bossDamageShare;
    check(typeof share === 'number' && Number.isFinite(share) && share >= 0 && share <= 1);
    const equips = op.equips === undefined ? [] : op.equips;
    check(Array.isArray(equips) && equips.length <= 3);
    const uniqueEquips = new Set(equips.map(equip => readCleanString(equip, 1, 48)));
    if (seenOps.has(id)) continue;
    seenOps.add(id);
    totalBossDamageShare += share;
    dims.push(['operator', id, share]);
    for (const equip of uniqueEquips) {
      dims.push(['operator_equip', `${id}::${equip}`, share]);
    }
  }
  const seatDamageShare = Math.min(1, totalBossDamageShare);
  dims.push(['archetype', archetype, seatDamageShare]);
  if (strategy) dims.push(['strategy', strategy, seatDamageShare]);

  if (EXCLUDED_MODES.has(modeId)) return null;
  const bucket = bucketFor(modeId, playType);
  check(Boolean(bucket));
  const meta = DIFFICULTY_META[playType][bucket];
  const r15 = meta.hasR15 && clearedR15 ? 1 : 0;
  const r14 = meta.hasR14 && (clearedR14 || r15 === 1) ? 1 : 0;
  const clear = meta.hasR14 ? r14 : clearedR14 || maxRound >= meta.maxRounds ? 1 : 0;

  return {
    season,
    playType,
    bucket,
    maxRound,
    clear,
    r14,
    r15,
    dims,
    damage: seatDamageShare,
    seatKey: `s:${input.seatDedupeHash.toLowerCase()}`,
    matchKey: `m:${input.matchDedupeHash.toLowerCase()}`,
  };
}

const getChanges = res => Number(res?.meta?.changes ?? res?.changes ?? 0);

async function consumeQuota(db, actorId, bucket, cap) {
  const numericCap = Number(cap);
  if (!Number.isFinite(numericCap) || numericCap <= 0) return false;
  const res = await db
    .prepare(
      `INSERT INTO rate_limits(actor_id, bucket, count)
       VALUES (?, ?, 1)
       ON CONFLICT(actor_id, bucket) DO UPDATE SET count = count + 1 WHERE count < ?`,
    )
    .bind(actorId, bucket, numericCap)
    .run();
  return getChanges(res) > 0;
}

function buildRollupStatement(db, day, sample, stamp, dimType, dimKey, damageValue) {
  return db
    .prepare(
      `INSERT INTO meta_daily_rollup
        (day_utc, catalog_version, play_type, difficulty_bucket, dim_type, dim_key,
         sample_count, clear_count, r14_clear_count, r15_clear_count, boss_damage_sum, max_round_sum, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(day_utc, catalog_version, play_type, difficulty_bucket, dim_type, dim_key) DO UPDATE SET
         sample_count = sample_count + 1,
         clear_count = clear_count + excluded.clear_count,
         r14_clear_count = r14_clear_count + excluded.r14_clear_count,
         r15_clear_count = r15_clear_count + excluded.r15_clear_count,
         boss_damage_sum = boss_damage_sum + excluded.boss_damage_sum,
         max_round_sum = max_round_sum + excluded.max_round_sum,
         updated_at = excluded.updated_at`,
    )
    .bind(
      day,
      sample.season,
      sample.playType,
      sample.bucket,
      dimType,
      dimKey,
      sample.clear,
      sample.r14,
      sample.r15,
      damageValue,
      sample.maxRound,
      stamp,
    );
}

export async function submitMeta(request, env, json) {
  const reply = (body, status = 200) => json(body, status, privateHeaders);
  let sample;
  try {
    sample = normalizeSubmitPayload(await readJsonBody(request));
  } catch (err) {
    if (!(err instanceof InvalidPayloadError)) throw err;
    return reply({ ok: false, error: err.message }, err.message === 'body_too_large' ? 413 : 400);
  }
  if (!sample) return reply({ ok: true, ignored: true, reason: 'excluded_mode' }, 202);

  const now = new Date();
  const stamp = now.toISOString();
  const day = stamp.slice(0, 10);
  const actor = await hashClientIp(request, env);
  const db = env.DB;

  const minuteCap = Number(env.MAX_MINUTE_META_PER_IP ?? 12);
  const dailyIpCap = Number(env.MAX_DAILY_META_PER_IP ?? 60);
  const globalDailyCap = Number(env.MAX_DAILY_META ?? 5000);

  const minuteOk = await consumeQuota(db, actor, `meta_min:${stamp.slice(0, 16)}`, minuteCap);
  if (!minuteOk) return reply({ ok: false, error: 'rate_limited' }, 429);

  const dailyIpOk = await consumeQuota(db, actor, `meta_day:${day}`, dailyIpCap);
  if (!dailyIpOk) return reply({ ok: false, error: 'rate_limited' }, 429);

  const globalOk = await consumeQuota(db, 'meta_global', `meta_day:${day}`, globalDailyCap);
  if (!globalOk) return reply({ ok: true, accepted: false, throttled: true, reason: 'daily_cap_reached' }, 202);

  const seatRes = await db
    .prepare('INSERT OR IGNORE INTO meta_match_dedupe(dedupe_key, kind, day_utc, created_at) VALUES (?, ?, ?, ?)')
    .bind(sample.seatKey, 'seat', day, stamp)
    .run();
  if (getChanges(seatRes) === 0) {
    return reply({ ok: true, accepted: false, duplicate: true });
  }

  const matchRes = await db
    .prepare('INSERT OR IGNORE INTO meta_match_dedupe(dedupe_key, kind, day_utc, created_at) VALUES (?, ?, ?, ?)')
    .bind(sample.matchKey, 'match', day, stamp)
    .run();
  const matchCounted = getChanges(matchRes) > 0;

  const stmts = sample.dims.map(([dimType, dimKey, dmg]) =>
    buildRollupStatement(db, day, sample, stamp, dimType, dimKey, dmg),
  );
  if (matchCounted) {
    stmts.push(buildRollupStatement(db, day, sample, stamp, 'overview', 'total', sample.damage));
  }
  const cutoff7d = new Date(now.getTime() - 7 * DAY_MS).toISOString().slice(0, 10);
  stmts.push(db.prepare('DELETE FROM meta_match_dedupe WHERE day_utc < ?').bind(cutoff7d));

  await db.batch(stmts);
  return reply({ ok: true, accepted: true, matchCounted, bucket: sample.bucket });
}

export async function summaryMeta(url, env, json) {
  const q = url.searchParams;
  const season = q.get('season') ?? 'seq1';
  const playType = q.get('playType') ?? 'ally';
  const rawDifficulty = q.get('difficulty') ?? (playType === 'solo' ? 'solo_15_20' : 'mode_multi_abyss');
  const windowParam = q.get('window') ?? '7d';
  const invalid = () => json({ ok: false, error: 'invalid_query' }, 400, privateHeaders);

  if (
    (season !== 'seq1' && season !== 'seq0') ||
    (playType !== 'ally' && playType !== 'solo') ||
    (windowParam !== '7d' && windowParam !== '14d' && windowParam !== '30d')
  ) {
    return invalid();
  }

  const bucket = Object.hasOwn(DIFFICULTY_META[playType], rawDifficulty)
    ? rawDifficulty
    : bucketFor(rawDifficulty, playType);
  if (rawDifficulty !== 'all' && !bucket) return invalid();

  const normalizedDifficulty = bucket ?? 'all';
  const buckets = bucket ? [bucket] : Object.keys(DIFFICULTY_META[playType]);
  const difficultyMeta = bucket
    ? DIFFICULTY_META[playType][bucket]
    : {
        label: playType === 'ally' ? '全部同盟模拟' : '全部独立模拟',
        maxRounds: 15,
        hasR14: true,
        hasR15: true,
      };

  const windowDays = parseInt(windowParam, 10);
  const minDay = new Date(Date.now() - (windowDays - 1) * DAY_MS).toISOString().slice(0, 10);

  const { results } = await env.DB.prepare(
    `SELECT dim_type, dim_key,
       SUM(sample_count) AS n,
       SUM(clear_count) AS clears,
       SUM(r14_clear_count) AS r14,
       SUM(r15_clear_count) AS r15,
       SUM(CASE WHEN difficulty_bucket <> 'mode_single_funny' THEN sample_count ELSE 0 END) AS n14,
       SUM(CASE WHEN difficulty_bucket NOT IN ('mode_single_funny', 'solo_1_4', 'mode_multi_funny') THEN sample_count ELSE 0 END) AS n15,
       SUM(max_round_sum) AS roundSum,
       SUM(boss_damage_sum) AS damage
     FROM meta_daily_rollup
     WHERE catalog_version = ? AND play_type = ? AND difficulty_bucket IN (${buckets.map(() => '?').join(',')}) AND day_utc >= ?
     GROUP BY dim_type, dim_key`,
  )
    .bind(season, playType, ...buckets, minDay)
    .all();

  const rows = results ?? [];
  const ofType = type => rows.filter(row => row.dim_type === type);
  const formations = ofType('archetype');
  const totalSeats = formations.reduce((sum, row) => sum + Number(row.n || 0), 0);
  const overviewRow = ofType('overview')[0];

  function computeRates(row) {
    const n = Number(row?.n || 0);
    const n14 = Number(row?.n14 || 0);
    const n15 = Number(row?.n15 || 0);
    return {
      clearRate: n > 0 ? Number(row.clears || 0) / n : 0,
      r14ClearRate: !difficultyMeta.hasR14 ? null : n14 > 0 ? Number(row.r14 || 0) / n14 : n > 0 ? null : 0,
      r15ClearRate: !difficultyMeta.hasR15 ? null : n15 > 0 ? Number(row.r15 || 0) / n15 : n > 0 ? null : 0,
      lowSample: n < LOW_SAMPLE_THRESHOLD,
    };
  }

  const avg = (row, key) => {
    const n = Number(row?.n || 0);
    return n > 0 ? Number(row[key] || 0) / n : 0;
  };
  const commonFields = row => {
    const n = Number(row.n || 0);
    return {
      sampleCount: n,
      pickRate: totalSeats > 0 ? n / totalSeats : 0,
      ...computeRates(row),
    };
  };

  const sortByClear = (a, b) => Number(a.lowSample) - Number(b.lowSample) || b.clearRate - a.clearRate || b.sampleCount - a.sampleCount;
  const sortByPicks = (a, b) => Number(a.lowSample) - Number(b.lowSample) || b.sampleCount - a.sampleCount || b.clearRate - a.clearRate;

  const archetypes = formations
    .map(row => ({
      key: row.dim_key,
      ...commonFields(row),
      avgMaxRound: avg(row, 'roundSum'),
      avgBossDamageShare: avg(row, 'damage'),
    }))
    .sort(sortByClear)
    .slice(0, MAX_RANKING_ROWS);

  const strategies = ofType('strategy')
    .map(row => ({
      strategyBandId: row.dim_key,
      ...commonFields(row),
      avgMaxRound: avg(row, 'roundSum'),
    }))
    .sort(sortByClear)
    .slice(0, MAX_RANKING_ROWS);

  const equipsByOp = new Map();
  for (const row of ofType('operator_equip')) {
    const split = row.dim_key.indexOf('::');
    if (split <= 0) continue;
    const opId = row.dim_key.slice(0, split);
    const equipId = row.dim_key.slice(split + 2);
    if (!equipsByOp.has(opId)) equipsByOp.set(opId, []);
    equipsByOp.get(opId).push({ equipId, count: Number(row.n || 0) });
  }

  const operators = ofType('operator')
    .map(row => {
      const n = Number(row.n || 0);
      return {
        operatorId: row.dim_key,
        ...commonFields(row),
        avgBossDamageShare: avg(row, 'damage'),
        topEquips: (equipsByOp.get(row.dim_key) ?? [])
          .sort((a, b) => b.count - a.count)
          .slice(0, 4)
          .map(equip => ({ ...equip, share: n > 0 ? equip.count / n : 0 })),
      };
    })
    .sort(sortByPicks)
    .slice(0, MAX_RANKING_ROWS);

  const overview = {
    totalMatches: Number(overviewRow?.n || 0),
    totalSeats,
    ...computeRates(overviewRow),
    avgMaxRound: avg(overviewRow, 'roundSum'),
    avgBossDamageShare: avg(overviewRow, 'damage'),
  };

  const summaryHeaders = overview.totalMatches > 0 || totalSeats > 0
    ? publicHeaders
    : emptyPublicHeaders;

  return json(
    {
      ok: true,
      season,
      playType,
      difficulty: normalizedDifficulty,
      difficultyLabel: difficultyMeta.label,
      hasR14: difficultyMeta.hasR14,
      hasR15: difficultyMeta.hasR15,
      maxRounds: difficultyMeta.maxRounds,
      window: windowParam,
      windowDays,
      lowSampleThreshold: LOW_SAMPLE_THRESHOLD,
      generatedAt: new Date().toISOString(),
      overview,
      archetypes,
      operators,
      strategies,
    },
    200,
    summaryHeaders,
  );
}
