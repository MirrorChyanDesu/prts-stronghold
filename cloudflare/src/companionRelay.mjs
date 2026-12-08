import { getClientIp } from './cryptoAuth.mjs';

const MAGIC = new TextEncoder().encode('PRTSCP01');
const HEX_ID = /^[0-9a-f]{32}$/;
const LIMIT = 32768;
const IDLE_MS = 15 * 60_000;
const PEER_TTL = 15_000;
const roomWindows = new Map();
const headers = {
  'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'X-PRTS-Frame-Seq, X-PRTS-Room-Status, X-PRTS-Peer-Count',
};

function reply(status, body = null, extra = {}) {
  return new Response(body, { status, headers: { ...headers, ...extra } });
}

function parseRoute(request) {
  const url = new URL(request.url);
  if (url.pathname === '/v1/companion/ws' && request.method === 'GET') {
    const room = url.searchParams.get('room'), role = url.searchParams.get('role');
    if (HEX_ID.test(room) && ['host', 'peer'].includes(role)) return { room, role, action: 'ws', url };
  }
  const match = /^\/v1\/companion\/room\/([0-9a-f]{32})\/(frame|disconnect)$/.exec(url.pathname);
  if (match && (request.method === 'POST' || (match[2] === 'frame' && request.method === 'GET')))
    return { room: match[1], role: request.method === 'POST' && (match[2] === 'frame' || request.headers.has('X-PRTS-Host-Token')) ? 'host' : 'peer', action: match[2], url };
  return null;
}

export function relayRequest(request, env) {
  const route = parseRoute(request);
  if (!route) return reply(400);
  const ip = getClientIp(request, env);
  const now = Date.now();
  let rooms = roomWindows.get(ip);
  if (!rooms) {
    for (const [key, entries] of roomWindows) {
      if ([...entries.values()].every(at => at <= now - 60_000)) roomWindows.delete(key);
    }
    if (roomWindows.size >= 1024) return reply(429);
    roomWindows.set(ip, rooms = new Map());
  }
  for (const [key, at] of rooms) if (at <= now - 60_000) rooms.delete(key);
  if (!rooms.has(route.room)) {
    if (rooms.size >= 10) return reply(429);
    rooms.set(route.room, now);
  }
  const forwarded = new Request(request);
  forwarded.headers.set('X-Relay-Client', ip);
  return env.COMPANION_RELAY.get(env.COMPANION_RELAY.idFromName(route.room)).fetch(forwarded);
}

async function readFrame(request) {
  if (!request.body || Number(request.headers.get('Content-Length')) > LIMIT) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > LIMIT) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

export class CompanionRelayRoom {
  constructor(state) {
    this.storage = state.storage;
    this.peers = new Set();
    this.httpPeers = new Map();
    this.latestSeq = 0n;
    this.host = this.latestFrame = this.hostTokenSha256 = null;
    this.closedByHost = false;
    this.peerTimer = null;
    this.lastActivity = this.alarmAt = 0;
  }

  async authorized(token) {
    if (!HEX_ID.test(token)) return false;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
    this.hostTokenSha256 ??= digest;
    let difference = 0;
    for (let i = 0; i < digest.length; i++) difference |= digest[i] ^ this.hostTokenSha256[i];
    return difference === 0;
  }

  async touch() {
    this.lastActivity = Date.now();
    if (!this.alarmAt) {
      this.alarmAt = this.lastActivity + IDLE_MS;
      try { await this.storage.setAlarm(this.alarmAt); } catch (err) { this.alarmAt = 0; throw err; }
    }
  }
  async alarm() {
    const expires = this.lastActivity + IDLE_MS;
    if (Date.now() < expires) { this.alarmAt = expires; await this.storage.setAlarm(expires); }
    else this.clear();
  }
  clear(closedByHost = false) {
    clearTimeout(this.peerTimer);
    this.peerTimer = null;
    const peerCloseCode = closedByHost ? 4410 : 1000;
    try { this.host?.close(1000, 'Room closed'); } catch {}
    for (const ws of this.peers) { try { ws?.close(peerCloseCode, 'Room closed'); } catch {} }
    this.peers.clear(); this.httpPeers.clear();
    this.host = this.latestFrame = this.hostTokenSha256 = null;
    this.closedByHost = closedByHost;
    this.latestSeq = 0n;
    this.lastActivity = this.alarmAt = 0;
  }
  get peerCount() { return this.peers.size + this.httpPeers.size; }
  notify() {
    try { this.host?.send(JSON.stringify({ type: 'peers', peerCount: this.peerCount })); } catch {}
  }
  prune() {
    const before = this.peerCount;
    for (const [peer, expires] of this.httpPeers) if (expires <= Date.now()) this.httpPeers.delete(peer);
    if (before !== this.peerCount) this.notify();
  }
  schedulePrune() {
    clearTimeout(this.peerTimer);
    if (!this.httpPeers.size) return;
    this.peerTimer = setTimeout(() => { this.prune(); this.schedulePrune(); }, Math.max(1, Math.min(...this.httpPeers.values()) - Date.now()));
    this.peerTimer?.unref?.();
  }
  acceptFrame(bytes) {
    if (!bytes || bytes.byteLength < 47 || bytes.byteLength > LIMIT || !MAGIC.every((c, i) => bytes[i] === c)) return 400;
    const seq = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(8);
    if (!seq || seq <= this.latestSeq) return 409;
    this.latestSeq = seq; this.latestFrame = bytes;
    for (const peer of this.peers) {
      try { peer.send(bytes); } catch { this.peers.delete(peer); this.notify(); }
    }
    return 200;
  }

  socket(role) {
    const host = role === 'host';
    const [client, ws] = Object.values(new WebSocketPair());
    ws.accept();
    if (!host && this.closedByHost) {
      ws.close(4410, 'Room closed');
      return new Response(null, { status: 101, webSocket: client });
    }
    if (host ? this.host : this.peerCount >= 2) {
      ws.close(4429, 'Room capacity reached');
      return new Response(null, { status: 101, webSocket: client });
    }
    if (host) { this.closedByHost = false; this.host = ws; }
    else { this.peers.add(ws); if (this.latestFrame) ws.send(this.latestFrame); }
    this.notify();
    const close = () => {
      if (this.host === ws) this.host = null;
      if (this.peers.delete(ws)) this.notify();
    };
    ws.addEventListener('close', close);
    ws.addEventListener('error', close);
    ws.addEventListener('message', async event => {
      if (ws !== this.host || !(event.data instanceof ArrayBuffer)) { ws.close(1008, 'Invalid message'); return; }
      const status = this.acceptFrame(new Uint8Array(event.data));
      if (status !== 200) { ws.close(1008, 'Invalid frame'); return; }
      await this.touch();
    });
    return new Response(null, { status: 101, webSocket: client });
  }

  async fetch(request) {
    const route = parseRoute(request);
    if (!route) return reply(400);
    const { role, action, url } = route;
    if (action === 'ws' && request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return reply(426);
    if (role === 'host' && !await this.authorized(request.headers.get('X-PRTS-Host-Token') ?? url.searchParams.get('token'))) return reply(403);
    this.prune();
    if (action === 'ws') {
      if (role === 'host' || !this.closedByHost) await this.touch();
      return this.socket(role);
    }
    const peer = url.searchParams.get('peer') || request.headers.get('X-PRTS-Peer-Id') || request.headers.get('X-Relay-Client') || 'anonymous';
    if (role === 'peer' && !/^[a-zA-Z0-9_.:-]{1,128}$/.test(peer)) return reply(400);
    if (action === 'disconnect') {
      if (role === 'host') this.clear(true);
      else if (this.httpPeers.delete(peer)) { this.notify(); this.schedulePrune(); }
      return reply(204);
    }
    if (role === 'host') {
      if (this.host) {
        const staleHost = this.host;
        this.host = null;
        try { staleHost.close(1000, 'Host switched to HTTP'); } catch {}
      }
      this.closedByHost = false;
      const owner = this.hostTokenSha256;
      const bytes = await readFrame(request);
      if (owner !== this.hostTokenSha256) return reply(403);
      if (this.host) return reply(409);
      const status = this.acceptFrame(bytes);
      if (status === 200) await this.touch();
      return reply(status, null, { 'X-PRTS-Peer-Count': String(this.peerCount), 'X-PRTS-Room-Status': 'live' });
    }
    if (this.closedByHost) {
      return reply(410, null, { 'X-PRTS-Frame-Seq': '0', 'X-PRTS-Room-Status': 'closed' });
    }
    const since = url.searchParams.get('since') ?? '0';
    if (!/^\d{1,20}$/.test(since)) return reply(400);
    const existing = this.httpPeers.has(peer);
    if (!existing && this.peerCount >= 2) return reply(429);
    this.httpPeers.set(peer, Date.now() + PEER_TTL);
    this.schedulePrune();
    if (!existing) this.notify();
    await this.touch();
    const meta = { 'X-PRTS-Frame-Seq': String(this.latestSeq), 'X-PRTS-Room-Status': this.latestFrame ? 'live' : 'waiting' };
    return this.latestSeq > BigInt(since) ? reply(200, this.latestFrame, { ...meta, 'Content-Type': 'application/octet-stream' }) : reply(204, null, meta);
  }
}
