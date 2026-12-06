// 青逝痕 Tenkinoko 制作
import React from 'react';
import { ClipboardPaste, Radio, RefreshCw, ScanLine } from 'lucide-react';
import { deriveBanScanDisplay, type BattleBanSyncState } from '../desktop/battleBanSync';
import { NpcapSetupBanner } from '../desktop/NpcapSetupBanner';
import { normalizeBanOperatorName } from '../utils/tacticalLogic';

interface Props {
  sync: BattleBanSyncState;
  currentBanned: string[];
  currentBannedOperators?: string[];
  onResync(): void;
  onScanWindow?(): void;
  onScanClipboard?(): void;
}

const SCAN_STEPS = ['自动监测', '监测新局', '检测Ban位', '检测完毕'] as const;
const MONITORING_HINT = '后台自动监测中：进入「1/3 确认本局信息」自动捕获新局并检测 Ban 位，选完策略进局后协议自动复核。';

const STATUS_HINT: Record<string, string> = {
  web: '网页预览模式：直接点选下方盟约标签筛选本局阵容。',
  starting: '正在连接本地采集与开局画面识别服务…',
  waiting: '等待明日方舟启动：进入「1/3 确认本局信息」自动捕获新局并检测 Ban 位，选完策略进局后协议自动复核。',
  connecting: '游戏已启动：进入「1/3 确认本局信息」自动捕获新局并检测 Ban 位，选完策略进局后协议自动复核。',
  permission: '实时协议采集需管理员权限；当前仍可使用开局画面 OCR 自动/手动识别禁选。',
  paused: '实时采集已暂停，可使用画面 OCR 识别或手动点选本局 Ban 盟约。',
  unavailable: '当前网络暂未采到对局流，可使用画面 OCR 识别或手动点选。',
  incompatible: '当前对局协议暂未识别，可使用画面 OCR 识别或手动点选。',
  failed: '本地战报服务未启动，仍可使用画面 OCR 识别或直接在下方手动点选。',
};

export function DesktopBanSync({ sync, currentBanned, currentBannedOperators, onResync, onScanWindow, onScanClipboard }: Props) {
  const syncedOps = sync.bannedOperators ?? [];
  const syncedOpCount = syncedOps.length || (sync.ocrBannedOperatorCount ?? 0);
  const noDownlinkFallback = Boolean(sync.matchKey && !sync.hasDownlink && sync.npcapInstalled === false && sync.bannedCovenants.length === 0 && syncedOpCount === 0);
  const synced = sync.bannedCovenants.length > 0 || syncedOpCount > 0 || sync.syncSource === 'ocr' || (sync.syncSource === 'packet' && Boolean(sync.matchKey) && !noDownlinkFallback);
  const sameCovAsSynced = currentBanned.length === sync.bannedCovenants.length
    && sync.bannedCovenants.every(name => currentBanned.includes(name));
  const sameOpsAsSynced = !currentBannedOperators || syncedOps.length === 0
    ? true
    : (
        currentBannedOperators.length === syncedOps.length
        && syncedOps.every(op => {
          const norm = normalizeBanOperatorName(op);
          return currentBannedOperators.some(cur => normalizeBanOperatorName(cur) === norm);
        })
      );
  const sameAsSynced = synced && sameCovAsSynced && sameOpsAsSynced;
  const { phase, stepIndex, pill: scanPill } = deriveBanScanDisplay(sync);
  const busyScanning = phase === 'detected' || phase === 'scanning';
  const busyManual = sync.ocrStatus === 'scanning' && sync.ocrSource !== 'auto';

  let message = STATUS_HINT[sync.status] ?? MONITORING_HINT;
  if (phase === 'detected') {
    message = '已监测到新局「1/3 确认本局信息」画面，正在拉取高清帧准备检测 Ban 位…';
  } else if (phase === 'scanning') {
    message = sync.ocrVisualStage === 'scanning'
      ? '正在扫描 26 项盟约与受限灰标…'
      : (sync.ocrMessage || '正在扫描 26 项盟约与受限灰标…');
  } else if (sync.ocrStatus === 'error' && sync.ocrMessage && !synced) {
    message = sync.ocrMessage;
  } else if (noDownlinkFallback) {
    message = '已连上对局但未收到下行场景；可点下方「OCR 识别画面」兜底读取禁选，或安装 Npcap 获取完整协议。';
  } else if (sync.syncSource === 'packet' && sync.bannedCovenants.length > 0) {
    message = `已从实时对局协议同步 ${sync.bannedCovenants.length} 项受限盟约（${sync.bannedCovenants.join('、')}）${syncedOpCount > 0 ? `，禁选干员 ${syncedOpCount} 人` : ''}。`;
  } else if (sync.syncSource === 'packet' && sync.matchKey && sync.bannedCovenants.length === 0) {
    message = syncedOpCount > 0
      ? `已从实时对局协议同步 0 项受限盟约，禁选干员 ${syncedOpCount} 人。`
      : '已从实时对局协议确认本局无受限盟约（0 Ban）。';
  } else if (sync.syncSource === 'ocr' && sync.ocrMessage) {
    message = sync.ocrMessage;
  } else if (sync.status === 'listening') {
    if (sync.matchKey && !sync.hasDownlink) {
      message = '已连上对局但未收到下行场景；可点下方「OCR 识别画面」兜底读取禁选，或安装 Npcap 获取完整协议。';
    } else {
      message = MONITORING_HINT;
    }
  }

  const toneClass = busyScanning
    ? undefined
    : sync.ocrStatus === 'error' && !synced
      ? 'd-warning'
      : synced
        ? (sync.syncSource === 'ocr' && !sync.ocrComplete ? 'd-warning' : 'd-success')
        : sync.status === 'permission' ? 'd-warning' : undefined;

  const showOcrProgress = busyScanning || (sync.syncSource === 'ocr' && (sync.ocrProgress > 0 || sync.ocrSeenCount > 0));
  let progressValue: number;
  let progressTone: 'is-detected' | 'is-scanning' | 'is-complete' | 'is-partial';
  let progressLabel: string;
  if (phase === 'detected') {
    progressValue = sync.ocrVisualStage === 'detected' ? 28 : Math.max(24, Math.min(42, sync.ocrProgress || 28));
    progressTone = 'is-detected';
    progressLabel = '监测到新局 · 正在锁定开局画面…';
  } else if (phase === 'scanning') {
    progressValue = sync.ocrVisualStage === 'scanning'
      ? 64
      : (sync.ocrSource === 'auto'
        ? Math.max(52, Math.min(94, sync.ocrProgress || 64))
        : Math.max(18, Math.min(94, sync.ocrProgress || 20)));
    progressTone = 'is-scanning';
    progressLabel = sync.ocrVisualStage === 'scanning'
      ? '检测 Ban 位中…'
      : (sync.ocrStageLabel
        && sync.ocrStageLabel !== '已读全 26/26'
        && !sync.ocrStageLabel.includes('读全')
        && !sync.ocrStageLabel.includes('完毕')
        ? sync.ocrStageLabel
        : '检测 Ban 位中…');
  } else if (phase === 'complete') {
    progressValue = 100;
    progressTone = 'is-complete';
    progressLabel = sync.ocrStageLabel.includes('18/18')
      ? `Ban 位检测完毕 · 18/18（${sync.bannedCovenants.length} 项受限）`
      : `Ban 位检测完毕 · 26/26（${sync.bannedCovenants.length} 项受限）`;
  } else {
    progressValue = Math.max(0, Math.min(96, sync.ocrProgress || Math.round((sync.ocrSeenCount / 26) * 100)));
    progressTone = 'is-partial';
    progressLabel = sync.ocrStageLabel || `已识别 ${sync.ocrSeenCount}/26`;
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
              <span className="d-scan-badges">
                {syncedOpCount > 0 && (
                  <span className="d-scan-op-badge" title={`本局已同步禁用干员 ${syncedOpCount} 人`}>
                    禁选干员 {syncedOpCount} 人
                  </span>
                )}
                <span className={`d-scan-pill ${scanPill.tone}`}>
                  {scanPill.dot && <i className="d-scan-dot" aria-hidden="true" />}
                  {scanPill.label}
                </span>
              </span>
            </div>
            <div className="d-scan-steps" role="list" aria-label="自动 Ban 位检测阶段">
              {SCAN_STEPS.map((step, idx) => {
                const isDone = idx < stepIndex || (idx === 3 && (phase === 'complete' || phase === 'verified'));
                const isActive = idx === stepIndex;
                const isPending = idx > stepIndex;
                const stepClass = [
                  'd-scan-step',
                  isDone ? 'is-done' : '',
                  isActive ? `is-active tone-${phase}` : '',
                  isPending ? 'is-pending' : '',
                ].filter(Boolean).join(' ');
                return (
                  <span
                    key={step}
                    role="listitem"
                    aria-current={isActive ? 'step' : undefined}
                    className={stepClass}
                  >
                    {step}
                  </span>
                );
              })}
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
              disabled={busyManual}
              onClick={onScanWindow}
              title="直接截取明日方舟窗口识别「1/3 确认本局信息」禁选（快捷键 Ctrl+Shift+F8）"
            >
              <ScanLine size={12} />{phase === 'detected' ? '监测到新局…' : phase === 'scanning' ? (sync.ocrSource === 'auto' ? '检测 Ban 位中…' : '识别中…') : 'OCR 识别画面'}
            </button>
          )}
          {sync.ocrAvailable && onScanClipboard && (
            <button
              type="button"
              className="d-button d-small"
              disabled={busyManual}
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
