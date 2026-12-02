// 青逝痕 Tenkinoko 制作
import { validLineup, type WorkshopLineup } from './lineupSchema';

export const PLAZA_API_BASE = (
  (typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_PLAZA_API_BASE)
  || 'https://api.arknightsprts.ggff.net'
).replace(/\/+$/, '');

export const PLAZA_WEB_ORIGIN = (
  (typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_PLAZA_WEB_ORIGIN)
  || 'https://plaza.prts325.top'
).replace(/\/+$/, '');

const AUTH_STORAGE_KEY = 'stronghold.plaza.auth.v1';

export interface PlazaUser {
  id: string;
  nickname: string;
  email: string;
  lastCommentAt?: string | null;
  isAdmin?: boolean;
}

export interface PlazaSession {
  token: string;
  expiresAt: string;
  user: PlazaUser;
}

export interface PlazaCompRecord {
  id: string;
  authorId: string | null;
  authorNickname: string;
  sourceKind: 'builtin' | 'plaza';
  seasonId: string;
  title: string;
  difficulty: '新手轮椅' | '进阶公式' | '高难上限';
  strategist: string;
  likeCount: number;
  commentCount: number;
  favoriteCount: number;
  warningFlag: boolean;
  createdAt: string;
  updatedAt: string;
  lineup: WorkshopLineup;
}

export interface PlazaSyncResponse {
  ok: true;
  serverTime: string;
  items: PlazaCompRecord[];
  deletedIds: string[];
  viewerVotes: {
    likedIds: string[];
    favoritedIds: string[];
  };
}

export interface PlazaCommentItem {
  id: string;
  compId: string;
  authorId: string | null;
  authorNickname: string;
  parentId: string | null;
  replyToNickname: string | null;
  content: string;
  likeCount: number;
  status: 'visible' | 'hidden' | 'deleted';
  isDeleted: boolean;
  isMine: boolean;
  viewerLiked: boolean;
  createdAt: string;
}

export class PlazaApiError extends Error {
  status: number;
  code: string;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, code: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'PlazaApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function loadStoredPlazaSession(): PlazaSession | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PlazaSession>;
    if (!parsed?.token || !parsed.user?.id || !parsed.user?.nickname) return null;
    if (parsed.expiresAt && Date.parse(parsed.expiresAt) <= Date.now()) {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      return null;
    }
    return parsed as PlazaSession;
  } catch {
    return null;
  }
}

export function saveStoredPlazaSession(session: PlazaSession | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!session) localStorage.removeItem(AUTH_STORAGE_KEY);
    else localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore quota errors
  }
}

async function requestJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
    baseUrl?: string;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const base = (options.baseUrl || PLAZA_API_BASE).replace(/\/+$/, '');
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  let resp: Response;
  try {
    resp = await fetch(`${base}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body,
      signal: options.signal,
    });
  } catch {
    throw new PlazaApiError('无法连接社区服务器，请检查网络或稍后重试', 0, 'network_error');
  }
  const data = (await resp.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    retryAfterSeconds?: number;
  };
  if (!resp.ok) {
    throw new PlazaApiError(
      data.message || `请求失败（HTTP ${resp.status}）`,
      resp.status,
      data.error || `http_${resp.status}`,
      typeof data.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined,
    );
  }
  return data as T;
}

type CreatedShareCode = { ok: true; code: string; shortCode: string; deduplicated?: boolean };
type ResolvedShareCode = { ok: true; code: string; shortCode: string; lineup: WorkshopLineup };
const resolvedShareCodes = new Map<string, ResolvedShareCode>();

export async function createCloudShareCode(lineup: WorkshopLineup, timeoutMs = 4500): Promise<CreatedShareCode> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const result = await requestJson<CreatedShareCode>('/v1/share-codes', {
      method: 'POST', body: { lineup }, signal: controller.signal,
    });
    if (!result.ok || !/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/.test(result.code) || result.shortCode !== 'PRTS#' + result.code) {
      throw new Error('服务器返回的阵容短分享码无效');
    }
    return result;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveCloudShareCode(code: string, signal?: AbortSignal): Promise<ResolvedShareCode> {
  const key = code.trim().toUpperCase().replace(/^PRTS#/, '');
  if (!/^[A-Z0-9]{6,16}$/.test(key)) throw new Error('阵容短分享码格式无效');
  const cached = resolvedShareCodes.get(key);
  if (cached) return structuredClone(cached);
  const data = await requestJson<ResolvedShareCode & { createdAt: string }>(`/v1/share-codes/${key}`, { signal });
  const lineup = { ...data.lineup, id: 'share-' + key, updatedAt: data.createdAt };
  if (!data.ok || data.code !== key || data.shortCode !== 'PRTS#' + key || !validLineup(lineup)) {
    throw new Error('分享码中的阵容数据校验未通过');
  }
  const result = { ok: true as const, code: key, shortCode: data.shortCode, lineup };
  resolvedShareCodes.set(key, result);
  return structuredClone(result);
}

export async function sendEmailCode(
  email: string,
  purpose: 'register' | 'reset',
  turnstileToken?: string,
): Promise<{ ok: true; expiresInSeconds: number }> {
  return requestJson('/v1/auth/email/send-code', {
    method: 'POST',
    body: { email, purpose, ...(turnstileToken ? { turnstileToken } : {}) },
  });
}

export async function registerAccount(input: {
  email: string;
  code: string;
  password: string;
  nickname: string;
}): Promise<PlazaSession> {
  const data = await requestJson<{ ok: true; token: string; expiresAt: string; user: PlazaUser }>('/v1/auth/register', {
    method: 'POST',
    body: input,
  });
  const session: PlazaSession = { token: data.token, expiresAt: data.expiresAt, user: data.user };
  saveStoredPlazaSession(session);
  return session;
}

export async function loginAccount(input: { email: string; password: string }): Promise<PlazaSession> {
  const data = await requestJson<{ ok: true; token: string; expiresAt: string; user: PlazaUser }>('/v1/auth/login', {
    method: 'POST',
    body: input,
  });
  const session: PlazaSession = { token: data.token, expiresAt: data.expiresAt, user: data.user };
  saveStoredPlazaSession(session);
  return session;
}

export async function resetPasswordAccount(input: {
  email: string;
  code: string;
  password: string;
}): Promise<{ token: string; expiresAt: string }> {
  return requestJson('/v1/auth/reset-password', {
    method: 'POST',
    body: input,
  });
}

export async function fetchMe(token: string): Promise<PlazaUser> {
  const data = await requestJson<{ ok: true; user: PlazaUser }>('/v1/auth/me', { token });
  return data.user;
}

export async function updateNickname(token: string, nickname: string): Promise<PlazaUser> {
  const data = await requestJson<{ ok: true; user: PlazaUser }>('/v1/auth/profile', {
    method: 'PUT',
    token,
    body: { nickname },
  });
  return data.user;
}

export async function logoutAccount(token: string): Promise<void> {
  try {
    await requestJson('/v1/auth/logout', { method: 'POST', token });
  } catch {
    // always clear local session
  } finally {
    saveStoredPlazaSession(null);
  }
}

export async function syncPlazaComps(
  options: { since?: string; season?: string; token?: string | null; signal?: AbortSignal } = {},
): Promise<PlazaSyncResponse> {
  const qs = new URLSearchParams();
  if (options.since) qs.set('since', options.since);
  if (options.season) qs.set('season', options.season);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson<PlazaSyncResponse>(`/v1/comps/sync${suffix}`, {
    token: options.token,
    signal: options.signal,
  });
}

export async function fetchPlazaCompDetail(
  compId: string,
  token?: string | null,
): Promise<{ item: PlazaCompRecord; viewerLiked: boolean; viewerFavorited: boolean }> {
  return requestJson(`/v1/comps/${encodeURIComponent(compId)}`, { token });
}

export async function publishPlazaComp(
  token: string,
  lineup: WorkshopLineup,
): Promise<{ item: PlazaCompRecord }> {
  return requestJson('/v1/comps', {
    method: 'POST',
    token,
    body: { lineup },
  });
}

export async function updatePlazaComp(
  token: string,
  compId: string,
  lineup: WorkshopLineup,
): Promise<{ item: PlazaCompRecord }> {
  return requestJson(`/v1/comps/${encodeURIComponent(compId)}`, {
    method: 'PUT',
    token,
    body: { lineup },
  });
}

export async function deletePlazaComp(token: string, compId: string): Promise<{ ok: true; id: string }> {
  return requestJson(`/v1/comps/${encodeURIComponent(compId)}`, {
    method: 'DELETE',
    token,
  });
}

export async function votePlazaComp(
  token: string,
  compId: string,
  kind: 'upvote' | 'favorite' | 'report',
): Promise<{ ok: true; kind: string; active: boolean; likeCount: number; favoriteCount: number; status: string }> {
  return requestJson(`/v1/comps/${encodeURIComponent(compId)}/vote`, {
    method: 'POST',
    token,
    body: { kind },
  });
}

type CommentList = { ok: true; items: PlazaCommentItem[] };
const commentCache = new Map<string, { items: PlazaCommentItem[]; savedAt: number }>();
const pendingComments = new Map<string, { request: Promise<CommentList>; signal?: AbortSignal }>();

function commentCacheKey(compId: string, token?: string | null): string {
  return `${compId}::${token ? token.slice(-12) : 'anon'}`;
}

export function getCachedCompComments(compId: string, token?: string | null): { items: PlazaCommentItem[]; fresh: boolean } | null {
  const cached = commentCache.get(commentCacheKey(compId, token));
  return cached ? { items: cached.items, fresh: Date.now() - cached.savedAt < 60_000 } : null;
}

export function setCachedCompComments(compId: string, items: PlazaCommentItem[], token?: string | null): void {
  const key = commentCacheKey(compId, token);
  pendingComments.delete(key);
  commentCache.set(key, { items, savedAt: Date.now() });
}

export function prefetchCompComments(compId: string, token?: string | null): void {
  const pending = pendingComments.get(commentCacheKey(compId, token));
  if (!compId || (pending && !pending.signal?.aborted) || getCachedCompComments(compId, token)?.fresh) return;
  void listCompComments(compId, token).catch(() => {});
}

export async function listCompComments(
  compId: string,
  token?: string | null,
  signal?: AbortSignal,
): Promise<CommentList> {
  const key = commentCacheKey(compId, token);
  const pending = pendingComments.get(key);
  signal?.throwIfAborted();
  if (pending && (!pending.signal || pending.signal === signal)) {
    const result = await pending.request;
    signal?.throwIfAborted();
    return result;
  }
  const request = requestJson<CommentList>(`/v1/comps/${encodeURIComponent(compId)}/comments`, { token, signal });
  pendingComments.set(key, { request, signal });
  try {
    const result = await request;
    if (pendingComments.get(key)?.request === request) setCachedCompComments(compId, result.items, token);
    return result;
  } finally {
    if (pendingComments.get(key)?.request === request) pendingComments.delete(key);
  }
}

export async function createCompComment(
  token: string,
  compId: string,
  content: string,
  parentId?: string | null,
): Promise<{ ok: true; item: PlazaCommentItem }> {
  return requestJson(`/v1/comps/${encodeURIComponent(compId)}/comments`, {
    method: 'POST',
    token,
    body: { content, ...(parentId ? { parentId } : {}) },
  });
}

export async function deleteCompComment(
  token: string,
  commentId: string,
): Promise<{ ok: true; id: string; softDeleted: boolean }> {
  return requestJson(`/v1/comments/${encodeURIComponent(commentId)}`, {
    method: 'DELETE',
    token,
  });
}

export async function voteCompComment(
  token: string,
  commentId: string,
  kind: 'upvote' | 'report',
): Promise<{ ok: true; kind: string; active: boolean; likeCount: number; status: string }> {
  return requestJson(`/v1/comments/${encodeURIComponent(commentId)}/vote`, {
    method: 'POST',
    token,
    body: { kind },
  });
}

const MAX_UPLOAD_MEDIA_BYTES = 300 * 1024;

export async function compressDataUrlToUploadBlob(dataUrl: string): Promise<Blob> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    const resp = await fetch(dataUrl);
    return resp.blob();
  }
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('无法解码自定义攻略图'));
    el.src = dataUrl;
  });

  const maxSideCandidates = [1440, 1200, 960, 760];
  const qualityCandidates = [0.84, 0.72, 0.58, 0.45];

  for (const maxSide of maxSideCandidates) {
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.drawImage(img, 0, 0, width, height);

    for (const quality of qualityCandidates) {
      const blob = await new Promise<Blob | null>(resolve =>
        canvas.toBlob(b => resolve(b), 'image/webp', quality),
      );
      if (blob && blob.size > 0 && blob.size <= MAX_UPLOAD_MEDIA_BYTES) {
        return blob;
      }
    }
  }
  throw new PlazaApiError('自定义攻略图压缩后仍超过 300 KB，请换用更小分辨率图片', 413, 'media_too_large');
}

export async function uploadPlazaMediaBlob(
  token: string,
  blob: Blob,
): Promise<{ ok: true; key: string; url: string; size?: number; deduplicated?: boolean }> {
  if (blob.size <= 0 || blob.size > MAX_UPLOAD_MEDIA_BYTES) {
    throw new PlazaApiError('图片压缩后不能超过 300 KB', 413, 'media_too_large');
  }
  let resp: Response;
  try {
    resp = await fetch(`${PLAZA_API_BASE}/v1/media`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': blob.type || 'image/webp',
      },
      body: blob,
    });
  } catch {
    throw new PlazaApiError('上传图片时无法连接服务器，请检查网络', 0, 'network_error');
  }
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    key?: string;
    url?: string;
    size?: number;
    deduplicated?: boolean;
    error?: string;
    message?: string;
  };
  if (!resp.ok || !data.url || !data.key) {
    throw new PlazaApiError(data.message || `图片上传失败（HTTP ${resp.status}）`, resp.status, data.error || 'upload_failed');
  }
  return { ok: true, key: data.key, url: data.url, size: data.size, deduplicated: data.deduplicated };
}

/* ==================== FEEDBACK & BUG TICKETS API ==================== */
export type TicketCategory = 'bug' | 'suggestion' | 'data' | 'other';
export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface TicketAttachment {
  key: string;
  url: string;
  kind: 'image' | 'video';
  contentType: string;
  size: number;
  name: string;
}

export interface FeedbackTicket {
  id: string;
  authorId: string;
  authorNickname: string;
  authorEmail?: string;
  category: TicketCategory;
  title: string;
  description: string;
  clientMeta: Record<string, string>;
  attachments: TicketAttachment[];
  status: TicketStatus;
  adminReply: string;
  repliedBy: string | null;
  repliedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const MAX_TICKET_IMAGE_UPLOAD_BYTES = 1800 * 1024;
const MAX_TICKET_VIDEO_UPLOAD_BYTES = 20 * 1024 * 1024;

export async function compressTicketImageFile(file: File): Promise<Blob> {
  if (file.size <= 500 * 1024 && (file.type === 'image/webp' || file.type === 'image/png' || file.type === 'image/jpeg')) {
    return file;
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return file;
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法读取该截图文件'));
      el.src = objectUrl;
    });
    const maxSides = [1920, 1440, 1080];
    const qualities = [0.86, 0.74, 0.6];
    for (const maxSide of maxSides) {
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.drawImage(img, 0, 0, width, height);
      for (const quality of qualities) {
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(b => resolve(b), 'image/webp', quality));
        if (blob && blob.size > 0 && blob.size <= MAX_TICKET_IMAGE_UPLOAD_BYTES) {
          return blob;
        }
      }
    }
    if (file.size <= MAX_TICKET_IMAGE_UPLOAD_BYTES) return file;
    throw new PlazaApiError('截图压缩后仍超过 2 MB，请裁剪后重试', 413, 'media_too_large');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadTicketMediaFile(
  token: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<TicketAttachment> {
  const isVideo = file.type === 'video/mp4' || file.type === 'video/webm' || /\.(mp4|webm)$/i.test(file.name);
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);
  if (!isVideo && !isImage) {
    throw new PlazaApiError('仅支持 PNG / JPEG / WebP 截图，或 MP4 / WebM 视频', 400, 'invalid_media_format');
  }
  const payload: Blob = isImage ? await compressTicketImageFile(file) : file;
  if (isVideo && payload.size > MAX_TICKET_VIDEO_UPLOAD_BYTES) {
    throw new PlazaApiError('单个视频大小不能超过 20 MB，建议剪辑至 30 秒内后上传', 413, 'media_too_large');
  }
  if (isImage && payload.size > MAX_TICKET_IMAGE_UPLOAD_BYTES) {
    throw new PlazaApiError('单张截图大小不能超过 2 MB', 413, 'media_too_large');
  }

  const contentType = isVideo
    ? (file.type || (file.name.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4'))
    : (payload.type || 'image/webp');

  const data = await new Promise<{
    ok?: boolean;
    key?: string;
    url?: string;
    kind?: 'image' | 'video';
    contentType?: string;
    size?: number;
    error?: string;
    message?: string;
  }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${PLAZA_API_BASE}/v1/tickets/media`, true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.max(1, Math.min(99, Math.round((ev.loaded / ev.total) * 100))));
      }
    };
    xhr.onload = () => {
      onProgress?.(100);
      let parsed: Record<string, unknown> = {};
      try { parsed = JSON.parse(xhr.responseText || '{}'); } catch {}
      if (xhr.status >= 200 && xhr.status < 300 && parsed.key && parsed.url) {
        resolve(parsed as never);
      } else {
        reject(new PlazaApiError(
          String(parsed.message || `附件上传失败（HTTP ${xhr.status}）`),
          xhr.status,
          String(parsed.error || 'upload_failed'),
        ));
      }
    };
    xhr.onerror = () => reject(new PlazaApiError('上传附件时无法连接服务器，请检查网络', 0, 'network_error'));
    xhr.send(payload);
  });

  return {
    key: data.key!,
    url: data.url!,
    kind: data.kind || (isVideo ? 'video' : 'image'),
    contentType: data.contentType || contentType,
    size: Number(data.size || payload.size),
    name: file.name || data.key!,
  };
}

export async function createFeedbackTicket(
  token: string,
  payload: {
    category: TicketCategory;
    title: string;
    description: string;
    attachments: Array<{ key: string; name: string }>;
    clientMeta?: Record<string, string>;
  },
): Promise<{ ok: true; ticket: FeedbackTicket }> {
  return requestJson('/v1/tickets', {
    method: 'POST',
    token,
    body: payload,
  });
}

export async function fetchFeedbackTickets(
  token: string,
  options?: { scope?: 'mine' | 'all'; status?: TicketStatus | ''; category?: TicketCategory | '' },
): Promise<{ ok: true; isAdmin: boolean; scope: 'mine' | 'all'; openCount: number; tickets: FeedbackTicket[] }> {
  const qs = new URLSearchParams();
  if (options?.scope) qs.set('scope', options.scope);
  if (options?.status) qs.set('status', options.status);
  if (options?.category) qs.set('category', options.category);
  const query = qs.toString();
  return requestJson(`/v1/tickets${query ? `?${query}` : ''}`, { token });
}

export async function updateFeedbackTicket(
  token: string,
  ticketId: string,
  patch: { status?: TicketStatus; adminReply?: string },
): Promise<{ ok: true; ticket: FeedbackTicket }> {
  return requestJson(`/v1/tickets/${encodeURIComponent(ticketId)}`, {
    method: 'PATCH',
    token,
    body: patch,
  });
}

export async function deleteFeedbackTicket(
  token: string,
  ticketId: string,
): Promise<{ ok: true; id: string }> {
  return requestJson(`/v1/tickets/${encodeURIComponent(ticketId)}`, {
    method: 'DELETE',
    token,
  });
}
