export type FontScaleId = 'std' | 'lg' | 'xl';

export interface FontScaleMeta {
  id: FontScaleId;
  label: string;
  shortLabel: string;
  percentLabel: string;
  scale: number;
  description: string;
}

export const DEFAULT_FONT_SCALE: FontScaleId = 'std';
export const FONT_SCALE_STORAGE_KEY = 'prts-ui-font-scale';
export const FONT_SCALE_CHANGE_EVENT = 'prts:ui-font-scale-change';

export const FONT_SCALES: readonly FontScaleMeta[] = [
  {
    id: 'std',
    label: '标准',
    shortLabel: '标准',
    percentLabel: '100%',
    scale: 1,
    description: '默认护眼基准字号（桌面阅读正文 13.5px）',
  },
  {
    id: 'lg',
    label: '护眼大字',
    shortLabel: '大字',
    percentLabel: '114%',
    scale: 1.14,
    description: '适合 14~16 寸高分屏笔记本长时间看攻略与战报',
  },
  {
    id: 'xl',
    label: '超大字',
    shortLabel: '超大',
    percentLabel: '128%',
    scale: 1.28,
    description: '高缩放或远距观看护眼超大字模式',
  },
];

export function isFontScaleId(raw: unknown): raw is FontScaleId {
  return FONT_SCALES.some(({ id }) => id === raw);
}

export function normalizeFontScale(raw: unknown): FontScaleId {
  return isFontScaleId(raw) ? raw : DEFAULT_FONT_SCALE;
}

export function getFontScaleMeta(id: FontScaleId): FontScaleMeta {
  return FONT_SCALES.find(scale => scale.id === id) ?? FONT_SCALES[0];
}

export function nextFontScale(current: FontScaleId): FontScaleId {
  const index = FONT_SCALES.findIndex(scale => scale.id === current);
  return FONT_SCALES[(index + 1) % FONT_SCALES.length].id;
}

export function stepFontScale(current: FontScaleId, delta: 1 | -1): FontScaleId {
  const index = FONT_SCALES.findIndex(scale => scale.id === current);
  return FONT_SCALES[Math.max(0, Math.min(index + delta, FONT_SCALES.length - 1))].id;
}

export function readFontScale(): FontScaleId {
  const current = typeof document !== 'undefined' && document.documentElement.dataset.fontScale;
  if (isFontScaleId(current)) return current;
  try {
    return normalizeFontScale(localStorage.getItem(FONT_SCALE_STORAGE_KEY));
  } catch {
    return DEFAULT_FONT_SCALE;
  }
}

function updateDocumentScale(scale: FontScaleId) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (root.classList.contains('prts-hud-transparent') || root.classList.contains('prts-hud-safe-gpu')) {
    delete root.dataset.fontScale;
  } else {
    root.dataset.fontScale = scale;
  }
}

export function applyFontScale(scale: FontScaleId): FontScaleId {
  const normalized = normalizeFontScale(scale);
  updateDocumentScale(normalized);
  try {
    localStorage.setItem(FONT_SCALE_STORAGE_KEY, normalized);
  } catch {
    // 存储不可用时，当前窗口仍可同步字号。
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(FONT_SCALE_CHANGE_EVENT, { detail: normalized }));
  }
  return normalized;
}

export function initFontScale(): FontScaleId {
  const initial = readFontScale();
  updateDocumentScale(initial);
  return initial;
}

export function subscribeFontScale(callback: (scale: FontScaleId) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const notify = (value: unknown) => {
    const next = normalizeFontScale(value);
    updateDocumentScale(next);
    callback(next);
  };
  const onChange = (event: Event) => notify((event as CustomEvent<unknown>).detail);
  const onStorage = (event: StorageEvent) => {
    if (event.key === FONT_SCALE_STORAGE_KEY) notify(event.newValue);
  };
  window.addEventListener(FONT_SCALE_CHANGE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(FONT_SCALE_CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function resolveFontScaleShortcut(input: {
  key: string; code?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; isEditableTarget?: boolean;
}): 'up' | 'down' | 'reset' | null {
  const { key, code } = input;
  if ((!input.ctrlKey && !input.metaKey) || input.altKey || input.isEditableTarget) return null;
  if (key === '=' || key === '+' || code === 'Equal' || code === 'NumpadAdd') return 'up';
  if (key === '-' || key === '_' || code === 'Minus' || code === 'NumpadSubtract') return 'down';
  if (key === '0' || code === 'Digit0' || code === 'Numpad0') return 'reset';
  return null;
}

export interface FontScaleKeyboardEventLike {
  defaultPrevented: boolean;
  repeat?: boolean;
  target: EventTarget | null;
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  preventDefault(): void;
}

export function applyFontScaleKeyboardEvent(
  event: FontScaleKeyboardEventLike,
  options: { releaseAtBoundary?: boolean } = {},
): FontScaleId | null {
  if (event.defaultPrevented || event.repeat) return null;
  const el = event.target as { isContentEditable?: boolean; tagName?: string } | null;
  const isEditableTarget = Boolean(
    el && (el.isContentEditable || (typeof el.tagName === 'string' && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))),
  );
  const act = resolveFontScaleShortcut({
    key: event.key,
    code: event.code,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    isEditableTarget,
  });
  if (!act) return null;
  const current = readFontScale();
  const next = act === 'reset' ? 'std' : stepFontScale(current, act === 'up' ? 1 : -1);
  if (options.releaseAtBoundary && next === current) return null;
  event.preventDefault();
  return applyFontScale(next);
}
