// 青逝痕 Tenkinoko 制作
import React, { useMemo, useState } from 'react';
import { Compass, Layers, Maximize2 } from 'lucide-react';
import { getActiveSeasonCatalog, type SeasonCatalog, type SeasonMapEntry } from '../data/seasonCatalog';
import { getPrimaryOperatorAvatar } from '../data/prtsAvatars';
import type { TileKind } from '../data/strongholdData';
import type { WorkshopDirection, WorkshopFormation } from './lineupWorkshopModel';
import { useDragScroll } from './useDragScroll';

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

export function getConfiguredWorkshopMaps(
  mapPositions: Record<string, WorkshopFormation[]> | undefined,
  catalog: SeasonCatalog = getActiveSeasonCatalog(),
): { map: SeasonMapEntry; formations: WorkshopFormation[]; placedCount: number }[] {
  if (!mapPositions) return [];
  const result: { map: SeasonMapEntry; formations: WorkshopFormation[]; placedCount: number }[] = [];
  for (const map of catalog.maps) {
    const formations = (mapPositions[map.id] ?? []).filter(f => f.placements.length > 0);
    if (!formations.length) continue;
    const placedOps = new Set(formations.flatMap(f => f.placements.map(p => p.opId)));
    result.push({ map, formations, placedCount: placedOps.size });
  }
  return result;
}

interface WorkshopMapPreviewProps {
  mapPositions: Record<string, WorkshopFormation[]>;
  catalog?: SeasonCatalog;
  compact?: boolean;
  onOpenFull?: () => void;
}

export const WorkshopMapPreview: React.FC<WorkshopMapPreviewProps> = ({
  mapPositions,
  catalog = getActiveSeasonCatalog(),
  compact = false,
  onOpenFull,
}) => {
  const configured = useMemo(
    () => getConfiguredWorkshopMaps(mapPositions, catalog),
    [mapPositions, catalog],
  );
  const [selectedMapId, setSelectedMapId] = useState<string>(configured[0]?.map.id ?? '');
  const [selectedFormationId, setSelectedFormationId] = useState<string>('');

  const activeEntry = configured.find(entry => entry.map.id === selectedMapId) ?? configured[0];
  const activeFormation = activeEntry?.formations.find(f => f.formationId === selectedFormationId)
    ?? activeEntry?.formations[0];
  const tabsDragRef = useDragScroll<HTMLDivElement>({ direction: 'horizontal', wheelHorizontal: true });

  if (!activeEntry || !activeFormation) {
    return (
      <div className="w-map-preview-empty">
        <Compass size={16} />
        <span>尚未配置地图站位图</span>
      </div>
    );
  }

  const placementMap = new Map(activeFormation.placements.map(p => [`${p.x},${p.y}`, p]));

  return (
    <div className={`w-map-preview${compact ? ' is-compact' : ''}`}>
      <div className="w-map-preview-bar">
        <div ref={tabsDragRef} className="w-map-preview-tabs w-scroll w-drag-scroll" role="tablist" aria-label="已配置地图">
          {configured.map(({ map, placedCount }) => (
            <button
              key={map.id}
              type="button"
              role="tab"
              aria-selected={map.id === activeEntry.map.id}
              className="w-map-preview-tab"
              onClick={() => {
                setSelectedMapId(map.id);
                setSelectedFormationId('');
              }}
              title={map.name}
            >
              <span>{map.shortName}</span>
              <small>{placedCount}</small>
            </button>
          ))}
        </div>
        {compact && onOpenFull && (
          <button
            type="button"
            className="w-btn w-btn-ghost w-btn-xs"
            onClick={onOpenFull}
            title="放大查看 10×6 站位图"
          >
            <Maximize2 size={12} />
            <span>放大</span>
          </button>
        )}
      </div>

      {activeEntry.formations.length > 1 && (
        <div className="w-map-preview-forms" role="tablist" aria-label="阵型变阵">
          {activeEntry.formations.map(f => (
            <button
              key={f.formationId}
              type="button"
              role="tab"
              aria-selected={f.formationId === activeFormation.formationId}
              className="w-map-preview-form-pill"
              onClick={() => setSelectedFormationId(f.formationId)}
            >
              <Layers size={11} />
              <span>{f.name}</span>
              <small>({f.placements.length})</small>
            </button>
          ))}
        </div>
      )}

      {!compact && activeFormation.condition && (
        <div className="w-map-preview-condition">
          <span>触发条件：</span>
          <strong>{activeFormation.condition}</strong>
        </div>
      )}

      <div className={`w-map-grid-shell${compact ? ' is-compact' : ''}`}>
        {!compact && (
          <div className="w-map-col-axis" aria-hidden="true">
            <span />
            {MAP_COL_LABELS.map(label => (
              <span key={label}>{label}</span>
            ))}
          </div>
        )}
        <div className="w-map-rows-wrap">
          {!compact && (
            <div className="w-map-row-axis" aria-hidden="true">
              {Array.from({ length: 6 }, (_, y) => (
                <span key={y}>{y + 1}</span>
              ))}
            </div>
          )}
          <div className="w-map-grid is-readonly" role="grid" aria-label={`${activeEntry.map.name} ${activeFormation.name}`}>
            {activeEntry.map.tiles.map((row, y) =>
              row.map((tileKind, x) => {
                const placement = placementMap.get(`${x},${y}`);
                const terrain = TERRAIN_META[tileKind];
                const avatar = placement ? getPrimaryOperatorAvatar(placement.opId) : null;
                const opEntry = placement ? catalog.operatorByName.get(placement.opId) : undefined;
                const dirMeta = placement ? DIR_ARROW[placement.dir] : null;
                return (
                  <div
                    key={`${x}-${y}`}
                    className={`w-tile ${terrain.className}${placement ? ' is-occupied' : ''}`}
                    title={
                      placement
                        ? `${formatOrderCircle(placement.order)} ${placement.opId} (${dirMeta?.label ?? ''}) · ${MAP_COL_LABELS[x]}${y + 1}`
                        : `${MAP_COL_LABELS[x]}${y + 1} · ${terrain.label}`
                    }
                  >
                    {placement ? (
                      <div className="w-tile-unit">
                        {avatar ? (
                          <img src={avatar} alt={placement.opId} loading="lazy" draggable={false} />
                        ) : (
                          <span className="w-tile-fallback">{placement.opId.slice(0, 2)}</span>
                        )}
                        {opEntry?.tierRoman && <span className="w-tile-tier">{opEntry.tierRoman}</span>}
                        <span className="w-tile-order">{formatOrderCircle(placement.order)}</span>
                        {dirMeta && (
                          <span className={`w-tile-dir is-${placement.dir}`} aria-label={dirMeta.label}>
                            {dirMeta.glyph}
                          </span>
                        )}
                        {!compact && <span className="w-tile-name">{placement.opId}</span>}
                      </div>
                    ) : (
                      !compact && <span className="w-tile-label">{terrain.shortLabel}</span>
                    )}
                  </div>
                );
              }),
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
