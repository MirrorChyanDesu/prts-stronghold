// 青逝痕 Tenkinoko 制作

import { useEffect, useState } from 'react';
import {
  DEFAULT_TERMINAL_THEME,
  getTerminalThemeMeta,
  isTerminalThemeId,
  normalizeTerminalTheme,
  type TerminalThemeId,
} from '../shared/terminalThemes';

export {
  TERMINAL_THEMES,
  getTerminalThemeMeta,
  nextTerminalTheme,
  type TerminalThemeId,
  type TerminalThemeMeta,
} from '../shared/terminalThemes';

export type DesktopThemeId = TerminalThemeId;

export const DESKTOP_THEME_STORAGE_KEY = 'prts-desktop-theme';
const THEME_CHANGE_EVENT = 'prts:desktop-theme-change';

export function normalizeDesktopTheme(raw: unknown): DesktopThemeId {
  return normalizeTerminalTheme(raw);
}

export function readDesktopTheme(): DesktopThemeId {
  if (typeof document !== 'undefined' && document.documentElement.dataset.theme) {
    return normalizeDesktopTheme(document.documentElement.dataset.theme);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(DESKTOP_THEME_STORAGE_KEY);
      if (isTerminalThemeId(saved)) return saved;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_TERMINAL_THEME;
}

function syncNativeWindowTheme(theme: DesktopThemeId): void {
  if (typeof window === 'undefined') return;
  const ctrl = window.electronAPI?.windowControls;
  if (typeof document !== 'undefined') {
    if (ctrl?.mergedTitleBar) {
      document.documentElement.dataset.mergedTitlebar = '1';
    } else {
      delete document.documentElement.dataset.mergedTitlebar;
    }
  }
  if (ctrl?.setTheme) {
    void ctrl.setTheme({
      backgroundColor: getTerminalThemeMeta(theme).metaThemeColor,
    }).catch(() => {});
  }
}

export function applyDesktopTheme(theme: DesktopThemeId): DesktopThemeId {
  const normalized = normalizeDesktopTheme(theme);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = normalized;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    metaTheme?.setAttribute('content', getTerminalThemeMeta(normalized).metaThemeColor);
  }
  syncNativeWindowTheme(normalized);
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
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    metaTheme?.setAttribute('content', getTerminalThemeMeta(initial).metaThemeColor);
  }
  syncNativeWindowTheme(initial);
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

export function useDesktopTheme(): DesktopThemeId {
  const [theme, setTheme] = useState<DesktopThemeId>(() => readDesktopTheme());
  useEffect(() => {
    setTheme(readDesktopTheme());
    return subscribeDesktopTheme(setTheme);
  }, []);
  return theme;
}
