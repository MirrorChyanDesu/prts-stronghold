// 青逝痕 Tenkinoko 制作
import React, { useEffect, useRef, useState } from 'react';
import { getActiveSeasonCatalog, type SeasonCatalog, type SeasonMapEntry } from '../data/seasonCatalog';
import { getPrimaryOperatorAvatar } from '../data/prtsAvatars';
import type { TileKind } from '../data/strongholdData';
import {
  checkPlacementElevationWarning,
  isTileDeployable,
  type WorkshopDirection,
  type WorkshopPlacement,
} from './lineupWorkshopModel';

export const MAP_COL_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] as const;

export const TERRAIN_META: Record<TileKind, { label: string; shortLabel: string; className: string }> = {
  ground: { label: '地面可部署位', shortLabel: '地面', className: 'is-ground' },
  high: { label: '高台可部署位', shortLabel: '高台', className: 'is-high' },
  hole: { label: '落穴（不可部署）', shortLabel: '落穴', className: 'is-hole' },
  box: { label: '障碍（不可部署）', shortLabel: '障碍', className: 'is-box' },
  special: { label: '特殊装置格（可部署）', shortLabel: '装置', className: 'is-special' },
  blueGate: { label: '我方防御点（蓝门）', shortLabel: '蓝门', className: 'is-blue-gate' },
  redGate: { label: '敌方入侵点（红门）', shortLabel: '红门', className: 'is-red-gate' },
};

export const DIR_ARROW: Record<WorkshopDirection, { glyph: string; label: string }> = {
  up: { glyph: '↑', label: '朝上' },
  right: { glyph: '→', label: '朝右' },
  down: { glyph: '↓', label: '朝下' },
  left: { glyph: '←', label: '朝左' },
};

export const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮'] as const;

export function formatOrderCircle(order: number): string {
  return CIRCLED_NUMS[order - 1] ?? String(order);
}

const WHEEL_DIRS: readonly WorkshopDirection[] = ['up', 'right', 'down', 'left'];
const SWIPE_AIM_THRESHOLD = 18;

function resolveSwipeDirection(dx: number, dy: number): WorkshopDirection {
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'down' : 'up';
}

function BlueGateSvg() {
  return (
    <svg viewBox="0 0 32 32" className="w-tile-gate-svg is-blue" aria-hidden="true">
      <rect x="4" y="4" width="24" height="24" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeOpacity="0.65" />
      <path
        d="M16 7.5L23 10.6V16.2C23 20.5 19.9 23.8 16 25.2C12.1 23.8 9 20.5 9 16.2V10.6L16 7.5Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function RedGateSvg() {
  return (
    <svg viewBox="0 0 32 32" className="w-tile-gate-svg is-red" aria-hidden="true">
      <rect x="4" y="4" width="24" height="24" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeOpacity="0.65" />
      <path
        d="M16 8L24.5 23H7.5L16 8Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <rect x="15.1" y="13.2" width="1.8" height="5.2" rx="0.6" fill="currentColor" />
      <circle cx="16" cy="20.3" r="1.05" fill="currentColor" />
    </svg>
  );
}

function BoxCrateSvg() {
  return (
    <svg viewBox="0 0 32 32" className="w-tile-box-svg" aria-hidden="true">
      <rect x="4" y="4" width="24" height="24" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.55" />
      <line x1="6" y1="6" x2="26" y2="26" stroke="currentColor" strokeWidth="1.8" strokeOpacity="0.62" />
      <line x1="26" y1="6" x2="6" y2="26" stroke="currentColor" strokeWidth="1.8" strokeOpacity="0.62" />
      <rect x="11" y="11" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.3" strokeOpacity="0.45" />
    </svg>
  );
}

function UnitDirectionArrow({ dir }: { dir: WorkshopDirection }) {
  const dirMeta = DIR_ARROW[dir];
  return (
    <span className={`w-unit-dir-arrow is-${dir}`} data-dir={dir} aria-label={dirMeta.label}>
      <svg viewBox="0 0 24 24" className="w-unit-dir-svg" aria-hidden="true">
        <path
          d="M12 2.5L21 15.5H15.2V21.5H8.8V15.5H3L12 2.5Z"
          fill="#ffe600"
          stroke="#090c12"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export interface TacticalBoard25DProps {
  map: SeasonMapEntry;
  placements: readonly WorkshopPlacement[];
  catalog?: SeasonCatalog;
  unitTiers?: ReadonlyMap<string, string>;
  interactive?: boolean;
  compact?: boolean;
  selectedOpId?: string | null;
  aimingOpId?: string | null;
  draggingOpId?: string | null;
  hoverTile?: { x: number; y: number } | null;
  onTileClick?: (x: number, y: number, tileKind: TileKind, placement?: WorkshopPlacement) => void;
  onTileContextMenu?: (x: number, y: number, placement?: WorkshopPlacement, e?: React.MouseEvent<HTMLDivElement>) => void;
  onUnitPointerDown?: (opId: string, x: number, y: number, e: React.PointerEvent<HTMLElement>) => void;
  onSetDirection?: (opId: string, dir: WorkshopDirection) => void;
  onRemoveUnit?: (opId: string) => void;
  onCloseAiming?: () => void;
  ariaLabel?: string;
}

export const TacticalBoard25D: React.FC<TacticalBoard25DProps> = ({
  map,
  placements,
  catalog = getActiveSeasonCatalog(),
  unitTiers,
  interactive = false,
  compact = false,
  selectedOpId = null,
  aimingOpId = null,
  draggingOpId = null,
  hoverTile = null,
  onTileClick,
  onTileContextMenu,
  onUnitPointerDown,
  onSetDirection,
  onRemoveUnit,
  onCloseAiming,
  ariaLabel,
}) => {
  const placementByCoord = new Map<string, WorkshopPlacement>(
    placements.map(p => [`${p.x},${p.y}`, p]),
  );

  const [swipePreview, setSwipePreview] = useState<{ opId: string; dir: WorkshopDirection } | null>(null);
  const swipeSessionRef = useRef<{
    opId: string;
    pointerId: number;
    startX: number;
    startY: number;
    previewDir: WorkshopDirection | null;
  } | null>(null);
  const suppressWheelClickRef = useRef(false);
  const cleanupSwipeListenersRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setSwipePreview(null);
    swipeSessionRef.current = null;
    cleanupSwipeListenersRef.current?.();
    cleanupSwipeListenersRef.current = null;
  }, [aimingOpId, map.id]);

  useEffect(() => () => {
    cleanupSwipeListenersRef.current?.();
    cleanupSwipeListenersRef.current = null;
  }, []);

  useEffect(() => {
    if (!interactive || !aimingOpId || !onCloseAiming) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onCloseAiming();
      }
    };
    const onWindowPointerDown = (ev: PointerEvent) => {
      const target = ev.target as Element | null;
      if (target?.closest('[data-dir-wheel="true"], [data-aiming-tile="true"]')) return;
      onCloseAiming();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onWindowPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onWindowPointerDown);
    };
  }, [aimingOpId, interactive, onCloseAiming]);

  const startWheelSwipe = (opId: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !interactive) return;
    const target = e.target as Element | null;
    if (target?.closest('.w-dir-wheel-remove')) return;

    cleanupSwipeListenersRef.current?.();
    const session = {
      opId,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      previewDir: null as WorkshopDirection | null,
    };
    swipeSessionRef.current = session;

    const finish = (commit: boolean) => {
      cleanupSwipeListenersRef.current?.();
      cleanupSwipeListenersRef.current = null;
      const active = swipeSessionRef.current;
      swipeSessionRef.current = null;
      setSwipePreview(null);
      if (commit && active?.previewDir) {
        suppressWheelClickRef.current = true;
        window.setTimeout(() => {
          suppressWheelClickRef.current = false;
        }, 0);
        onSetDirection?.(active.opId, active.previewDir);
        onCloseAiming?.();
      }
    };

    const onMove = (ev: PointerEvent) => {
      const active = swipeSessionRef.current;
      if (!active || ev.pointerId !== active.pointerId) return;
      const dx = ev.clientX - active.startX;
      const dy = ev.clientY - active.startY;
      if (Math.hypot(dx, dy) <= SWIPE_AIM_THRESHOLD) {
        if (active.previewDir !== null) {
          active.previewDir = null;
          setSwipePreview(null);
        }
        return;
      }
      const nextDir = resolveSwipeDirection(dx, dy);
      if (active.previewDir !== nextDir) {
        active.previewDir = nextDir;
        setSwipePreview({ opId: active.opId, dir: nextDir });
      }
    };

    const onUp = (ev: PointerEvent) => {
      const active = swipeSessionRef.current;
      if (!active || ev.pointerId !== active.pointerId) return;
      finish(true);
    };

    const onCancel = (ev: PointerEvent) => {
      const active = swipeSessionRef.current;
      if (!active || ev.pointerId !== active.pointerId) return;
      finish(false);
    };

    const onBlur = () => finish(false);

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onBlur);
    cleanupSwipeListenersRef.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onBlur);
    };
  };

  let hasBlueGate = false;
  let hasRedGate = false;
  for (const row of map.tiles) {
    for (const kind of row) {
      if (kind === 'blueGate') hasBlueGate = true;
      if (kind === 'redGate') hasRedGate = true;
    }
  }

  return (
    <div
      className={`w-board-25d-scene${compact ? ' is-compact' : ''}${interactive ? ' is-interactive' : ' is-readonly'}${hasBlueGate ? ' has-blue-gate' : ''}${hasRedGate ? ' has-red-gate' : ''}`}
      data-testid="tactical-board-25d"
    >
      <div className={`w-map-grid-shell${compact ? ' is-compact' : ''}`}>
        {!compact && (
          <div className="w-map-col-axis" aria-hidden="true">
            <span className="w-axis-corner" />
            {MAP_COL_LABELS.map(label => (
              <span key={label}>{label}</span>
            ))}
            <span className="w-axis-corner" />
          </div>
        )}
        <div className="w-map-rows-wrap">
          {!compact && (
            <div className="w-map-row-axis is-left" aria-hidden="true">
              {Array.from({ length: 6 }, (_, y) => (
                <span key={y}>{y + 1}</span>
              ))}
            </div>
          )}
          <div
            className={`w-map-grid${interactive ? ' is-interactive' : ' is-readonly'}${draggingOpId ? ' is-dragging-unit' : ''}`}
            role="grid"
            aria-label={ariaLabel ?? `${map.name} 10×6 战术网格`}
          >
            {map.tiles.map((row, y) =>
              row.map((tileKind, x) => {
                const placement = placementByCoord.get(`${x},${y}`);
                const canDeploy = isTileDeployable(tileKind);
                const terrain = TERRAIN_META[tileKind];
                const dz = map.bossDangerZone;
                const isDanger = Boolean(dz && x >= dz.minX && x <= dz.maxX && y >= dz.minZ && y <= dz.maxZ);
                const avatar = placement ? getPrimaryOperatorAvatar(placement.opId) : null;
                const opEntry = placement ? catalog.operatorByName.get(placement.opId) : undefined;
                const tierRoman = placement ? (unitTiers?.get(placement.opId) ?? opEntry?.tierRoman) : undefined;
                const isAiming = Boolean(interactive && placement && aimingOpId === placement.opId);
                const effectiveDir: WorkshopDirection | null = placement
                  ? (isAiming && swipePreview?.opId === placement.opId ? swipePreview.dir : placement.dir)
                  : null;
                const dirMeta = effectiveDir ? DIR_ARROW[effectiveDir] : null;
                const elevWarning = placement
                  ? checkPlacementElevationWarning(placement.opId, tileKind, catalog)
                  : null;
                const isHovered = Boolean(hoverTile && hoverTile.x === x && hoverTile.y === y);
                const isDragValidTarget = Boolean(draggingOpId && isHovered && canDeploy);
                const isDragInvalidTarget = Boolean(draggingOpId && isHovered && !canDeploy);

                const tileClasses = [
                  'w-tile',
                  terrain.className,
                  isDanger ? 'is-danger' : '',
                  interactive ? (canDeploy ? 'is-deployable' : 'is-blocked') : '',
                  interactive && canDeploy && selectedOpId ? 'is-ready' : '',
                  placement ? 'is-occupied' : '',
                  isAiming ? 'is-aiming' : '',
                  isDragValidTarget ? 'is-drop-target-valid' : '',
                  isDragInvalidTarget ? 'is-drop-target-invalid' : '',
                ].filter(Boolean).join(' ');

                const wheelEdgeClasses = [
                  'w-dir-wheel',
                  y === 0 ? 'is-edge-top' : '',
                  y === 5 ? 'is-edge-bottom' : '',
                  x === 0 ? 'is-edge-left' : '',
                  x === 9 ? 'is-edge-right' : '',
                ].filter(Boolean).join(' ');

                return (
                  <div
                    key={`${x}-${y}`}
                    role={interactive ? 'gridcell' : undefined}
                    tabIndex={interactive && (canDeploy || placement) ? 0 : undefined}
                    data-tile-x={x}
                    data-tile-y={y}
                    data-tile-kind={tileKind}
                    data-danger-zone={isDanger ? 'true' : undefined}
                    data-aiming-tile={isAiming ? 'true' : undefined}
                    className={tileClasses}
                    onClick={interactive ? () => onTileClick?.(x, y, tileKind, placement) : undefined}
                    onKeyDown={interactive ? e => {
                      if ((e.key === 'Enter' || e.key === ' ') && (canDeploy || placement)) {
                        e.preventDefault();
                        onTileClick?.(x, y, tileKind, placement);
                      }
                    } : undefined}
                    onContextMenu={interactive ? e => {
                      if (!placement) return;
                      e.preventDefault();
                      onTileContextMenu?.(x, y, placement, e);
                    } : undefined}
                    title={
                      placement
                        ? `${formatOrderCircle(placement.order)} ${placement.opId}（${dirMeta?.label ?? ''}）· ${MAP_COL_LABELS[x]}${y + 1}${interactive ? ' · 点击调朝向 / 拖动换位 / 右键撤下' : ''}${elevWarning ? `\n⚠ ${elevWarning}` : ''}`
                        : `${MAP_COL_LABELS[x]}${y + 1} · ${terrain.label}${isDanger ? ' · Boss可攻击范围' : ''}`
                    }
                  >
                    {tileKind === 'special' && (
                      <span className="w-tile-special-badge" aria-hidden="true">[!]</span>
                    )}

                    {placement && effectiveDir ? (
                      <div
                        className="w-tile-unit"
                        data-map-draggable={interactive ? 'true' : undefined}
                        draggable={false}
                        onDragStart={e => e.preventDefault()}
                        onPointerDownCapture={interactive && onUnitPointerDown ? e => {
                          if (e.button !== 0 || isAiming) return;
                          const target = e.target as Element | null;
                          if (target?.closest('.w-tile-remove, .w-dir-wheel')) return;
                          e.stopPropagation();
                          onUnitPointerDown(placement.opId, x, y, e);
                        } : undefined}
                      >
                        <div className="w-tile-unit-frame">
                          {avatar ? (
                            <img src={avatar} alt={placement.opId} loading="lazy" draggable={false} />
                          ) : (
                            <span className="w-tile-fallback">{placement.opId.slice(0, 2)}</span>
                          )}
                          {tierRoman && <span className="w-tile-tier">{tierRoman}</span>}
                          <span className="w-tile-order">{formatOrderCircle(placement.order)}</span>
                          <div className="w-tile-unit-footer">
                            {!compact && <span className="w-tile-name">{placement.opId}</span>}
                            <span className="w-tile-hp-bar" aria-hidden="true" />
                          </div>
                        </div>

                        <UnitDirectionArrow dir={effectiveDir} />

                        {elevWarning && (
                          <span className="w-tile-warn" title={elevWarning}>!</span>
                        )}

                        {interactive && onRemoveUnit && (
                          <button
                            type="button"
                            className="w-tile-remove"
                            aria-label={`撤下 ${placement.opId}`}
                            title={`撤下 ${placement.opId}`}
                            onPointerDownCapture={e => e.stopPropagation()}
                            onClick={e => {
                              e.stopPropagation();
                              onRemoveUnit(placement.opId);
                            }}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="w-tile-terrain-art" aria-hidden="true">
                        {tileKind === 'blueGate' && <BlueGateSvg />}
                        {tileKind === 'redGate' && <RedGateSvg />}
                        {tileKind === 'box' && <BoxCrateSvg />}
                        {!compact && (
                          <span className="w-tile-label">{terrain.shortLabel}</span>
                        )}
                      </div>
                    )}

                    {isAiming && placement && (
                      <div
                        className={wheelEdgeClasses}
                        data-dir-wheel="true"
                        data-no-drag-scroll="true"
                        role="group"
                        aria-label={`设置 ${placement.opId} 部署朝向`}
                        onClick={e => e.stopPropagation()}
                        onPointerDown={e => {
                          if (e.button === 0) e.stopPropagation();
                          startWheelSwipe(placement.opId, e);
                        }}
                      >
                        <div className="w-dir-wheel-ring" aria-hidden="true" />
                        <div className="w-dir-wheel-core" aria-hidden="true">
                          <span className="w-dir-wheel-glyph">{dirMeta?.glyph}</span>
                          <small>滑动</small>
                        </div>
                        {WHEEL_DIRS.map(dir => {
                          const meta = DIR_ARROW[dir];
                          const isActive = effectiveDir === dir;
                          return (
                            <button
                              key={dir}
                              type="button"
                              className={`w-dir-sector is-${dir}${isActive ? ' is-active' : ''}`}
                              aria-label={meta.label}
                              aria-pressed={isActive}
                              onClick={e => {
                                e.stopPropagation();
                                if (suppressWheelClickRef.current) return;
                                onSetDirection?.(placement.opId, dir);
                                onCloseAiming?.();
                              }}
                            >
                              <span>{meta.glyph}</span>
                            </button>
                          );
                        })}
                        {onRemoveUnit && (
                          <button
                            type="button"
                            className="w-dir-wheel-remove"
                            aria-label={`撤下 ${placement.opId}`}
                            onPointerDownCapture={e => e.stopPropagation()}
                            onClick={e => {
                              e.stopPropagation();
                              onRemoveUnit(placement.opId);
                              onCloseAiming?.();
                            }}
                          >
                            撤下
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              }),
            )}
          </div>
          {!compact && (
            <div className="w-map-row-axis is-right" aria-hidden="true">
              {Array.from({ length: 6 }, (_, y) => (
                <span key={y}>{y + 1}</span>
              ))}
            </div>
          )}
        </div>
        {!compact && (
          <div className="w-board-25d-legend" aria-hidden="true">
            <span className="w-legend-chip is-high"><i />高台</span>
            <span className="w-legend-chip is-ground"><i />地面</span>
            {map.bossDangerZone && <span className="w-legend-chip is-danger"><i />Boss 危险区</span>}
            {hasBlueGate && <span className="w-legend-chip is-blue"><i />蓝门保护点</span>}
            <span className="w-legend-chip is-hostile"><i />右侧敌袭警戒</span>
          </div>
        )}
      </div>
    </div>
  );
};
