// 青逝痕 Tenkinoko 制作
// Unified priority Escape + Mouse4 / Electron browser-backward dismissal stack.
import { useEffect, useRef } from 'react';

export const ESCAPE_PRIORITY = {
  GUIDE: 50,
  POPOVER: 100,
  DIALOG: 150,
  MODAL: 150,
  AUTH_MODAL: 220,
  LIGHTBOX: 300,
} as const;

interface EscapeLayer {
  id: number;
  priority: number;
  order: number;
  allowMouseBack: boolean;
  onDismiss: () => void;
}

const activeLayers: EscapeLayer[] = [];
let nextLayerId = 1;
let nextOrder = 1;
let listenersBound = false;
let offElectronBack: (() => void) | null = null;
let lastBackDispatchAt = 0;

function getTopLayer(): EscapeLayer | null {
  if (activeLayers.length === 0) return null;
  let top = activeLayers[0];
  for (let i = 1; i < activeLayers.length; i++) {
    const cur = activeLayers[i];
    if (cur.priority > top.priority || (cur.priority === top.priority && cur.order > top.order)) {
      top = cur;
    }
  }
  return top;
}

function handleGlobalKeyDown(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  const top = getTopLayer();
  if (!top) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  top.onDismiss();
}

function triggerMouseBack(e?: MouseEvent): void {
  const now = Date.now();
  if (now - lastBackDispatchAt < 120) return;
  const top = getTopLayer();
  if (!top || !top.allowMouseBack) return;
  lastBackDispatchAt = now;
  if (e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  top.onDismiss();
}

function handleGlobalMouseUp(e: MouseEvent): void {
  if (e.button !== 3) return;
  triggerMouseBack(e);
}

function ensureGlobalListeners(): void {
  if (listenersBound || typeof window === 'undefined') return;
  listenersBound = true;
  window.addEventListener('keydown', handleGlobalKeyDown, true);
  window.addEventListener('mouseup', handleGlobalMouseUp, true);
  try {
    const navBack = window.electronAPI?.windowLayout?.onNavigateBack;
    if (typeof navBack === 'function') {
      offElectronBack = navBack(() => triggerMouseBack());
    }
  } catch {
    offElectronBack = null;
  }
}

function teardownGlobalListenersIfEmpty(): void {
  if (!listenersBound || activeLayers.length > 0 || typeof window === 'undefined') return;
  listenersBound = false;
  window.removeEventListener('keydown', handleGlobalKeyDown, true);
  window.removeEventListener('mouseup', handleGlobalMouseUp, true);
  if (offElectronBack) {
    try {
      offElectronBack();
    } catch {
      // ignore teardown errors
    }
    offElectronBack = null;
  }
}

/**
 * Returns true if any active escape layer with priority >= minPriority is currently open.
 */
export function hasBlockingEscapeLayer(minPriority: number = ESCAPE_PRIORITY.POPOVER): boolean {
  for (let i = 0; i < activeLayers.length; i++) {
    if (activeLayers[i].priority >= minPriority) return true;
  }
  return false;
}

/**
 * Registers a dismissible UI layer on the unified priority Escape / Mouse4 stack.
 * Only the highest-priority (and most recently activated on tie) active layer handles Escape.
 */
export function useEscapeLayer(
  active: boolean,
  priority: number,
  onDismiss: () => void,
  options?: { allowMouseBack?: boolean },
): void {
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const allowMouseBack = Boolean(options?.allowMouseBack);

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    const entry: EscapeLayer = {
      id: nextLayerId++,
      priority,
      order: nextOrder++,
      allowMouseBack,
      onDismiss: () => dismissRef.current(),
    };
    activeLayers.push(entry);
    ensureGlobalListeners();
    return () => {
      const idx = activeLayers.indexOf(entry);
      if (idx !== -1) activeLayers.splice(idx, 1);
      teardownGlobalListenersIfEmpty();
    };
  }, [active, priority, allowMouseBack]);
}
