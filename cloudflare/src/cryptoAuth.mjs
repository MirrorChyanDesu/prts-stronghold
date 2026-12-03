const encoder = new TextEncoder();

export function toHex(bytes) {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function sha256Hex(value) {
  const bytes = typeof value === 'string' ? encoder.encode(value) : value;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return toHex(new Uint8Array(digest));
}

export async function hmacSha256Hex(secret, value) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(String(secret || 'prts-default-secret')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  return toHex(new Uint8Array(sig));
}

export function timingSafeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iterations = 100000;
  const baseKey = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    256,
  );
  return `pbkdf2_sha256$${iterations}$${toHex(salt)}$${toHex(new Uint8Array(derived))}`;
}

export async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 100000) return false;
  const salt = fromHex(parts[2]);
  const expected = fromHex(parts[3]);
  const baseKey = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    expected.length * 8,
  );
  return timingSafeEqualBytes(new Uint8Array(derived), expected);
}

export function randomToken(prefix = 'prts_s_') {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `${prefix}${toHex(bytes)}`;
}

export function randomDigitsCode(length = 6) {
  const bytes = crypto.getRandomValues(new Uint32Array(1));
  const mod = 10 ** length;
  return String(bytes[0] % mod).padStart(length, '0');
}

export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase();
  if (cleaned.length > 120) return '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned) ? cleaned : '';
}

const CLIENT_IP_RE = /^[0-9a-fA-F:.]+$/;

export function getClientIp(request, env) {
  if (typeof env?.EO_ORIGIN_SECRET === 'string' && env.EO_ORIGIN_SECRET.length > 0) {
    const provided = request.headers.get('X-PRTS-EO-Secret');
    if (typeof provided === 'string' && provided.length > 0) {
      const providedBytes = encoder.encode(provided);
      const expectedBytes = encoder.encode(env.EO_ORIGIN_SECRET);
      if (providedBytes.length === expectedBytes.length && timingSafeEqualBytes(providedBytes, expectedBytes)) {
        const eoIp = request.headers.get('EO-Connecting-IP')?.trim();
        if (eoIp && eoIp.length <= 64 && CLIENT_IP_RE.test(eoIp)) {
          return eoIp;
        }
      }
    }
  }
  return (
    request.headers.get('CF-Connecting-IP')?.trim() ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    '127.0.0.1'
  );
}

export async function hashClientIp(request, env) {
  const rawIp = getClientIp(request, env);
  const day = new Date().toISOString().slice(0, 10);
  return hmacSha256Hex(env.IP_SECRET || env.CODE_PEPPER || 'prts-ip-dev', `${day}:${rawIp}`);
}
