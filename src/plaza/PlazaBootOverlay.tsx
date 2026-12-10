// 青逝痕 Tenkinoko 制作
import { memo, useCallback, useEffect, useMemo, useRef, useState, type AnimationEvent, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

export type PlazaBootMode = 'none' | 'full' | 'bar';

export interface PlazaBootModeInput {
  pathname: string;
  search: string;
  seen: boolean;
  motionOff: boolean;
}

const MIN_WEAVE_MS = 920;
const MAX_WAIT_MS = 2600;
const HARD_FINISH_MS = 3900;
const NORMAL_REVEAL_FALLBACK_MS = 1040;
const FAST_REVEAL_FALLBACK_MS = 560;

let appReadyResolved = false;
const appReadyListeners = new Set<() => void>();

export function resolvePlazaBootMode(input: PlazaBootModeInput): PlazaBootMode {
  const normalizedPath = (input.pathname || '/').replace(/\/+$/, '') || '/';
  if (normalizedPath === '/companion') return 'none';
  const isHome =
    normalizedPath === '/' ||
    normalizedPath === '/index.html' ||
    normalizedPath === '/plaza.html';
  const force = /[?&]boot\b/.test(input.search || '');
  if (force || (isHome && !input.seen && !input.motionOff)) {
    return 'full';
  }
  return 'bar';
}

export function computeBootGridCounts(width: number, height: number): {
  pitch: number;
  cols: number;
  rows: number;
} {
  const safeW = Number.isFinite(width) && width > 0 ? width : 1440;
  const safeH = Number.isFinite(height) && height > 0 ? height : 900;
  const pitch = safeW <= 640 ? 36 : 40;
  const cols = Math.min(54, Math.max(12, Math.ceil(safeW / pitch) + 1));
  const rows = Math.min(34, Math.max(10, Math.ceil(safeH / pitch) + 1));
  return { pitch, cols, rows };
}

export function computeBootLineDelayMs(index: number, salt: number): number {
  const normalized = ((index * 7 + salt) % 13 + 13) % 13;
  return 140 + normalized * 22;
}

export function signalPlazaAppReady(): void {
  if (appReadyResolved) return;
  appReadyResolved = true;
  for (const listener of appReadyListeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
  appReadyListeners.clear();
}

export function waitForPlazaAppReady(): Promise<void> {
  if (appReadyResolved) return Promise.resolve();
  return new Promise<void>((resolve) => {
    appReadyListeners.add(resolve);
  });
}

export function resetPlazaBootReadyForTest(): void {
  appReadyResolved = false;
  appReadyListeners.clear();
}

export const PlazaBootBarFallback = memo(function PlazaBootBarFallback() {
  const isFullBootActive =
    typeof document !== 'undefined' &&
    document.documentElement.classList.contains('prts-booting') &&
    document.documentElement.dataset.bootMode === 'full';

  if (isFullBootActive) return null;

  return (
    <div className="wp-boot-shell is-suspense-bar" role="status" aria-label="PRTS Stronghold 正在加载">
      <div className="wp-boot-mark-group">
        <div className="wp-boot-mark">
          <span>PRTS STRONGHOLD</span>
          <i className="wp-boot-cursor" aria-hidden="true" />
        </div>
      </div>
      <div className="wp-boot-bar" aria-hidden="true">
        <i />
      </div>
    </div>
  );
});

export const PlazaBootOverlay = memo(function PlazaBootOverlay({
  motionEnabled,
}: {
  motionEnabled?: boolean;
}) {
  const [active, setActive] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return (
      document.documentElement.classList.contains('prts-booting') &&
      document.documentElement.dataset.bootMode === 'full'
    );
  });
  const [phase, setPhase] = useState<'weaving' | 'revealing'>('weaving');
  const [fastReveal, setFastReveal] = useState(false);

  const finishedRef = useRef(false);
  const revealingRef = useRef(false);
  const revealStartedAtRef = useRef<number>(0);
  const revealFallbackTimerRef = useRef<number | null>(null);

  const grid = useMemo(() => {
    if (typeof window === 'undefined') {
      return computeBootGridCounts(1440, 900);
    }
    return computeBootGridCounts(window.innerWidth, window.innerHeight);
  }, []);

  const vLines = useMemo(() => Array.from({ length: grid.cols }, (_, i) => i), [grid.cols]);
  const hLines = useMemo(() => Array.from({ length: grid.rows }, (_, i) => i), [grid.rows]);

  const finish = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (revealFallbackTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(revealFallbackTimerRef.current);
      revealFallbackTimerRef.current = null;
    }
    if (typeof document !== 'undefined') {
      document.documentElement.classList.remove('prts-booting');
      delete document.documentElement.dataset.bootShown;
      delete document.documentElement.dataset.bootMode;
    }
    setActive(false);
  }, []);

  const startReveal = useCallback(
    (fast: boolean) => {
      if (finishedRef.current) return;
      if (revealingRef.current) {
        if (fast && Date.now() - revealStartedAtRef.current > 180) {
          finish();
        }
        return;
      }
      revealingRef.current = true;
      revealStartedAtRef.current = Date.now();
      setFastReveal(fast);
      setPhase('revealing');
      if (typeof window !== 'undefined') {
        if (revealFallbackTimerRef.current !== null) {
          window.clearTimeout(revealFallbackTimerRef.current);
        }
        revealFallbackTimerRef.current = window.setTimeout(
          finish,
          fast ? FAST_REVEAL_FALLBACK_MS : NORMAL_REVEAL_FALLBACK_MS,
        );
      }
    },
    [finish],
  );

  useEffect(() => {
    if (!active || typeof document === 'undefined' || typeof window === 'undefined') return;

    try {
      sessionStorage.setItem('prts-plaza-boot', '1');
    } catch {
      // ignore storage errors
    }

    const force = /[?&]boot\b/.test(window.location.search);
    const effectiveMotionEnabled =
      typeof motionEnabled === 'boolean'
        ? motionEnabled
        : document.documentElement.dataset.motion !== 'off';

    if (!effectiveMotionEnabled && !force) {
      finish();
      return;
    }

    let cancelled = false;
    const fontsReady = document.fonts?.ready
      ? document.fonts.ready.catch(() => undefined)
      : Promise.resolve();
    const minBeat = new Promise<void>((resolve) => {
      window.setTimeout(resolve, MIN_WEAVE_MS);
    });

    Promise.all([waitForPlazaAppReady(), fontsReady, minBeat]).then(() => {
      if (!cancelled) startReveal(false);
    });

    const maxWaitTimer = window.setTimeout(() => {
      if (!cancelled) startReveal(false);
    }, MAX_WAIT_MS);

    const hardFinishTimer = window.setTimeout(() => {
      if (!cancelled) finish();
    }, HARD_FINISH_MS);

    const onSkip = () => startReveal(true);
    window.addEventListener('keydown', onSkip, { passive: true });
    window.addEventListener('wheel', onSkip, { passive: true });
    window.addEventListener('pointerdown', onSkip, { passive: true });
    window.addEventListener('touchstart', onSkip, { passive: true });

    return () => {
      cancelled = true;
      window.clearTimeout(maxWaitTimer);
      window.clearTimeout(hardFinishTimer);
      if (revealFallbackTimerRef.current !== null) {
        window.clearTimeout(revealFallbackTimerRef.current);
        revealFallbackTimerRef.current = null;
      }
      window.removeEventListener('keydown', onSkip);
      window.removeEventListener('wheel', onSkip);
      window.removeEventListener('pointerdown', onSkip);
      window.removeEventListener('touchstart', onSkip);
    };
  }, [active, finish, motionEnabled, startReveal]);

  const handleAnimationEnd = useCallback(
    (event: AnimationEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget && event.animationName === 'wpBootCurtainWipe') {
        finish();
      }
    },
    [finish],
  );

  if (!active || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`wp-boot-overlay${phase === 'revealing' ? ' is-revealing' : ''}${fastReveal ? ' is-fast' : ''}`}
      data-phase={phase}
      role="status"
      aria-live="polite"
      aria-label="PRTS Stronghold 启动加载"
      onAnimationEnd={handleAnimationEnd}
    >
      <div className="wp-boot-backdrop" aria-hidden="true" />

      <div
        className="wp-boot-grid"
        aria-hidden="true"
        style={{ '--wp-boot-pitch': `${grid.pitch}px` } as CSSProperties}
      >
        {vLines.map((idx) => (
          <i
            key={`v-${idx}`}
            className={`wp-boot-grid-line is-vertical${idx % 2 === 1 ? ' is-reverse' : ''}${idx % 4 === 0 ? ' is-major' : ''}`}
            style={
              {
                '--wp-line-index': idx,
                '--wp-line-delay': `${computeBootLineDelayMs(idx, 0)}ms`,
              } as CSSProperties
            }
          />
        ))}
        {hLines.map((idx) => (
          <i
            key={`h-${idx}`}
            className={`wp-boot-grid-line is-horizontal${idx % 2 === 1 ? ' is-reverse' : ''}${idx % 4 === 0 ? ' is-major' : ''}`}
            style={
              {
                '--wp-line-index': idx,
                '--wp-line-delay': `${computeBootLineDelayMs(idx, 5)}ms`,
              } as CSSProperties
            }
          />
        ))}
      </div>

      <div className="wp-boot-corners" aria-hidden="true">
        <span className="is-tl" />
        <span className="is-tr" />
        <span className="is-bl" />
        <span className="is-br" />
      </div>

      <div className="wp-boot-mark-group">
        <div className="wp-boot-mark">
          <span>PRTS STRONGHOLD</span>
          <i className="wp-boot-cursor" aria-hidden="true" />
        </div>
        <p className="wp-boot-subtitle">明日方舟 · 卫戍协议 · 序列 I</p>
      </div>

      <span className="wp-boot-skip">点击任意位置跳过</span>

      <div className="wp-boot-scan-carrier" aria-hidden="true">
        <i className="wp-boot-scan" />
      </div>
    </div>,
    document.body,
  );
});
