export type TerminalThemeId = 'closure' | 'protocol' | 'ursus' | 'endfield';

export interface TerminalThemeMeta {
  id: TerminalThemeId;
  label: string;
  shortLabel: string;
  fullTitle: string;
  subtitle: string;
  metaThemeColor: string;
  swatchClass: string;
}

export const DEFAULT_TERMINAL_THEME: TerminalThemeId = 'closure';

export const TERMINAL_THEMES: readonly TerminalThemeMeta[] = [
  {
    id: 'protocol',
    label: '卫戍终端',
    shortLabel: '卫戍',
    fullTitle: '卫戍协议终端',
    subtitle: '一切模拟都从此开始。',
    metaThemeColor: '#091214',
    swatchClass: 'is-protocol-dot',
  },
  {
    id: 'ursus',
    label: '乌萨斯齐心团',
    shortLabel: '乌萨斯',
    fullTitle: '乌萨斯齐心团',
    subtitle: '卫戍协议模拟中的乌萨斯工人团体，每个人都是大嗓门。',
    metaThemeColor: '#14100d',
    swatchClass: 'is-ursus-dot',
  },
  {
    id: 'closure',
    label: '可露希尔',
    shortLabel: '可露希尔',
    fullTitle: '“全能的”可露希尔',
    subtitle: '管理着整个卫戍协议模拟系统的罗德岛大开发者。',
    metaThemeColor: '#0b0d2c',
    swatchClass: 'is-closure-dot',
  },
  {
    id: 'endfield',
    label: '工业黑金',
    shortLabel: '黑金',
    fullTitle: '工业黑金',
    subtitle: '高对比黑金战术工程界面。',
    metaThemeColor: '#0b0c0e',
    swatchClass: 'is-endfield-dot',
  },
] as const;

export function isTerminalThemeId(raw: unknown): raw is TerminalThemeId {
  return raw === 'closure' || raw === 'protocol' || raw === 'ursus' || raw === 'endfield';
}

export function normalizeTerminalTheme(raw: unknown): TerminalThemeId {
  return isTerminalThemeId(raw) ? raw : DEFAULT_TERMINAL_THEME;
}

export function getTerminalThemeMeta(id: TerminalThemeId): TerminalThemeMeta {
  return TERMINAL_THEMES.find((t) => t.id === id) ?? TERMINAL_THEMES[2];
}

export function nextTerminalTheme(current: TerminalThemeId): TerminalThemeId {
  const idx = TERMINAL_THEMES.findIndex((t) => t.id === current);
  if (idx < 0) return DEFAULT_TERMINAL_THEME;
  return TERMINAL_THEMES[(idx + 1) % TERMINAL_THEMES.length].id;
}
