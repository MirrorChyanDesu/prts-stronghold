import { containsBlockedWord, sanitizeUserText, validateCleanText } from '../../src/shared/blockedWords.mjs';
import { randomToken, sha256Hex } from './cryptoAuth.mjs';
import { isSuperAdminUser, resolveSessionUser } from './plazaRoutes.mjs';

const CDN_MEDIA_ORIGIN = 'https://cdn.prts325.top/media/';
const TICKET_MEDIA_KEY_RE = /^tk-([a-f0-9]{64})\.(webp|png|jpg|mp4|webm)$/;
const VALID_CATEGORIES = new Set(['bug', 'suggestion', 'data', 'other']);
const VALID_STATUSES = new Set(['open', 'in_progress', 'resolved', 'closed']);
const MAX_TICKET_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB per image (client compresses to <= 500 KB WebP)
const MAX_TICKET_VIDEO_BYTES = 20 * 1024 * 1024; // 20 MB per video
const MAX_R2_TOTAL_BYTES = Math.floor(8.0 * 1024 * 1024 * 1024);
const CORS = { 'Access-Control-Allow-Origin': '*' };

function json(body, status = 200, headers = {}) {
  return Response.json(body, {
    status,
    headers: {
      ...CORS,
      'Cache-Control': 'private, no-store',
      Vary: 'Authorization',
      ...headers,
    },
  });
}

function nowIso(ms = Date.now()) {
  return new Date(ms).toISOString();
}

function utcDay(ms = Date.now()) {
  return new Date(ms).toISOString().slice(0, 10);
}

function utcMonth(ms = Date.now()) {
  return new Date(ms).toISOString().slice(0, 7);
}

async function getRateCount(env, actorId, bucket) {
  const row = await env.DB.prepare('SELECT count FROM rate_limits WHERE actor_id = ? AND bucket = ?')
    .bind(actorId, bucket).first();
  return row ? Number(row.count) : 0;
}

async function incrementRateCount(env, actorId, bucket, delta = 1) {
  await env.DB.prepare(`INSERT INTO rate_limits (actor_id, bucket, count) VALUES (?, ?, ?)
    ON CONFLICT(actor_id, bucket) DO UPDATE SET count = count + excluded.count`)
    .bind(actorId, bucket, delta).run();
}

/**
 * Magic-byte sniff for ticket attachments: WebP / PNG / JPEG images and MP4 / WebM videos.
 */
export function detectTicketMediaType(bytes) {
  if (!bytes || bytes.byteLength < 12) return null;
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return { kind: 'image', ext: 'webp', contentType: 'image/webp', maxBytes: MAX_TICKET_IMAGE_BYTES };
  }
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { kind: 'image', ext: 'png', contentType: 'image/png', maxBytes: MAX_TICKET_IMAGE_BYTES };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { kind: 'image', ext: 'jpg', contentType: 'image/jpeg', maxBytes: MAX_TICKET_IMAGE_BYTES };
  }
  // MP4 / ISO BMFF: ....ftyp
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    return { kind: 'video', ext: 'mp4', contentType: 'video/mp4', maxBytes: MAX_TICKET_VIDEO_BYTES };
  }
  // WebM / EBML: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { kind: 'video', ext: 'webm', contentType: 'video/webm', maxBytes: MAX_TICKET_VIDEO_BYTES };
  }
  return null;
}

export function sanitizeClientMeta(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 12) break;
    if (typeof k !== 'string' || !/^[a-zA-Z0-9_-]{1,32}$/.test(k)) continue;
    if (typeof v === 'string') {
      out[k] = sanitizeUserText(v).slice(0, 120);
      count += 1;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = String(v);
      count += 1;
    }
  }
  return out;
}

export function hasBlockedClientMeta(meta) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return false;
  for (const [k, v] of Object.entries(meta)) {
    if (containsBlockedWord(k) || containsBlockedWord(typeof v === 'string' ? v : String(v ?? ''))) {
      return true;
    }
  }
  return false;
}

function formatTicketRow(row, includeEmail = false) {
  let attachments = [];
  let clientMeta = {};
  try { attachments = JSON.parse(row.attachments_json || '[]'); } catch { attachments = []; }
  try { clientMeta = JSON.parse(row.client_meta_json || '{}'); } catch { clientMeta = {}; }
  return {
    id: row.id,
    authorId: row.author_id,
    authorNickname: row.author_nickname,
    ...(includeEmail ? { authorEmail: row.author_email } : {}),
    category: row.category,
    title: row.title,
    description: row.description,
    clientMeta,
    attachments: Array.isArray(attachments) ? attachments : [],
    status: row.status,
    adminReply: row.admin_reply || '',
    repliedBy: row.replied_by || null,
    repliedAt: row.replied_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function handleUploadTicketMedia(request, env) {
  const user = await resolveSessionUser(request, env);
  if (!user) return json({ error: 'unauthorized', message: '请先登录后再上传工单附件' }, 401);
  if (user.status === 'banned') return json({ error: 'user_banned', message: '账号已被封禁' }, 403);
  if (!env.MEDIA) return json({ error: 'media_unavailable', message: '附件存储服务暂未配置' }, 503);

  const declaredLen = Number(request.headers.get('Content-Length') || 0);
  if (declaredLen > MAX_TICKET_VIDEO_BYTES) {
    return json({ error: 'media_too_large', message: '单个视频附件不能超过 20 MB' }, 413);
  }
  const buffer = await request.arrayBuffer();
  if (!buffer.byteLength) {
    return json({ error: 'empty_media', message: '附件内容为空' }, 400);
  }
  if (buffer.byteLength > MAX_TICKET_VIDEO_BYTES) {
    return json({ error: 'media_too_large', message: '单个视频附件不能超过 20 MB' }, 413);
  }

  const bytes = new Uint8Array(buffer);
  const detected = detectTicketMediaType(bytes);
  if (!detected) {
    return json({ error: 'invalid_media_format', message: '仅支持 PNG / JPEG / WebP 截图，或 MP4 / WebM 视频' }, 400);
  }
  if (bytes.byteLength > detected.maxBytes) {
    const limitLabel = detected.kind === 'image' ? '2 MB' : '20 MB';
    return json({ error: 'media_too_large', message: `${detected.kind === 'image' ? '截图' : '视频'}大小不能超过 ${limitLabel}` }, 413);
  }

  const hash = await sha256Hex(bytes);
  const key = `tk-${hash}.${detected.ext}`;
  const existing = await env.DB.prepare('SELECT key, size_bytes, content_type FROM media_objects WHERE key = ?').bind(key).first();
  if (existing) {
    return json({
      ok: true,
      key,
      url: `${CDN_MEDIA_ORIGIN}${key}`,
      kind: detected.kind,
      contentType: existing.content_type || detected.contentType,
      size: Number(existing.size_bytes || bytes.byteLength),
      deduplicated: true,
    });
  }

  const isAdmin = isSuperAdminUser(user, env);
  const day = utcDay();
  const month = utcMonth();
  const dailyActor = `ticket_media:${user.id}`;
  const maxDaily = Number(env.MAX_DAILY_TICKET_MEDIA_UPLOADS || 12);
  const maxClassA = Number(env.MAX_MONTHLY_R2_CLASS_A || 200000);
  if (!isAdmin && await getRateCount(env, dailyActor, day) >= maxDaily) {
    return json({ error: 'ticket_media_daily_limit', message: '今日工单附件上传次数已达上限，请明天再试' }, 429);
  }
  if (await getRateCount(env, '__global_r2_class_a__', month) >= maxClassA) {
    return json({ error: 'media_class_a_limit', message: '本月存储写入配额已触发零扣费保护' }, 507);
  }
  const usageRow = await env.DB.prepare('SELECT COALESCE(SUM(size_bytes), 0) AS total FROM media_objects').first();
  if (Number(usageRow?.total || 0) + bytes.byteLength > MAX_R2_TOTAL_BYTES) {
    return json({ error: 'media_storage_full', message: '附件存储已满（8 GB 零扣费熔断），暂不支持继续上传' }, 507);
  }

  await incrementRateCount(env, '__global_r2_class_a__', month, 1);
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: detected.contentType } });
  await env.DB.prepare(
    'INSERT OR IGNORE INTO media_objects (key, uploader_id, size_bytes, content_type, created_at) VALUES (?, ?, ?, ?, ?)',
  ).bind(key, user.id, bytes.byteLength, detected.contentType, nowIso()).run();
  if (!isAdmin) {
    await incrementRateCount(env, dailyActor, day, 1);
  }

  return json({
    ok: true,
    key,
    url: `${CDN_MEDIA_ORIGIN}${key}`,
    kind: detected.kind,
    contentType: detected.contentType,
    size: bytes.byteLength,
  }, 201);
}

export async function handleCreateTicket(request, env) {
  const user = await resolveSessionUser(request, env);
  if (!user) return json({ error: 'unauthorized', message: '请先登录社区账号后再提交工单' }, 401);
  if (user.status === 'banned') return json({ error: 'user_banned', message: '账号已被封禁' }, 403);

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 32 * 1024) return json({ error: 'payload_too_large', message: '工单内容过大' }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'invalid_json', message: 'JSON 格式无效' }, 400);
  }

  const category = typeof body?.category === 'string' && VALID_CATEGORIES.has(body.category) ? body.category : null;
  if (!category) return json({ error: 'invalid_category', message: '请选择有效的工单分类' }, 400);

  const titleCheck = validateCleanText(body?.title, { minLen: 2, maxLen: 80, field: '工单标题' });
  if (!titleCheck.ok) return json({ error: 'invalid_title', message: titleCheck.error }, 400);

  const descCheck = validateCleanText(body?.description, { minLen: 5, maxLen: 3000, field: '工单详细描述' });
  if (!descCheck.ok) return json({ error: 'invalid_description', message: descCheck.error }, 400);

  const isAdmin = isSuperAdminUser(user, env);
  const day = utcDay();
  const dailyActor = `ticket_submit:${user.id}`;
  const maxDailyTickets = Number(env.MAX_DAILY_TICKETS || 5);
  if (!isAdmin && await getRateCount(env, dailyActor, day) >= maxDailyTickets) {
    return json({ error: 'ticket_daily_limit', message: '24 小时内最多提交 5 条工单，请明天再试' }, 429);
  }

  const rawAttachments = Array.isArray(body?.attachments) ? body.attachments : [];
  if (rawAttachments.length > 5) {
    return json({ error: 'too_many_attachments', message: '每条工单最多附带 4 张截图 + 1 个视频' }, 400);
  }
  const validatedAttachments = [];
  const seenKeys = new Set();
  let imageCount = 0;
  let videoCount = 0;
  for (const item of rawAttachments) {
    const key = typeof item?.key === 'string' ? item.key.trim() : '';
    if (!TICKET_MEDIA_KEY_RE.test(key) || seenKeys.has(key)) {
      return json({ error: 'invalid_attachment', message: '工单附件标识无效，请重新上传' }, 400);
    }
    seenKeys.add(key);
    const mediaRow = await env.DB.prepare('SELECT key, size_bytes, content_type FROM media_objects WHERE key = ?').bind(key).first();
    if (!mediaRow) {
      return json({ error: 'attachment_not_found', message: '部分附件尚未完成上传，请重试' }, 400);
    }
    const kind = String(mediaRow.content_type || '').startsWith('video/') ? 'video' : 'image';
    if (kind === 'image') imageCount += 1;
    else videoCount += 1;
    if (imageCount > 4) return json({ error: 'too_many_images', message: '最多附带 4 张截图' }, 400);
    if (videoCount > 1) return json({ error: 'too_many_videos', message: '每条工单最多附带 1 个视频' }, 400);
    const cleanName = typeof item?.name === 'string' ? sanitizeUserText(item.name).slice(0, 80) : '';
    if (cleanName && containsBlockedWord(cleanName)) {
      return json({ error: 'content_blocked', message: '附件名称包含不当词汇' }, 400);
    }
    validatedAttachments.push({
      key: mediaRow.key,
      url: `${CDN_MEDIA_ORIGIN}${mediaRow.key}`,
      kind,
      contentType: mediaRow.content_type,
      size: Number(mediaRow.size_bytes),
      name: cleanName || mediaRow.key,
    });
  }

  const clientMeta = sanitizeClientMeta(body?.clientMeta);
  if (hasBlockedClientMeta(clientMeta)) {
    return json({ error: 'content_blocked', message: '附加环境信息包含不当词汇' }, 400);
  }
  const id = `tk-${randomToken('').slice(0, 12)}`;
  const now = nowIso();
  if (isAdmin) {
    await env.DB.prepare(`INSERT INTO tickets
      (id, author_id, author_nickname, author_email, category, title, description, client_meta_json, attachments_json, status, admin_reply, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', '', ?, ?)`)
      .bind(
        id,
        user.id,
        user.nickname,
        user.email,
        category,
        titleCheck.value,
        descCheck.value,
        JSON.stringify(clientMeta),
        JSON.stringify(validatedAttachments),
        now,
        now,
      ).run();
  } else {
    const [insertResult] = await env.DB.batch([
      env.DB.prepare(`INSERT INTO tickets
        (id, author_id, author_nickname, author_email, category, title, description, client_meta_json, attachments_json, status, admin_reply, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', '', ?, ?
        WHERE COALESCE((SELECT count FROM rate_limits WHERE actor_id = ? AND bucket = ?), 0) < ?`)
        .bind(
          id,
          user.id,
          user.nickname,
          user.email,
          category,
          titleCheck.value,
          descCheck.value,
          JSON.stringify(clientMeta),
          JSON.stringify(validatedAttachments),
          now,
          now,
          dailyActor,
          day,
          maxDailyTickets,
        ),
      env.DB.prepare(`INSERT INTO rate_limits (actor_id, bucket, count) SELECT ?, ?, 1 WHERE changes() = 1
        ON CONFLICT(actor_id, bucket) DO UPDATE SET count = count + 1`).bind(dailyActor, day),
    ]);
    if (Number(insertResult?.meta?.changes ?? insertResult?.changes ?? 0) !== 1) {
      return json({ error: 'ticket_daily_limit', message: '24 小时内最多提交 5 条工单，请明天再试' }, 429);
    }
  }

  const created = await env.DB.prepare('SELECT * FROM tickets WHERE id = ?').bind(id).first();
  if (!created) return json({ error: 'not_found', message: '工单不存在' }, 404);
  return json({ ok: true, ticket: formatTicketRow(created, isAdmin) }, 201);
}

export async function handleListTickets(request, url, env) {
  const user = await resolveSessionUser(request, env);
  if (!user) return json({ error: 'unauthorized', message: '请先登录后查看工单' }, 401);

  const isAdmin = isSuperAdminUser(user, env);
  const scope = isAdmin && url.searchParams.get('scope') === 'all' ? 'all' : 'mine';
  const statusFilter = url.searchParams.get('status') || '';
  const categoryFilter = url.searchParams.get('category') || '';

  const where = [];
  const params = [];
  if (scope === 'mine') {
    where.push('author_id = ?');
    params.push(user.id);
  }
  if (statusFilter && VALID_STATUSES.has(statusFilter)) {
    where.push('status = ?');
    params.push(statusFilter);
  }
  if (categoryFilter && VALID_CATEGORIES.has(categoryFilter)) {
    where.push('category = ?');
    params.push(categoryFilter);
  }

  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const { results = [] } = await env.DB.prepare(
    `SELECT * FROM tickets ${clause} ORDER BY updated_at DESC LIMIT 80`,
  ).bind(...params).all();

  let openCount = 0;
  if (isAdmin) {
    const cntRow = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM tickets WHERE status IN ('open', 'in_progress')`).first();
    openCount = Number(cntRow?.cnt || 0);
  }

  return json({
    ok: true,
    isAdmin,
    scope,
    openCount,
    tickets: results.map(row => formatTicketRow(row, scope === 'all' && isAdmin)),
  });
}

export async function handleUpdateTicket(request, env, ticketId) {
  const user = await resolveSessionUser(request, env);
  if (!user) return json({ error: 'unauthorized', message: '请先登录' }, 401);
  if (!isSuperAdminUser(user, env)) {
    return json({ error: 'forbidden', message: '仅超级管理员可处理与回复工单' }, 403);
  }

  const existing = await env.DB.prepare('SELECT * FROM tickets WHERE id = ?').bind(ticketId).first();
  if (!existing) return json({ error: 'not_found', message: '工单不存在' }, 404);

  let body;
  try {
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength > 32768) {
      return json({ error: 'payload_too_large', message: '请求内容过大' }, 413);
    }
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return json({ error: 'invalid_json', message: 'JSON 格式无效' }, 400);
  }

  const nextStatus = typeof body?.status === 'string' && VALID_STATUSES.has(body.status) ? body.status : existing.status;
  let nextReply = existing.admin_reply || '';
  let repliedBy = existing.replied_by;
  let repliedAt = existing.replied_at;
  const now = nowIso();
  if (typeof body?.adminReply === 'string') {
    const trimmed = sanitizeUserText(body.adminReply);
    if ([...trimmed].length > 2000) {
      return json({ error: 'reply_too_long', message: '管理员回复不能超过 2000 字' }, 400);
    }
    nextReply = trimmed;
    if (trimmed) {
      repliedBy = user.nickname;
      repliedAt = now;
    } else {
      repliedBy = null;
      repliedAt = null;
    }
  }

  await env.DB.prepare(
    'UPDATE tickets SET status = ?, admin_reply = ?, replied_by = ?, replied_at = ?, updated_at = ? WHERE id = ?',
  ).bind(nextStatus, nextReply, repliedBy, repliedAt, now, ticketId).run();

  const updated = await env.DB.prepare('SELECT * FROM tickets WHERE id = ?').bind(ticketId).first();
  if (!updated) return json({ error: 'not_found', message: '工单不存在' }, 404);
  return json({ ok: true, ticket: formatTicketRow(updated, true) });
}

export async function handleDeleteTicket(request, env, ticketId) {
  const user = await resolveSessionUser(request, env);
  if (!user) return json({ error: 'unauthorized', message: '请先登录' }, 401);

  const existing = await env.DB.prepare('SELECT * FROM tickets WHERE id = ?').bind(ticketId).first();
  if (!existing) return json({ error: 'not_found', message: '工单不存在' }, 404);

  const isAdmin = isSuperAdminUser(user, env);
  if (!isAdmin && (existing.author_id !== user.id || existing.status !== 'open')) {
    return json({ error: 'forbidden', message: '仅本人可撤回待处理工单，或由管理员删除' }, 403);
  }

  let attachments = [];
  try { attachments = JSON.parse(existing.attachments_json || '[]'); } catch { attachments = []; }

  await env.DB.prepare('DELETE FROM tickets WHERE id = ?').bind(ticketId).run();

  // Clean up unreferenced ticket attachments from R2 & media_objects
  for (const att of attachments) {
    const key = typeof att?.key === 'string' ? att.key : '';
    if (!TICKET_MEDIA_KEY_RE.test(key)) continue;
    let stillUsed = null;
    try {
      stillUsed = await env.DB.prepare(
        'SELECT 1 FROM tickets WHERE attachments_json LIKE ? UNION ALL SELECT 1 FROM board_posts WHERE attachments_json LIKE ? LIMIT 1',
      ).bind(`%${key}%`, `%${key}%`).first();
    } catch {
      stillUsed = await env.DB.prepare('SELECT 1 FROM tickets WHERE attachments_json LIKE ? LIMIT 1')
        .bind(`%${key}%`).first();
    }
    if (!stillUsed) {
      let r2Deleted = !env.MEDIA;
      if (env.MEDIA) {
        try {
          await env.MEDIA.delete(key);
          r2Deleted = true;
        } catch (err) {
          console.error('[ticket] media delete failed:', key, err);
        }
      }
      if (r2Deleted) {
        try {
          await env.DB.prepare('DELETE FROM media_objects WHERE key = ?').bind(key).run();
        } catch (err) {
          console.error('[ticket] media index delete failed:', key, err);
        }
      }
    }
  }

  return json({ ok: true, id: ticketId });
}
