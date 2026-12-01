// 青逝痕 Tenkinoko 制作
import React, { useMemo, useState } from 'react';
import { Compass, Layers, Maximize2 } from 'lucide-react';
import { getActiveSeasonCatalog, type SeasonCatalog, type SeasonMapEntry } from '../data/seasonCatalog';
import { resolveCatalogMap, type WorkshopFormation } from './lineupWorkshopModel';
import {
  CIRCLED_NUMS,
  DIR_ARROW,
  MAP_COL_LABELS,
  TERRAIN_META,
  TacticalBoard25D,
  formatOrderCircle,
} from './TacticalBoard25D';
import { useDragScroll } from './useDragScroll';

export {
  CIRCLED_NUMS,
  DIR_ARROW,
  MAP_COL_LABELS,
  TERRAIN_META,
  formatOrderCircle,
};

export function getConfiguredWorkshopMaps(
  mapPositions: Record<string, WorkshopFormation[]> | undefined,
  catalog: SeasonCatalog = getActiveSeasonCatalog(),
): { map: SeasonMapEntry; formations: WorkshopFormation[]; placedCount: number }[] {
  if (!mapPositions) return [];
  const officialIds = new Set(catalog.maps.map(m => m.id));
  const mergedByMapId = new Map<string, WorkshopFormation[]>();
  const entries = Object.entries(mapPositions).sort(([a], [b]) =>
    (officialIds.has(a) ? 0 : 1) - (officialIds.has(b) ? 0 : 1),
  );
  for (const [rawMapId, list] of entries) {
    const resolved = resolveCatalogMap(catalog, rawMapId);
    if (!resolved || !Array.isArray(list)) continue;
    const nonEmpty = list.filter(f => f.placements.length > 0);
    if (!nonEmpty.length) continue;
    const bucket = mergedByMapId.get(resolved.id) ?? [];
    const seenIds = new Set(bucket.map(f => f.formationId));
    for (const f of nonEmpty) {
      if (!seenIds.has(f.formationId)) {
        seenIds.add(f.formationId);
        bucket.push(f);
      } else {
        bucket.push({ ...f, formationId: `${f.formationId}-${rawMapId}` });
      }
    }
    mergedByMapId.set(resolved.id, bucket);
  }
  const result: { map: SeasonMapEntry; formations: WorkshopFormation[]; placedCount: number }[] = [];
  for (const map of catalog.maps) {
    const formations = mergedByMapId.get(map.id);
    if (!formations?.length) continue;
    const placedOps = new Set(formations.flatMap(f => f.placements.map(p => p.opId)));
    result.push({ map, formations, placedCount: placedOps.size });
  }
  return result;
}

interface WorkshopMapPreviewProps {
  mapPositions: Record<string, WorkshopFormation[]>;
  catalog?: SeasonCatalog;
  unitTiers?: ReadonlyMap<string, string>;
  compact?: boolean;
  onOpenFull?: () => void;
}

export const WorkshopMapPreview: React.FC<WorkshopMapPreviewProps> = ({
  mapPositions,
  catalog = getActiveSeasonCatalog(),
  unitTiers,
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
            title="放大查看官方战场站位图"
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

      <TacticalBoard25D
        map={activeEntry.map}
        placements={activeFormation.placements}
        catalog={catalog}
        unitTiers={unitTiers}
        interactive={false}
        compact={compact}
        ariaLabel={`${activeEntry.map.name} ${activeFormation.name}`}
      />
    </div>
  );
};
