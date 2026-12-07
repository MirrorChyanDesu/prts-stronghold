// 青逝痕 Tenkinoko 制作
import { useEffect, useMemo, useState } from 'react';
import { Eye, FileDown, Hourglass, ImageDown } from 'lucide-react';
import { DesktopDialog } from './DesktopDialog';
import { renderBattleReportHtml } from './battleReportDocument';
import { inlineUsedFontSlicesInCss, renderBattleReportPng } from './battleReportImage';
import { buildReportPortraitStrip, type ExportPortraitStrip } from './battleReportPortraits';
import { useDesktopTheme } from './desktopTheme';
import type { ReportSummary } from './battleReportExport';
import documentCss from './battleReportDocument.css?raw';
import misansFontCss from '../shared/misansFont.css?raw';

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('Failed to read PNG blob'));
    reader.readAsDataURL(blob);
  });
}

function keepInlinedFontFacesOnly(cssText: string): string {
  const blocks = cssText.match(/@font-face\s*\{[^}]*\}/g) ?? [];
  return blocks
    .filter(block => block.includes('data:font/woff2;base64,'))
    .join('\n');
}

function collectExportDocumentText(report: ReportSummary, themeId: ReturnType<typeof useDesktopTheme>): string {
  const rawHtml = renderBattleReportHtml(report, '', undefined, undefined, themeId, true);
  const plainText = rawHtml
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return `${plainText}${JSON.stringify(report)}0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz/%·—：（）≥≈+-×`;
}

export function BattleReportExportDialog({ report, onClose }: { report: ReportSummary; onClose(): void }) {
  const themeId = useDesktopTheme();
  const [portraits, setPortraits] = useState<ExportPortraitStrip | undefined>();
  const [embeddedFontCss, setEmbeddedFontCss] = useState('');
  const usedDocumentText = useMemo(() => collectExportDocumentText(report, themeId), [report, themeId]);
  useEffect(() => {
    let active = true;
    void buildReportPortraitStrip(report)
      .then(strip => { if (active) setPortraits(strip); })
      .catch(() => { if (active) setPortraits(undefined); });
    void inlineUsedFontSlicesInCss(misansFontCss, usedDocumentText)
      .then(inlined => {
        if (active) setEmbeddedFontCss(keepInlinedFontFacesOnly(inlined));
      })
      .catch(() => { if (active) setEmbeddedFontCss(''); });
    return () => { active = false; };
  }, [report, usedDocumentText]);
  const combinedCss = useMemo(
    () => (embeddedFontCss ? `${documentCss}\n${embeddedFontCss}` : documentCss),
    [embeddedFontCss],
  );
  const previewHtml = useMemo(
    () => renderBattleReportHtml(
      report,
      combinedCss,
      undefined,
      portraits,
      themeId,
      true,
    ),
    [report, combinedCss, portraits, themeId],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mobilePngDataUrl, setMobilePngDataUrl] = useState('');
  const isWebBrowser = typeof window !== 'undefined' && !window.electronAPI;
  useEffect(() => {
    setMobilePngDataUrl('');
  }, [previewHtml]);
  const saveImage = async () => {
    setBusy(true);
    setError('');
    try {
      const pngBlob = await renderBattleReportPng(previewHtml);
      if (isWebBrowser) {
        const dataUrl = await blobToDataUrl(pngBlob);
        if (dataUrl) setMobilePngDataUrl(dataUrl);
      }
      download(pngBlob, `${report.filename}.png`);
    }
    catch (err) {
      console.error('[PRTS Export PNG]', err);
      setError('长图未能生成，请重试或下载文档。');
    }
    finally { setBusy(false); }
  };
  const saveHtml = async () => {
    let htmlToSave = previewHtml;
    if (!embeddedFontCss) {
      try {
        const inlined = keepInlinedFontFacesOnly(await inlineUsedFontSlicesInCss(misansFontCss, usedDocumentText));
        if (inlined) {
          setEmbeddedFontCss(inlined);
          htmlToSave = renderBattleReportHtml(report, `${documentCss}\n${inlined}`, undefined, portraits, themeId, true);
        }
      } catch {
        // Fallback to documentCss without external font URLs.
      }
    }
    download(new Blob([htmlToSave], { type: 'text/html;charset=utf-8' }), `${report.filename}.html`);
  };
  return <DesktopDialog title="导出战报文档" onClose={onClose}>
    <div className="d-export-dialog">
      <div className="d-export-toolbar">
        <button type="button" className="d-button d-primary" title="下载完整战报长图（PNG）" disabled={busy} aria-busy={busy}
          onClick={saveImage}>{busy ? <Hourglass size={15} /> : <ImageDown size={15} />}下载图片</button>
        <button type="button" className="d-button" title="下载离线 HTML 文档"
          onClick={() => void saveHtml()}>
          <FileDown size={15} />下载文档</button>
        {mobilePngDataUrl && (
          <button type="button" className="d-button" onClick={() => setMobilePngDataUrl('')}>
            <Eye size={15} />返回交互预览
          </button>
        )}
        {mobilePngDataUrl && (
          <span className="d-export-save-tip" role="status">
            长图已就绪：如微信或浏览器未弹出下载，请直接长按下方图片保存到相册或转发
          </span>
        )}
        {error && <span role="alert">{error}</span>}
      </div>
      <div className="d-export-preview">
        {mobilePngDataUrl ? (
          <div className="d-export-png-scroll">
            <img className="d-export-png-img" src={mobilePngDataUrl} alt={`${report.filename}.png（长按保存图片）`} />
          </div>
        ) : (
          <iframe title="战报 HTML 视觉预览" srcDoc={previewHtml} sandbox="allow-same-origin" />
        )}
      </div>
    </div>
  </DesktopDialog>;
}
