// 青逝痕 Tenkinoko 制作
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Link2,
  Palette,
  QrCode,
  Radio,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import { PRODUCT_BRAND } from '../brand/productBrand';
import { BattleReportExportDialog } from '../desktop/BattleReportExportDialog';
import { isCombatRound, summarizeBattleReport, type ReportSummary } from '../desktop/battleReportExport';
import type { BattleReport } from '../desktop/battleReportData';
import {
  applyDesktopTheme,
  readDesktopTheme,
  subscribeDesktopTheme,
  TERMINAL_THEMES,
  type DesktopThemeId,
} from '../desktop/desktopTheme';
import { ESCAPE_PRIORITY, useEscapeLayer } from '../shared/escapeStack';
import {
  applyFontScale,
  FONT_SCALES,
  readFontScale,
  subscribeFontScale,
  type FontScaleId,
} from '../shared/fontScale';
import type { MobileLanBridgeState, MobileLanPayload } from './MobileLanPanel';
import { MobileSecondScreen } from './MobileSecondScreen';
import {
  DEFAULT_COMPANION_PORT,
  WEB_COMPANION_ORIENT_KEY,
  extractInitialWebPin,
  normalizeCompanionOrientation,
  normalizePinDigits,
  parseLanCompanionInput,
  readGuideExtraTheme,
  resolveCompanionStageLayout,
  toggleCompanionOrientation,
  type WebCompanionOrientationMode,
} from './webCompanionModel';
import '../desktop/desktop.css';
import '../desktop/battleReports.css';
import '../desktop/closureTheme.css';
import '../desktop/terminalThemes.css';
import './mobile.css';
import './telemetryMobile.css';
import './mobileClosureTheme.css';
import './mobileTerminalThemes.css';
import './webCompanion.css';

declare const __PRODUCT_MODE__: 'full' | 'telemetry';

const PIN_SESSION_KEY = 'prts-web-companion-pin-v1';
const THEME_OVERRIDE_SESSION_KEY = 'prts-web-companion-theme-override-v1';

const ORIENTATION_OPTIONS: readonly {
  id: WebCompanionOrientationMode;
  label: string;
  sub: string;
}[] = [
  { id: 'landscape', label: '横屏', sub: '默认横握' },
  { id: 'landscape-ccw', label: '反向横屏', sub: '翻转180°' },
  { id: 'portrait', label: '竖屏', sub: '单手浏览' },
];

function safeSessionGet(key: string): string {
  try {
    return typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem(key) || '') : '';
  } catch {
    return '';
  }
}

function safeSessionSet(key: string, value: string): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    // ignore private browsing storage errors
  }
}

function safeOrientationGet(): WebCompanionOrientationMode {
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(WEB_COMPANION_ORIENT_KEY);
      if (stored) return normalizeCompanionOrientation(stored);
    }
  } catch {
    // fall back to sessionStorage when localStorage is blocked
  }
  return normalizeCompanionOrientation(safeSessionGet(WEB_COMPANION_ORIENT_KEY));
}

function safeOrientationSet(mode: WebCompanionOrientationMode): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WEB_COMPANION_ORIENT_KEY, mode);
    }
  } catch {
    // fall back to sessionStorage when localStorage is blocked
  }
  safeSessionSet(WEB_COMPANION_ORIENT_KEY, mode);
}

function readViewportSize(): { vw: number; vh: number } {
  if (typeof window === 'undefined') return { vw: 844, vh: 390 };
  const vw = Math.max(1, Math.round(window.innerWidth || document.documentElement.clientWidth || 1));
  const vh = Math.max(1, Math.round(window.innerHeight || document.documentElement.clientHeight || 1));
  return { vw, vh };
}

function resolveInitialEndpoint(): { origin: string; host: string; port: number } {
  const sp = new URLSearchParams(window.location.search);
  const hostOverride = sp.get('host') || sp.get('target') || '';
  const parsedOverride = hostOverride ? parseLanCompanionInput(hostOverride) : null;
  if (parsedOverride) {
    const [h, p] = parsedOverride.hostPort.split(':');
    const portNum = Number(p) || DEFAULT_COMPANION_PORT;
    return {
      origin: `http://${h}:${portNum}`,
      host: h,
      port: portNum,
    };
  }
  const host = window.location.hostname || '127.0.0.1';
  const port = Number(window.location.port) || (window.location.protocol === 'https:' ? 443 : 80);
  return {
    origin: window.location.origin,
    host,
    port,
  };
}

export default function WebCompanionApp() {
  const endpoint = useMemo(resolveInitialEndpoint, []);
  const initialPin = useMemo(
    () => extractInitialWebPin(window.location.search, window.location.hash, safeSessionGet(PIN_SESSION_KEY)),
    [],
  );

  const [pinInput, setPinInput] = useState<string>(initialPin);
  const [activePin, setActivePin] = useState<string>(initialPin);
  const [active, setActive] = useState<boolean>(() => Boolean(initialPin));
  const [lan, setLan] = useState<MobileLanBridgeState>(() => ({
    active: Boolean(initialPin),
    status: initialPin ? 'connecting' : 'idle',
    host: endpoint.host,
    port: endpoint.port,
    error: '',
    lastSyncAt: 0,
    peerProduct: '',
    payload: null,
  }));
  const [exportedReport, setExportedReport] = useState<ReportSummary | null>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [themeId, setThemeId] = useState<DesktopThemeId>(readDesktopTheme);
  const [fontScale, setFontScale] = useState<FontScaleId>(readFontScale);
  const [followHostTheme, setFollowHostTheme] = useState<boolean>(() => safeSessionGet(THEME_OVERRIDE_SESSION_KEY) !== '1');
  const [orientationMode, setOrientationMode] = useState<WebCompanionOrientationMode>(safeOrientationGet);
  const [viewport, setViewport] = useState<{ vw: number; vh: number }>(readViewportSize);

  const inFlightRef = useRef(false);
  const hasConnectedRef = useRef(false);
  const latestPayloadRef = useRef<MobileLanPayload | null>(null);
  const latestSeqRef = useRef<number | null>(null);
  const latestAtRef = useRef<number | null>(null);
  const followHostThemeRef = useRef(followHostTheme);
  followHostThemeRef.current = followHostTheme;

  useEffect(() => subscribeDesktopTheme(setThemeId), []);
  useEffect(() => subscribeFontScale(setFontScale), []);
  useEscapeLayer(appearanceOpen, ESCAPE_PRIORITY.POPOVER, () => setAppearanceOpen(false));

  useEffect(() => {
    document.title = `${PRODUCT_BRAND.shortName} · 无线战术副屏`;
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-wc-active', 'true');
    return () => {
      document.documentElement.removeAttribute('data-wc-active');
    };
  }, []);

  useEffect(() => {
    let rafId: number | null = null;
    const syncViewport = () => {
      const next = readViewportSize();
      setViewport(prev => (prev.vw === next.vw && prev.vh === next.vh ? prev : next));
    };
    const onResize = () => {
      syncViewport();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        syncViewport();
      });
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    syncViewport();
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
    };
  }, []);

  // Keep mobile / tablet screen awake when supported by browser context
  useEffect(() => {
    if (!active || lan.status !== 'connected') return;
    const nav = navigator as Navigator & {
      wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> };
    };
    if (!nav.wakeLock?.request) return;
    let sentinel: { release(): Promise<void> } | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (cancelled || document.hidden || sentinel) return;
      try {
        sentinel = await nav.wakeLock!.request('screen');
      } catch {
        sentinel = null;
      }
    };
    void acquire();

    const onVisibility = () => {
      if (document.hidden) {
        sentinel = null;
      } else {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void sentinel?.release?.().catch(() => {});
    };
  }, [active, lan.status]);

  const clearPinFromUrl = useCallback(() => {
    try {
      const url = new URL(window.location.href);
      let changed = false;
      for (const key of ['pin', 'p']) {
        if (url.searchParams.has(key)) {
          url.searchParams.delete(key);
          changed = true;
        }
      }
      if (url.hash) {
        const cleanHash = url.hash.replace(/^#/, '').trim();
        if (/^\d{4}$/.test(cleanHash)) {
          url.hash = '';
          changed = true;
        } else {
          const hp = new URLSearchParams(cleanHash);
          if (hp.has('pin') || hp.has('p')) {
            hp.delete('pin');
            hp.delete('p');
            const nextHash = hp.toString();
            url.hash = nextHash ? `#${nextHash}` : '';
            changed = true;
          }
        }
      }
      if (changed) {
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // ignore history errors in restricted WebViews
    }
  }, []);

  const syncPinToUrlAndSession = useCallback((validPin: string) => {
    safeSessionSet(PIN_SESSION_KEY, validPin);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('pin') !== validPin) {
        url.searchParams.set('pin', validPin);
        url.searchParams.delete('p');
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // ignore history errors in restricted WebViews
    }
  }, []);

  const connectWithPin = useCallback((rawPin: string) => {
    const clean = normalizePinDigits(rawPin);
    if (!clean) {
      setLan(prev => ({
        ...prev,
        active: false,
        status: 'error',
        error: '请输入电脑端显示的 4 位数字配对码',
      }));
      return;
    }
    setPinInput(clean);
    setActivePin(clean);
    setActive(true);
    setLan(prev => ({
      ...prev,
      active: true,
      status: prev.payload ? 'reconnecting' : 'connecting',
      error: '',
    }));
  }, []);

  const disconnect = useCallback(() => {
    const pinToDisconnect = activePin;
    setActive(false);
    setActivePin('');
    hasConnectedRef.current = false;
    latestPayloadRef.current = null;
    latestSeqRef.current = null;
    latestAtRef.current = null;
    setAppearanceOpen(false);
    setLan(prev => ({
      ...prev,
      active: false,
      status: 'idle',
      error: '',
      payload: null,
    }));
    if (pinToDisconnect) {
      void fetch(`${endpoint.origin}/api/v1/disconnect?pin=${encodeURIComponent(pinToDisconnect)}`, {
        method: 'GET',
        cache: 'no-store',
        keepalive: true,
      }).catch(() => {});
    }
  }, [activePin, endpoint.origin]);

  // Live 1s polling state machine with visibility wake-up, initial retry budget, and non-overlapping guard
  useEffect(() => {
    if (!active || !activePin) return;
    let disposed = false;
    let timerId: number | null = null;
    let initialFailures = 0;

    const scheduleNext = (delayMs: number) => {
      if (disposed) return;
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        timerId = null;
        void pollOnce();
      }, delayMs);
    };

    const pollOnce = async () => {
      if (disposed) return;
      if (inFlightRef.current) {
        scheduleNext(600);
        return;
      }
      inFlightRef.current = true;
      const controller = new AbortController();
      const timeoutMs = hasConnectedRef.current ? 3500 : 5000;
      const timeout = window.setTimeout(() => controller.abort(), timeoutMs);

      try {
        const res = await fetch(`${endpoint.origin}/api/v1/state?pin=${encodeURIComponent(activePin)}`, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        window.clearTimeout(timeout);
        if (disposed) return;

        if (res.status === 401 || res.status === 403) {
          safeSessionSet(PIN_SESSION_KEY, '');
          clearPinFromUrl();
          hasConnectedRef.current = false;
          latestPayloadRef.current = null;
          latestSeqRef.current = null;
          latestAtRef.current = null;
          setPinInput('');
          setActivePin('');
          setActive(false);
          setLan(prev => ({
            ...prev,
            active: false,
            status: 'error',
            error: res.status === 403
              ? '访问被拒绝或配对码已失效，请重新扫码或输入最新配对码'
              : '4 位配对码不正确或电脑端已换码，请重新扫码或输入最新配对码',
            payload: null,
          }));
          return;
        }

        if (res.status === 429) {
          latestSeqRef.current = null;
          latestAtRef.current = null;
          setActivePin('');
          setActive(false);
          setLan(prev => ({
            ...prev,
            active: false,
            status: 'error',
            error: '配对码尝试次数过多，请稍候再试',
          }));
          return;
        }

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const data = (await res.json()) as MobileLanPayload & { ok?: boolean };
        if (disposed) return;
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          throw new Error('INVALID_COMPANION_PAYLOAD');
        }

        const incomingSeq = typeof data.seq === 'number' && Number.isFinite(data.seq) ? data.seq : null;
        const incomingAt = typeof data.at === 'number' && Number.isFinite(data.at) ? data.at : null;
        if (
          incomingSeq !== null
          && latestSeqRef.current !== null
          && incomingSeq < latestSeqRef.current
        ) {
          // Only allow seq reset if host genuinely restarted with a significantly newer timestamp (>5s)
          const isHostRestart = incomingAt !== null
            && latestAtRef.current !== null
            && incomingAt > latestAtRef.current + 5000;
          if (!isHostRestart) {
            scheduleNext(document.hidden ? 3500 : 1000);
            return;
          }
        }

        initialFailures = 0;
        hasConnectedRef.current = true;
        latestPayloadRef.current = data;
        if (incomingSeq !== null) latestSeqRef.current = incomingSeq;
        if (incomingAt !== null) latestAtRef.current = incomingAt;
        syncPinToUrlAndSession(activePin);

        if (followHostThemeRef.current) {
          const hostTheme = readGuideExtraTheme(data.guide);
          if (hostTheme) {
            setThemeId(applyDesktopTheme(hostTheme));
          }
        }

        setLan({
          active: true,
          status: 'connected',
          host: endpoint.host,
          port: endpoint.port,
          error: '',
          lastSyncAt: Date.now(),
          peerProduct: data.productName || '',
          payload: data,
        });
        scheduleNext(document.hidden ? 3500 : 1000);
      } catch {
        window.clearTimeout(timeout);
        if (disposed) return;
        if (hasConnectedRef.current && latestPayloadRef.current) {
          setLan(prev => ({
            ...prev,
            active: true,
            status: 'reconnecting',
            error: '网络波动或电脑端暂停广播，正在自动重连…',
          }));
          scheduleNext(document.hidden ? 4000 : 1600);
        } else if (initialFailures < 2) {
          initialFailures += 1;
          scheduleNext(700);
        } else {
          setActivePin('');
          setActive(false);
          setLan(prev => ({
            ...prev,
            active: false,
            status: 'error',
            error: '无法连接电脑端（请确认电脑已开启「无线副屏」，且手机与电脑处于同一 Wi-Fi / 热点）',
          }));
        }
      } finally {
        inFlightRef.current = false;
      }
    };

    void pollOnce();

    const onWake = () => {
      if (!document.hidden && !disposed) {
        void pollOnce();
      }
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('online', onWake);
    window.addEventListener('focus', onWake);

    return () => {
      disposed = true;
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('online', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [active, activePin, clearPinFromUrl, endpoint.host, endpoint.origin, endpoint.port, syncPinToUrlAndSession]);

  const effectiveProductMode: 'full' | 'telemetry' = lan.payload?.product === 'telemetry'
    ? 'telemetry'
    : lan.payload?.product === 'stronghold'
      ? 'full'
      : (typeof __PRODUCT_MODE__ !== 'undefined' && __PRODUCT_MODE__ === 'telemetry' ? 'telemetry' : 'full');

  const handleExportReport = useCallback((report: BattleReport) => {
    const hasData = report.rounds.some(isCombatRound) || (report.telemetry?.operators?.length ?? 0) > 0;
    if (!hasData) return false;
    const summary = summarizeBattleReport(
      {
        label: report.difficulty ? `无线副屏_${report.difficulty}` : '无线副屏实时战局',
        seenAt: Date.now(),
      },
      report,
      !lan.payload?.reportEnded,
      new Date(),
    );
    setExportedReport(summary);
    return '已打开战报预览，可下载高清长图或离线文档';
  }, [lan.payload?.reportEnded]);

  const handleSelectManualTheme = (next: DesktopThemeId) => {
    setFollowHostTheme(false);
    safeSessionSet(THEME_OVERRIDE_SESSION_KEY, '1');
    setThemeId(applyDesktopTheme(next));
  };

  const handleEnableFollowTheme = () => {
    setFollowHostTheme(true);
    safeSessionSet(THEME_OVERRIDE_SESSION_KEY, '');
    const hostTheme = readGuideExtraTheme(lan.payload?.guide);
    if (hostTheme) {
      setThemeId(applyDesktopTheme(hostTheme));
    }
  };

  const handleSelectOrientation = useCallback((next: WebCompanionOrientationMode) => {
    const normalized = normalizeCompanionOrientation(next);
    setOrientationMode(normalized);
    safeOrientationSet(normalized);
  }, []);

  const handleToggleOrientation = useCallback(() => {
    setOrientationMode(prev => {
      const next = toggleCompanionOrientation(prev);
      safeOrientationSet(next);
      return next;
    });
  }, []);

  const stageLayout = useMemo(
    () => resolveCompanionStageLayout(orientationMode, viewport.vw, viewport.vh),
    [orientationMode, viewport.vw, viewport.vh],
  );
  const isLandscapePref = orientationMode !== 'portrait';
  const showLiveScreen = active && (lan.status === 'connected' || (lan.status === 'reconnecting' && Boolean(lan.payload)));
  const isConnecting = active && lan.status === 'connecting';
  const isLite = effectiveProductMode === 'telemetry';

  return (
    <div
      className="wc-orient-viewport"
      style={{
        ['--wc-vw' as string]: `${viewport.vw}px`,
        ['--wc-vh' as string]: `${viewport.vh}px`,
        ['--wc-stage-w' as string]: `${stageLayout.stageWidth}px`,
        ['--wc-stage-h' as string]: `${stageLayout.stageHeight}px`,
      }}
    >
      <div
        className="wc-orient-stage"
        data-rot={stageLayout.rotation}
        data-orient-mode={orientationMode}
      >
        {showLiveScreen ? (
          <>
            <MobileSecondScreen
              lan={lan}
              onDisconnect={disconnect}
              onImportReport={handleExportReport}
              exportButtonLabel="导战报"
              productMode={effectiveProductMode}
              extraActions={
                <>
                  <button
                    type="button"
                    className="ms-act-btn wc-orient-trigger"
                    aria-label={isLandscapePref ? '切换为竖屏模式' : '切换为横屏模式'}
                    title={isLandscapePref ? '当前为横屏模式，点击切换为竖屏浏览' : '当前为竖屏模式，点击切换为横屏驾驶舱'}
                    onClick={handleToggleOrientation}
                  >
                    <RotateCw size={12} />
                    <span className="wc-orient-label">{isLandscapePref ? '竖屏' : '横屏'}</span>
                  </button>
                  <button
                    type="button"
                    className="ms-act-btn wc-appear-trigger"
                    aria-label="切换副屏主题与字号"
                    aria-expanded={appearanceOpen}
                    title="切换副屏主题与字号大小"
                    onClick={() => setAppearanceOpen(v => !v)}
                  >
                    <Palette size={12} />
                    <span className="wc-appear-label">外观</span>
                  </button>
                </>
              }
            />

            {appearanceOpen && (
              <div className="wc-sheet-backdrop" role="presentation" onClick={() => setAppearanceOpen(false)}>
                <section
                  className="wc-appear-sheet"
                  role="dialog"
                  aria-modal="true"
                  aria-label="无线副屏外观与字号设置"
                  onClick={e => e.stopPropagation()}
                >
                  <header className="wc-appear-head">
                    <strong>
                      <Palette size={14} />
                      <span>无线副屏外观与字号</span>
                    </strong>
                    <button
                      type="button"
                      className="ms-ban-ops-close"
                      aria-label="关闭外观设置"
                      onClick={() => setAppearanceOpen(false)}
                    >
                      <X size={14} />
                    </button>
                  </header>

                  <div className="wc-appear-body">
                    <div className="wc-appear-group">
                      <small>屏幕方向</small>
                      <div className="wc-orient-grid" role="radiogroup" aria-label="选择屏幕方向">
                        {ORIENTATION_OPTIONS.map(opt => (
                          <button
                            key={opt.id}
                            type="button"
                            role="radio"
                            aria-checked={orientationMode === opt.id}
                            className={`wc-orient-btn${orientationMode === opt.id ? ' is-current' : ''}`}
                            onClick={() => handleSelectOrientation(opt.id)}
                          >
                            <strong>{opt.label}</strong>
                            <small>{opt.sub}</small>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="wc-appear-group">
                      <div className="wc-appear-group-head">
                        <small>终端主题</small>
                        <button
                          type="button"
                          className={`wc-follow-chip${followHostTheme ? ' is-active' : ''}`}
                          onClick={handleEnableFollowTheme}
                        >
                          {followHostTheme ? <Check size={11} /> : null}
                          <span>跟随电脑端</span>
                        </button>
                      </div>
                      <div className="wc-theme-grid" role="radiogroup" aria-label="选择终端主题">
                        {TERMINAL_THEMES.map(t => {
                          const checked = !followHostTheme && themeId === t.id;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              role="radio"
                              aria-checked={checked}
                              className={`wc-theme-btn${themeId === t.id ? ' is-current' : ''}`}
                              onClick={() => handleSelectManualTheme(t.id)}
                            >
                              <span className={`d-theme-swatch ${t.swatchClass}`} aria-hidden="true" />
                              <span>{t.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="wc-appear-group">
                      <small>显示字号</small>
                      <div className="wc-font-grid" role="radiogroup" aria-label="选择字号大小">
                        {FONT_SCALES.map(f => (
                          <button
                            key={f.id}
                            type="button"
                            role="radio"
                            aria-checked={fontScale === f.id}
                            className={`wc-font-btn${fontScale === f.id ? ' is-current' : ''}`}
                            onClick={() => setFontScale(applyFontScale(f.id))}
                          >
                            <strong>{f.label}</strong>
                            <small>{f.percentLabel}</small>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {exportedReport && (
              <BattleReportExportDialog
                report={exportedReport}
                onClose={() => setExportedReport(null)}
              />
            )}
          </>
        ) : (
          <div className="wc-pair-root" data-product={isLite ? 'telemetry' : 'full'}>
            <main className="wc-pair-card" aria-label="无线战术副屏网页直连配对">
              <header className="wc-pair-head">
                <div className="wc-pair-brand">
                  <span className="wc-pair-chip">{isLite ? 'LITE' : PRODUCT_BRAND.shortName}</span>
                  <div>
                    <h1>无线战术副屏 · 网页直连</h1>
                    <small>免安装客户端 · 支持 iPhone / iPad / 安卓浏览器实时同步</small>
                  </div>
                </div>
                <div className="wc-pair-head-tools">
                  <span className="wc-host-badge" title="当前连接的电脑局域网地址">
                    <Wifi size={12} />
                    <code>{endpoint.host}:{endpoint.port}</code>
                  </span>
                  <button
                    type="button"
                    className="wc-pair-orient-btn"
                    aria-label={isLandscapePref ? '切换为竖屏模式' : '切换为横屏模式'}
                    title={isLandscapePref ? '当前为横屏模式，点击切换为竖屏浏览' : '当前为竖屏模式，点击切换为横屏驾驶舱'}
                    onClick={handleToggleOrientation}
                  >
                    <RotateCw size={12} />
                    <span>{isLandscapePref ? '竖屏' : '横屏'}</span>
                  </button>
                </div>
              </header>

              {isConnecting ? (
                <div className="wc-connecting-box" role="status">
                  <Radio size={20} className="wc-pulse-icon" />
                  <div>
                    <strong>正在连接电脑端实时战术副屏…</strong>
                    <small>正在校验安全配对码并拉取对局态势（{endpoint.host}:{endpoint.port}）</small>
                  </div>
                </div>
              ) : (
                <form
                  className="wc-pair-form"
                  onSubmit={e => {
                    e.preventDefault();
                    connectWithPin(pinInput);
                  }}
                >
                  <label className="wc-pin-label" htmlFor="wc-pin-input">
                    <span>输入电脑端 4 位安全配对码</span>
                    <small>重新扫电脑二维码可免输自动连接</small>
                  </label>

                  <div className="wc-pin-row">
                    <input
                      id="wc-pin-input"
                      className="wc-pin-input"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="one-time-code"
                      maxLength={4}
                      placeholder="4位配对码"
                      value={pinInput}
                      onChange={e => {
                        const next = e.target.value.replace(/\D/g, '').slice(0, 4);
                        setPinInput(next);
                        if (next.length === 4 && next !== activePin) {
                          connectWithPin(next);
                        }
                      }}
                    />
                    <button
                      type="submit"
                      className="wc-connect-btn"
                      disabled={pinInput.length !== 4}
                    >
                      <Link2 size={15} />
                      <span>连接实时副屏</span>
                    </button>
                  </div>

                  {lan.error && (
                    <div className="wc-error-banner" role="alert">
                      <ShieldAlert size={15} />
                      <span>{lan.error}</span>
                      {pinInput.length === 4 && (
                        <button
                          type="button"
                          className="wc-retry-inline"
                          onClick={() => connectWithPin(pinInput)}
                        >
                          <RefreshCw size={12} />重试
                        </button>
                      )}
                    </div>
                  )}

                  <div className="wc-tips-grid">
                    <div className="wc-tip-item">
                      <QrCode size={15} />
                      <span>在电脑端打开「无线战术副屏」，用手机相机或微信扫二维码即可<strong>免输 IP 与配对码</strong>秒连。</span>
                    </div>
                    <div className="wc-tip-item">
                      <Smartphone size={15} />
                      <span>默认横屏双栏展示，顶栏可随时一键切换横屏 / 竖屏，支持高清战报长图直接下载保存。</span>
                    </div>
                  </div>
                </form>
              )}

              <footer className="wc-pair-foot">
                <div className="wc-foot-themes" role="radiogroup" aria-label="界面主题">
                  {TERMINAL_THEMES.map(t => (
                    <button
                      key={t.id}
                      type="button"
                      role="radio"
                      aria-checked={themeId === t.id}
                      className={`wc-mini-theme${themeId === t.id ? ' is-current' : ''}`}
                      onClick={() => handleSelectManualTheme(t.id)}
                    >
                      <span className={`d-theme-swatch ${t.swatchClass}`} aria-hidden="true" />
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
                <div className="wc-foot-fonts" role="radiogroup" aria-label="字号大小">
                  {FONT_SCALES.map(f => (
                    <button
                      key={f.id}
                      type="button"
                      role="radio"
                      aria-checked={fontScale === f.id}
                      className={`wc-mini-font${fontScale === f.id ? ' is-current' : ''}`}
                      onClick={() => setFontScale(applyFontScale(f.id))}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </footer>
            </main>
          </div>
        )}
      </div>
    </div>
  );
}
