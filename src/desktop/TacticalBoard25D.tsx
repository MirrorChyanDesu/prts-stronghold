// 青逝痕 Tenkinoko 制作
import React, { useEffect, useRef, useState } from 'react';
import {
  getActiveSeasonCatalog,
  type BoardQuad,
  type OfficialTileFeature,
  type SeasonCatalog,
  type SeasonMapEntry,
} from '../data/seasonCatalog';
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

const DEFAULT_BOARD_QUAD: BoardQuad = [
  [225, 134],
  [798, 134],
  [855, 326],
  [182, 326],
];

const CELL_POLY_PAD = 0.048;
const WHEEL_DIRS: readonly WorkshopDirection[] = ['up', 'right', 'down', 'left'];
const SWIPE_AIM_THRESHOLD = 18;

function resolveSwipeDirection(dx: number, dy: number): WorkshopDirection {
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'down' : 'up';
}

function createQuadProjector(quad: BoardQuad) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = quad;
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dy1 * dx2;
  const g = (sx * dy2 - sy * dx2) / det;
  const h = (dx1 * sy - dy1 * sx) / det;
  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + h * x3;
  const c = x0;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + h * y3;
  const f = y0;
  return (u: number, v: number): [number, number] => {
    const denom = g * u + h * v + 1;
    return [(a * u + b * v + c) / denom, (d * u + e * v + f) / denom];
  };
}

function getPolyKindClass(tileKind: TileKind, feature?: OfficialTileFeature): string {
  switch (tileKind) {
    case 'high':
      return feature?.kind === 'platform' ? 'w-poly-high is-platform' : 'w-poly-high w-poly-deployable';
    case 'ground':
      return 'w-poly-ground w-poly-deployable';
    case 'special':
      return 'w-poly-special';
    case 'box':
      return 'w-poly-box';
    case 'blueGate':
    case 'redGate':
    case 'hole':
      return 'w-poly-passthrough';
  }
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

  const [arenaView, setArenaView] = useState<'boss' | 'mid'>('boss');
  const [hoveredCoord, setHoveredCoord] = useState<string | null>(null);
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
    setArenaView('boss');
    setHoveredCoord(null);
  }, [map.id]);

  useEffect(() => {
    setHoveredCoord(null);
  }, [arenaView]);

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

  const hasMidArena = Boolean(map.midImageUrl && map.midTiles);
  const activeTiles = arenaView === 'mid' && map.midTiles ? map.midTiles : map.tiles;
  const activeImageUrl = arenaView === 'mid' && map.midImageUrl ? map.midImageUrl : map.imageUrl;
  const activeFeatures = arenaView === 'mid' && map.midTileFeatures ? map.midTileFeatures : map.tileFeatures;
  const isRealMap = Boolean(map.boardQuad && activeImageUrl);

  const rows = activeTiles.length;
  const cols = activeTiles[0]?.length ?? 10;

  let hasBlueGate = false;
  let hasRedGate = false;
  let hasSpecial = false;
  let hasBox = false;
  for (const row of activeTiles) {
    for (const kind of row) {
      if (kind === 'blueGate') hasBlueGate = true;
      if (kind === 'redGate') hasRedGate = true;
      if (kind === 'special') hasSpecial = true;
      if (kind === 'box') hasBox = true;
    }
  }
  const hasPlatform = Boolean(
    activeFeatures && Object.values(activeFeatures).some(feature => feature.kind === 'platform'),
  );

  const buildTileContext = (x: number, y: number, tileKind: TileKind) => {
    const placement = placementByCoord.get(`${x},${y}`);
    const canDeploy = isTileDeployable(tileKind);
    const terrain = TERRAIN_META[tileKind];
    const feature = activeFeatures?.[`${x},${y}`];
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
    const elevWarning = placement && !isRealMap ? checkPlacementElevationWarning(placement.opId, tileKind, catalog) : null;
    const unitWarning = placement && !canDeploy ? '常规场地此格不可部署' : elevWarning;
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
      y === rows - 1 ? 'is-edge-bottom' : '',
      x === 0 ? 'is-edge-left' : '',
      x === cols - 1 ? 'is-edge-right' : '',
    ].filter(Boolean).join(' ');

    const colLabel = MAP_COL_LABELS[x] ?? x + 1;
    const emptyTileLabel = isRealMap && !feature && (tileKind === 'high' || tileKind === 'ground')
      ? '可部署格'
      : (feature?.label ?? terrain.label);
    const titleText = placement
      ? `${formatOrderCircle(placement.order)} ${placement.opId}${tierRoman ? `（${tierRoman}阶）` : ''}（${dirMeta?.label ?? ''}）· ${colLabel}${y + 1}${interactive ? ' · 点击调朝向 / 拖动换位 / 右键撤下' : ''}${unitWarning ? `\n⚠ ${unitWarning}` : ''}`
      : `${colLabel}${y + 1} · ${emptyTileLabel}${isDanger ? ' · Boss可攻击范围' : ''}`;

    return {
      placement,
      canDeploy,
      terrain,
      feature,
      isDanger,
      avatar,
      tierRoman,
      isAiming,
      effectiveDir,
      dirMeta,
      unitWarning,
      isDragValidTarget,
      isDragInvalidTarget,
      tileClasses,
      wheelEdgeClasses,
      titleText,
    };
  };

  const renderUnitToken = (
    x: number,
    y: number,
    ctx: ReturnType<typeof buildTileContext>,
  ) => {
    const { placement, effectiveDir, avatar, tierRoman, isAiming, unitWarning } = ctx;
    if (!placement || !effectiveDir) return null;
    return (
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
        <div className="w-tile-unit-frame" data-tier={tierRoman}>
          {avatar ? (
            <img src={avatar} alt={placement.opId} loading="lazy" decoding="async" draggable={false} />
          ) : (
            <span className="w-tile-fallback">{placement.opId.slice(0, 2)}</span>
          )}
        </div>

        <UnitDirectionArrow dir={effectiveDir} />

        {unitWarning && (
          <span className="w-tile-warn" title={unitWarning}>!</span>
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
    );
  };

  const renderAimingWheel = (ctx: ReturnType<typeof buildTileContext>) => {
    const { isAiming, placement, effectiveDir, dirMeta, wheelEdgeClasses } = ctx;
    if (!isAiming || !placement) return null;
    return (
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
    );
  };

  const renderRealMap = () => {
    const imageWidth = map.imageWidth ?? 910;
    const imageHeight = map.imageHeight ?? 512;
    const activeQuad = arenaView === 'mid'
      ? (map.midBoardQuad ?? map.boardQuad ?? DEFAULT_BOARD_QUAD)
      : (map.boardQuad ?? DEFAULT_BOARD_QUAD);
    const project = createQuadProjector(activeQuad);

    const cells = activeTiles.flatMap((row, y) =>
      row.map((tileKind, x) => {
        const u0 = (x + CELL_POLY_PAD) / cols;
        const u1 = (x + 1 - CELL_POLY_PAD) / cols;
        const v0 = (y + CELL_POLY_PAD) / rows;
        const v1 = (y + 1 - CELL_POLY_PAD) / rows;
        const p0 = project(u0, v0);
        const p1 = project(u1, v0);
        const p2 = project(u1, v1);
        const p3 = project(u0, v1);
        const [cx, cy] = project((x + 0.5) / cols, (y + 0.5) / rows);
        const cellW = ((p1[0] - p0[0]) + (p2[0] - p3[0])) / 2;
        const cellH = ((p3[1] - p0[1]) + (p2[1] - p1[1])) / 2;
        const polyPoints = [p0, p1, p2, p3].map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
        const ctx = buildTileContext(x, y, tileKind);
        return { x, y, tileKind, polyPoints, cx, cy, cellW, cellH, ctx };
      }),
    );

    const colAxes = !compact
      ? Array.from({ length: cols }, (_, x) => {
        const [ax, ay] = project((x + 0.5) / cols, 0);
        return { label: MAP_COL_LABELS[x] ?? String(x + 1), x: ax, y: ay - 10 };
      })
      : [];

    const rowAxes = !compact
      ? Array.from({ length: rows }, (_, y) => {
        const [ax, ay] = project(0, (y + 0.5) / rows);
        return { label: String(y + 1), x: ax - 14, y: ay };
      })
      : [];

    return (
      <>
        <div
          className={`w-realmap-stage${compact ? ' is-compact' : ''}${interactive ? ' is-interactive' : ' is-readonly'}${draggingOpId ? ' is-dragging-unit' : ''}`}
          style={{ aspectRatio: `${imageWidth} / ${imageHeight}` }}
        >
          {/* Layer 1: Official Battlefield Map Media */}
          <div className="w-realmap-media">
            <img
              className="w-realmap-img"
              src={activeImageUrl}
              alt={map.name}
              draggable={false}
            />
            <div className="w-realmap-vignette" aria-hidden="true" />
          </div>

          {/* Layer 2: Precision Perspective SVG Tactical Polygons */}
          <svg
            className="w-realmap-svg"
            viewBox={`0 0 ${imageWidth} ${imageHeight}`}
            preserveAspectRatio="none"
          >
            {cells.map(({ x, y, tileKind, polyPoints, cx, cy, ctx }) => {
              const coordKey = `${x},${y}`;
              const isPointerHovered = interactive && !draggingOpId && hoveredCoord === coordKey;
              const polyClasses = [
                'w-realmap-poly',
                getPolyKindClass(tileKind, ctx.feature),
                ctx.isDanger ? 'is-danger' : '',
                interactive && ctx.canDeploy && selectedOpId ? 'is-ready' : '',
                isPointerHovered && ctx.canDeploy ? 'is-hover' : '',
                ctx.placement ? 'is-occupied' : '',
                ctx.isAiming ? 'is-aiming' : '',
                ctx.isDragValidTarget ? 'is-drop-target-valid' : '',
                ctx.isDragInvalidTarget ? 'is-drop-target-invalid' : '',
              ].filter(Boolean).join(' ');

              const showEmptyDeployMark =
                interactive &&
                !compact &&
                ctx.canDeploy &&
                !ctx.placement &&
                tileKind !== 'special' &&
                ctx.feature?.kind !== 'platform';

              return (
                <React.Fragment key={`poly-${x}-${y}`}>
                  <polygon
                    points={polyPoints}
                    className={polyClasses}
                    data-tile-x={x}
                    data-tile-y={y}
                    data-tile-kind={tileKind}
                    data-feature-kind={ctx.feature?.kind}
                  >
                    <title>{ctx.titleText}</title>
                  </polygon>
                  {showEmptyDeployMark && (
                    <path
                      className={`w-realmap-deploy-mark${selectedOpId || draggingOpId ? ' is-ready' : ''}${isPointerHovered || ctx.isDragValidTarget ? ' is-hover' : ''}`}
                      d={`M${(cx - 4.2).toFixed(1)},${cy.toFixed(1)}H${(cx + 4.2).toFixed(1)}M${cx.toFixed(1)},${(cy - 4.2).toFixed(1)}V${(cy + 4.2).toFixed(1)}`}
                      aria-hidden="true"
                    />
                  )}
                </React.Fragment>
              );
            })}

            {!compact && colAxes.map(axis => (
              <text
                key={`col-${axis.label}`}
                className="w-realmap-axis-text"
                x={axis.x.toFixed(1)}
                y={axis.y.toFixed(1)}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {axis.label}
              </text>
            ))}

            {!compact && rowAxes.map(axis => (
              <text
                key={`row-${axis.label}`}
                className="w-realmap-axis-text"
                x={axis.x.toFixed(1)}
                y={axis.y.toFixed(1)}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {axis.label}
              </text>
            ))}
          </svg>

          {/* Layer 3: Upright Interactive Tile Hit Targets & Operator Tokens */}
          <div
            className="w-realmap-tiles-layer"
            role="grid"
            aria-label={ariaLabel ?? `${map.name} 官方战场站位图`}
          >
            {cells.map(({ x, y, tileKind, cx, cy, cellW, cellH, ctx }) => {
              if (!ctx.canDeploy && !ctx.placement && tileKind !== 'special') {
                return null;
              }
              return (
                <div
                  key={`tile-${x}-${y}`}
                  role={interactive ? 'gridcell' : undefined}
                  tabIndex={interactive && (ctx.canDeploy || ctx.placement) ? 0 : undefined}
                  data-tile-x={x}
                  data-tile-y={y}
                  data-tile-kind={tileKind}
                  data-feature-kind={ctx.feature?.kind}
                  data-danger-zone={ctx.isDanger ? 'true' : undefined}
                  data-aiming-tile={ctx.isAiming ? 'true' : undefined}
                  className={ctx.tileClasses}
                  style={{
                    left: `${(cx / imageWidth) * 100}%`,
                    top: `${(cy / imageHeight) * 100}%`,
                    width: `${(cellW / imageWidth) * 100}%`,
                    height: `${(cellH / imageHeight) * 100}%`,
                  }}
                  onMouseEnter={interactive ? () => setHoveredCoord(`${x},${y}`) : undefined}
                  onMouseLeave={interactive ? () => setHoveredCoord(prev => (prev === `${x},${y}` ? null : prev)) : undefined}
                  onClick={interactive ? () => onTileClick?.(x, y, tileKind, ctx.placement) : undefined}
                  onKeyDown={interactive ? e => {
                    if ((e.key === 'Enter' || e.key === ' ') && (ctx.canDeploy || ctx.placement)) {
                      e.preventDefault();
                      onTileClick?.(x, y, tileKind, ctx.placement);
                    }
                  } : undefined}
                  onContextMenu={interactive ? e => {
                    if (!ctx.placement) return;
                    e.preventDefault();
                    onTileContextMenu?.(x, y, ctx.placement, e);
                  } : undefined}
                  title={ctx.titleText}
                >
                  {tileKind === 'special' && (
                    <span className="w-tile-special-badge" aria-hidden="true">[!]</span>
                  )}
                  {ctx.feature?.kind === 'platform' && !compact && (
                    <span className="w-tile-platform-badge" aria-hidden="true">射击台</span>
                  )}

                  {renderUnitToken(x, y, ctx)}
                  {renderAimingWheel(ctx)}
                </div>
              );
            })}
          </div>
        </div>

        {!compact && (
          <div className="w-board-25d-legend">
            <div className="w-board-25d-legend-items" aria-hidden="true">
              <span className="w-legend-chip is-deployable"><i />可部署格</span>
              {hasPlatform && <span className="w-legend-chip is-platform"><i />射击台</span>}
              {hasSpecial && (
                <span className="w-legend-chip is-special">
                  <i />
                  {map.specialTileLabel ? `特殊地块：${map.specialTileLabel}` : '特殊地块'}
                </span>
              )}
              {hasBox && <span className="w-legend-chip is-box"><i />阻隔工事</span>}
            </div>

            {hasMidArena && (
              <div className="w-arena-switch" role="group" aria-label="切换场地阶段">
                <button
                  type="button"
                  className="w-arena-switch-btn"
                  aria-pressed={arenaView === 'boss'}
                  onClick={() => setArenaView('boss')}
                >
                  领袖场地
                </button>
                <button
                  type="button"
                  className="w-arena-switch-btn"
                  aria-pressed={arenaView === 'mid'}
                  onClick={() => setArenaView('mid')}
                >
                  常规场地
                </button>
              </div>
            )}
          </div>
        )}
      </>
    );
  };

  const renderFallbackGrid = () => (
    <>
      <div className={`w-map-grid-shell${compact ? ' is-compact' : ''}`}>
        {!compact && (
          <div className="w-map-col-axis" aria-hidden="true">
            <span className="w-axis-corner" />
            {MAP_COL_LABELS.slice(0, cols).map(label => (
              <span key={label}>{label}</span>
            ))}
            <span className="w-axis-corner" />
          </div>
        )}
        <div className="w-map-rows-wrap">
          {!compact && (
            <div
              className="w-map-row-axis is-left"
              style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
              aria-hidden="true"
            >
              {Array.from({ length: rows }, (_, y) => (
                <span key={y}>{y + 1}</span>
              ))}
            </div>
          )}
          <div
            className={`w-map-grid${interactive ? ' is-interactive' : ' is-readonly'}${draggingOpId ? ' is-dragging-unit' : ''}`}
            style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
            role="grid"
            aria-label={ariaLabel ?? `${map.name} 战术网格`}
          >
            {activeTiles.map((row, y) =>
              row.map((tileKind, x) => {
                const ctx = buildTileContext(x, y, tileKind);
                return (
                  <div
                    key={`${x}-${y}`}
                    role={interactive ? 'gridcell' : undefined}
                    tabIndex={interactive && (ctx.canDeploy || ctx.placement) ? 0 : undefined}
                    data-tile-x={x}
                    data-tile-y={y}
                    data-tile-kind={tileKind}
                    data-danger-zone={ctx.isDanger ? 'true' : undefined}
                    data-aiming-tile={ctx.isAiming ? 'true' : undefined}
                    className={ctx.tileClasses}
                    onMouseEnter={interactive ? () => setHoveredCoord(`${x},${y}`) : undefined}
                  onMouseLeave={interactive ? () => setHoveredCoord(prev => (prev === `${x},${y}` ? null : prev)) : undefined}
                  onClick={interactive ? () => onTileClick?.(x, y, tileKind, ctx.placement) : undefined}
                    onKeyDown={interactive ? e => {
                      if ((e.key === 'Enter' || e.key === ' ') && (ctx.canDeploy || ctx.placement)) {
                        e.preventDefault();
                        onTileClick?.(x, y, tileKind, ctx.placement);
                      }
                    } : undefined}
                    onContextMenu={interactive ? e => {
                      if (!ctx.placement) return;
                      e.preventDefault();
                      onTileContextMenu?.(x, y, ctx.placement, e);
                    } : undefined}
                    title={ctx.titleText}
                  >
                    {tileKind === 'special' && (
                      <span className="w-tile-special-badge" aria-hidden="true">[!]</span>
                    )}

                    {ctx.placement && ctx.effectiveDir ? (
                      renderUnitToken(x, y, ctx)
                    ) : (
                      <div className="w-tile-terrain-art" aria-hidden="true">
                        {tileKind === 'blueGate' && <BlueGateSvg />}
                        {tileKind === 'redGate' && <RedGateSvg />}
                        {tileKind === 'box' && <BoxCrateSvg />}
                        {!compact && (
                          <span className="w-tile-label">{ctx.terrain.shortLabel}</span>
                        )}
                      </div>
                    )}

                    {renderAimingWheel(ctx)}
                  </div>
                );
              }),
            )}
          </div>
          {!compact && (
            <div
              className="w-map-row-axis is-right"
              style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
              aria-hidden="true"
            >
              {Array.from({ length: rows }, (_, y) => (
                <span key={y}>{y + 1}</span>
              ))}
            </div>
          )}
        </div>
        {!compact && (
          <div className="w-board-25d-legend">
            <div className="w-board-25d-legend-items" aria-hidden="true">
              <span className="w-legend-chip is-high"><i />高台</span>
              <span className="w-legend-chip is-ground"><i />地面</span>
              {map.bossDangerZone && <span className="w-legend-chip is-danger"><i />Boss 危险区</span>}
              {hasBlueGate && <span className="w-legend-chip is-blue"><i />蓝门保护点</span>}
              <span className="w-legend-chip is-hostile"><i />右侧敌袭警戒</span>
            </div>
          </div>
        )}
      </div>
    </>
  );

  return (
    <div
      className={`w-board-25d-scene${isRealMap ? ' is-realmap' : ''}${compact ? ' is-compact' : ''}${interactive ? ' is-interactive' : ' is-readonly'}${hasBlueGate ? ' has-blue-gate' : ''}${hasRedGate ? ' has-red-gate' : ''}`}
      data-testid="tactical-board-25d"
    >
      {isRealMap ? renderRealMap() : renderFallbackGrid()}
    </div>
  );
};
