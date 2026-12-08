const crypto = require('node:crypto');
const { gzipSync, gunzipSync } = require('node:zlib');

const FRAME_MAGIC = 'PRTSCP01';
const HEADER_BYTES = 28;
const GCM_TAG_BYTES = 16;
const MAX_RELAY_FRAME_BYTES = 32768;
const MAX_PLAINTEXT_BYTES = 512 * 1024;

function createCloudRoomCredentials() {
  const keyBytes = crypto.randomBytes(32);
  return { roomId: crypto.randomBytes(16).toString('hex'), hostToken: crypto.randomBytes(16).toString('hex'),
    keyBytes, keyBase64Url: keyBytes.toString('base64url'), noncePrefix: crypto.randomBytes(4) };
}

function encode(snapshot) {
  const bytes = Buffer.from(JSON.stringify(snapshot));
  if (bytes.length > MAX_PLAINTEXT_BYTES) return null;
  const compressed = bytes.length > 128 ? gzipSync(bytes, { level: 6 }) : bytes;
  const gzip = compressed.length < bytes.length;
  const body = gzip ? compressed : bytes;
  return body.length + 1 + HEADER_BYTES + GCM_TAG_BYTES <= MAX_RELAY_FRAME_BYTES
    ? Buffer.concat([Buffer.from([gzip ? 1 : 0]), body]) : null;
}

function aad(roomId, header) {
  if (typeof roomId !== 'string' || !/^[a-f0-9]{32}$/.test(roomId)) throw new Error('Invalid room ID');
  return Buffer.concat([Buffer.from(roomId, 'ascii'), header]);
}

function encryptCompanionFrame({ roomId, keyBytes, noncePrefix, frameSeq, snapshot }) {
  if ((typeof frameSeq !== 'bigint' && !Number.isSafeInteger(frameSeq)) || frameSeq < 1 || noncePrefix.length !== 4) throw new Error('Invalid frame nonce');
  const header = Buffer.alloc(HEADER_BYTES);
  header.write(FRAME_MAGIC, 'ascii');
  header.writeBigUInt64BE(BigInt(frameSeq), 8);
  Buffer.from(noncePrefix).copy(header, 16);
  header.writeBigUInt64BE(BigInt(frameSeq), 20);
  let body = encode(snapshot);
  if (!body && snapshot.report) {
    const report = { ...snapshot.report };
    for (const field of ['history', 'events', 'round_history', 'battle_events']) delete report[field];
    if (report.rounds) {
      if (Array.isArray(report.rounds)) report.rounds = report.rounds.slice(-1);
      else {
        const last = Object.keys(report.rounds).sort((a, b) => Number(b) - Number(a))[0];
        report.rounds = last ? { [last]: report.rounds[last] } : {};
      }
    }
    body = encode({ ...snapshot, report });
    if (!body) {
      report.rounds = Array.isArray(report.rounds) ? [] : {};
      delete report.telemetry;
      body = encode({ ...snapshot, report });
    }
    if (!body) {
      const core = {};
      for (const field of ['match', 'current', 'self', 'current_round', 'live_phase', 'mode', 'difficulty', 'boss', 'hp', 'eliminated', 'names']) {
        if (report[field] !== undefined && Buffer.byteLength(JSON.stringify(report[field])) <= 2048) core[field] = report[field];
      }
      body = encode({ ...snapshot, report: { ...core, rounds: report.rounds } });
    }
  }
  if (!body) throw new Error('Companion snapshot exceeds frame limit');
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes, header.subarray(16));
  cipher.setAAD(aad(roomId, header));
  return Buffer.concat([header, cipher.update(body), cipher.final(), cipher.getAuthTag()]);
}

function decryptCompanionFrame({ roomId, keyBytes, frame }) {
  const bytes = Buffer.from(frame);
  const header = bytes.subarray(0, HEADER_BYTES);
  if (bytes.length < 47 || bytes.length > MAX_RELAY_FRAME_BYTES || header.toString('ascii', 0, 8) !== FRAME_MAGIC
    || header.readBigUInt64BE(8) === 0n || !header.subarray(8, 16).equals(header.subarray(20))) throw new Error('Invalid companion frame');
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes, header.subarray(16));
  decipher.setAAD(aad(roomId, header));
  decipher.setAuthTag(bytes.subarray(-GCM_TAG_BYTES));
  const body = Buffer.concat([decipher.update(bytes.subarray(HEADER_BYTES, -GCM_TAG_BYTES)), decipher.final()]);
  if (body[0] !== 0 && body[0] !== 1) throw new Error('Invalid companion compression');
  const data = body[0] ? gunzipSync(body.subarray(1), { maxOutputLength: MAX_PLAINTEXT_BYTES }) : body.subarray(1);
  return JSON.parse(data.toString('utf8'));
}

module.exports = { FRAME_MAGIC, HEADER_BYTES, GCM_TAG_BYTES, MAX_RELAY_FRAME_BYTES, MAX_PLAINTEXT_BYTES,
  createCloudRoomCredentials, encryptCompanionFrame, decryptCompanionFrame };
