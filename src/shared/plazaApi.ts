// 青逝痕 Tenkinoko 制作
import type { WorkshopLineup } from '../desktop/lineupWorkshopModel';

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
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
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

export async function listCompComments(
  compId: string,
  token?: string | null,
  signal?: AbortSignal,
): Promise<{ ok: true; items: PlazaCommentItem[] }> {
  return requestJson(`/v1/comps/${encodeURIComponent(compId)}/comments`, { token, signal });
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
