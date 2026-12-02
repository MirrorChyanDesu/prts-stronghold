// 青逝痕 Tenkinoko 制作
import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, RotateCcw, Sparkles, X } from 'lucide-react';
import type { HotUpdateState } from '../desktop/battleReports';
import { formatHotPatchLabel, formatUiVersionLabel, parseHotUpdateChangelog } from '../utils/hotUpdateDisplay';
import {
  markHotUpdatePrompted,
  readHotUpdatePromptRecord,
  shouldAutoPromptHotUpdate,
} from '../utils/hotUpdatePrompt';

interface UpdateBridge {
  getState(): string;
  check(): void;
  downloadUi(): void;
  applyRestart(): void;
  confirmHealthy(): void;
  rollback(): void;
  openNativeUpdate(): void;
}

declare global {
  interface Window { PRTSUpdate?: UpdateBridge }
}

export interface MobileHotUpdateSummary {
  label: string;
  hasUpdate: boolean;
  isReady: boolean;
}

export function MobileHotUpdateControl({
  variant = 'full',
  overlay,
  headless = false,
  externalOpenSignal = 0,
  onSummaryChange,
}: {
  variant?: 'full' | 'lite';
  overlay: boolean;
  headless?: boolean;
  externalOpenSignal?: number;
  onSummaryChange?: (summary: MobileHotUpdateSummary) => void;
}) {
  const bridge = window.PRTSUpdate;
  const [state, setState] = useState<HotUpdateState>();
  const dialog = useRef<HTMLDialogElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const autoPromptedKeysRef = useRef<Set<string>>(new Set());
  const lastSignalRef = useRef(externalOpenSignal);

  const sync = useCallback(function read() {
    window.clearTimeout(timer.current);
    if (!bridge) return;
    const next: HotUpdateState = JSON.parse(bridge.getState());
    setState(next);
    if (next.status === 'checking' || next.status === 'downloading') timer.current = window.setTimeout(read, 400);
  }, [bridge]);

  useEffect(() => {
    if (!bridge) return;
    bridge.confirmHealthy();
    if (overlay) return;
    sync();
    let lastCheckAt = 0;
    const silentCheck = (minGapMs: number) => {
      const now = Date.now();
      if (now - lastCheckAt < minGapMs) return;
      lastCheckAt = now;
      bridge.check();
      sync();
    };
    const initial = window.setTimeout(() => silentCheck(0), 1500);
    const poll = window.setInterval(() => silentCheck(150_000), 180_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') silentCheck(60_000);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearTimeout(timer.current);
    };
  }, [bridge, overlay, sync]);

  useEffect(() => {
    if (overlay || !state) return;
    const stored = readHotUpdatePromptRecord();
    const decision = shouldAutoPromptHotUpdate(state, stored);
    if (decision.shouldOpen && decision.versionKey) {
      const sessionKey = `${decision.today}:${decision.versionKey}`;
      if (!autoPromptedKeysRef.current.has(sessionKey) && dialog.current) {
        autoPromptedKeysRef.current.add(sessionKey);
        markHotUpdatePrompted(decision.versionKey);
        if (!dialog.current.open) {
          try {
            dialog.current.showModal();
          } catch {
            // ignore WebView showModal errors when dialog is not attached
          }
        }
      }
    }
  }, [overlay, state]);

  useEffect(() => {
    if (externalOpenSignal <= lastSignalRef.current) return;
    lastSignalRef.current = externalOpenSignal;
    if (!bridge || !dialog.current) return;
    sync();
    if (!dialog.current.open) {
      try {
        dialog.current.showModal();
      } catch {
        // ignore
      }
    }
  }, [bridge, externalOpenSignal, sync]);

  useEffect(() => {
    if (!state || !onSummaryChange) return;
    const ready = Boolean(state.stagedUiVersion && state.activeKind !== 'pending');
    const hasUpdate = Boolean(state.availableUi || state.nativeUpdate || ready);
    const label = ready
      ? '重启更新'
      : state.availableUi
        ? `可更 ${formatHotPatchLabel(state.availableUi.version)}`
        : state.nativeUpdate
          ? `新版 v${state.nativeUpdate.version}`
          : formatUiVersionLabel(state.uiVersion, state.nativeVersion, state.activeKind);
    onSummaryChange({ label, hasUpdate, isReady: ready });
  }, [onSummaryChange, state]);

  if (!bridge || overlay || !state) return null;
  const busy = state.status === 'checking' || state.status === 'downloading';
  const ready = Boolean(state.stagedUiVersion && state.activeKind !== 'pending');
  const available = Boolean(state.availableUi || state.nativeUpdate || ready);
  const changelog = parseHotUpdateChangelog(state.availableUi?.notes);
  const prevPatchLabel = state.previousUiVersion ? formatHotPatchLabel(state.previousUiVersion) : '';
  const targetPatchLabel = formatHotPatchLabel(state.stagedUiVersion ?? state.availableUi?.version);

  return (
    <div className={`m-update m-update-${variant}`} style={headless ? { margin: 0, width: 0, height: 0, overflow: 'visible' } : undefined}>
      {!headless && (
        <button
          type="button"
          className="m-update-trigger"
          aria-label={available ? '有可用更新' : '应用更新'}
          title="应用更新"
          onClick={() => { sync(); dialog.current?.showModal(); }}
        >
          <Download size={16} />{available && <i aria-hidden="true" />}
        </button>
      )}
      <dialog className="m-update-dialog" ref={dialog} aria-label="版本与热更新">
        <header>
          <h2>版本与热更新</h2>
          <button type="button" aria-label="关闭" onClick={() => dialog.current?.close()}><X size={18} /></button>
        </header>
        <div className="m-update-verbar">
          <span>当前版本</span>
          <strong>{formatUiVersionLabel(state.uiVersion, state.nativeVersion, state.activeKind)}</strong>
        </div>
        {state.announcement && <p className="m-update-news">{state.announcement}</p>}
        {(state.availableUi || ready) && (
          <div className="m-update-changelog-box">
            <div className="m-update-changelog-title">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Sparkles size={13} />
                {ready ? '已就绪 · 更新内容' : '本次更新内容'}
              </span>
              {targetPatchLabel && <span>{targetPatchLabel}</span>}
            </div>
            {changelog.length > 0 ? (
              <ul className="m-update-changelog-list">
                {changelog.map((item, idx) => <li key={idx}>{item}</li>)}
              </ul>
            ) : (
              <p className="m-update-news" style={{ margin: 0, fontSize: 12.5 }}>
                {ready ? '更新包已就绪，点击下方按钮立即生效。' : '包含界面与功能增量优化，无需重新安装 APK。'}
              </p>
            )}
          </div>
        )}
        <div aria-live="polite">
          {state.status === 'up-to-date' && <p style={{ fontSize: 12.5, opacity: 0.85 }}>当前已是最新版本</p>}
          {state.error && <p role="alert" style={{ color: '#fca5a5', fontSize: 12.5 }}>{state.error}</p>}
          {state.status === 'downloading' && (
            <label style={{ display: 'block', fontSize: 12.5 }}>
              正在下载 {state.downloadProgress}%
              <progress max={100} value={state.downloadProgress} />
            </label>
          )}
        </div>
        {ready && (
          <button type="button" onClick={() => bridge.applyRestart()}>
            <RefreshCw size={15} />立即应用并刷新 ({formatHotPatchLabel(state.stagedUiVersion)})
          </button>
        )}
        {state.availableUi && !ready && (
          <button type="button" disabled={busy} onClick={() => { bridge.downloadUi(); sync(); }}>
            <Download size={15} />立即下载更新 ({formatHotPatchLabel(state.availableUi.version)})
          </button>
        )}
        {state.nativeUpdate && (
          <button type="button" onClick={() => { bridge.openNativeUpdate(); sync(); }}>
            下载新版 APK · v{state.nativeUpdate.version}
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => { bridge.check(); sync(); }}>
          <RefreshCw size={15} />{state.status === 'checking' ? '正在检查…' : '检查更新'}
        </button>
        {state.activeKind !== 'builtin' && (
          <button type="button" disabled={busy} onClick={() => bridge.rollback()}>
            <RotateCcw size={15} />{prevPatchLabel ? `回退上一版本 (${prevPatchLabel})` : '回退上一版本'}
          </button>
        )}
      </dialog>
    </div>
  );
}
