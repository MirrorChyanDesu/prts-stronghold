// 青逝痕 Tenkinoko 制作
import type { ShopGood } from './combatTelemetry';

export type OverlayThemeKey = 'terminal' | 'ursus' | 'closure';
export type ShopSlotOrderMode = 'auto' | 'ltr' | 'rtl';
export type ShopSlotLayoutHint = 'equip-tail' | 'equip-head' | 'pre-aligned' | null;

export interface ShopSlotCounts {
  itemSlots: number;
  charSlots: number;
  totalSlots: number;
}

export interface OverlayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ResolvedVisualShopGood {
  good: ShopGood;
  visualSlot: number;
}

export interface ResolveVisualShopSlotsResult {
  items: ResolvedVisualShopGood[];
  nextHint: ShopSlotLayoutHint;
}

const THEME_VERTICAL_BOUNDS: Readonly<Record<OverlayThemeKey, readonly [top: number, bottom: number]>> = {
  terminal: [815, 1065],
  ursus: [815, 1068],
  closure: [808, 1070],
};

const FUNNY_MODE_IDS = new Set<string>(['mode_multi_funny', 'mode_single_funny']);

export function clampUiScalePercent(uiScalePercent = 100): number {
  if (!Number.isFinite(uiScalePercent)) return 100;
  return Math.max(90, Math.min(100, uiScalePercent));
}

export function normalizeSlotOrderMode(raw: unknown): ShopSlotOrderMode {
  if (typeof raw !== 'string') return 'auto';
  const normalized = raw.trim().toLowerCase();
  if (
    normalized === 'ltr'
    || normalized === 'left-to-right'
    || normalized === 'normal'
    || normalized === 'asc'
    || normalized === 'packet'
    || normalized === 'fixed'
  ) {
    return 'ltr';
  }
  if (
    normalized === 'rtl'
    || normalized === 'right-to-left'
    || normalized === 'reverse'
    || normalized === 'reversed'
    || normalized === 'desc'
  ) {
    return 'rtl';
  }
  return 'auto';
}

export function normalizeOverlayTheme(theme?: string | null): OverlayThemeKey {
  if (theme === 'ursus') return 'ursus';
  if (theme === 'closure') return 'closure';
  return 'terminal';
}

/**
 * Returns the active shop shelf slot counts for the given Stronghold mode and shop level.
 * Visual slots are right-aligned across indices 0..5 (firstVisual = 6 - totalSlots).
 */
export function getShopSlotCounts(modeId?: string, shopLevel = 1): ShopSlotCounts {
  const level = Number.isFinite(shopLevel) ? Math.trunc(shopLevel) : 1;
  if (level <= 1) {
    return { itemSlots: 1, charSlots: 3, totalSlots: 4 };
  }
  if (level <= 3) {
    return { itemSlots: 1, charSlots: 4, totalSlots: 5 };
  }
  if (level <= 5) {
    if (modeId && FUNNY_MODE_IDS.has(modeId)) {
      return { itemSlots: 1, charSlots: 4, totalSlots: 5 };
    }
    return { itemSlots: 1, charSlots: 5, totalSlots: 6 };
  }
  return { itemSlots: 1, charSlots: 5, totalSlots: 6 };
}

/**
 * Analytical bounding box for visual shop slot 0..5 within the game client viewport.
 */
export function computeShopSlotRect(
  visualSlot: number,
  viewportW: number,
  viewportH: number,
  uiScalePercent = 100,
  theme: OverlayThemeKey = 'terminal',
): OverlayRect {
  const safeSlot = Math.max(0, Math.min(5, Number.isFinite(visualSlot) ? Math.trunc(visualSlot) : 0));
  const safeW = Number.isFinite(viewportW) && viewportW > 0 ? viewportW : 1920;
  const safeH = Number.isFinite(viewportH) && viewportH > 0 ? viewportH : 1080;
  const clampedScale = clampUiScalePercent(uiScalePercent);
  const k = clampedScale / 90;
  const baseScale = Math.min(safeW / 1920, safeH / 1080);
  const scale = baseScale * k;
  const anchor = (k - 1) * baseScale;
  const [top, bottom] = THEME_VERTICAL_BOUNDS[theme] ?? THEME_VERTICAL_BOUNDS.terminal;

  const x = safeW - 960 * scale + (-599 + safeSlot * 220) * scale - 72 * anchor;
  const y = safeH - (1080 - top) * scale - 36 * anchor;
  const width = 210 * scale;
  const height = (bottom - top) * scale + 36 * anchor;

  return { x, y, width, height };
}

/**
 * Analytical bounding box for the in-game shop LEVEL / upgrade button located to the left
 * of the first visible card slot.
 */
export function computeUpgradeBoxRect(
  totalSlots: number,
  viewportW: number,
  viewportH: number,
  uiScalePercent = 100,
  theme: OverlayThemeKey = 'terminal',
): OverlayRect {
  const safeTotal = Math.max(1, Math.min(6, Number.isFinite(totalSlots) ? Math.trunc(totalSlots) : 5));
  const firstVisualSlot = Math.max(0, Math.min(5, 6 - safeTotal));
  const safeW = Number.isFinite(viewportW) && viewportW > 0 ? viewportW : 1920;
  const safeH = Number.isFinite(viewportH) && viewportH > 0 ? viewportH : 1080;
  const firstCard = computeShopSlotRect(firstVisualSlot, safeW, safeH, uiScalePercent, theme);

  const clampedScale = clampUiScalePercent(uiScalePercent);
  const k = clampedScale / 90;
  const baseScale = Math.min(safeW / 1920, safeH / 1080);
  const scale = baseScale * k;
  const anchor = (k - 1) * baseScale;

  const width = 150 * scale;
  const centerX = firstCard.x - 85 * scale;
  const x = centerX - width / 2;
  const top = theme === 'closure' ? 817 : 805;
  const bottom = 1070;
  const y = safeH - (1080 - top) * scale - 36 * anchor;
  const height = (bottom - top) * scale + 36 * anchor;

  return { x, y, width, height };
}

function clampVisualSlot(slot: number): number {
  if (!Number.isFinite(slot)) return 0;
  return Math.max(0, Math.min(5, Math.trunc(slot)));
}

/**
 * Maps protocol ShopGood.slot indices onto right-aligned visual slots 0..5.
 * Auto mode detects equip-tail, equip-head, and pre-aligned protocol layouts,
 * and remembers the layout hint after the equip card is purchased mid-turn.
 */
export function resolveVisualShopSlots(
  shopGoods: readonly ShopGood[],
  slotCounts: ShopSlotCounts,
  goodsType = 0,
  slotOrderMode: ShopSlotOrderMode = 'auto',
  prevHint: ShopSlotLayoutHint = null,
): ResolveVisualShopSlotsResult {
  if (!shopGoods.length) {
    return { items: [], nextHint: prevHint };
  }

  const totalSlots = Math.max(1, Math.min(6, Math.trunc(slotCounts.totalSlots)));
  const charSlots = Math.max(0, Math.min(totalSlots, Math.trunc(slotCounts.charSlots)));
  const mode = normalizeSlotOrderMode(slotOrderMode);

  const equips = shopGoods.filter(g => g.kind === 'equip');
  const operators = shopGoods.filter(g => g.kind === 'operator');

  const slots = shopGoods.map(g => Math.trunc(Number.isFinite(g.slot) ? g.slot : 0));
  const minSlot = Math.min(...slots);
  const maxSlot = Math.max(...slots);

  const effectiveTotalSlots = Math.min(
    6,
    Math.max(
      totalSlots,
      shopGoods.length,
      minSlot === 0 && maxSlot < 6 ? maxSlot + 1 : totalSlots,
    ),
  );
  const effectiveCharSlots = Math.min(
    5,
    Math.max(
      charSlots,
      equips.length <= 1 ? operators.length : charSlots,
    ),
  );
  const effectiveFirstVisual = Math.max(0, Math.min(5, 6 - effectiveTotalSlots));
  const effectiveFirstCharVisual = Math.max(0, Math.min(5, 6 - effectiveCharSlots));

  const detectedPreAligned = effectiveTotalSlots < 6
    && minSlot >= effectiveFirstVisual
    && maxSlot >= effectiveTotalSlots;
  const stickyPreAligned = detectedPreAligned
    || (prevHint === 'pre-aligned' && effectiveTotalSlots < 6 && minSlot >= effectiveFirstVisual);

  if (mode === 'ltr') {
    const nextHint: ShopSlotLayoutHint = stickyPreAligned ? 'pre-aligned' : prevHint;
    const items = shopGoods.map(good => {
      const s = Math.trunc(good.slot);
      const visualSlot = stickyPreAligned
        ? clampVisualSlot(s)
        : maxSlot < effectiveTotalSlots
          ? clampVisualSlot(effectiveFirstVisual + s)
          : clampVisualSlot(s);
      return { good, visualSlot };
    });
    items.sort((a, b) => a.visualSlot - b.visualSlot);
    return { items, nextHint };
  }

  if (mode === 'rtl') {
    const nextHint: ShopSlotLayoutHint = stickyPreAligned ? 'pre-aligned' : prevHint;
    const items = shopGoods.map(good => {
      const s = Math.trunc(good.slot);
      const visualSlot = stickyPreAligned
        ? clampVisualSlot(effectiveFirstVisual + (5 - s))
        : maxSlot < effectiveTotalSlots
          ? clampVisualSlot(5 - s)
          : clampVisualSlot(effectiveFirstVisual + (5 - s));
      return { good, visualSlot };
    });
    items.sort((a, b) => a.visualSlot - b.visualSlot);
    return { items, nextHint };
  }

  // Auto mode
  if (goodsType !== 0) {
    const nextHint: ShopSlotLayoutHint = stickyPreAligned ? 'pre-aligned' : prevHint;
    const items = shopGoods.map(good => {
      const s = Math.trunc(good.slot);
      const visualSlot = stickyPreAligned
        ? clampVisualSlot(s)
        : s < effectiveTotalSlots && maxSlot < effectiveTotalSlots
          ? clampVisualSlot(effectiveFirstVisual + s)
          : clampVisualSlot(s);
      return { good, visualSlot };
    });
    items.sort((a, b) => a.visualSlot - b.visualSlot);
    return { items, nextHint };
  }

  let activeHint: ShopSlotLayoutHint = null;

  // 1. Pre-aligned (visual slots already right-aligned within effectiveFirstVisual..5 on <6 slot shops)
  if (
    effectiveTotalSlots < 6
    && minSlot >= effectiveFirstVisual
    && (
      (
        maxSlot >= effectiveTotalSlots
        && !(equips.length === 1 && Math.trunc(equips[0].slot) >= effectiveCharSlots && operators.some(op => Math.trunc(op.slot) < effectiveFirstVisual))
      )
      || (equips.length === 1 && Math.trunc(equips[0].slot) === effectiveFirstVisual)
    )
  ) {
    activeHint = 'pre-aligned';
  }
  // 2. Equip-tail: 1 equip placed at slot >= effectiveCharSlots while operators occupy 0..effectiveCharSlots-1
  else if (equips.length === 1 && Math.trunc(equips[0].slot) >= effectiveCharSlots) {
    activeHint = 'equip-tail';
  }
  // 3. Equip-head: 1 equip at slot 0, or operator at slot === effectiveCharSlots when maxSlot < effectiveTotalSlots or 6-slot shop
  else if (
    (equips.length === 1 && Math.trunc(equips[0].slot) === 0)
    || (
      equips.length === 0
      && prevHint !== 'pre-aligned'
      && operators.some(op => Math.trunc(op.slot) === effectiveCharSlots)
      && (maxSlot < effectiveTotalSlots || effectiveTotalSlots === 6)
    )
  ) {
    activeHint = 'equip-head';
  }
  // 4. Equip already bought (no equip in shelf): reuse prevHint if compatible
  else if (equips.length === 0 && prevHint && (prevHint !== 'pre-aligned' || minSlot >= effectiveFirstVisual)) {
    activeHint = prevHint;
  }

  const nextHint: ShopSlotLayoutHint = activeHint ?? prevHint;

  const items = shopGoods.map(good => {
    const s = Math.trunc(good.slot);
    let visualSlot: number;
    if (activeHint === 'pre-aligned') {
      visualSlot = clampVisualSlot(s);
    } else if (activeHint === 'equip-tail') {
      visualSlot = good.kind === 'equip'
        ? clampVisualSlot(effectiveFirstVisual)
        : clampVisualSlot(effectiveFirstCharVisual + s);
    } else if (activeHint === 'equip-head') {
      visualSlot = clampVisualSlot(effectiveFirstVisual + s);
    } else {
      // Clean default when no equip and no prevHint
      visualSlot = maxSlot < effectiveTotalSlots && s < effectiveTotalSlots
        ? clampVisualSlot(effectiveFirstVisual + s)
        : clampVisualSlot(s);
    }
    return { good, visualSlot };
  });

  items.sort((a, b) => a.visualSlot - b.visualSlot);
  return { items, nextHint };
}
