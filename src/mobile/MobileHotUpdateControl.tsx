import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, X } from 'lucide-react';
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

export function MobileHotUpdateControl({ variant = 'full', overlay }: { variant?: 'full' | 'lite'; overlay: boolean }) {
  const bridge = window.PRTSUpdate;
  const [state, setState] = useState<HotUpdateState>();
  const dialog = useRef<HTMLDialogElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const autoPromptedKeysRef = useRef<Set<string>>(new Set());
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

  if (!bridge || overlay || !state) return null;
  const busy = state.status === 'checking' || state.status === 'downloading';
  const ready = state.stagedUiVersion && state.activeKind !== 'pending';
  const available = Boolean(state.availableUi || state.nativeUpdate || ready);
  const changelog = parseHotUpdateChangelog(state.availableUi?.notes);
  return <div className={`m-update m-update-${variant}`}>
    <button type="button" className="m-update-trigger" aria-label={available ? '有可用更新' : '应用更新'} title="应用更新"
      onClick={() => { sync(); dialog.current?.showModal(); }}>
      <Download size={16} />{available && <i aria-hidden="true" />}
    </button>
    <dialog className="m-update-dialog" ref={dialog} aria-label="应用更新">
      <header><h2>应用更新</h2><button type="button" aria-label="关闭" onClick={() => dialog.current?.close()}><X size={18} /></button></header>
      <p>当前版本 {formatUiVersionLabel(state.uiVersion, state.nativeVersion, state.activeKind)}</p>
      {state.announcement && <p className="m-update-news">{state.announcement}</p>}
      {changelog.length > 0 && (
        <ul className="m-update-news" style={{ paddingLeft: 18, margin: '6px 0' }}>
          {changelog.map((item, idx) => <li key={idx}>{item}</li>)}
        </ul>
      )}
      <div aria-live="polite">
        {state.status === 'up-to-date' && <p>已是最新版本</p>}
        {state.error && <p role="alert">{state.error}</p>}
        {state.status === 'downloading' && <label>正在下载 {state.downloadProgress}%<progress max={100} value={state.downloadProgress} /></label>}
      </div>
      <button type="button" disabled={busy} onClick={() => { bridge.check(); sync(); }}><RefreshCw size={15} />{state.status === 'checking' ? '正在检查…' : '检查更新'}</button>
      {state.availableUi && <button type="button" disabled={busy} onClick={() => { bridge.downloadUi(); sync(); }}>下载热更 {formatHotPatchLabel(state.availableUi.version)}</button>}
      {ready && <button type="button" disabled={busy} onClick={() => bridge.applyRestart()}>立即刷新并应用 {formatHotPatchLabel(state.stagedUiVersion)}</button>}
      {state.nativeUpdate && <button type="button" onClick={() => { bridge.openNativeUpdate(); sync(); }}>下载新版 APK · v{state.nativeUpdate.version}</button>}
      {state.activeKind !== 'builtin' && <button type="button" disabled={busy} onClick={() => bridge.rollback()}>回退上一版本</button>}
    </dialog>
  </div>;
}
