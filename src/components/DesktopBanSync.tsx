// 青逝痕 Tenkinoko 制作
import React from 'react';
import { ClipboardPaste, Radio, RefreshCw, ScanLine } from 'lucide-react';
import type { BattleBanSyncState } from '../desktop/battleBanSync';
import { NpcapSetupBanner } from '../desktop/NpcapSetupBanner';

interface Props {
  sync: BattleBanSyncState;
  currentBanned: string[];
  onResync(): void;
  onScanWindow?(): void;
  onScanClipboard?(): void;
}

const STATUS_HINT: Record<string, string> = {
  web: '网页预览模式：直接点选下方盟约标签筛选本局阵容。',
  starting: '正在连接本地采集与开局画面识别服务…',
  waiting: '等待明日方舟启动：进入「1/3 确认本局信息」自动秒录禁选（支持单屏遮挡穿透，亦可点下方重扫），选完策略进局后协议自动复核。',
  connecting: '游戏已启动：进入「1/3 确认本局信息」自动秒录禁选（支持单屏遮挡穿透，亦可点下方重扫），选完策略进局后协议自动复核。',
  permission: '实时协议采集需管理员权限；当前仍可使用开局画面 OCR 自动/手动识别禁选。',
  paused: '实时采集已暂停，可使用画面 OCR 识别或手动点选本局 Ban 盟约。',
  unavailable: '当前网络暂未采到对局流，可使用画面 OCR 识别或手动点选。',
  incompatible: '当前对局协议暂未识别，可使用画面 OCR 识别或手动点选。',
  failed: '本地战报服务未启动，仍可使用画面 OCR 识别或直接在下方手动点选。',
};

export function DesktopBanSync({ sync, currentBanned, onResync, onScanWindow, onScanClipboard }: Props) {
  const noDownlinkFallback = Boolean(sync.matchKey && !sync.hasDownlink && sync.npcapInstalled === false && sync.bannedCovenants.length === 0);
  const synced = sync.bannedCovenants.length > 0 || sync.syncSource === 'ocr' || (sync.syncSource === 'packet' && Boolean(sync.matchKey) && !noDownlinkFallback);
  const sameAsSynced = synced
    && currentBanned.length === sync.bannedCovenants.length
    && sync.bannedCovenants.every(name => currentBanned.includes(name));
  const scanning = sync.ocrStatus === 'scanning';

  let message = STATUS_HINT[sync.status] ?? '进入「1/3 确认本局信息」自动秒录禁选（支持单屏遮挡穿透，亦可点下方重扫），选完策略进局后协议自动复核。';
  if (scanning && sync.ocrMessage) {
    message = sync.ocrMessage;
  } else if (sync.ocrStatus === 'error' && sync.ocrMessage && !synced) {
    message = sync.ocrMessage;
  } else if (noDownlinkFallback) {
    message = '已连上对局但未收到下行场景；可点下方「OCR 识别画面」兜底读取禁选，或安装 Npcap 获取完整协议。';
  } else if (sync.syncSource === 'packet' && sync.bannedCovenants.length > 0) {
    message = `已从实时对局协议同步 ${sync.bannedCovenants.length} 项受限盟约（${sync.bannedCovenants.join('、')}）。`;
  } else if (sync.syncSource === 'packet' && sync.matchKey && sync.bannedCovenants.length === 0) {
    message = '已从实时对局协议确认本局无受限盟约（0 Ban）。';
  } else if (sync.syncSource === 'ocr' && sync.ocrMessage) {
    message = sync.ocrMessage;
  } else if (sync.status === 'listening') {
    if (sync.matchKey && !sync.hasDownlink) {
      message = '已连上对局但未收到下行场景；可点下方「OCR 识别画面」兜底读取禁选，或安装 Npcap 获取完整协议。';
    } else {
      message = '本地守护中：进入「1/3 确认本局信息」自动秒录禁选（支持单屏遮挡穿透，亦可点下方重扫），选完策略进局后协议自动复核。';
    }
  }

  const toneClass = sync.ocrStatus === 'error' && !synced
    ? 'd-warning'
    : synced
      ? (sync.syncSource === 'ocr' && !sync.ocrComplete ? 'd-warning' : 'd-success')
      : sync.status === 'permission' ? 'd-warning' : undefined;

  const showOcrProgress = scanning || (sync.syncSource === 'ocr' && (sync.ocrProgress > 0 || sync.ocrSeenCount > 0));
  const progressValue = scanning
    ? Math.max(12, Math.min(96, sync.ocrProgress || 25))
    : (sync.ocrComplete ? 100 : Math.max(0, Math.min(96, sync.ocrProgress || Math.round((sync.ocrSeenCount / 26) * 100))));
  const progressTone = scanning ? 'is-scanning' : (sync.ocrComplete ? 'is-complete' : 'is-partial');
  const progressLabel = sync.ocrStageLabel
    || (scanning
      ? (sync.ocrSource === 'auto' ? '自动扫描开局画面…' : '正在隐藏悬浮窗并识别画面…')
      : sync.ocrComplete ? 'OCR 已读全' : `已识别 ${sync.ocrSeenCount}/26`);

  let scanPill: { tone: 'is-monitoring' | 'is-scanning' | 'is-complete' | 'is-partial'; label: string; dot?: boolean } | null = null;
  if (scanning && sync.ocrSource === 'auto') {
    scanPill = { tone: 'is-scanning', label: '⚡ 自动扫描中…' };
  } else if (scanning) {
    scanPill = { tone: 'is-scanning', label: '手动识别中…' };
  } else if (sync.syncSource === 'packet' && Boolean(sync.matchKey) && !noDownlinkFallback) {
    scanPill = { tone: 'is-complete', label: '✓ 协议已复核' };
  } else if (sync.syncSource === 'ocr' && sync.ocrComplete) {
    scanPill = {
      tone: 'is-complete',
      label: sync.ocrStageLabel.includes('18/18') ? '✓ 已读全 18/18' : '✓ 已读全 26/26',
    };
  } else if (sync.syncSource === 'ocr' && !sync.ocrComplete) {
    scanPill = { tone: 'is-partial', label: `↻ 待补齐 ${sync.ocrSeenCount}/26` };
  } else if (!synced && sync.ocrAvailable && sync.liveRound === null) {
    scanPill = { tone: 'is-monitoring', label: '自动监测中', dot: true };
  }

  return (
    <section className="d-scan" aria-label="对局盟约自动同步与OCR兜底">
      <div className="d-scan-status" aria-live="polite">
        {scanPill ? (
          <>
            <div className="d-scan-head">
              <span className="d-scan-title">
                <Radio size={12} />
                <span>开局禁选同步</span>
              </span>
              <span className={`d-scan-pill ${scanPill.tone}`}>
                {scanPill.dot && <i className="d-scan-dot" aria-hidden="true" />}
                {scanPill.label}
              </span>
            </div>
            <p className={toneClass}>{message}</p>
          </>
        ) : (
          <p className={toneClass}>
            <Radio size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
            {message}
          </p>
        )}
        {showOcrProgress && (
          <div className={`d-ocr-progress ${progressTone}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressValue} aria-label={progressLabel}>
            <div className="d-ocr-progress-head">
              <span>{progressLabel}</span>
              <b>{progressValue}%</b>
            </div>
            <div className="d-ocr-progress-track">
              <i className="d-ocr-progress-fill" style={{ width: `${progressValue}%` }} />
            </div>
          </div>
        )}
        <div className="d-inline" style={{ flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
          {sync.ocrAvailable && onScanWindow && (
            <button
              type="button"
              className="d-button d-small"
              disabled={scanning}
              onClick={onScanWindow}
              title="直接截取明日方舟窗口识别「1/3 确认本局信息」禁选（快捷键 Ctrl+Shift+F8）"
            >
              <ScanLine size={12} />{scanning ? (sync.ocrSource === 'auto' ? '自动扫描中…' : '识别中…') : 'OCR 识别画面'}
            </button>
          )}
          {sync.ocrAvailable && onScanClipboard && (
            <button
              type="button"
              className="d-button d-small"
              disabled={scanning}
              onClick={onScanClipboard}
              title="从剪贴板粘贴截图识别盟约禁选"
            >
              <ClipboardPaste size={12} />粘贴截图
            </button>
          )}
          {synced && !sameAsSynced && (
            <button type="button" className="d-button d-small" onClick={onResync}>
              <RefreshCw size={12} />恢复自动识别结果
            </button>
          )}
        </div>
      </div>
      <NpcapSetupBanner
        api={window.electronAPI?.battleReports}
        npcapInstalled={sync.npcapInstalled}
        installState={sync.npcapInstall}
        compact
      />
    </section>
  );
}
