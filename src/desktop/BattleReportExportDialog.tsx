// 青逝痕 Tenkinoko 制作
import { useEffect, useMemo, useState } from 'react';
import { FileDown, Hourglass, ImageDown } from 'lucide-react';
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
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BattleReportExportDialog({ report, onClose }: { report: ReportSummary; onClose(): void }) {
  const themeId = useDesktopTheme();
  const [portraits, setPortraits] = useState<ExportPortraitStrip | undefined>();
  const [embeddedFontCss, setEmbeddedFontCss] = useState('');
  useEffect(() => {
    let active = true;
    void buildReportPortraitStrip(report)
      .then(strip => { if (active) setPortraits(strip); })
      .catch(() => { if (active) setPortraits(undefined); });
    void inlineUsedFontSlicesInCss(misansFontCss, `${JSON.stringify(report)}0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz/%·—：（）`)
      .then(inlined => { if (active) setEmbeddedFontCss(inlined); })
      .catch(() => { if (active) setEmbeddedFontCss(''); });
    return () => { active = false; };
  }, [report]);
  const previewHtml = useMemo(
    () => renderBattleReportHtml(
      report,
      embeddedFontCss ? `${embeddedFontCss}\n${documentCss}` : documentCss,
      undefined,
      portraits,
      themeId,
      Boolean(embeddedFontCss),
    ),
    [report, portraits, themeId, embeddedFontCss],
  );
  const standaloneHtml = useMemo(
    () => renderBattleReportHtml(report, documentCss, undefined, portraits, themeId),
    [report, portraits, themeId],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const saveImage = async () => {
    setBusy(true);
    setError('');
    try { download(await renderBattleReportPng(previewHtml), `${report.filename}.png`); }
    catch (err) {
      console.error('[PRTS Export PNG]', err);
      setError('长图未能生成，请重试或下载文档。');
    }
    finally { setBusy(false); }
  };
  return <DesktopDialog title="导出战报文档" onClose={onClose}>
    <div className="d-export-dialog">
      <div className="d-export-toolbar">
        <button type="button" className="d-button d-primary" title="下载完整战报长图（PNG）" disabled={busy} aria-busy={busy}
          onClick={saveImage}>{busy ? <Hourglass size={15} /> : <ImageDown size={15} />}下载图片</button>
        <button type="button" className="d-button" title="下载离线 HTML 文档"
          onClick={() => download(new Blob([standaloneHtml], { type: 'text/html;charset=utf-8' }), `${report.filename}.html`)}>
          <FileDown size={15} />下载文档</button>
        {error && <span role="alert">{error}</span>}
      </div>
      <div className="d-export-preview">
        <iframe title="战报 HTML 视觉预览" srcDoc={previewHtml} sandbox="allow-same-origin" />
      </div>
    </div>
  </DesktopDialog>;
}
