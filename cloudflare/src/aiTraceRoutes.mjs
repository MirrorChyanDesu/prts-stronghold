import { hashClientIp } from './cryptoAuth.mjs';
import { isSuperAdminUser, resolveSessionUser } from './plazaRoutes.mjs';

const CORS = { 'Access-Control-Allow-Origin': '*' };
const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' };

const DEFAULT_MAX_DAILY_BATCHES = 2000;
const DEFAULT_MAX_MONTHLY_CLASS_A = 80000;
const DEFAULT_MAX_BODY_BYTES = 393216;
const DEFAULT_MAX_DECOMPRESSED_BYTES = 2097152;
const DEFAULT_MAX_RECORDS_PER_BATCH = 10;
const DEFAULT_MAX_DAILY_BATCHES_PER_IP = 24;

const MAX_FRAME_COUNT = 800;
const MIN_FRAME_COUNT = 3;
const MAX_RELATIVE_TIME_MS = 86_400_000; // 24h cap rejects accidental wall-clock Unix timestamps
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f-\x9f]/;
const TRACE_ID_RE = /^[0-9a-f]{32}$/i;
const MODE_ID_RE = /^[a-z0-9_]{3,40}$/;
const CATALOG_SLUG_RE = /^[a-z0-9_-]{2,24}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const OBJECT_KEY_RE = /^v1\/[a-z0-9_-]{2,24}\/\d{4}-\d{2}-\d{2}\/[A-Za-z0-9._-]{4,120}\.ndjson\.gz$/;

const EXCLUDED_MODES = new Set(['mode_training_2', 'mode_solo_stage']);
const SEAT_KEYS = new Set(['1', '2', '3', '4']);

const TOP_KEYS = new Set([
  'v',
  'traceId',
  'catalogVersion',
  'playType',
  'modeId',
  'stageId',
  'bossId',
  'hiddenBossId',
  'bannedBonds',
  'selfSeat',
  'strategistId',
  'maxRound',
  'clearedR14',
  'clearedR15',
  'prepTraceTruncated',
  'prepTrace',
  'rounds',
]);

const FRAME_KEYS = new Set([
  's', 'r', 't', 'lv', 'c', 'fr', 'rq', 'gt', 'sr', 'sk', 'sh', 'p', 'eq', 'bd',
]);

const ROUND_KEYS = new Set(['r', 'hp', 'leaks', 'bossDmg', 'boards', 'bonds']);

const FORBIDDEN_PII_KEYS = new Set([
  'players',
  'player',
  'accounts',
  'account',
  'nickname',
  'nick',
  'playername',
  'player_name',
  'uid',
  'userid',
  'user_id',
  'ip',
  'clientip',
  'client_ip',
  'email',
  'phone',
  'roomid',
  'room_id',
  'path',
  'filepath',
  'file_path',
  'timestamp',
  'wallclock',
  'wall_clock',
]);

class TraceHttpError extends Error {
  constructor(status, code, message = code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function jsonReply(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { ...CORS, ...PRIVATE_NO_STORE, ...headers } });
}

function positiveIntEnv(raw, fallback) {
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : fallback;
}

function getChanges(res) {
  return Number(res?.meta?.changes ?? res?.changes ?? 0);
}

async function timingSafeBearerEqual(header, token) {
  if (!token || !header) return false;
  const encoder = new TextEncoder();
  const [actual, expected] = await Promise.all(
    [header, `Bearer ${token}`].map(value => crypto.subtle.digest('SHA-256', encoder.encode(value))),
  );
  if (typeof crypto.subtle.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(actual, expected);
  }
  const left = new Uint8Array(actual);
  const right = new Uint8Array(expected);
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

async function requireSuperAdmin(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'unauthorized' };
  }
  if (env.ADMIN_TOKEN && await timingSafeBearerEqual(authHeader, env.ADMIN_TOKEN)) {
    return { ok: true, mode: 'admin_token' };
  }
  if (env.DB) {
    const user = await resolveSessionUser(request, env);
    if (user) {
      if (isSuperAdminUser(user, env)) {
        return { ok: true, mode: 'super_admin_session', user };
      }
      return { ok: false, status: 403, error: 'forbidden' };
    }
  }
  return { ok: false, status: 401, error: 'unauthorized' };
}

function failSchema(detail = 'invalid_schema') {
  throw new TraceHttpError(400, 'invalid_schema', detail);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertNoForbiddenPiiKeys(value, depth = 0) {
  if (depth > 10 || value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertNoForbiddenPiiKeys(value[i], depth + 1);
    }
    return;
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_PII_KEYS.has(key.toLowerCase())) {
      failSchema(`forbidden_key:${key}`);
    }
    assertNoForbiddenPiiKeys(value[key], depth + 1);
  }
}

function assertAllowedKeys(obj, allowed) {
  if (!isPlainObject(obj)) failSchema('expected_object');
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) failSchema(`unexpected_key:${key}`);
  }
}

function readCleanString(value, minLen, maxLen) {
  if (typeof value !== 'string' || CONTROL_CHAR_RE.test(value)) failSchema('invalid_string');
  const trimmed = value.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) failSchema('string_length');
  return trimmed;
}

function readIntInRange(value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) failSchema('int_out_of_range');
  return value;
}

function readFiniteNumber(value, min = -1e9, max = 1e9) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    failSchema('number_out_of_range');
  }
  return value;
}

function readScalarId(value) {
  if (Number.isInteger(value) && value >= -1 && value <= 2_147_483_647) return value;
  if (typeof value === 'string' && !CONTROL_CHAR_RE.test(value)) {
    const trimmed = value.trim();
    if (trimmed.length >= 1 && trimmed.length <= 48) return trimmed;
  }
  failSchema('invalid_scalar_id');
}

function normalizeCatalogVersion(raw) {
  const clean = readCleanString(raw, 2, 48).toLowerCase();
  if (clean === 'act3autochess-v3_1_1' || clean === 'seq1') return 'seq1';
  if (clean === 'act3autochess-v3_1' || clean === 'seq0') return 'seq0';
  if (!CATALOG_SLUG_RE.test(clean)) failSchema('invalid_catalog_version');
  return clean;
}

function validatePrepTraceFrame(raw) {
  assertAllowedKeys(raw, FRAME_KEYS);
  const frame = {
    s: readIntInRange(raw.s, 1, MAX_FRAME_COUNT),
    r: readIntInRange(raw.r, 0, 15),
    t: readIntInRange(raw.t, 0, MAX_RELATIVE_TIME_MS),
    lv: readIntInRange(raw.lv, 0, 10),
    c: readIntInRange(raw.c, -1, 99999),
    fr: readIntInRange(raw.fr, 0, 999),
    rq: readIntInRange(raw.rq, 0, 99999),
    gt: readIntInRange(raw.gt, -1, 9999),
    sr: readIntInRange(raw.sr, -1, 9999),
  };

  if (raw.sk !== undefined) {
    if (!Array.isArray(raw.sk) || raw.sk.length !== 5) failSchema('invalid_sk');
    frame.sk = raw.sk.map(v => readIntInRange(v, -1, 9999));
  }

  if (raw.sh !== undefined) {
    if (!Array.isArray(raw.sh) || raw.sh.length > 24) failSchema('invalid_sh');
    frame.sh = raw.sh.map(item => {
      if (!Array.isArray(item) || item.length !== 4) failSchema('invalid_sh_item');
      return [
        readIntInRange(item[0], -1, 64),
        readIntInRange(item[1], -1, 999),
        readScalarId(item[2]),
        readIntInRange(item[3], 0, 1),
      ];
    });
  }

  if (raw.p !== undefined) {
    if (!Array.isArray(raw.p) || raw.p.length > 48) failSchema('invalid_p');
    frame.p = raw.p.map(item => {
      if (!Array.isArray(item) || item.length !== 6) failSchema('invalid_p_item');
      const equipIds = item[5];
      if (!Array.isArray(equipIds) || equipIds.length > 16) failSchema('invalid_p_equips');
      return [
        readScalarId(item[0]),
        readScalarId(item[1]),
        readIntInRange(item[2], -1, 2_147_483_647),
        readIntInRange(item[3], -1000, 99999),
        readIntInRange(item[4], -1000, 99999),
        equipIds.map(readScalarId),
      ];
    });
  }

  if (raw.eq !== undefined) {
    if (!Array.isArray(raw.eq) || raw.eq.length > 48) failSchema('invalid_eq');
    frame.eq = raw.eq.map(item => {
      if (!Array.isArray(item) || item.length !== 2) failSchema('invalid_eq_item');
      return [readScalarId(item[0]), readScalarId(item[1])];
    });
  }

  if (raw.bd !== undefined) {
    if (!Array.isArray(raw.bd) || raw.bd.length > 32) failSchema('invalid_bd');
    frame.bd = raw.bd.map(item => {
      if (!Array.isArray(item) || item.length !== 3) failSchema('invalid_bd_item');
      return [
        readScalarId(item[0]),
        readIntInRange(item[1], 0, 9999),
        readIntInRange(item[2], 0, 9999),
      ];
    });
  }

  return frame;
}

function validateSeatNumberMap(raw) {
  if (!isPlainObject(raw)) failSchema('invalid_seat_map');
  const out = {};
  for (const key of Object.keys(raw)) {
    if (!SEAT_KEYS.has(key)) failSchema(`invalid_seat_key:${key}`);
    out[key] = readFiniteNumber(raw[key], -1e9, 1e12);
  }
  return out;
}

function validateSeatBoardsMap(raw) {
  if (!isPlainObject(raw)) failSchema('invalid_boards_map');
  const out = {};
  for (const key of Object.keys(raw)) {
    if (!SEAT_KEYS.has(key)) failSchema(`invalid_board_seat_key:${key}`);
    const list = raw[key];
    if (!Array.isArray(list) || list.length > 40) failSchema('invalid_boards_list');
    out[key] = list.map(entry => {
      if (!Array.isArray(entry) || entry.length !== 5) failSchema('invalid_board_entry');
      const eqs = entry[4];
      if (!Array.isArray(eqs) || eqs.length > 16) failSchema('invalid_board_equips');
      return [
        readScalarId(entry[0]),
        readIntInRange(entry[1], -1, 2_147_483_647),
        readIntInRange(entry[2], -1000, 99999),
        readIntInRange(entry[3], -1000, 99999),
        eqs.map(readScalarId),
      ];
    });
  }
  return out;
}

function validateSeatBondsMap(raw) {
  if (!isPlainObject(raw)) failSchema('invalid_bonds_map');
  const out = {};
  for (const key of Object.keys(raw)) {
    if (!SEAT_KEYS.has(key)) failSchema(`invalid_bond_seat_key:${key}`);
    const list = raw[key];
    if (!Array.isArray(list) || list.length > 32) failSchema('invalid_bonds_list');
    out[key] = list.map(entry => {
      if (!Array.isArray(entry) || entry.length !== 3) failSchema('invalid_bond_entry');
      return [
        readScalarId(entry[0]),
        readIntInRange(entry[1], 0, 9999),
        readIntInRange(entry[2], 0, 9999),
      ];
    });
  }
  return out;
}

function validateRoundRecord(raw) {
  assertAllowedKeys(raw, ROUND_KEYS);
  const out = { r: readIntInRange(raw.r, 1, 15) };
  if (raw.hp !== undefined) out.hp = validateSeatNumberMap(raw.hp);
  if (raw.leaks !== undefined) out.leaks = validateSeatNumberMap(raw.leaks);
  if (raw.bossDmg !== undefined) out.bossDmg = validateSeatNumberMap(raw.bossDmg);
  if (raw.boards !== undefined) out.boards = validateSeatBoardsMap(raw.boards);
  if (raw.bonds !== undefined) out.bonds = validateSeatBondsMap(raw.bonds);
  return out;
}

export function validateTraceRecordV1(raw) {
  assertNoForbiddenPiiKeys(raw);
  assertAllowedKeys(raw, TOP_KEYS);

  if (raw.v !== 1) failSchema('invalid_version');
  if (typeof raw.traceId !== 'string' || !TRACE_ID_RE.test(raw.traceId)) failSchema('invalid_trace_id');
  const catalogVersion = normalizeCatalogVersion(raw.catalogVersion);
  if (raw.playType !== 'ally' && raw.playType !== 'solo') failSchema('invalid_play_type');
  if (typeof raw.modeId !== 'string' || !MODE_ID_RE.test(raw.modeId) || EXCLUDED_MODES.has(raw.modeId)) {
    failSchema('invalid_mode_id');
  }

  const stageId = readCleanString(raw.stageId ?? '', 0, 64);
  const bossId = readCleanString(raw.bossId ?? '', 0, 64);
  const hiddenBossId = readCleanString(raw.hiddenBossId ?? '', 0, 64);
  const strategistId = readCleanString(raw.strategistId ?? '', 0, 64);

  if (!Array.isArray(raw.bannedBonds) || raw.bannedBonds.length > 32) failSchema('invalid_banned_bonds');
  const bannedBonds = raw.bannedBonds.map(item => readCleanString(item, 1, 48));

  const selfSeat = readIntInRange(raw.selfSeat, 1, 4);
  const maxRound = readIntInRange(raw.maxRound, 6, 15);
  if (typeof raw.clearedR14 !== 'boolean' || typeof raw.clearedR15 !== 'boolean') {
    failSchema('invalid_cleared_flags');
  }
  if (raw.prepTraceTruncated !== undefined && typeof raw.prepTraceTruncated !== 'boolean') {
    failSchema('invalid_truncated_flag');
  }

  if (!Array.isArray(raw.prepTrace) || raw.prepTrace.length < MIN_FRAME_COUNT || raw.prepTrace.length > MAX_FRAME_COUNT) {
    failSchema('invalid_prep_trace_length');
  }
  const prepTrace = raw.prepTrace.map(validatePrepTraceFrame);

  if (!Array.isArray(raw.rounds) || raw.rounds.length > 20) failSchema('invalid_rounds');
  const rounds = raw.rounds.map(validateRoundRecord);

  const normalized = {
    v: 1,
    traceId: raw.traceId.toLowerCase(),
    catalogVersion,
    playType: raw.playType,
    modeId: raw.modeId,
    stageId,
    bossId,
    hiddenBossId,
    bannedBonds,
    selfSeat,
    strategistId,
    maxRound,
    clearedR14: raw.clearedR14,
    clearedR15: raw.clearedR15,
    prepTrace,
    rounds,
  };
  if (raw.prepTraceTruncated === true) {
    normalized.prepTraceTruncated = true;
  }
  return normalized;
}

async function readBytesWithLimit(request, maxBytes) {
  const contentLen = request.headers.get('Content-Length');
  if (contentLen !== null) {
    const parsed = Number(contentLen);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new TraceHttpError(400, 'invalid_content_length');
    }
    if (parsed > maxBytes) {
      throw new TraceHttpError(413, 'payload_too_large');
    }
  }
  const reader = request.body?.getReader();
  if (!reader) {
    throw new TraceHttpError(400, 'invalid_schema', 'empty_body');
  }
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new TraceHttpError(413, 'payload_too_large');
    }
    chunks.push(value);
  }
  if (total === 0) {
    throw new TraceHttpError(400, 'invalid_schema', 'empty_body');
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function gunzipWithLimit(compressedBytes, maxBytes) {
  if (compressedBytes.byteLength < 2 || compressedBytes[0] !== 0x1f || compressedBytes[1] !== 0x8b) {
    throw new TraceHttpError(400, 'invalid_gzip');
  }
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  const writePromise = (async () => {
    try {
      await writer.write(compressedBytes);
      await writer.close();
    } catch {
      // Handled via read side error or early reader.cancel() on zip bomb truncation.
    }
  })();

  const chunks = [];
  let total = 0;
  let overflowed = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        overflowed = true;
        await reader.cancel().catch(() => {});
        await writer.abort().catch(() => {});
        throw new TraceHttpError(413, 'decompressed_too_large');
      }
      chunks.push(value);
    }
  } catch (err) {
    await writePromise.catch(() => {});
    if (err instanceof TraceHttpError) throw err;
    if (overflowed) throw new TraceHttpError(413, 'decompressed_too_large');
    throw new TraceHttpError(400, 'invalid_gzip');
  }
  await writePromise.catch(() => {});

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function gzipBytes(plainBytes) {
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  const reader = cs.readable.getReader();
  const writePromise = (async () => {
    await writer.write(plainBytes);
    await writer.close();
  })();

  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    chunks.push(value);
    total += value.byteLength;
  }
  await writePromise;

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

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

export async function handleSubmitAiTraces(request, env) {
  if (!env.AI_TRACES || typeof env.AI_TRACES.put !== 'function') {
    return jsonReply({ ok: true, accepted: 0, disabled: true }, 202);
  }

  const maxBodyBytes = positiveIntEnv(env.MAX_TRACE_BODY_BYTES, DEFAULT_MAX_BODY_BYTES);
  const maxDecompressedBytes = positiveIntEnv(env.MAX_TRACE_DECOMPRESSED_BYTES, DEFAULT_MAX_DECOMPRESSED_BYTES);
  const maxRecords = positiveIntEnv(env.MAX_TRACE_RECORDS_PER_BATCH, DEFAULT_MAX_RECORDS_PER_BATCH);

  let rawBytes;
  let plainBytes;
  let records;
  try {
    rawBytes = await readBytesWithLimit(request, maxBodyBytes);
    const encoding = (request.headers.get('Content-Encoding') || '').trim().toLowerCase();
    if (!encoding || encoding === 'identity') {
      if (rawBytes.byteLength > maxDecompressedBytes) {
        throw new TraceHttpError(413, 'decompressed_too_large');
      }
      plainBytes = rawBytes;
    } else if (encoding === 'gzip' || encoding === 'x-gzip') {
      plainBytes = await gunzipWithLimit(rawBytes, maxDecompressedBytes);
    } else {
      throw new TraceHttpError(400, 'unsupported_encoding');
    }

    let ndjsonText;
    try {
      ndjsonText = new TextDecoder('utf-8', { fatal: true }).decode(plainBytes);
    } catch {
      failSchema('invalid_utf8');
    }

    const lines = ndjsonText
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean);

    if (lines.length < 1 || lines.length > maxRecords) {
      failSchema('invalid_batch_count');
    }

    records = [];
    for (const line of lines) {
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        failSchema('invalid_json_line');
      }
      records.push(validateTraceRecordV1(parsed));
    }
  } catch (err) {
    if (err instanceof TraceHttpError) {
      return jsonReply({ ok: false, error: err.code }, err.status);
    }
    throw err;
  }

  const now = new Date();
  const iso = now.toISOString();
  const dayUtc = iso.slice(0, 10);
  const monthUtc = iso.slice(0, 7);
  const hourUtc = iso.slice(11, 13);

  if (env.DB) {
    const ipHash = await hashClientIp(request, env);
    const dailyIpCap = positiveIntEnv(env.MAX_DAILY_TRACE_BATCHES_PER_IP, DEFAULT_MAX_DAILY_BATCHES_PER_IP);
    const dailyGlobalCap = positiveIntEnv(env.MAX_DAILY_TRACE_BATCHES, DEFAULT_MAX_DAILY_BATCHES);
    const monthlyClassACap = positiveIntEnv(env.MAX_MONTHLY_TRACE_CLASS_A, DEFAULT_MAX_MONTHLY_CLASS_A);

    const ipOk = await consumeQuota(env.DB, ipHash, `ai_trace_day:${dayUtc}`, dailyIpCap);
    if (!ipOk) {
      return jsonReply({ ok: true, accepted: 0, throttled: true, reason: 'ip_daily_cap' }, 202);
    }

    const dayOk = await consumeQuota(env.DB, 'ai_trace_global', `ai_trace_day:${dayUtc}`, dailyGlobalCap);
    if (!dayOk) {
      return jsonReply({ ok: true, accepted: 0, throttled: true, reason: 'daily_cap_reached' }, 202);
    }

    const monthOk = await consumeQuota(env.DB, 'ai_trace_global', `ai_trace_month:${monthUtc}`, monthlyClassACap);
    if (!monthOk) {
      return jsonReply({ ok: true, accepted: 0, throttled: true, reason: 'monthly_cap_reached' }, 202);
    }
  }

  const catalog = records[0].catalogVersion;
  const normalizedNdjson = `${records.map(r => JSON.stringify(r)).join('\n')}\n`;
  const gzPayload = await gzipBytes(new TextEncoder().encode(normalizedNdjson));
  const batchKey = `v1/${catalog}/${dayUtc}/${hourUtc}-${crypto.randomUUID()}.ndjson.gz`;

  await env.AI_TRACES.put(batchKey, gzPayload, {
    httpMetadata: {
      contentType: 'application/x-ndjson',
      contentEncoding: 'gzip',
    },
    customMetadata: {
      count: String(records.length),
      catalog,
      dayUtc,
    },
  });

  return jsonReply({ ok: true, accepted: records.length, batchKey }, 200);
}

export async function handleListAiTraces(request, url, env) {
  const auth = await requireSuperAdmin(request, env);
  if (!auth.ok) {
    return jsonReply({ ok: false, error: auth.error }, auth.status);
  }
  if (!env.AI_TRACES || typeof env.AI_TRACES.list !== 'function') {
    return jsonReply({ ok: false, error: 'ai_traces_unavailable' }, 503);
  }

  const rawCatalog = (url.searchParams.get('catalog') || 'seq1').trim().toLowerCase();
  if (!CATALOG_SLUG_RE.test(rawCatalog)) {
    return jsonReply({ ok: false, error: 'invalid_catalog' }, 400);
  }

  const rawDay = (url.searchParams.get('day') || '').trim();
  if (rawDay) {
    if (!DAY_RE.test(rawDay) || Number.isNaN(Date.parse(`${rawDay}T00:00:00Z`))) {
      return jsonReply({ ok: false, error: 'invalid_day' }, 400);
    }
  }

  const rawLimit = url.searchParams.get('limit');
  let limit = 200;
  if (rawLimit !== null && rawLimit.trim() !== '') {
    const parsed = Number(rawLimit);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 1000) {
      return jsonReply({ ok: false, error: 'invalid_limit' }, 400);
    }
    limit = parsed;
  }

  const cursor = (url.searchParams.get('cursor') || '').trim() || undefined;
  const prefix = rawDay ? `v1/${rawCatalog}/${rawDay}/` : `v1/${rawCatalog}/`;

  const listed = await env.AI_TRACES.list({ prefix, cursor, limit });
  const rawObjects = Array.isArray(listed?.objects) ? listed.objects : [];
  let totalBytes = 0;
  const objects = rawObjects.map(obj => {
    const size = Number(obj.size ?? 0);
    totalBytes += size;
    return {
      key: String(obj.key),
      size,
      uploaded: obj.uploaded instanceof Date ? obj.uploaded.toISOString() : (obj.uploaded ?? null),
      etag: obj.etag ?? null,
      customMetadata: obj.customMetadata ?? {},
    };
  });

  return jsonReply({
    ok: true,
    prefix,
    count: objects.length,
    totalBytes,
    truncated: Boolean(listed?.truncated),
    cursor: listed?.truncated ? (listed?.cursor ?? null) : null,
    objects,
  });
}

export async function handleGetAiTraceObject(request, url, env) {
  const auth = await requireSuperAdmin(request, env);
  if (!auth.ok) {
    return jsonReply({ ok: false, error: auth.error }, auth.status);
  }
  if (!env.AI_TRACES || typeof env.AI_TRACES.get !== 'function') {
    return jsonReply({ ok: false, error: 'ai_traces_unavailable' }, 503);
  }

  const key = (url.searchParams.get('key') || '').trim();
  if (!key || key.includes('..') || !OBJECT_KEY_RE.test(key)) {
    return jsonReply({ ok: false, error: 'invalid_key' }, 400);
  }

  const obj = await env.AI_TRACES.get(key);
  if (!obj) {
    return jsonReply({ ok: false, error: 'not_found' }, 404);
  }

  const filename = key.split('/').pop() || 'trace.ndjson.gz';
  const headers = new Headers({
    ...CORS,
    ...PRIVATE_NO_STORE,
    'Content-Type': 'application/gzip',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'X-PRTS-Trace-Key': key,
  });
  if (obj.customMetadata?.count) {
    headers.set('X-PRTS-Trace-Count', String(obj.customMetadata.count));
  }
  return new Response(obj.body, { status: 200, headers });
}
