import {
  sanitizeLegacyReferenceImageUrl,
  validLineup,
  type WorkshopFormation,
  type WorkshopLineup,
  type WorkshopRound,
} from './lineupSchema';

import { createCloudShareCode, resolveCloudShareCode } from './plazaApi';
import { extractOfficialMediaKey, LEGACY_CDN_MEDIA_PREFIX } from './prtsEndpoints';

const SHARE_PREFIX = 'PRTS1-';
const MAX_COMPRESSED_BYTES = 96 * 1024;
const MAX_DECOMPRESSED_BYTES = 128 * 1024;

interface CompactSharePayload {
  v: 1;
  s: string;
  t: string;
  c: WorkshopLineup['category'];
  st: string;
  sn: string;
  sum: {
    b: string;
    te: string;
    g: string;
    img?: string;
  };
  al: WorkshopLineup['alliances'];
  ar?: Record<string, boolean>;
  bp?: WorkshopLineup['banPolicy'];
  co?: string[];
  stg: WorkshopLineup['stages'];
  pz: string[];
  mr?: WorkshopRound[];
  mp?: Record<string, WorkshopFormation[]>;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  const base64 = typeof btoa === 'function'
    ? btoa(binary)
    : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/')
    + '='.repeat((4 - (input.length % 4)) % 4);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

async function deflateRaw(input: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('当前运行环境不支持压缩分享码');
  }
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  const stream = new Blob([copy]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

async function inflateRawWithLimit(input: Uint8Array): Promise<Uint8Array> {
  if (input.byteLength > MAX_COMPRESSED_BYTES) {
    throw new Error('分享码内容过长，已拒绝解析');
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前运行环境不支持解压分享码');
  }
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_DECOMPRESSED_BYTES) {
        try { await reader.cancel(); } catch {}
        throw new Error('分享码解压后超出安全大小限制');
      }
      chunks.push(value);
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function buildRoundsFromStagesAndManual(
  stages: WorkshopLineup['stages'],
  manualRounds: WorkshopRound[] = [],
): WorkshopRound[] {
  const manualByRound = new Map(manualRounds.filter(r => r.isManual).map(r => [r.round, r]));
  return Array.from({ length: 15 }, (_, i) => {
    const round = i + 1;
    const manual = manualByRound.get(round);
    if (manual) return { ...manual };
    const stage = stages.find(s => s.startRound <= round && round <= s.endRound);
    return {
      round,
      level: stage?.recommendedLevel ?? 1,
      instruction: stage?.stageNote.split(/\r?\n/, 1)[0] ?? '',
      isManual: false,
    };
  });
}

function newLineupId(): string {
  const raw = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');
  return `workshop-${raw}`;
}

export function extractShareCodeToken(input: string): string | null {
  const match = /PRTS1-[A-Za-z0-9_-]{8,}/.exec(input);
  return match ? match[0] : null;
}

export function extractShortShareCodeKey(input: string): string | null {
  return /PRTS#([A-Za-z0-9]{6,16})/i.exec(input)?.[1].toUpperCase() ?? null;
}

export function extractShortShareCode(input: string): string | null {
  const key = extractShortShareCodeKey(input);
  return key ? 'PRTS#' + key : null;
}

export function isShareCodeInput(input: string): boolean {
  return extractShortShareCodeKey(input) !== null || extractShareCodeToken(input) !== null;
}

export function formatShareCodeMessage(lineup: Pick<WorkshopLineup, 'title'>, code: string): string {
  const title = lineup.title.trim() || '未命名阵容';
  return `【PRTS阵容 · ${title}】复制整段导入：${code}`;
}

function buildCompactSharePayload(lineup: WorkshopLineup): CompactSharePayload {
  const refUrl = sanitizeLegacyReferenceImageUrl(lineup.summary.referenceImageUrl);
  const mediaKey = extractOfficialMediaKey(refUrl);
  // 分享码载荷内保持规范化官方媒体前缀，兼容 v3.0.0 旧客户端导入；新版客户端渲染时自动优先走 cdn.prts325.top
  const cdnImg = mediaKey ? `${LEGACY_CDN_MEDIA_PREFIX}${mediaKey}` : '';
  const compactMaps: Record<string, WorkshopFormation[]> = {};
  for (const mapId of Object.keys(lineup.mapPositions).sort()) {
    const nonEmpty = lineup.mapPositions[mapId].filter(f => f.placements.length > 0);
    if (nonEmpty.length > 0) {
      compactMaps[mapId] = nonEmpty;
    }
  }
  const manualRounds = lineup.rounds.filter(r => r.isManual);
  return {
    v: 1,
    s: lineup.seasonId,
    t: lineup.title,
    c: lineup.category,
    st: lineup.strategist,
    sn: lineup.strategistNote,
    sum: {
      b: lineup.summary.build,
      te: lineup.summary.tempo,
      g: lineup.summary.gear,
      ...(cdnImg ? { img: cdnImg } : {}),
    },
    al: lineup.alliances,
    ...(lineup.allianceRequirements ? { ar: lineup.allianceRequirements } : {}),
    ...(lineup.banPolicy ? { bp: lineup.banPolicy } : {}),
    ...(lineup.coverOps?.length ? { co: lineup.coverOps } : {}),
    stg: lineup.stages,
    pz: lineup.prepZone,
    ...(manualRounds.length ? { mr: manualRounds } : {}),
    ...(Object.keys(compactMaps).length ? { mp: compactMaps } : {}),
  };
}

export function computeLineupContentKey(lineup: WorkshopLineup): string {
  return JSON.stringify(buildCompactSharePayload(lineup));
}

export async function encodeLineupShareCode(lineup: WorkshopLineup): Promise<string> {
  if (!validLineup(lineup)) {
    throw new Error('当前阵容数据结构无效，无法生成分享码');
  }
  const payload = buildCompactSharePayload(lineup);
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  const compressed = await deflateRaw(jsonBytes);
  return `${SHARE_PREFIX}${bytesToBase64Url(compressed)}`;
}

export async function createPreferredShareCode(lineup: WorkshopLineup): Promise<{ code: string; mode: 'short' | 'offline'; message: string }> {
  if (!validLineup(lineup)) throw new Error('当前阵容数据结构无效，无法生成分享码');
  try {
    const { shortCode } = await createCloudShareCode(lineup);
    return { code: shortCode, mode: 'short', message: formatShareCodeMessage(lineup, shortCode) };
  } catch {
    const code = await encodeLineupShareCode(lineup);
    return { code, mode: 'offline', message: formatShareCodeMessage(lineup, code) };
  }
}

function defaultMapPositions(mapIds: readonly string[]): WorkshopLineup['mapPositions'] {
  return Object.fromEntries(mapIds.map(id => [id, [{ formationId: 'formation-1', name: '阵型 1', condition: '', placements: [] }]]));
}

export async function importLineupFromShareInput(input: string, defaultMapIds: readonly string[] = []): Promise<WorkshopLineup> {
  const key = extractShortShareCodeKey(input);
  if (key) {
    const { lineup } = await resolveCloudShareCode(key);
    const candidate: WorkshopLineup = {
      ...lineup,
      id: newLineupId(), source: 'local', origin: 'local', updatedAt: new Date().toISOString(),
      mapPositions: { ...defaultMapPositions(defaultMapIds), ...lineup.mapPositions },
    };
    if (!validLineup(candidate)) throw new Error('分享码中的阵容数据校验未通过');
    return candidate;
  }
  if (extractShareCodeToken(input)) return decodeLineupShareCode(input, defaultMapIds);
  throw new Error('未识别到阵容分享码，请复制完整的 PRTS# 短码或 PRTS1- 离线码');
}

export async function decodeLineupShareCode(
  input: string,
  defaultMapIds: readonly string[] = [],
): Promise<WorkshopLineup> {
  const token = extractShareCodeToken(input);
  if (!token) {
    throw new Error('未识别到有效的 PRTS1- 阵容分享码');
  }
  let compressed: Uint8Array;
  try {
    compressed = base64UrlToBytes(token.slice(SHARE_PREFIX.length));
  } catch {
    throw new Error('分享码编码损坏，请重新复制完整分享码');
  }
  let rawBytes: Uint8Array;
  try {
    rawBytes = await inflateRawWithLimit(compressed);
  } catch (err) {
    if (err instanceof Error && err.message.includes('安全大小')) throw err;
    throw new Error('分享码解压失败，可能被截断或已损坏');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(rawBytes));
  } catch {
    throw new Error('分享码内容解析失败，JSON 格式损坏');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || (parsed as CompactSharePayload).v !== 1) {
    throw new Error('分享码版本不受支持');
  }
  const p = parsed as CompactSharePayload;
  if (!Array.isArray(p.stg)) {
    throw new Error('分享码缺少阶段配置');
  }
  const mapPositions = defaultMapPositions(defaultMapIds);
  if (p.mp && typeof p.mp === 'object' && !Array.isArray(p.mp)) {
    for (const [mapId, formations] of Object.entries(p.mp)) {
      if (Array.isArray(formations) && formations.length > 0) {
        mapPositions[mapId] = formations;
      }
    }
  }
  const rawImg = typeof p.sum?.img === 'string' ? sanitizeLegacyReferenceImageUrl(p.sum.img) : '';
  const decodedMediaKey = extractOfficialMediaKey(rawImg);
  const safeImg = decodedMediaKey ? `${LEGACY_CDN_MEDIA_PREFIX}${decodedMediaKey}` : '';
  const candidate: WorkshopLineup = {
    id: newLineupId(),
    schemaVersion: 1,
    seasonId: typeof p.s === 'string' ? p.s : '',
    title: typeof p.t === 'string' ? p.t : '',
    category: p.c,
    strategist: typeof p.st === 'string' ? p.st : '',
    strategistNote: typeof p.sn === 'string' ? p.sn : '',
    summary: {
      build: typeof p.sum?.b === 'string' ? p.sum.b : '',
      tempo: typeof p.sum?.te === 'string' ? p.sum.te : '',
      gear: typeof p.sum?.g === 'string' ? p.sum.g : '',
      referenceImageUrl: safeImg,
      ...(safeImg ? { referenceImageSource: 'custom' as const } : {}),
    },
    alliances: Array.isArray(p.al) ? p.al : [],
    stages: p.stg,
    prepZone: Array.isArray(p.pz) ? p.pz : [],
    rounds: buildRoundsFromStagesAndManual(p.stg, Array.isArray(p.mr) ? p.mr : []),
    mapPositions,
    ...(p.ar ? { allianceRequirements: p.ar } : {}),
    ...(p.bp ? { banPolicy: p.bp } : {}),
    ...(p.co ? { coverOps: p.co } : {}),
    source: 'local',
    origin: 'local',
    updatedAt: new Date().toISOString(),
  };
  if (!validLineup(candidate)) {
    throw new Error('分享码中的阵容数据校验未通过');
  }
  return candidate;
}
