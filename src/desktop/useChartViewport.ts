// 青逝痕 Tenkinoko 制作
import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { getFontScaleMeta, readFontScale, subscribeFontScale, type FontScaleId } from '../shared/fontScale';

function readActiveDocumentFontScale(): FontScaleId {
  if (typeof document !== 'undefined') {
    const classList = document.documentElement?.classList;
    if (classList?.contains('prts-hud-transparent') || classList?.contains('prts-hud-safe-gpu')) {
      return 'std';
    }
  }
  return readFontScale();
}

/**
 * Subscribe to the active document font scale (std / lg / xl) for SVG charts.
 * Listens both to custom app events and direct DOM `data-font-scale` mutations.
 */
export function useChartFontScale(): { scale: FontScaleId; factor: number } {
  const [scale, setScale] = useState<FontScaleId>(() => readActiveDocumentFontScale());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const sync = () => {
      const next = readActiveDocumentFontScale();
      setScale(prev => (prev === next ? prev : next));
    };
    sync();
    const unsub = subscribeFontScale(() => sync());
    const mo = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => sync())
      : null;
    mo?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-font-scale', 'class'],
    });
    return () => {
      unsub();
      mo?.disconnect();
    };
  }, []);

  return { scale, factor: getFontScaleMeta(scale).scale };
}

/**
 * Measure a chart host's real CSS pixel width via rAF-coalesced ResizeObserver
 * so SVG viewBox matches 1:1 with rendered pixels (preventing 2.3x blow-up on
 * 1920px wide viewports and 0.6x micro-text on narrow rails / companion).
 */
export function useChartHostWidth(
  hostRef: RefObject<HTMLElement | null>,
  fallbackWidth: number,
  options?: { min?: number; max?: number },
): number {
  const minW = options?.min ?? 240;
  const maxW = options?.max ?? 1800;
  const clampW = (w: number) => Math.max(minW, Math.min(maxW, Math.round(w)));
  const [width, setWidth] = useState<number>(() => clampW(fallbackWidth));

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el || typeof window === 'undefined') return;

    let rafId = 0;
    const measure = () => {
      rafId = 0;
      const rectW = el.clientWidth || el.getBoundingClientRect().width;
      if (!Number.isFinite(rectW) || rectW < 40) return;
      const next = clampW(rectW);
      setWidth(prev => (Math.abs(prev - next) >= 2 ? next : prev));
    };

    const schedule = () => {
      if (rafId) return;
      if (typeof window.requestAnimationFrame === 'function') {
        rafId = window.requestAnimationFrame(measure);
      } else {
        measure();
      }
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(schedule)
      : null;
    ro?.observe(el);

    return () => {
      if (rafId && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
      }
      ro?.disconnect();
    };
  }, [hostRef, minW, maxW]);

  return width;
}
