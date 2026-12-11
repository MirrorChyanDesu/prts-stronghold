// 青逝痕 Tenkinoko 制作
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PRODUCT_BRAND } from '../brand/productBrand';
import './PrtsBootSplash.css';

export interface PrtsBootSplashProps {
  /** 外部真实进度 (0-100)；不传则自动使用非线性缓动推进到 94% */
  progress?: number;
  /** 控制组件是否完成准备，设为 true 时拉满 100% 并执行 CRT 水平收束退场动画 */
  ready?: boolean;
  /** 退场动画结束回调 */
  onExited?: () => void;
  /** 自定义阶段标签（默认三段） */
  stageLabels?: [string, string, string];
  /** 自定义命令行状态文本 */
  cwdText?: string;
  /** 可选覆盖标题（默认读取 PRODUCT_BRAND.name） */
  title?: string;
  /** 可选覆盖副标题（默认按 PRODUCT_BRAND.mode 生成） */
  subtitle?: string;
  /** 可选覆盖产品形态（默认读取 PRODUCT_BRAND.mode） */
  mode?: 'full' | 'telemetry';
  /** 从静态首屏 #app-startup 无缝续帧的已播放毫秒数 */
  initialElapsedMs?: number;
  /** 递增时重播 CRT 光束唤醒（例如 Electron 主窗刚从隐藏态 show() 呈现时） */
  restartEpoch?: number;
}

function PrtsEmblemSvg({ mode }: { mode: 'full' | 'telemetry' }) {
  if (mode === 'telemetry') {
    return (
      <svg className="prts-boot__emblem" viewBox="0 0 64 64" aria-hidden="true">
        <path d="M6 2H58L62 6V49L49 62H6L2 58V6Z" fill="#101317" stroke="#33404B" strokeWidth="2" />
        <path d="M8 12H16M12 8V16" fill="none" stroke="#00E5A8" strokeWidth="2.6" />
        <path d="M44 12H52M48 8V16" fill="none" stroke="#00E5A8" strokeWidth="2.2" opacity="0.55" />
        <path d="M19 14H24V18.5H27.5V14H32.5V18.5H36V14H41V22.5H19Z" fill="#E2E8F0" />
        <rect x="17" y="34" width="7" height="10" fill="#94A3B8" />
        <rect x="26.5" y="29" width="7" height="15" fill="#F4F6F8" />
        <rect x="36" y="25" width="7" height="19" fill="#00E5A8" />
        <rect x="15" y="46.5" width="30" height="3.8" fill="#00E5A8" />
      </svg>
    );
  }
  return (
    <svg className="prts-boot__emblem" viewBox="0 0 64 64" aria-hidden="true">
      <path d="M6 2H58L62 6V49L49 62H6L2 58V6Z" fill="#101317" stroke="#3A424D" strokeWidth="2" />
      <path d="M30 8L51 29L30 50L9 29Z" fill="none" stroke="#2D3744" strokeWidth="2.2" />
      <path d="M8 12H16M12 8V16M44 12H52M48 8V16M7.5 49.5H14.5M11 46V53" fill="none" stroke="#00E5A8" strokeWidth="2.6" />
      <path d="M18 14H23.5V19H27.2V14H32.8V19H36.5V14H42V24L38 27.5H22L18 24Z" fill="#F4F6F8" />
      <path d="M22.5 29H37.5L40.5 44H19.5Z" fill="#F4F6F8" />
      <path d="M30 32.2L33.8 36L30 39.8L26.2 36Z" fill="#101317" />
      <path d="M18 46H43V50.5H18Z" fill="#00E5A8" />
    </svg>
  );
}

export function PrtsBootSplash({
  progress,
  ready = false,
  onExited,
  stageLabels = ['协议校验', '索引挂载', '内核就绪'],
  cwdText,
  title,
  subtitle,
  mode,
  initialElapsedMs = 0,
  restartEpoch = 0,
}: PrtsBootSplashProps) {
  const resolvedMode = mode ?? PRODUCT_BRAND.mode;
  const resolvedTitle = title ?? PRODUCT_BRAND.name;
  const resolvedSubtitle =
    subtitle ?? (resolvedMode === 'telemetry' ? 'STRONGHOLD PROTOCOL // LITE' : 'STRONGHOLD PROTOCOL // TERMINAL');

  const [autoPct, setAutoPct] = useState(() => {
    if (ready) return 100;
    if (initialElapsedMs <= 0) return 0;
    const sec = initialElapsedMs / 1000;
    return Math.min(94, 100 * (1 - Math.exp(-sec / 1.15)));
  });
  const [exiting, setExiting] = useState(false);

  // 未传受控 progress 时自动跑非线性渐近缓动（0% → 94%）
  useEffect(() => {
    if (typeof progress === 'number' || ready) return;
    let raf = 0;
    const baseOffset = restartEpoch > 0 ? 0 : Math.max(0, initialElapsedMs);
    const start = performance.now() - baseOffset;

    const step = (now: number) => {
      const sec = Math.max(0, (now - start) / 1000);
      const val = Math.min(94, 100 * (1 - Math.exp(-sec / 1.15)));
      setAutoPct(val);
      if (val < 94) raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [progress, ready, initialElapsedMs, restartEpoch]);

  const displayPct = useMemo(() => {
    if (ready) return 100;
    const raw = typeof progress === 'number' ? progress : autoPct;
    return Math.max(0, Math.min(100, raw));
  }, [progress, autoPct, ready]);

  const isDone = displayPct >= 99.9;

  // 就绪后短暂亮灯（200ms）并执行 220ms CRT 水平线收束退场
  useEffect(() => {
    if (!ready) return;
    const t1 = window.setTimeout(() => setExiting(true), 200);
    const t2 = window.setTimeout(() => onExited?.(), 430);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [ready, onExited]);

  const resolvedCwd = useMemo(() => {
    if (cwdText) return cwdText;
    if (isDone) return `✓ ready: ${resolvedTitle}已连接`;
    if (displayPct >= 62) return '✓ cwd: ~/stronghold/syncing';
    if (displayPct >= 30) return '✓ cwd: ~/stronghold/mounting';
    return '✓ cwd: ~/stronghold/verifying';
  }, [cwdText, displayPct, isDone, resolvedTitle]);

  const tagStates = [
    displayPct >= 35 ? 'is-done' : 'is-active',
    displayPct >= 72 ? 'is-done' : displayPct >= 35 ? 'is-active' : '',
    isDone ? 'is-done' : displayPct >= 72 ? 'is-active' : '',
  ];

  // 无缝续帧：仅首帧从 #app-startup 承接时用负延迟；Electron show() 重启时归零完整重播 CRT 光束
  const animOffsetMs = restartEpoch > 0 ? 0 : Math.min(Math.max(0, initialElapsedMs), 720);
  const animStyle = animOffsetMs > 0 ? { animationDelay: `-${Math.round(animOffsetMs)}ms` } : undefined;

  return (
    <div
      className={`prts-boot${isDone ? ' is-ready' : ''}${exiting ? ' is-exiting' : ''}`}
      role="status"
      aria-live="polite"
    >
      <div className="prts-boot__scanlines" aria-hidden="true" />
      <div className="prts-boot__bloom" aria-hidden="true" />
      <div key={`beam-${restartEpoch}`} className="prts-boot__beam" style={animStyle} aria-hidden="true" />

      <span className="prts-boot__corner prts-boot__corner--tl" aria-hidden="true">+</span>
      <span className="prts-boot__corner prts-boot__corner--tr" aria-hidden="true">+</span>
      <span className="prts-boot__corner prts-boot__corner--bl" aria-hidden="true">+</span>
      <span className="prts-boot__corner prts-boot__corner--br" aria-hidden="true">+</span>

      <div key={`raster-${restartEpoch}`} className="prts-boot__raster" style={animStyle}>
        <PrtsEmblemSvg mode={resolvedMode} />

        <h1 className="prts-boot__title">
          <span>{resolvedTitle}</span>
          <span className="prts-boot__cursor" aria-hidden="true" />
        </h1>
        <p className="prts-boot__subtitle">{resolvedSubtitle}</p>

        <div className="prts-boot__card">
          <div className="prts-boot__card-head">
            <span>✳ PRTS · BOOT.log</span>
            <span className="prts-boot__pct">
              {String(Math.round(displayPct)).padStart(2, '0')}%
            </span>
          </div>
          <div className="prts-boot__cwd">{resolvedCwd}</div>
          <div className="prts-boot__tags">
            {stageLabels.map((label, idx) => (
              <span key={label} className={`prts-boot__tag ${tagStates[idx]}`}>
                {label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export interface BootSplashGateProps {
  children: React.ReactNode;
  /** 为 true 时直接跳过首屏动画（用于 HUD、覆盖层或演示截图路由） */
  disabled?: boolean;
  /** 保证 CRT 光束唤醒 + 三段自检完整演绎的最短展示毫秒数 */
  minDurationMs?: number;
}

declare global {
  interface Window {
    __PRTS_WINDOW_SHOWN_AT__?: number;
  }
}

export function BootSplashGate({
  children,
  disabled = false,
  minDurationMs = 1080,
}: BootSplashGateProps) {
  const prefersReducedMotion =
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const skip = disabled || prefersReducedMotion;
  const initialElapsedRef = useRef<number>((() => {
    if (typeof performance === 'undefined') return 0;
    const shownAt = typeof window !== 'undefined' ? window.__PRTS_WINDOW_SHOWN_AT__ : undefined;
    if (typeof shownAt === 'number' && Number.isFinite(shownAt)) {
      return Math.max(0, performance.now() - shownAt);
    }
    return Math.max(0, performance.now());
  })());
  const [booted, setBooted] = useState(skip);
  const [appReady, setAppReady] = useState(false);
  const [restartEpoch, setRestartEpoch] = useState(0);

  // 无缝交接：React 挂载 PrtsBootSplash 同帧移除静态 #app-startup，零闪黑
  useLayoutEffect(() => {
    document.getElementById('app-startup')?.remove();
  }, []);

  // 主窗口刚由 Electron 隐藏态切可见时，精确同步重播 CRT 光束并从此刻计算自检节拍
  useEffect(() => {
    if (skip || booted) return;
    let readyTimer = 0;

    const scheduleReady = (delayMs: number) => {
      window.clearTimeout(readyTimer);
      readyTimer = window.setTimeout(() => setAppReady(true), Math.max(0, delayMs));
    };

    const elapsed = initialElapsedRef.current;
    scheduleReady(Math.max(260, minDurationMs - elapsed));

    const handleWindowShown = () => {
      setRestartEpoch((n) => n + 1);
      setAppReady(false);
      scheduleReady(minDurationMs);
    };

    window.addEventListener('prts-window-shown', handleWindowShown, { once: true });
    return () => {
      window.clearTimeout(readyTimer);
      window.removeEventListener('prts-window-shown', handleWindowShown);
    };
  }, [skip, booted, minDurationMs]);

  return (
    <>
      {children}
      {!booted && (
        <PrtsBootSplash
          ready={appReady}
          initialElapsedMs={initialElapsedRef.current}
          restartEpoch={restartEpoch}
          onExited={() => setBooted(true)}
        />
      )}
    </>
  );
}
