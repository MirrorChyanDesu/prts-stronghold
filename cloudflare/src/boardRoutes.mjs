import { sanitizeUserText, validateCleanText } from '../../src/shared/blockedWords.mjs';
import { randomToken } from './cryptoAuth.mjs';
import { isSuperAdminUser, resolveSessionUser } from './plazaRoutes.mjs';

const PRIMARY_CDN_MEDIA_ORIGIN = 'https://cdn.prts325.top/media/';
const BOARD_MEDIA_KEY_RE = /^tk-([a-f0-9]{64})\.(webp|png|jpg)$/;
const VALID_CATEGORIES = new Set(['chat', 'suggest', 'bug']);
const VALID_STATUSES = new Set(['', 'open', 'wip', 'done', 'closed']);
const CORS = { 'Access-Control-Allow-Origin': '*' };

function json(body, status = 200) {
  return Response.json(body, { status, headers: CORS });
}

async function readBody(request) {
  try {
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength > 32 * 1024) return json({ error: 'payload_too_large', message: '留言内容过大' }, 413);
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return json({ error: 'invalid_json', message: 'JSON 格式无效' }, 400);
  }
}

function formatBoardPostRow(row, viewerVoted = false) {
  const attachments = JSON.parse(row.attachments_json);
  const clientMeta = JSON.parse(row.client_meta_json);
  return {
    id: row.id,
    authorId: row.author_id,
    authorNickname: row.author_nickname,
    category: row.category,
    title: row.title,
    content: row.content || '',
    attachments: Array.isArray(attachments) ? attachments : [],
    clientMeta,
    pinned: Boolean(row.pinned),
    status: row.status || '',
    adminReply: row.admin_reply || '',
    repliedBy: row.replied_by || null,
    repliedAt: row.replied_at || null,
    voteCount: Number(row.vote_count || 0),
    commentCount: Number(row.comment_count || 0),
    viewerVoted: Boolean(viewerVoted),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function formatBoardCommentRow(row) {
  return {
    id: row.id,
    postId: row.post_id,
    authorId: row.author_id,
    authorNickname: row.author_nickname,
    isAdmin: Boolean(row.is_admin),
    content: row.content,
    createdAt: row.created_at,
  };
}

function utcDay() {
  return new Date().toISOString().slice(0, 10);
}

async function dailyCount(env, actor, day) {
  const row = await env.DB.prepare('SELECT count FROM rate_limits WHERE actor_id = ? AND bucket = ?')
    .bind(actor, day).first();
  return Number(row?.count || 0);
}

function incrementDaily(env, actor, day) {
  return env.DB.prepare(`INSERT INTO rate_limits (actor_id, bucket, count) VALUES (?, ?, 1)
    ON CONFLICT(actor_id, bucket) DO UPDATE SET count = count + 1`).bind(actor, day);
}

function findPost(env, postId) {
  return env.DB.prepare('SELECT * FROM board_posts WHERE id = ?').bind(postId).first();
}

function findVote(env, postId, userId) {
  return env.DB.prepare('SELECT 1 FROM board_votes WHERE post_id = ? AND user_id = ?').bind(postId, userId).first();
}

export async function handleListBoardPosts(request, url, env) {
  const user = await resolveSessionUser(request, env);
  const isAdmin = isSuperAdminUser(user, env);
  const category = url.searchParams.get('category');
  const q = (url.searchParams.get('q') || '').trim().slice(0, 40);
  const filters = [];
  const params = [];
  if (VALID_CATEGORIES.has(category)) {
    filters.push('category = ?');
    params.push(category);
  }
  if (q) {
    const pattern = '%' + q.replace(/[%_\\]/g, '\\$&') + '%';
    filters.push("(title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' OR author_nickname LIKE ? ESCAPE '\\')");
    params.push(pattern, pattern, pattern);
  }
  const where = filters.length ? 'WHERE ' + filters.join(' AND ') : '';
  const order = url.searchParams.get('sort') === 'votes'
    ? 'pinned DESC, vote_count DESC, created_at DESC, id DESC'
    : 'pinned DESC, created_at DESC, id DESC';
  const limit = Math.max(1, Math.min(80, Number(url.searchParams.get('limit') || 40) || 40));
  const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);
  const { results: rows } = await env.DB.prepare(`SELECT * FROM board_posts ${where} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .bind(...params, limit, offset).all();
  const totalRow = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM board_posts ${where}`).bind(...params).first();
  const counts = { all: 0, chat: 0, suggest: 0, bug: 0 };
  const groups = await env.DB.prepare('SELECT category, COUNT(*) AS cnt FROM board_posts GROUP BY category').all();
  for (const group of groups.results) {
    counts[group.category] = Number(group.cnt);
    counts.all += Number(group.cnt);
  }
  const votedIds = new Set();
  if (user && rows.length) {
    const ids = rows.map(row => row.id);
    const placeholders = ids.map(() => '?').join(', ');
    const votes = await env.DB.prepare(`SELECT post_id FROM board_votes WHERE user_id = ? AND post_id IN (${placeholders})`)
      .bind(user.id, ...ids).all();
    for (const vote of votes.results) votedIds.add(vote.post_id);
  }
  const posts = rows.map(row => formatBoardPostRow(row, votedIds.has(row.id)));
  return json({ ok: true, isAdmin, counts, total: Number(totalRow.cnt), posts });
}

export async function handleCreateBoardPost(request, env) {
  const user = await resolveSessionUser(request, env);
  if (!user) return json({ error: 'unauthorized', message: '请先登录' }, 401);
  if (user.status === 'banned') return json({ error: 'user_banned', message: '账号已被封禁' }, 403);
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const category = body?.category;
  if (!VALID_CATEGORIES.has(category)) return json({ error: 'invalid_category', message: '请选择有效的留言分类' }, 400);
  const title = validateCleanText(body?.title, { minLen: 2, maxLen: 80, field: '留言标题' });
  if (!title.ok) return json({ error: 'invalid_title', message: title.error }, 400);
  let content = '';
  if (typeof body.content === 'string' && body.content.trim().length > 0) {
    const checked = validateCleanText(body.content, { minLen: 1, maxLen: 2000, field: '补充说明' });
    if (!checked.ok) return json({ error: 'invalid_content', message: checked.error }, 400);
    content = checked.value;
  }
  const rawAttachments = body.attachments ?? [];
  if (!Array.isArray(rawAttachments)) return json({ error: 'invalid_attachment', message: '附件格式无效' }, 400);
  if (category === 'chat' && rawAttachments.length) {
    return json({ error: 'chat_no_attachments', message: '畅所欲言仅支持纯文字，如需附图请切换至优化建议或 Bug 反馈' }, 400);
  }
  if (rawAttachments.length > 2) return json({ error: 'too_many_attachments', message: '最多附带 2 张截图' }, 400);
  const attachments = [];
  const seenKeys = new Set();
  for (const item of rawAttachments) {
    const key = item?.key;
    if (typeof key !== 'string' || !BOARD_MEDIA_KEY_RE.test(key) || seenKeys.has(key)) {
      return json({ error: 'invalid_attachment', message: '附件标识无效或重复' }, 400);
    }
    seenKeys.add(key);
    const mediaRow = await env.DB.prepare('SELECT key, size_bytes, content_type FROM media_objects WHERE key = ?').bind(key).first();
    if (!mediaRow) return json({ error: 'attachment_not_found', message: '附件尚未完成上传' }, 400);
    if (!String(mediaRow.content_type || '').startsWith('image/')) return json({ error: 'invalid_attachment', message: '仅支持截图' }, 400);
    attachments.push({
      key: mediaRow.key, url: PRIMARY_CDN_MEDIA_ORIGIN + mediaRow.key, kind: 'image',
      contentType: mediaRow.content_type, size: Number(mediaRow.size_bytes),
      name: typeof item.name === 'string' ? item.name.trim().slice(0, 80) : mediaRow.key,
    });
  }
  const isAdmin = isSuperAdminUser(user, env);
  const actor = 'board_post:' + user.id;
  const day = utcDay();
  if (!isAdmin) {
    const last = await env.DB.prepare('SELECT created_at FROM board_posts WHERE author_id = ? ORDER BY created_at DESC LIMIT 1')
      .bind(user.id).first();
    if (last && Date.now() - Date.parse(last.created_at) < Number(env.BOARD_POST_COOLDOWN_MS ?? 45000)) {
      return json({ error: 'post_cooldown', message: '发帖太频繁，请稍候片刻再试' }, 429);
    }
    if (await dailyCount(env, actor, day) >= Number(env.MAX_DAILY_BOARD_POSTS || 10)) {
      return json({ error: 'board_daily_limit', message: '今日公开留言次数已达上限（10 条），请明天再试' }, 429);
    }
  }
  const id = 'bp-' + randomToken('').slice(0, 12);
  const now = new Date().toISOString();
  const meta = body.clientMeta && typeof body.clientMeta === 'object' && !Array.isArray(body.clientMeta)
    ? Object.fromEntries(Object.entries(body.clientMeta).filter(([, value]) => typeof value === 'string')) : {};
  const insert = env.DB.prepare(`INSERT INTO board_posts
    (id, author_id, author_nickname, category, title, content, attachments_json, client_meta_json, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, user.id, user.nickname, category, title.value, content,
    JSON.stringify(attachments), JSON.stringify(meta), category === 'chat' ? '' : 'open', now, now);
  if (isAdmin) await insert.run();
  else await env.DB.batch([insert, incrementDaily(env, actor, day)]);
  return json({ ok: true, post: formatBoardPostRow(await findPost(env, id), false) }, 201);
}

export async function handleToggleBoardVote(request, env, postId) {
  const user = await resolveSessionUser(request, env);
  if (!user) return json({ error: 'unauthorized', message: '请先登录' }, 401);
  if (user.status === 'banned') return json({ error: 'user_banned', message: '账号已被封禁' }, 403);
  if (!await findPost(env, postId)) return json({ error: 'not_found', message: '留言不存在' }, 404);
  const voted = !await findVote(env, postId, user.id);
  if (voted) {
    await env.DB.prepare('INSERT INTO board_votes (post_id, user_id, created_at) VALUES (?, ?, ?)')
      .bind(postId, user.id, new Date().toISOString()).run();
  } else {
    await env.DB.prepare('DELETE FROM board_votes WHERE post_id = ? AND user_id = ?').bind(postId, user.id).run();
  }
  const cntRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM board_votes WHERE post_id = ?').bind(postId).first();
  const voteCount = Number(cntRow?.cnt || 0);
  await env.DB.prepare('UPDATE board_posts SET vote_count = ? WHERE id = ?').bind(voteCount, postId).run();
  return json({ ok: true, postId, voted, voteCount });
}

export async function handleListBoardComments(request, env, postId) {
  if (!await findPost(env, postId)) return json({ error: 'not_found', message: '留言不存在' }, 404);
  const { results } = await env.DB.prepare('SELECT * FROM board_comments WHERE post_id = ? ORDER BY created_at ASC, id ASC LIMIT 100')
    .bind(postId).all();
  return json({ ok: true, postId, comments: results.map(formatBoardCommentRow) });
}

async function refreshCommentCount(env, postId) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM board_comments WHERE post_id = ?').bind(postId).first();
  const count = Number(row.cnt);
  await env.DB.prepare('UPDATE board_posts SET comment_count = ? WHERE id = ?').bind(count, postId).run();
  return count;
}

export async function handleCreateBoardComment(request, env, postId) {
  const user = await resolveSessionUser(request, env);
  if (!user) return json({ error: 'unauthorized', message: '请先登录' }, 401);
  if (user.status === 'banned') return json({ error: 'user_banned', message: '账号已被封禁' }, 403);
  const existing = await findPost(env, postId);
  if (!existing) return json({ error: 'not_found', message: '留言不存在' }, 404);
  const isAdmin = isSuperAdminUser(user, env);
  if (existing.status === 'closed' && !isAdmin) return json({ error: 'post_closed', message: '该帖已锁定关闭回复' }, 403);
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const content = validateCleanText(body?.content, { minLen: 1, maxLen: 500, field: '回复内容' });
  if (!content.ok) return json({ error: 'invalid_content', message: content.error }, 400);
  const actor = 'board_comment:' + user.id;
  const day = utcDay();
  if (!isAdmin) {
    const last = await env.DB.prepare('SELECT created_at FROM board_comments WHERE author_id = ? ORDER BY created_at DESC LIMIT 1')
      .bind(user.id).first();
    if (last && Date.now() - Date.parse(last.created_at) < Number(env.BOARD_COMMENT_COOLDOWN_MS ?? 15000)) {
      return json({ error: 'comment_cooldown', message: '回复太频繁，请稍候片刻再试' }, 429);
    }
    if (await dailyCount(env, actor, day) >= Number(env.MAX_DAILY_BOARD_COMMENTS || 30)) {
      return json({ error: 'comment_daily_limit', message: '今日回复次数已达上限，请明天再试' }, 429);
    }
  }
  const id = 'bc-' + randomToken('').slice(0, 12);
  const insert = env.DB.prepare(`INSERT INTO board_comments (id, post_id, author_id, author_nickname, is_admin, content, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(id, postId, user.id, user.nickname, isAdmin ? 1 : 0, content.value, new Date().toISOString());
  if (isAdmin) await insert.run();
  else await env.DB.batch([insert, incrementDaily(env, actor, day)]);
  const commentCount = await refreshCommentCount(env, postId);
  const created = await env.DB.prepare('SELECT * FROM board_comments WHERE id = ?').bind(id).first();
  return json({ ok: true, comment: formatBoardCommentRow(created), commentCount }, 201);
}

export async function handleDeleteBoardComment(request, env, commentId) {
  const user = await resolveSessionUser(request, env);
  if (!user) return json({ error: 'unauthorized', message: '请先登录' }, 401);
  const existing = await env.DB.prepare('SELECT * FROM board_comments WHERE id = ?').bind(commentId).first();
  if (!existing) return json({ error: 'not_found', message: '回复不存在' }, 404);
  if (existing.author_id !== user.id && !isSuperAdminUser(user, env)) return json({ error: 'forbidden', message: '无权删除该回复' }, 403);
  await env.DB.prepare('DELETE FROM board_comments WHERE id = ?').bind(commentId).run();
  const commentCount = await refreshCommentCount(env, existing.post_id);
  return json({ ok: true, id: commentId, postId: existing.post_id, commentCount });
}

export async function handleUpdateBoardPost(request, env, postId) {
  const user = await resolveSessionUser(request, env);
  if (!user) return json({ error: 'unauthorized', message: '请先登录' }, 401);
  if (!isSuperAdminUser(user, env)) return json({ error: 'forbidden', message: '仅超级管理员可处理留言' }, 403);
  const existing = await findPost(env, postId);
  if (!existing) return json({ error: 'not_found', message: '留言不存在' }, 404);
  const body = await readBody(request);
  if (body instanceof Response) return body;
  if (body?.pinned === undefined && body?.status === undefined && body?.adminReply === undefined) {
    return json({ error: 'empty_patch', message: '请指定要更新的字段' }, 400);
  }
  if (body.status !== undefined && !VALID_STATUSES.has(body.status)) return json({ error: 'invalid_status', message: '状态无效' }, 400);
  const now = new Date().toISOString();
  const pinned = typeof body.pinned === 'boolean' ? Number(body.pinned) : existing.pinned;
  let reply = existing.admin_reply;
  let repliedBy = existing.replied_by;
  let repliedAt = existing.replied_at;
  if (body.adminReply !== undefined) {
    if (typeof body.adminReply !== 'string') return json({ error: 'invalid_reply', message: '管理员回复须为文字' }, 400);
    reply = sanitizeUserText(body.adminReply).trim();
    if ([...reply].length > 2000) return json({ error: 'reply_too_long', message: '管理员回复不能超过 2000 字' }, 400);
    repliedBy = reply ? user.nickname : null;
    repliedAt = reply ? now : null;
  }
  await env.DB.prepare('UPDATE board_posts SET pinned = ?, status = ?, admin_reply = ?, replied_by = ?, replied_at = ?, updated_at = ? WHERE id = ?')
    .bind(pinned, body.status ?? existing.status, reply, repliedBy, repliedAt, now, postId).run();
  const updated = await findPost(env, postId);
  return json({ ok: true, post: formatBoardPostRow(updated, await findVote(env, postId, user.id)) });
}

export async function handleDeleteBoardPost(request, env, postId) {
  const user = await resolveSessionUser(request, env);
  if (!user) return json({ error: 'unauthorized', message: '请先登录' }, 401);
  const existing = await findPost(env, postId);
  if (!existing) return json({ error: 'not_found', message: '留言不存在' }, 404);
  if (!isSuperAdminUser(user, env) && (existing.author_id !== user.id || Number(existing.pinned) !== 0)) {
    return json({ error: 'forbidden', message: '无权删除该留言' }, 403);
  }
  await env.DB.prepare('DELETE FROM board_posts WHERE id = ?').bind(postId).run();
  for (const { key } of JSON.parse(existing.attachments_json)) {
    if (!BOARD_MEDIA_KEY_RE.test(key)) continue;
    const stillUsed = await env.DB.prepare(`SELECT 1 AS used FROM tickets WHERE attachments_json LIKE ?
      UNION ALL SELECT 1 AS used FROM board_posts WHERE attachments_json LIKE ? LIMIT 1`)
      .bind(`%${key}%`, `%${key}%`).first();
    if (!stillUsed) {
      await env.MEDIA?.delete(key);
      await env.DB.prepare('DELETE FROM media_objects WHERE key = ?').bind(key).run();
    }
  }
  return json({ ok: true, id: postId });
}
