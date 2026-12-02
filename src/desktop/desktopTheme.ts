// 青逝痕 Tenkinoko 制作

export type DesktopThemeId = 'endfield' | 'closure';

export const DESKTOP_THEME_STORAGE_KEY = 'prts-desktop-theme';
const THEME_CHANGE_EVENT = 'prts:desktop-theme-change';

export function normalizeDesktopTheme(raw: unknown): DesktopThemeId {
  return raw === 'endfield' ? 'endfield' : 'closure';
}

export function readDesktopTheme(): DesktopThemeId {
  if (typeof document !== 'undefined' && document.documentElement.dataset.theme) {
    return normalizeDesktopTheme(document.documentElement.dataset.theme);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(DESKTOP_THEME_STORAGE_KEY);
      if (saved === 'closure' || saved === 'endfield') return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'closure';
}

export function applyDesktopTheme(theme: DesktopThemeId): DesktopThemeId {
  const normalized = normalizeDesktopTheme(theme);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = normalized;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', normalized === 'closure' ? '#0b0d2c' : '#0b0c0e');
    }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DESKTOP_THEME_STORAGE_KEY, normalized);
    }
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: normalized }));
  }
  return normalized;
}

export function initDesktopTheme(): DesktopThemeId {
  const initial = readDesktopTheme();
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = initial;
  }
  return initial;
}

export function subscribeDesktopTheme(callback: (theme: DesktopThemeId) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onCustom = (event: Event) => {
    const next = normalizeDesktopTheme((event as CustomEvent).detail);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = next;
    }
    callback(next);
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== DESKTOP_THEME_STORAGE_KEY) return;
    const next = normalizeDesktopTheme(event.newValue);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = next;
    }
    callback(next);
  };
  window.addEventListener(THEME_CHANGE_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}
