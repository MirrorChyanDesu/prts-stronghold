// 青逝痕 Tenkinoko 制作
import { useCallback, useEffect, useState } from 'react';

export type DragScrollDirection = 'vertical' | 'horizontal' | 'both';

export interface DragScrollOptions {
  direction?: DragScrollDirection;
  threshold?: number;
  wheelHorizontal?: boolean;
  disabled?: boolean;
}

export interface NestedDragScrollRule {
  selector: string;
  options: DragScrollOptions;
}

const DEFAULT_THRESHOLD = 6;
const IGNORE_SELECTOR =
  'input, textarea, select, option, [contenteditable]:not([contenteditable="false"]), [draggable="true"], [data-no-drag-scroll="true"]';

const claimedPointerDowns = new WeakSet<Event>();

interface DragSession {
  pointerId: number;
  startX: number;
  startY: number;
  startScrollLeft: number;
  startScrollTop: number;
  canScrollX: boolean;
  canScrollY: boolean;
  dragging: boolean;
}

function hasClosest(value: unknown): value is { closest: (selector: string) => unknown } {
  return (
    Boolean(value)
    && typeof value === 'object'
    && typeof (value as { closest?: unknown }).closest === 'function'
  );
}

function resolveTargetElement(target: EventTarget | null): { closest: (selector: string) => unknown } | null {
  if (hasClosest(target)) return target;
  if (target && typeof target === 'object') {
    const parent = (target as { parentElement?: unknown }).parentElement;
    if (hasClosest(parent)) return parent;
  }
  return null;
}

export function shouldIgnoreDragScrollTarget(target: EventTarget | null): boolean {
  const element = resolveTargetElement(target);
  if (!element) return false;
  return Boolean(element.closest(IGNORE_SELECTOR));
}

function isPointerOnScrollbar(el: HTMLElement, clientX: number, clientY: number): boolean {
  if (typeof el.getBoundingClientRect !== 'function') return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const clientLeft = el.clientLeft ?? 0;
  const clientTop = el.clientTop ?? 0;
  const scrollbarXWidth = Math.max(0, (el.offsetWidth ?? 0) - clientLeft * 2 - el.clientWidth);
  const scrollbarYHeight = Math.max(0, (el.offsetHeight ?? 0) - clientTop * 2 - el.clientHeight);
  if (scrollbarXWidth >= 4 && clientX >= rect.left + clientLeft + el.clientWidth) return true;
  if (scrollbarYHeight >= 4 && clientY >= rect.top + clientTop + el.clientHeight) return true;
  return false;
}

export function bindDragScroll(el: HTMLElement, options: DragScrollOptions = {}): () => void {
  const direction = options.direction ?? 'vertical';
  const threshold = options.threshold ?? DEFAULT_THRESHOLD;
  const wheelHorizontal = Boolean(options.wheelHorizontal);
  if (options.disabled) return () => {};

  const moveTarget: EventTarget =
    typeof window !== 'undefined' && el.isConnected !== false ? window : el;

  let session: DragSession | null = null;
  let suppressClick = false;
  let suppressTimer: ReturnType<typeof setTimeout> | null = null;

  const clearSuppressTimer = () => {
    if (suppressTimer !== null) {
      globalThis.clearTimeout(suppressTimer);
      suppressTimer = null;
    }
  };

  const releaseCaptureAndClass = (pointerId?: number) => {
    el.classList.remove('is-drag-scrolling');
    if (pointerId !== undefined) {
      try {
        if (typeof el.hasPointerCapture === 'function' && el.hasPointerCapture(pointerId)) {
          el.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore if pointer capture was unavailable or already released.
      }
    }
  };

  const detachMoveListeners = () => {
    moveTarget.removeEventListener('pointermove', onPointerMove as EventListener);
    moveTarget.removeEventListener('pointerup', onPointerUp as EventListener);
    moveTarget.removeEventListener('pointercancel', onPointerCancel as EventListener);
    moveTarget.removeEventListener('blur', onWindowBlur as EventListener);
  };

  const endSession = (shouldSuppressIfDragged: boolean) => {
    if (!session) return;
    const active = session;
    session = null;
    detachMoveListeners();
    releaseCaptureAndClass(active.pointerId);

    if (active.dragging && shouldSuppressIfDragged) {
      suppressClick = true;
      clearSuppressTimer();
      suppressTimer = globalThis.setTimeout(() => {
        suppressClick = false;
        suppressTimer = null;
      }, 0);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!session || e.pointerId !== session.pointerId) return;
    const dx = e.clientX - session.startX;
    const dy = e.clientY - session.startY;

    if (!session.dragging) {
      if (Math.hypot(dx, dy) <= threshold) return;
      session.dragging = true;
      el.classList.add('is-drag-scrolling');
      try {
        if (typeof el.setPointerCapture === 'function') {
          el.setPointerCapture(session.pointerId);
        }
      } catch {
        // Ignore synthetic pointer ids or detached elements.
      }
      if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
        const selection = window.getSelection();
        if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
          selection.removeAllRanges();
        }
      }
    }

    if (session.canScrollX) {
      el.scrollLeft = session.startScrollLeft - dx;
    }
    if (session.canScrollY) {
      el.scrollTop = session.startScrollTop - dy;
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!session || e.pointerId !== session.pointerId) return;
    endSession(true);
  };

  const onPointerCancel = (e: PointerEvent) => {
    if (!session || e.pointerId !== session.pointerId) return;
    endSession(false);
  };

  const onWindowBlur = () => {
    endSession(false);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || e.pointerType === 'touch') return;
    if (claimedPointerDowns.has(e)) return;
    if (shouldIgnoreDragScrollTarget(e.target)) return;
    if (isPointerOnScrollbar(el, e.clientX, e.clientY)) return;

    const canScrollX =
      (direction === 'horizontal' || direction === 'both') && el.scrollWidth > el.clientWidth + 1;
    const canScrollY =
      (direction === 'vertical' || direction === 'both') && el.scrollHeight > el.clientHeight + 1;
    if (!canScrollX && !canScrollY) return;

    claimedPointerDowns.add(e);
    suppressClick = false;
    clearSuppressTimer();

    if (session) {
      endSession(false);
    }

    session = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: el.scrollLeft,
      startScrollTop: el.scrollTop,
      canScrollX,
      canScrollY,
      dragging: false,
    };

    moveTarget.addEventListener('pointermove', onPointerMove as EventListener);
    moveTarget.addEventListener('pointerup', onPointerUp as EventListener);
    moveTarget.addEventListener('pointercancel', onPointerCancel as EventListener);
    moveTarget.addEventListener('blur', onWindowBlur as EventListener);
  };

  const onClickCapture = (e: MouseEvent) => {
    if (!suppressClick) return;
    suppressClick = false;
    clearSuppressTimer();
    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation();
    }
  };

  const onWheel = (e: WheelEvent) => {
    if (!wheelHorizontal || e.ctrlKey) return;
    if (el.scrollWidth <= el.clientWidth + 1) return;
    if (e.deltaY === 0 || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    const unit =
      e.deltaMode === 1 ? 18 :
      e.deltaMode === 2 ? el.clientWidth :
      1;
    el.scrollLeft += e.deltaY * unit;
    if (e.cancelable) e.preventDefault();
  };

  el.addEventListener('pointerdown', onPointerDown as EventListener);
  el.addEventListener('click', onClickCapture as EventListener, { capture: true });
  if (wheelHorizontal) {
    el.addEventListener('wheel', onWheel as EventListener, { passive: false });
  }

  return () => {
    endSession(false);
    suppressClick = false;
    clearSuppressTimer();
    el.removeEventListener('pointerdown', onPointerDown as EventListener);
    el.removeEventListener('click', onClickCapture as EventListener, { capture: true });
    if (wheelHorizontal) {
      el.removeEventListener('wheel', onWheel as EventListener);
    }
  };
}

export function useDragScroll<T extends HTMLElement = HTMLDivElement>(
  options: DragScrollOptions = {},
): (node: T | null) => void {
  const {
    direction = 'vertical',
    threshold = DEFAULT_THRESHOLD,
    wheelHorizontal = false,
    disabled = false,
  } = options;
  const [element, setElement] = useState<T | null>(null);

  const ref = useCallback((node: T | null) => {
    setElement(node);
  }, []);

  useEffect(() => {
    if (!element || disabled) return;
    return bindDragScroll(element, { direction, threshold, wheelHorizontal, disabled });
  }, [element, direction, threshold, wheelHorizontal, disabled]);

  return ref;
}

export function useNestedDragScroll<T extends HTMLElement = HTMLDivElement>(
  active: boolean,
  rules: readonly NestedDragScrollRule[],
): (node: T | null) => void {
  const [host, setHost] = useState<T | null>(null);

  const ref = useCallback((node: T | null) => {
    setHost(node);
  }, []);

  useEffect(() => {
    if (!active || !host || typeof MutationObserver === 'undefined') return;
    const cleanups = new Map<HTMLElement, () => void>();

    const sync = () => {
      const matched = new Set<HTMLElement>();
      for (const rule of rules) {
        const nodes = host.querySelectorAll<HTMLElement>(rule.selector);
        for (const el of nodes) {
          matched.add(el);
          if (!cleanups.has(el)) {
            cleanups.set(el, bindDragScroll(el, rule.options));
          }
        }
      }
      for (const [el, dispose] of cleanups) {
        if (!matched.has(el)) {
          dispose();
          cleanups.delete(el);
        }
      }
    };

    sync();
    const observer = new MutationObserver(sync);
    observer.observe(host, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      for (const dispose of cleanups.values()) {
        dispose();
      }
      cleanups.clear();
    };
  }, [active, host, rules]);

  return ref;
}
