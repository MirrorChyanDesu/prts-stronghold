// 青逝痕 Tenkinoko 制作

export const PRIMARY_API_BASE = 'https://api.prts325.top';
export const FALLBACK_API_BASE = 'https://api.arknightsprts.ggff.net';
export const PLAZA_WEB_DEFAULT_ORIGIN = 'https://plaza.prts325.top';

export const PRIMARY_CDN_MEDIA_PREFIX = 'https://cdn.prts325.top/media/';
export const FALLBACK_API_MEDIA_PREFIX = 'https://api.prts325.top/media/';
export const LEGACY_CDN_MEDIA_PREFIX = 'https://cdn.arknightsprts.ggff.net/media/';
export const LEGACY_API_MEDIA_PREFIX = 'https://api.arknightsprts.ggff.net/media/';

export const OFFICIAL_MEDIA_PREFIXES = [
  PRIMARY_CDN_MEDIA_PREFIX,
  FALLBACK_API_MEDIA_PREFIX,
  LEGACY_CDN_MEDIA_PREFIX,
  LEGACY_API_MEDIA_PREFIX,
] as const;

export function isLegacyAndroidLocalShell(): boolean {
  if (typeof window === 'undefined' || window.location?.hostname !== 'app.prts.local') return false;
  const bridge = (window as unknown as { PRTSUpdate?: { supportsHost?: (host: string) => boolean } }).PRTSUpdate;
  return typeof bridge?.supportsHost !== 'function' || !bridge.supportsHost('api.prts325.top');
}

export function extractOfficialMediaKey(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  for (const prefix of OFFICIAL_MEDIA_PREFIXES) {
    if (trimmed.startsWith(prefix)) {
      const key = trimmed.slice(prefix.length);
      return key.length > 0 ? key : null;
    }
  }
  return null;
}

export function isOfficialMediaUrl(url: string | null | undefined): boolean {
  return extractOfficialMediaKey(url) !== null;
}

export function resolveMediaUrlCandidates(url: string | null | undefined): string[] {
  if (typeof url !== 'string') return [];
  const trimmed = url.trim();
  if (!trimmed) return [];
  const key = extractOfficialMediaKey(trimmed);
  if (!key) return [trimmed];
  // 兼容已安装的 v3.0.0 安卓底壳：其 WebView CSP 仅放行 ggff.net
  if (isLegacyAndroidLocalShell()) {
    return [`${LEGACY_CDN_MEDIA_PREFIX}${key}`, `${LEGACY_API_MEDIA_PREFIX}${key}`];
  }
  return [
    `${PRIMARY_CDN_MEDIA_PREFIX}${key}`,
    `${FALLBACK_API_MEDIA_PREFIX}${key}`,
    `${LEGACY_CDN_MEDIA_PREFIX}${key}`,
  ];
}

export function resolvePreferredMediaUrl(url: string | null | undefined): string {
  if (typeof url !== 'string') return '';
  const candidates = resolveMediaUrlCandidates(url);
  return candidates[0] ?? url.trim();
}

export function nextFallbackMediaUrl(
  currentUrl: string | null | undefined,
  originalUrl?: string | null,
): string | null {
  const candidates = resolveMediaUrlCandidates(originalUrl || currentUrl);
  if (candidates.length <= 1) return null;
  const current = (currentUrl ?? '').trim();
  const idx = candidates.indexOf(current);
  if (idx >= 0) {
    return candidates[idx + 1] ?? null;
  }
  return candidates.find(candidate => candidate !== current) ?? null;
}

export function advanceMediaElementFallback(
  element: HTMLImageElement | HTMLVideoElement,
  originalUrl?: string | null,
): boolean {
  const currentSrc = element.getAttribute('src') || element.currentSrc || element.src || '';
  const nextUrl = nextFallbackMediaUrl(currentSrc, originalUrl || currentSrc);
  if (!nextUrl || nextUrl === currentSrc) return false;
  element.src = nextUrl;
  if ('load' in element && typeof element.load === 'function') {
    element.load();
  }
  return true;
}
