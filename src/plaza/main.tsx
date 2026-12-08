// 青逝痕 Tenkinoko 制作
import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import '../desktop/desktop.css';
import '../desktop/lineupWorkshop.css';
import '../components/plazaWidgets.css';
import './plaza.css';
import './plazaTerminalThemes.css';
import '../shared/fontScale.css';
import { initFontScale } from '../shared/fontScale';
import { PlazaChunkBoundary, lazyWithRetry } from './lazyWithRetry';

initFontScale();

const isCompanionRoute =
  typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/companion';

if (isCompanionRoute && typeof document !== 'undefined') {
  document.documentElement.classList.remove('prts-booting');
}

const LazyWebCompanionApp = isCompanionRoute
  ? lazyWithRetry(() => import('../mobile/WebCompanionApp'))
  : null;

const LazyPlazaApp = !isCompanionRoute
  ? lazyWithRetry(() => import('./PlazaApp').then((m) => ({ default: m.PlazaApp })))
  : null;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {LazyWebCompanionApp ? (
      <PlazaChunkBoundary label="无线战术副屏">
        <Suspense
          fallback={(
            <div
              style={{
                position: 'fixed',
                inset: 0,
                display: 'grid',
                placeItems: 'center',
                background: 'var(--tt-canvas, #0b0d11)',
                color: 'var(--tt-text-sec, #94a3b8)',
                fontSize: '13px',
              }}
            >
              正在加载无线战术副屏…
            </div>
          )}
        >
          <LazyWebCompanionApp />
        </Suspense>
      </PlazaChunkBoundary>
    ) : LazyPlazaApp ? (
      <PlazaChunkBoundary label="卫戍协议阵容广场">
        <Suspense fallback={null}>
          <LazyPlazaApp />
        </Suspense>
      </PlazaChunkBoundary>
    ) : null}
  </StrictMode>,
);
