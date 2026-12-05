// 青逝痕 Tenkinoko 制作
import React, { useEffect, useMemo, useState } from 'react';
import {
  clampUiScalePercent,
  computeShopSlotRect,
  computeUpgradeBoxRect,
  normalizeOverlayTheme,
  type OverlayThemeKey,
} from './shopOverlayGeometry';
import {
  getGameOverlayBridge,
  type GameOverlayBridgeState,
  type GameOverlayPayloadPush,
  type GameOverlayRenderPayload,
  type ShopOverlayCardMarker,
} from './shopTargetStore';
import './shopOverlay.css';

export interface GameOverlayAppProps {
  initialPayload?: GameOverlayRenderPayload | null;
  initialCalibrationPreview?: boolean;
  initialDragging?: boolean;
  initialViewport?: { width: number; height: number };
  initialTheme?: OverlayThemeKey;
  demoMode?: boolean;
}

export function buildDemoOverlayPayload(uiScale = 100): GameOverlayRenderPayload {
  const markers: ShopOverlayCardMarker[] = [
    {
      visualSlot: 1,
      kind: 'equip',
      name: '终极维式重锤',
      tier: 'key',
      badge: '★ 核心',
      subtag: '',
    },
    {
      visualSlot: 2,
      kind: 'operator',
      name: '风絮',
      tier: 'triple',
      badge: '★ 差1精锐',
      subtag: '已有2 · 余6',
    },
    {
      visualSlot: 3,
      kind: 'operator',
      name: '仇白',
      tier: 'track',
      badge: '拿牌',
      subtag: '已有1 · 余10',
    },
    {
      visualSlot: 4,
      kind: 'operator',
      name: '余',
      tier: 'covenant',
      badge: '凑·炎',
      subtag: '余9',
    },
    {
      visualSlot: 5,
      kind: 'operator',
      name: '砾',
      tier: 'hold',
      badge: '勿合',
      subtag: '已有2 · 余8',
    },
  ];
  return {
    matchKey: 'demo:mode_multi_hard:',
    active: true,
    shopMarkers: markers,
    upgradeTargetLevel: 4,
    totalSlots: 5,
    uiScale: clampUiScalePercent(uiScale),
  };
}

function readDemoQueryOptions(): {
  isDemo: boolean;
  initialCal: boolean;
  initialScale: number | null;
  initialTheme: OverlayThemeKey | null;
} {
  if (typeof window === 'undefined' || !window.location?.search) {
    return { isDemo: false, initialCal: false, initialScale: null, initialTheme: null };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const isDemo = params.get('overlay-demo') === '1';
    const initialCal = params.get('overlay-cal') === '1';
    const rawScale = params.get('overlay-scale');
    const parsedScale = rawScale !== null && rawScale !== '' ? Number(rawScale) : Number.NaN;
    const initialScale = Number.isFinite(parsedScale) ? clampUiScalePercent(parsedScale) : null;
    const rawTheme = params.get('overlay-theme');
    const initialTheme = rawTheme ? normalizeOverlayTheme(rawTheme) : null;
    return { isDemo, initialCal, initialScale, initialTheme };
  } catch {
    return { isDemo: false, initialCal: false, initialScale: null, initialTheme: null };
  }
}

export function resolveOverlayEnvelopeUiScale(
  envelope: Partial<Pick<GameOverlayPayloadPush, 'prefs' | 'payload'>> | null | undefined,
): number | null {
  const nextScale = envelope?.prefs?.uiScale ?? envelope?.payload?.uiScale;
  return typeof nextScale === 'number' && Number.isFinite(nextScale)
    ? clampUiScalePercent(nextScale)
    : null;
}

function isDirectRenderPayload(value: unknown): value is GameOverlayRenderPayload {
  return Boolean(
    value
    && typeof value === 'object'
    && Array.isArray((value as GameOverlayRenderPayload).shopMarkers)
    && typeof (value as GameOverlayRenderPayload).active === 'boolean',
  );
}

function resolveInitialViewport(explicit?: { width: number; height: number }): { width: number; height: number } {
  if (explicit && explicit.width > 0 && explicit.height > 0) {
    return { width: explicit.width, height: explicit.height };
  }
  if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
    return { width: window.innerWidth, height: window.innerHeight };
  }
  return { width: 1920, height: 1080 };
}

export const GameOverlayApp: React.FC<GameOverlayAppProps> = ({
  initialPayload,
  initialCalibrationPreview,
  initialDragging = false,
  initialViewport,
  initialTheme,
  demoMode,
}) => {
  const queryDemo = useMemo(() => readDemoQueryOptions(), []);
  const isDemo = Boolean(demoMode ?? queryDemo.isDemo);

  const [uiScale, setUiScale] = useState<number>(() =>
    clampUiScalePercent(initialPayload?.uiScale ?? queryDemo.initialScale ?? 100),
  );
  const [payload, setPayload] = useState<GameOverlayRenderPayload | null>(() => {
    if (initialPayload !== undefined) return initialPayload;
    if (isDemo) return buildDemoOverlayPayload(queryDemo.initialScale ?? 100);
    return null;
  });
  const [calibrationPreview, setCalibrationPreview] = useState<boolean>(() =>
    initialCalibrationPreview ?? queryDemo.initialCal,
  );
  const [isDragging, setIsDragging] = useState<boolean>(initialDragging);
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() =>
    resolveInitialViewport(initialViewport),
  );
  const overlayTheme: OverlayThemeKey = initialTheme ?? queryDemo.initialTheme ?? 'closure';

  // Ensure completely transparent, non-scrolling document root inside Electron overlay window
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    const body = document.body;
    html.classList.add('prts-hud-transparent', 'prts-game-overlay');
    const prevHtmlBg = html.style.background;
    const prevBodyBg = body.style.background;
    html.style.background = 'transparent';
    body.style.background = 'transparent';
    return () => {
      html.classList.remove('prts-game-overlay');
      html.style.background = prevHtmlBg;
      body.style.background = prevBodyBg;
    };
  }, []);

  // Track window viewport resize + documentElement ResizeObserver so hidden-to-shown transitions never retain stale geometry
  useEffect(() => {
    if (typeof window === 'undefined' || initialViewport) return;
    const syncSize = () => {
      const nextW = window.innerWidth;
      const nextH = window.innerHeight;
      if (nextW > 0 && nextH > 0) {
        setViewport(prev => (prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }));
      }
    };
    syncSize();
    window.addEventListener('resize', syncSize);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && typeof document !== 'undefined' && document.documentElement) {
      observer = new ResizeObserver(() => {
        syncSize();
      });
      observer.observe(document.documentElement);
    }
    return () => {
      window.removeEventListener('resize', syncSize);
      observer?.disconnect();
    };
  }, [initialViewport]);

  // Connect Electron gameOverlay IPC bridge when not in isolated demo mode
  useEffect(() => {
    if (isDemo) return;
    const bridge = getGameOverlayBridge();
    if (!bridge) return;
    let alive = true;

    const syncViewportFromWindowOrFallback = (fallbackW?: number, fallbackH?: number) => {
      if (initialViewport) return;
      if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
        const nextW = window.innerWidth;
        const nextH = window.innerHeight;
        setViewport(prev => (prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }));
        return;
      }
      if (
        typeof fallbackW === 'number'
        && typeof fallbackH === 'number'
        && fallbackW > 0
        && fallbackH > 0
      ) {
        setViewport(prev => (prev.width === fallbackW && prev.height === fallbackH ? prev : { width: fallbackW, height: fallbackH }));
      }
    };

    const applyBridgeState = (state: GameOverlayBridgeState | null | undefined) => {
      if (!alive || !state) return;
      if (typeof state.calibrationPreview === 'boolean') {
        setCalibrationPreview(state.calibrationPreview);
      }
      if (typeof state.dragging === 'boolean') {
        setIsDragging(state.dragging);
      }
      const nextScale = state.prefs?.uiScale ?? state.uiScale;
      if (typeof nextScale === 'number' && Number.isFinite(nextScale)) {
        setUiScale(clampUiScalePercent(nextScale));
      }
      syncViewportFromWindowOrFallback(state.viewportWidth, state.viewportHeight);
    };

    const applyPush = (raw: GameOverlayPayloadPush | GameOverlayRenderPayload | null) => {
      if (!alive) return;
      if (!raw) {
        setPayload(null);
        return;
      }
      if (isDirectRenderPayload(raw)) {
        setPayload(raw);
        if (typeof raw.uiScale === 'number') setUiScale(clampUiScalePercent(raw.uiScale));
        syncViewportFromWindowOrFallback();
        return;
      }
      const envelope = raw as GameOverlayPayloadPush;
      if ('payload' in envelope) {
        setPayload(envelope.payload ?? null);
      }
      if (typeof envelope.calibrationPreview === 'boolean') {
        setCalibrationPreview(envelope.calibrationPreview);
      }
      if (typeof envelope.dragging === 'boolean') {
        setIsDragging(envelope.dragging);
      }
      const nextScale = resolveOverlayEnvelopeUiScale(envelope);
      if (nextScale !== null) {
        setUiScale(nextScale);
      }
      syncViewportFromWindowOrFallback(envelope.viewportWidth, envelope.viewportHeight);
    };

    const offPayload = bridge.onPayload(applyPush);
    const offState = bridge.onState(applyBridgeState);
    void bridge.getState().then(applyBridgeState).catch(() => {});

    return () => {
      alive = false;
      offPayload();
      offState();
    };
  }, [isDemo, initialViewport]);

  const effectiveUiScale = clampUiScalePercent(uiScale);
  const goScale = Math.min(viewport.width / 1920, viewport.height / 1080) * (effectiveUiScale / 90);
  const totalSlots = payload?.totalSlots ?? 5;
  const activeMarkers = payload?.active ? payload.shopMarkers : [];
  const upgradeTargetLevel = payload?.active ? payload.upgradeTargetLevel : null;

  const upgradeRect = useMemo(
    () => (
      upgradeTargetLevel !== null
        ? computeUpgradeBoxRect(totalSlots, viewport.width, viewport.height, effectiveUiScale, overlayTheme)
        : null
    ),
    [upgradeTargetLevel, totalSlots, viewport.width, viewport.height, effectiveUiScale, overlayTheme],
  );

  const calTotalSlots = payload?.active ? totalSlots : 6;
  const calFirstSlot = Math.max(0, 6 - calTotalSlots);
  const calSlots = useMemo(
    () => Array.from({ length: 6 - calFirstSlot }, (_, i) => calFirstSlot + i),
    [calFirstSlot],
  );
  const calUpgradeRect = useMemo(
    () => (
      calibrationPreview && upgradeTargetLevel === null
        ? computeUpgradeBoxRect(calTotalSlots, viewport.width, viewport.height, effectiveUiScale, overlayTheme)
        : null
    ),
    [calibrationPreview, upgradeTargetLevel, calTotalSlots, viewport.width, viewport.height, effectiveUiScale, overlayTheme],
  );

  return (
    <div
      className="go-root"
      data-theme={overlayTheme}
      data-demo={isDemo ? '1' : '0'}
      style={{ '--go-scale': goScale.toFixed(4) } as React.CSSProperties}
    >
      {/* Board layer reserved for upcoming deployment guide overlay (Item 3) */}
      <div className="go-board-layer" data-layer="board" aria-hidden="true" />

      {/* Shop marker & calibration layer */}
      <div
        className="go-shop-layer"
        data-layer="shop"
        data-dragging={isDragging ? '1' : '0'}
        data-calibrating={calibrationPreview ? '1' : '0'}
      >
        {/* Active shop card highlight frames */}
        {activeMarkers.map(marker => {
          const rect = computeShopSlotRect(
            marker.visualSlot,
            viewport.width,
            viewport.height,
            effectiveUiScale,
            overlayTheme,
          );
          return (
            <div
              key={`${marker.visualSlot}:${marker.kind}:${marker.name}`}
              className="go-card-frame"
              data-tier={marker.tier}
              data-kind={marker.kind}
              data-slot={marker.visualSlot}
              style={{
                left: `${rect.x}px`,
                top: `${rect.y}px`,
                width: `${rect.width}px`,
                height: `${rect.height}px`,
              }}
            >
              <i className="go-corner is-tl" aria-hidden="true" />
              <i className="go-corner is-tr" aria-hidden="true" />
              <i className="go-corner is-bl" aria-hidden="true" />
              <i className="go-corner is-br" aria-hidden="true" />
              <div className="go-callout" data-tier={marker.tier}>
                <span className="go-callout-badge">{marker.badge}</span>
                <i className="go-callout-arrow" aria-hidden="true" />
              </div>
              {marker.subtag && (
                <span className="go-subtag">
                  {marker.subtag}
                </span>
              )}
            </div>
          );
        })}

        {/* Upgrade LEVEL button hint */}
        {upgradeTargetLevel !== null && upgradeRect && (
          <div
            className="go-upgrade-frame"
            data-level={upgradeTargetLevel}
            style={{
              left: `${upgradeRect.x}px`,
              top: `${upgradeRect.y}px`,
              width: `${upgradeRect.width}px`,
              height: `${upgradeRect.height}px`,
            }}
          >
            <i className="go-corner is-tl" aria-hidden="true" />
            <i className="go-corner is-tr" aria-hidden="true" />
            <i className="go-corner is-bl" aria-hidden="true" />
            <i className="go-corner is-br" aria-hidden="true" />
            <span className="go-upgrade-badge">
              升 {upgradeTargetLevel} 本
              <i className="go-callout-arrow" aria-hidden="true" />
            </span>
          </div>
        )}

        {/* Calibration wireframe preview (active shelf slots + non-overlapping LEVEL box + top-right pill) */}
        {calibrationPreview && (
          <div className="go-cal-layer" data-testid="overlay-calibration">
            {calSlots.map((slot, idx) => {
              const rect = computeShopSlotRect(
                slot,
                viewport.width,
                viewport.height,
                effectiveUiScale,
                overlayTheme,
              );
              return (
                <div
                  key={`cal-slot-${slot}`}
                  className="go-cal-slot"
                  data-slot={slot}
                  style={{
                    left: `${rect.x}px`,
                    top: `${rect.y}px`,
                    width: `${rect.width}px`,
                    height: `${rect.height}px`,
                  }}
                >
                  <span className="go-cal-tag">卡槽 {idx + 1}</span>
                </div>
              );
            })}
            {calUpgradeRect && (
              <div
                className="go-cal-slot is-level"
                style={{
                  left: `${calUpgradeRect.x}px`,
                  top: `${calUpgradeRect.y}px`,
                  width: `${calUpgradeRect.width}px`,
                  height: `${calUpgradeRect.height}px`,
                }}
              >
                <span className="go-cal-tag">LEVEL</span>
              </div>
            )}
            <div className="go-cal-pill">
              商店槽位校准预览 · UI {Math.round(effectiveUiScale)}%
            </div>
          </div>
        )}
      </div>

      {/* Dev/QA interactive preview strip (ONLY rendered when ?overlay-demo=1 / demoMode) */}
      {isDemo && (
        <div className="go-demo-bar">
          <span>描框演示 · {viewport.width}×{viewport.height}</span>
          <button
            type="button"
            className={calibrationPreview ? 'is-active' : ''}
            onClick={() => setCalibrationPreview(prev => !prev)}
          >
            {calibrationPreview ? '关闭校准预览' : '开启校准预览'}
          </button>
          <button
            type="button"
            onClick={() => {
              const next = effectiveUiScale >= 100 ? 90 : effectiveUiScale + 5;
              setUiScale(next);
              setPayload(prev => (prev ? { ...prev, uiScale: next } : buildDemoOverlayPayload(next)));
            }}
          >
            UI {Math.round(effectiveUiScale)}%
          </button>
        </div>
      )}
    </div>
  );
};

export default GameOverlayApp;
