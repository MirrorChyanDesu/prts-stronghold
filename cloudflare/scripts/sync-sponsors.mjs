#!/usr/bin/env node
// 青逝痕 Tenkinoko 制作
// 赞助鸣谢名单同步工具：支持爱发电 Open API 自动拉取 + 手动/批量补录 + 直推生产 D1。

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const DEFAULT_API_BASES = [
  'https://api.prts325.top',
  'https://api.arknightsprts.ggff.net',
];
const AFDIAN_QUERY_SPONSOR_URL = 'https://afdian.com/api/open/query-sponsor';
const DEFAULT_ADMIN_TOKEN_PATH = path.join(REPO_ROOT, 'work', 'secrets', 'cloudflare-admin-token.txt');
const DEFAULT_AFDIAN_CONFIG_PATH = path.join(REPO_ROOT, 'work', 'secrets', 'afdian.json');
const BASELINE_TS_PATH = path.join(REPO_ROOT, 'src', 'plaza', 'plazaSponsors.ts');

export const FALLBACK_BASELINE_SPONSORS = [
  { name: '浅巷墨漓乀', amount: 30, source: 'afdian', sortOrder: 0 },
  { name: '雪芙不吃泡芙', amount: 10, source: 'afdian', sortOrder: 1 },
  { name: '爱发电用户_6f7d3', amount: 5, source: 'afdian', sortOrder: 2 },
  { name: '爱发电用户_NCud', amount: 5, source: 'afdian', sortOrder: 3 },
  { name: '11awa', amount: 5, source: 'afdian', sortOrder: 4 },
  { name: 'Kira', amount: 5, source: 'afdian', sortOrder: 5 },
  { name: '鱿鱼丝', amount: 20, source: 'early', sortOrder: 6 },
  { name: '不理我，行！', amount: 10, source: 'early', sortOrder: 7 },
];

export function buildAfdianSign({ token, userId, paramsJson, ts }) {
  const raw = `${String(token)}params${String(paramsJson)}ts${String(ts)}user_id${String(userId)}`;
  return crypto.createHash('md5').update(raw, 'utf8').digest('hex');
}

export function hashAfdianUserId(afdianUserId) {
  const clean = String(afdianUserId ?? '').trim();
  if (!clean) return undefined;
  const hex = crypto.createHash('sha256').update(clean, 'utf8').digest('hex');
  return `uid:${hex.slice(0, 20)}`;
}

function unixSecToIso(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  const ms = num < 1e12 ? num * 1000 : num;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function mapAfdianSponsorToSyncItem(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const user = entry.user && typeof entry.user === 'object' ? entry.user : {};
  const name = String(user.name ?? '').trim();
  const amountNum = Number(entry.all_sum_amount);
  const amount = Number.isFinite(amountNum) ? Math.round(amountNum * 100) / 100 : 0;
  if (!name || amount <= 0) return null;

  const item = {
    name,
    amount,
    source: 'afdian',
    amountMode: 'set',
  };
  const externalKey = hashAfdianUserId(user.user_id);
  if (externalKey) item.externalKey = externalKey;

  const firstAt = unixSecToIso(entry.first_pay_time ?? entry.create_time);
  const lastAt = unixSecToIso(entry.last_pay_time);
  if (firstAt) item.firstSponsoredAt = firstAt;
  if (lastAt) item.lastSponsoredAt = lastAt;
  return item;
}

export function parseBaselineSponsorsFromSource(tsSource) {
  const blockMatch = /export const SPONSOR_RECORDS[\s\S]*?=\s*\[([\s\S]*?)\]\s*as const;/.exec(tsSource);
  if (!blockMatch) return [];
  const block = blockMatch[1];
  const itemRe = /\{\s*name:\s*'([^']+)'\s*,\s*amount:\s*([0-9]+(?:\.[0-9]+)?)\s*,\s*source:\s*'(afdian|early|manual)'(?:\s*,\s*badge:\s*'([^']*)')?\s*,?\s*\}/g;
  const items = [];
  let match;
  let index = 0;
  while ((match = itemRe.exec(block)) !== null) {
    const item = {
      name: match[1],
      amount: Number(match[2]),
      source: match[3],
      sortOrder: index,
      amountMode: 'set',
    };
    if (match[4]) item.badge = match[4];
    items.push(item);
    index += 1;
  }
  return items;
}

export async function fetchAllAfdianSponsors({
  userId,
  token,
  fetchImpl = fetch,
  nowSec = () => Math.floor(Date.now() / 1000),
  maxPages = 100,
  timeoutMs = 15000,
} = {}) {
  const cleanUserId = String(userId ?? '').trim();
  const cleanToken = String(token ?? '').trim();
  if (!cleanUserId || !cleanToken) {
    throw new Error('缺少爱发电 user_id 或 token');
  }

  const deduped = new Map();
  let totalPages = 1;
  let totalCount = 0;
  let pagesFetched = 0;
  let skipped = 0;

  for (let page = 1; page <= totalPages && page <= maxPages; page += 1) {
    const paramsJson = JSON.stringify({ page });
    const ts = typeof nowSec === 'function' ? nowSec() : Number(nowSec);
    const sign = buildAfdianSign({ token: cleanToken, userId: cleanUserId, paramsJson, ts });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`爱发电接口请求超时（${timeoutMs}ms）`)), timeoutMs);
    let resp;
    try {
      resp = await fetchImpl(AFDIAN_QUERY_SPONSOR_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ user_id: cleanUserId, params: paramsJson, ts, sign }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!resp.ok) {
      throw new Error(`爱发电 Open API HTTP ${resp.status}（第 ${page} 页）`);
    }
    const json = await resp.json();
    if (Number(json?.ec) !== 200) {
      throw new Error(`爱发电 Open API 错误 ec=${json?.ec ?? 'unknown'} em=${json?.em ?? ''}`);
    }

    const data = json?.data ?? {};
    const list = Array.isArray(data.list) ? data.list : [];
    totalPages = Math.max(1, Number(data.total_page ?? 1) || 1);
    totalCount = Math.max(totalCount, Number(data.total_count ?? list.length) || 0);
    pagesFetched += 1;

    for (const rawEntry of list) {
      const mapped = mapAfdianSponsorToSyncItem(rawEntry);
      if (!mapped) {
        skipped += 1;
        continue;
      }
      const key = mapped.externalKey || `name:${mapped.name.toLowerCase()}`;
      const prev = deduped.get(key);
      if (!prev || mapped.amount >= prev.amount) {
        deduped.set(key, mapped);
      }
    }

    if (list.length === 0) break;
  }

  const items = Array.from(deduped.values()).sort((a, b) => b.amount - a.amount);
  return { items, pagesFetched, totalPages, totalCount, skipped };
}

function normalizeBases(apiBases) {
  const list = Array.isArray(apiBases) ? apiBases : [apiBases];
  const cleaned = list
    .map(v => String(v ?? '').trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return cleaned.length > 0 ? cleaned : DEFAULT_API_BASES;
}

async function fetchJsonWithTimeout(url, init, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`请求超时（${timeoutMs}ms）`)), timeoutMs);
  try {
    const resp = await fetchImpl(url, { ...init, signal: controller.signal });
    const text = await resp.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    return { ok: resp.ok, status: resp.status, body: parsed, text };
  } finally {
    clearTimeout(timer);
  }
}

export async function requestAdminSponsors({
  apiBases = DEFAULT_API_BASES,
  adminToken,
  fetchImpl = fetch,
  timeoutMs = 10000,
} = {}) {
  const bases = normalizeBases(apiBases);
  let lastError = null;
  for (const base of bases) {
    try {
      const res = await fetchJsonWithTimeout(
        `${base}/v1/admin/sponsors`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${adminToken}`, Accept: 'application/json' },
        },
        fetchImpl,
        timeoutMs,
      );
      if (res.ok && res.body?.ok) return { base, data: res.body };
      if (res.status >= 400 && res.status < 500) {
        throw new Error(`HTTP ${res.status}: ${res.body?.message || res.body?.error || res.text}`);
      }
      lastError = new Error(`${base} HTTP ${res.status}: ${res.body?.error || res.text}`);
    } catch (err) {
      if (err instanceof Error && /^HTTP 4\d\d:/.test(err.message)) throw err;
      lastError = err;
    }
  }
  throw lastError ?? new Error('无法连接线上 API');
}

export async function verifyPublicSponsors({
  apiBase,
  fetchImpl = fetch,
  timeoutMs = 10000,
} = {}) {
  const base = normalizeBases(apiBase)[0];
  const res = await fetchJsonWithTimeout(
    `${base}/v1/sponsors?_t=${Date.now()}`,
    { method: 'GET', headers: { Accept: 'application/json' } },
    fetchImpl,
    timeoutMs,
  );
  if (!res.ok || !res.body?.ok) {
    throw new Error(`公开接口验收失败 HTTP ${res.status}: ${res.text}`);
  }
  return res.body;
}

export async function pushSponsorSync({
  apiBases = DEFAULT_API_BASES,
  adminToken,
  payload,
  fetchImpl = fetch,
  timeoutMs = 15000,
} = {}) {
  const bases = normalizeBases(apiBases);
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const hasNonIdempotentIncrement = items.some(item => item?.amountMode === 'increment');
  let lastError = null;

  for (let i = 0; i < bases.length; i += 1) {
    const base = bases[i];
    try {
      const res = await fetchJsonWithTimeout(
        `${base}/v1/admin/sponsors/sync`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${adminToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
        },
        fetchImpl,
        timeoutMs,
      );
      if (res.ok && res.body?.ok) {
        return { base, data: res.body };
      }
      if (res.status >= 400 && res.status < 500) {
        throw new Error(`HTTP ${res.status}: ${res.body?.message || res.body?.error || res.text}`);
      }
      lastError = new Error(`${base} HTTP ${res.status}: ${res.body?.error || res.text}`);
      if (hasNonIdempotentIncrement) {
        throw new Error(`包含 increment 累加操作且主域返回异常（${lastError.message}），已中止自动切换备域以防重复累加，请先运行 list 核对`);
      }
    } catch (err) {
      if (err instanceof Error && (/^HTTP 4\d\d:/.test(err.message) || err.message.includes('防重复累加'))) {
        throw err;
      }
      lastError = err;
      if (hasNonIdempotentIncrement) {
        throw new Error(`包含 increment 累加操作且主域请求中断（${err instanceof Error ? err.message : String(err)}），已中止重试备域以防重复累加，请先运行 list 核对`);
      }
    }
  }
  throw lastError ?? new Error('赞助同步推送失败');
}

function readAdminToken(tokenPath = DEFAULT_ADMIN_TOKEN_PATH) {
  const fromEnv = String(process.env.PRTS_ADMIN_TOKEN ?? '').trim();
  if (fromEnv) return fromEnv;
  if (fs.existsSync(tokenPath)) {
    const text = fs.readFileSync(tokenPath, 'utf8').trim();
    if (text) return text;
  }
  throw new Error(`未找到管理员密钥，请设置环境变量 PRTS_ADMIN_TOKEN 或确保 ${tokenPath} 存在`);
}

function readAfdianConfig(configPath = DEFAULT_AFDIAN_CONFIG_PATH) {
  const envUserId = String(process.env.AFDIAN_USER_ID ?? '').trim();
  const envToken = String(process.env.AFDIAN_TOKEN ?? '').trim();
  if (envUserId && envToken) {
    return { userId: envUserId, token: envToken };
  }
  if (fs.existsSync(configPath)) {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const userId = String(parsed.user_id ?? parsed.userId ?? '').trim();
    const token = String(parsed.token ?? '').trim();
    if (userId && token) return { userId, token };
  }
  throw new Error(
    `未找到爱发电 Open API 凭证。请在爱发电开发者后台获取 user_id 与 token 后，创建 ${configPath}（不入 Git）：\n` +
    `{\n  "user_id": "你的爱发电 user_id",\n  "token": "你的爱发电开发者 token"\n}`,
  );
}

function parseCliArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx > 2) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) {
          flags[key] = true;
        } else {
          flags[key] = next;
          i += 1;
        }
      }
    } else {
      positional.push(arg);
    }
  }
  return { command: positional[0] ?? 'help', positional: positional.slice(1), flags };
}

function parseOptionalBool(value) {
  if (value === undefined) return undefined;
  if (value === true || value === 'true' || value === '1') return true;
  if (value === false || value === 'false' || value === '0') return false;
  throw new Error(`无效布尔值：${value}`);
}

function formatSummaryTable(items) {
  const sorted = [...items].sort((a, b) => Number(b.amount) - Number(a.amount));
  return sorted
    .map((item, idx) => {
      const flags = [];
      if (item.hidden) flags.push('隐藏');
      if (item.badge) flags.push(item.badge);
      if (item.amountMode === 'increment') flags.push('累加');
      const extra = flags.length ? ` [${flags.join(' / ')}]` : '';
      return `  ${String(idx + 1).padStart(2, ' ')}. ${item.name} — ¥${item.amount} (${item.source})${extra}`;
    })
    .join('\n');
}

function printUsage() {
  console.log(`PRTS Stronghold 赞助鸣谢直推工具

用法:
  node cloudflare/scripts/sync-sponsors.mjs list [--api <url>]
  node cloudflare/scripts/sync-sponsors.mjs pull [--dry-run] [--afdian-file <path>] [--api <url>]
  node cloudflare/scripts/sync-sponsors.mjs add --name <昵称> --amount <金额> [--source afdian|early|manual] [--mode set|increment] [--badge <标签>] [--hidden true|false] [--sort-order <n>] [--dry-run]
  node cloudflare/scripts/sync-sponsors.mjs import-json <file.json> [--dry-run] [--api <url>]
  node cloudflare/scripts/sync-sponsors.mjs hide --id <record-id> [--dry-run]
  node cloudflare/scripts/sync-sponsors.mjs unhide --id <record-id> [--dry-run]
  node cloudflare/scripts/sync-sponsors.mjs delete --id <record-id> [--dry-run]
  node cloudflare/scripts/sync-sponsors.mjs seed-baseline [--dry-run] [--api <url>]`);
}

async function runCli(argv) {
  const { command, positional, flags } = parseCliArgs(argv);
  if (command === 'help' || command === '--help' || command === '-h') {
    printUsage();
    return;
  }

  const dryRun = Boolean(flags['dry-run']);
  const apiBases = flags.api
    ? [String(flags.api)]
    : process.env.PRTS_API_BASE
      ? [process.env.PRTS_API_BASE]
      : DEFAULT_API_BASES;

  if (command === 'list') {
    const adminToken = readAdminToken(flags['token-file']);
    const { base, data } = await requestAdminSponsors({ apiBases, adminToken });
    console.log(`[API] ${base} 共 ${data.count} 条赞助记录：`);
    for (const item of data.items) {
      const hiddenTag = item.hidden ? ' [HIDDEN]' : '';
      const badgeTag = item.badge ? ` [${item.badge}]` : '';
      console.log(`  - ${item.id} | ${item.name} | ¥${item.amount} | ${item.source}${badgeTag}${hiddenTag} | 更新于 ${item.updatedAt}`);
    }
    const pub = await verifyPublicSponsors({ apiBase: base });
    console.log(`[公开接口 /v1/sponsors] 可见 ${pub.count} 条，最新更新时间 ${pub.updatedAt ?? '无'}`);
    return;
  }

  let payload;
  if (command === 'pull') {
    const afdian = readAfdianConfig(flags['afdian-file']);
    console.log('[爱发电] 正在拉取赞助者列表...');
    const pulled = await fetchAllAfdianSponsors(afdian);
    console.log(`[爱发电] 拉取完成：共 ${pulled.pagesFetched} 页，有效 ${pulled.items.length} 位（跳过 ${pulled.skipped} 条零金额/异常记录）`);
    if (pulled.items.length === 0) {
      console.log('[提示] 未拉取到有效赞助记录，本次不推送。');
      return;
    }
    console.log(formatSummaryTable(pulled.items));
    payload = { items: pulled.items };
  } else if (command === 'add') {
    const name = String(flags.name ?? '').trim();
    const amount = Number(flags.amount);
    if (!name || !Number.isFinite(amount) || amount <= 0) {
      throw new Error('add 命令必须提供有效的 --name 和正数 --amount');
    }
    const item = {
      name,
      amount,
      source: String(flags.source ?? 'early').trim().toLowerCase(),
      amountMode: String(flags.mode ?? 'set').trim().toLowerCase(),
    };
    if (flags['external-key']) item.externalKey = String(flags['external-key']).trim();
    if (flags.badge !== undefined) item.badge = String(flags.badge);
    if (flags['sort-order'] !== undefined) item.sortOrder = Number(flags['sort-order']);
    const hidden = parseOptionalBool(flags.hidden);
    if (hidden !== undefined) item.hidden = hidden;
    console.log('[手动补录] 待推送记录：');
    console.log(formatSummaryTable([item]));
    payload = { items: [item] };
  } else if (command === 'import-json') {
    const targetPath = positional[0];
    if (!targetPath) throw new Error('import-json 需要指定 JSON 文件路径');
    const resolved = path.resolve(process.cwd(), targetPath);
    const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
    if (Array.isArray(parsed)) {
      payload = { items: parsed };
    } else if (parsed && typeof parsed === 'object') {
      payload = {
        ...(Array.isArray(parsed.items) ? { items: parsed.items } : {}),
        ...(Array.isArray(parsed.deleteIds) ? { deleteIds: parsed.deleteIds } : {}),
      };
    } else {
      throw new Error('JSON 文件格式必须为数组或包含 items / deleteIds 的对象');
    }
    console.log(`[批量导入] 来源 ${resolved}，待写入 ${payload.items?.length ?? 0} 条，待删除 ${payload.deleteIds?.length ?? 0} 条：`);
    if (payload.items?.length) console.log(formatSummaryTable(payload.items));
  } else if (command === 'hide' || command === 'unhide') {
    const targetId = String(flags.id ?? positional[0] ?? '').trim();
    if (!targetId) throw new Error(`${command} 命令必须提供 --id`);
    const adminToken = readAdminToken(flags['token-file']);
    const { data } = await requestAdminSponsors({ apiBases, adminToken });
    const existing = data.items.find(row => row.id === targetId);
    if (!existing) throw new Error(`未在线上 D1 找到记录：${targetId}`);
    payload = {
      items: [{
        name: existing.name,
        amount: existing.amount,
        source: existing.source,
        externalKey: existing.externalKey,
        hidden: command === 'hide',
        amountMode: 'set',
      }],
    };
    console.log(`[${command === 'hide' ? '软隐藏' : '恢复显示'}] ${existing.id} (${existing.name} ¥${existing.amount})`);
  } else if (command === 'delete') {
    const targetId = String(flags.id ?? positional[0] ?? '').trim();
    if (!targetId) throw new Error('delete 命令必须提供 --id');
    payload = { deleteIds: [targetId] };
    console.log(`[硬删除] 待删除记录 ID：${targetId}`);
  } else if (command === 'seed-baseline') {
    let items = [];
    if (fs.existsSync(BASELINE_TS_PATH)) {
      items = parseBaselineSponsorsFromSource(fs.readFileSync(BASELINE_TS_PATH, 'utf8'));
    }
    if (items.length === 0) {
      items = FALLBACK_BASELINE_SPONSORS.map(item => ({ ...item, amountMode: 'set' }));
    }
    console.log(`[初始化基线] 共 ${items.length} 条基线赞助记录：`);
    console.log(formatSummaryTable(items));
    payload = { items };
  } else {
    throw new Error(`未知子命令：${command}（可用 --help 查看帮助）`);
  }

  if (dryRun) {
    console.log('[DRY-RUN] 预演模式，未向线上推送。');
    return;
  }

  const adminToken = readAdminToken(flags['token-file']);
  const { base, data } = await pushSponsorSync({ apiBases, adminToken, payload });
  console.log(`[推送成功] ${base} -> upserted=${data.upserted}, deleted=${data.deleted}, migrated=${data.migratedPlaceholders}, visible=${data.totalVisible}, updatedAt=${data.updatedAt}`);
  const pub = await verifyPublicSponsors({ apiBase: base });
  console.log(`[公网验收] GET ${base}/v1/sponsors 返回 ${pub.count} 位公开赞助者（最新 ${pub.updatedAt ?? '无'}）`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runCli(process.argv.slice(2)).catch(err => {
    console.error(`[sync-sponsors] 错误：${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
