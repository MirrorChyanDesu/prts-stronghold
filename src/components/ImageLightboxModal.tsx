// 青逝痕 Tenkinoko 制作
import React, { useEffect, useRef, useState } from 'react';
import { Download, Images, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useResolvedLineupImage } from '../desktop/lineupImageStore';
import { buildInfographicFilename, downloadPngBlob, exportDataUrlAsPngBlob } from '../desktop/lineupInfographic';
import { advanceMediaElementFallback } from '../shared/prtsEndpoints';

interface ImageLightboxModalProps {
  initialUrl: string | null;
  initialTitle?: string;
  onClose: () => void;
}

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = ({
  initialUrl,
  initialTitle,
  onClose,
}) => {
  const resolvedUrl = useResolvedLineupImage(initialUrl);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; baseX: number; baseY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    baseX: 0,
    baseY: 0,
  });

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [initialUrl]);

  useEffect(() => {
    if (!initialUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [initialUrl, onClose]);

  if (!initialUrl) return null;

  const title = initialTitle || '高清一图流攻略图';
  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleDownload = async () => {
    if (!resolvedUrl) return;
    try {
      const blob = await exportDataUrlAsPngBlob(resolvedUrl);
      downloadPngBlob(blob, buildInfographicFilename(title));
    } catch {
      // 回退直接打开原链接下载
      const a = document.createElement('a');
      a.href = resolvedUrl;
      a.download = buildInfographicFilename(title);
      a.click();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="高清一图流检视器"
      className="fixed inset-0 z-50 bg-[#070A0F]/95 flex flex-col"
    >
      <div className="flex items-center justify-between px-6 py-3.5 border-b border-[#252B36] bg-[#0F131A]">
        <div className="flex items-center gap-3 min-w-0">
          <Images className="w-5 h-5 text-[#FFE600] shrink-0" />
          <h2 className="text-base font-semibold text-slate-100 truncate">
            {title}
          </h2>
          <span className="text-xs text-slate-400 hidden sm:inline">
            · 滚轮缩放 · 左键拖拽平移 · 双击还原
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setZoom(z => Math.max(0.4, Number((z - 0.25).toFixed(2))))}
            className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#181E28] hover:bg-[#232B39] border border-[#2C3545] rounded-sm transition-colors whitespace-nowrap shrink-0 flex items-center gap-1"
            aria-label="缩小图片"
          >
            <ZoomOut className="w-3.5 h-3.5" />
            <span>缩小</span>
          </button>
          <span className="text-xs font-mono-tabular text-[#FFE600] px-2 min-w-[46px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom(z => Math.min(4, Number((z + 0.25).toFixed(2))))}
            className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#181E28] hover:bg-[#232B39] border border-[#2C3545] rounded-sm transition-colors whitespace-nowrap shrink-0 flex items-center gap-1"
            aria-label="放大图片"
          >
            <ZoomIn className="w-3.5 h-3.5" />
            <span>放大</span>
          </button>
          <button
            type="button"
            onClick={resetView}
            className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#181E28] hover:bg-[#232B39] border border-[#2C3545] rounded-sm transition-colors whitespace-nowrap shrink-0 flex items-center gap-1"
            aria-label="重置缩放"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>重置</span>
          </button>
          {resolvedUrl && (
            <button
              type="button"
              onClick={() => void handleDownload()}
              className="px-3 py-1.5 text-xs font-medium text-[#00E5FF] bg-[#0B1C24] hover:bg-[#112A36] border border-[#155E75] rounded-sm transition-colors whitespace-nowrap shrink-0 flex items-center gap-1"
              aria-label="下载 PNG"
            >
              <Download className="w-3.5 h-3.5" />
              <span>下载 PNG</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="ml-2 px-3.5 py-1.5 text-xs font-bold text-[#0B0C0E] bg-[#FFE600] hover:bg-[#FACC15] rounded-sm transition-colors whitespace-nowrap shrink-0 flex items-center gap-1"
            aria-label="关闭检视器"
          >
            <X className="w-4 h-4" />
            <span>关闭</span>
          </button>
        </div>
      </div>

      <div
        className="flex-1 overflow-auto flex items-start justify-center p-6 bg-[#070A0F] select-none"
        style={{ cursor: dragRef.current.active ? 'grabbing' : 'grab' }}
        onWheel={e => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.15 : -0.15;
          setZoom(z => Math.max(0.4, Math.min(4, Number((z + delta).toFixed(2)))));
        }}
        onDoubleClick={resetView}
        onPointerDown={e => {
          if (e.button !== 0) return;
          dragRef.current = {
            active: true,
            startX: e.clientX,
            startY: e.clientY,
            baseX: pan.x,
            baseY: pan.y,
          };
        }}
        onPointerMove={e => {
          if (!dragRef.current.active) return;
          setPan({
            x: dragRef.current.baseX + (e.clientX - dragRef.current.startX),
            y: dragRef.current.baseY + (e.clientY - dragRef.current.startY),
          });
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onPointerCancel={() => {
          dragRef.current.active = false;
        }}
      >
        {resolvedUrl ? (
          <div
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transformOrigin: 'top center',
            }}
          >
            <img
              src={resolvedUrl}
              alt={title}
              draggable={false}
              referrerPolicy="no-referrer"
              onError={e => { advanceMediaElementFallback(e.currentTarget, initialUrl || resolvedUrl); }}
              className="max-w-full rounded-sm border border-[#252B36] shadow-2xl bg-[#0D1016]"
            />
          </div>
        ) : (
          <div className="text-sm text-slate-400 self-center">正在加载本地缓存图片…</div>
        )}
      </div>
    </div>
  );
};
