// 青逝痕 Tenkinoko 制作
// Byte-exact WebCrypto implementation of PRTSCP01 (AES-256-GCM + optional gzip) for cross-network E2EE companion frames.

export const PRTS_COMPANION_MAGIC = new Uint8Array([0x50, 0x52, 0x54, 0x53, 0x43, 0x50, 0x30, 0x31]); // "PRTSCP01"
export const PRTS_COMPANION_HEADER_BYTES = 28;
export const PRTS_COMPANION_GCM_TAG_BYTES = 16;
export const PRTS_COMPANION_MIN_FRAME_BYTES = 47;
export const PRTS_COMPANION_MAX_FRAME_BYTES = 32768;
export const PRTS_COMPANION_MAX_PLAINTEXT_BYTES = 512 * 1024;
export const PRTS_COMPANION_FLAG_RAW = 0x00;
export const PRTS_COMPANION_FLAG_GZIP = 0x01;

const CLOUD_ROOM_ID_RE = /^[0-9a-f]{32}$/;
const CLOUD_KEY_B64U_RE = /^[A-Za-z0-9_-]{43}$/;
const MAX_SAFE_SEQ_BIG = BigInt(Number.MAX_SAFE_INTEGER);
const MAX_KEY_CACHE_SIZE = 16;

const decryptKeyCache = new Map<string, CryptoKey>();
const encryptKeyCache = new Map<string, CryptoKey>();

function toFreshArrayBufferBytes(view: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(view.byteLength));
  out.set(view);
  return out;
}

export function decodeBase64UrlKey(keyBase64Url: string): Uint8Array<ArrayBuffer> {
  if (typeof keyBase64Url !== 'string' || !CLOUD_KEY_B64U_RE.test(keyBase64Url)) {
    throw new Error('INVALID_KEY_FORMAT');
  }
  const b64 = `${keyBase64Url.replace(/-/g, '+').replace(/_/g, '/')}=`;
  const bin = atob(b64);
  if (bin.length !== 32) {
    throw new Error('INVALID_KEY_LENGTH');
  }
  const bytes = new Uint8Array(new ArrayBuffer(32));
  for (let i = 0; i < 32; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function encodeBase64UrlBytes(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function importCachedAesKey(
  keyBase64Url: string,
  usage: 'decrypt' | 'encrypt',
): Promise<CryptoKey> {
  const cache = usage === 'decrypt' ? decryptKeyCache : encryptKeyCache;
  const cached = cache.get(keyBase64Url);
  if (cached) return cached;

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WEBCRYPTO_UNAVAILABLE');
  }
  const keyBytes = decodeBase64UrlKey(keyBase64Url);
  const cryptoKey = await subtle.importKey(
    'raw',
    keyBytes,
    { name: 'AES-GCM' },
    false,
    [usage],
  );
  if (cache.size >= MAX_KEY_CACHE_SIZE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(keyBase64Url, cryptoKey);
  return cryptoKey;
}

function buildAad60(roomId: string, header28: Uint8Array): Uint8Array<ArrayBuffer> {
  if (typeof roomId !== 'string' || !CLOUD_ROOM_ID_RE.test(roomId)) {
    throw new Error('INVALID_ROOM_ID');
  }
  if (header28.byteLength !== PRTS_COMPANION_HEADER_BYTES) {
    throw new Error('INVALID_HEADER_LENGTH');
  }
  const roomBytes = new TextEncoder().encode(roomId);
  const aad = new Uint8Array(new ArrayBuffer(60));
  aad.set(roomBytes, 0);
  aad.set(header28, 32);
  return aad;
}

async function gunzipBounded(
  compressed: Uint8Array<ArrayBuffer>,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('DECOMPRESSION_STREAM_UNAVAILABLE');
  }
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  const writePromise = (async () => {
    try {
      await writer.write(compressed);
      await writer.close();
    } catch {
      // Ignore write rejection when reader cancels on size overflow or corrupt gzip
    }
  })();

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel('PLAINTEXT_TOO_LARGE').catch(() => {});
        await writer.abort('PLAINTEXT_TOO_LARGE').catch(() => {});
        throw new Error('PLAINTEXT_TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
    await writePromise;
  }

  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function gzipBytes(raw: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof CompressionStream !== 'function') {
    throw new Error('COMPRESSION_STREAM_UNAVAILABLE');
  }
  const cs = new CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  const reader = cs.readable.getReader();

  const writePromise = (async () => {
    try {
      await writer.write(raw);
      await writer.close();
    } catch {
      // Ignore write error if stream aborts
    }
  })();

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
    await writePromise;
  }

  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export interface DecryptedCompanionFrame<T = unknown> {
  frameSeq: number;
  payload: T;
}

export async function decryptCompanionFrameWeb<T = unknown>(
  frameInput: ArrayBuffer | Uint8Array,
  roomId: string,
  keyBase64Url: string,
): Promise<DecryptedCompanionFrame<T>> {
  const frame = frameInput instanceof Uint8Array ? frameInput : new Uint8Array(frameInput);
  if (
    frame.byteLength < PRTS_COMPANION_MIN_FRAME_BYTES
    || frame.byteLength > PRTS_COMPANION_MAX_FRAME_BYTES
  ) {
    throw new Error('INVALID_FRAME_LENGTH');
  }

  for (let i = 0; i < PRTS_COMPANION_MAGIC.byteLength; i++) {
    if (frame[i] !== PRTS_COMPANION_MAGIC[i]) {
      throw new Error('INVALID_FRAME_MAGIC');
    }
  }

  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const frameSeqBig = view.getBigUint64(8, false);
  if (frameSeqBig < 1n || frameSeqBig > MAX_SAFE_SEQ_BIG) {
    throw new Error('INVALID_FRAME_SEQ');
  }

  const header28 = frame.subarray(0, PRTS_COMPANION_HEADER_BYTES);
  const nonce12 = toFreshArrayBufferBytes(frame.subarray(16, 28));
  const aad60 = buildAad60(roomId, header28);
  const ciphertextWithTag = toFreshArrayBufferBytes(frame.subarray(PRTS_COMPANION_HEADER_BYTES));

  const cryptoKey = await importCachedAesKey(keyBase64Url, 'decrypt');
  const plainBuf = await globalThis.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: nonce12,
      additionalData: aad60,
      tagLength: 128,
    },
    cryptoKey,
    ciphertextWithTag,
  );

  const plain = new Uint8Array(plainBuf);
  if (plain.byteLength < 2) {
    throw new Error('EMPTY_PLAINTEXT');
  }

  const flag = plain[0];
  let jsonBytes: Uint8Array;
  if (flag === PRTS_COMPANION_FLAG_RAW) {
    const body = plain.subarray(1);
    if (body.byteLength > PRTS_COMPANION_MAX_PLAINTEXT_BYTES) {
      throw new Error('PLAINTEXT_TOO_LARGE');
    }
    jsonBytes = body;
  } else if (flag === PRTS_COMPANION_FLAG_GZIP) {
    const compressed = toFreshArrayBufferBytes(plain.subarray(1));
    jsonBytes = await gunzipBounded(compressed, PRTS_COMPANION_MAX_PLAINTEXT_BYTES);
  } else {
    throw new Error('INVALID_COMPRESSION_FLAG');
  }

  const utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes);
  const payload = JSON.parse(utf8Text) as T;
  return {
    frameSeq: Number(frameSeqBig),
    payload,
  };
}

export interface EncryptCompanionFrameOptions {
  roomId: string;
  keyBase64Url: string;
  frameSeq: number | bigint;
  compress?: boolean;
  nonce?: Uint8Array;
}

export async function encryptCompanionFrameWeb(
  payload: unknown,
  options: EncryptCompanionFrameOptions,
): Promise<Uint8Array<ArrayBuffer>> {
  const { roomId, keyBase64Url, frameSeq, compress, nonce } = options;
  const frameSeqBig = typeof frameSeq === 'bigint' ? frameSeq : BigInt(Math.trunc(frameSeq));
  if (frameSeqBig < 1n || frameSeqBig > MAX_SAFE_SEQ_BIG) {
    throw new Error('INVALID_FRAME_SEQ');
  }
  if (typeof frameSeq === 'number' && !Number.isSafeInteger(frameSeq)) {
    throw new Error('INVALID_FRAME_SEQ');
  }

  const rawJsonBytes = toFreshArrayBufferBytes(new TextEncoder().encode(JSON.stringify(payload)));
  let flag = PRTS_COMPANION_FLAG_RAW;
  let bodyBytes: Uint8Array<ArrayBuffer> = rawJsonBytes;

  if (compress === true) {
    bodyBytes = await gzipBytes(rawJsonBytes);
    flag = PRTS_COMPANION_FLAG_GZIP;
  } else if (compress === undefined && rawJsonBytes.byteLength >= 512 && typeof CompressionStream === 'function') {
    const gz = await gzipBytes(rawJsonBytes);
    if (gz.byteLength < rawJsonBytes.byteLength) {
      bodyBytes = gz;
      flag = PRTS_COMPANION_FLAG_GZIP;
    }
  }

  const plaintext = new Uint8Array(new ArrayBuffer(1 + bodyBytes.byteLength));
  plaintext[0] = flag;
  plaintext.set(bodyBytes, 1);

  const nonce12 = new Uint8Array(new ArrayBuffer(12));
  if (nonce) {
    if (nonce.byteLength !== 12) throw new Error('INVALID_NONCE_LENGTH');
    nonce12.set(nonce);
  } else {
    globalThis.crypto.getRandomValues(nonce12.subarray(0, 4));
    new DataView(nonce12.buffer).setBigUint64(4, frameSeqBig, false);
  }

  const header28 = new Uint8Array(new ArrayBuffer(PRTS_COMPANION_HEADER_BYTES));
  header28.set(PRTS_COMPANION_MAGIC, 0);
  new DataView(header28.buffer).setBigUint64(8, frameSeqBig, false);
  header28.set(nonce12, 16);

  const aad60 = buildAad60(roomId, header28);
  const cryptoKey = await importCachedAesKey(keyBase64Url, 'encrypt');
  const cipherBuf = await globalThis.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: nonce12,
      additionalData: aad60,
      tagLength: 128,
    },
    cryptoKey,
    plaintext,
  );

  const cipherBytes = new Uint8Array(cipherBuf);
  const totalLen = PRTS_COMPANION_HEADER_BYTES + cipherBytes.byteLength;
  if (totalLen < PRTS_COMPANION_MIN_FRAME_BYTES || totalLen > PRTS_COMPANION_MAX_FRAME_BYTES) {
    throw new Error('FRAME_LENGTH_OUT_OF_RANGE');
  }

  const frame = new Uint8Array(new ArrayBuffer(totalLen));
  frame.set(header28, 0);
  frame.set(cipherBytes, PRTS_COMPANION_HEADER_BYTES);
  return frame;
}
