import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  computeBootGridCounts,
  computeBootLineDelayMs,
  resetPlazaBootReadyForTest,
  resolvePlazaBootMode,
  signalPlazaAppReady,
  waitForPlazaAppReady,
} from './PlazaBootOverlay';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');

test('resolvePlazaBootMode：首页首访全屏网格开屏、次访与深链走轻量细条、副屏彻底跳过', () => {
  assert.equal(
    resolvePlazaBootMode({ pathname: '/', search: '', seen: false, motionOff: false }),
    'full',
  );
  assert.equal(
    resolvePlazaBootMode({ pathname: '/index.html', search: '', seen: false, motionOff: false }),
    'full',
  );
  assert.equal(
    resolvePlazaBootMode({ pathname: '/', search: '', seen: true, motionOff: false }),
    'bar',
  );
  assert.equal(
    resolvePlazaBootMode({ pathname: '/', search: '', seen: false, motionOff: true }),
    'bar',
  );
  assert.equal(
    resolvePlazaBootMode({ pathname: '/plaza', search: '', seen: false, motionOff: false }),
    'bar',
  );
  assert.equal(
    resolvePlazaBootMode({ pathname: '/meta', search: '', seen: false, motionOff: false }),
    'bar',
  );
  assert.equal(
    resolvePlazaBootMode({ pathname: '/comp/yan-1', search: '?boot', seen: true, motionOff: true }),
    'full',
  );
  assert.equal(
    resolvePlazaBootMode({ pathname: '/plaza', search: '?covenant=炎&boot=1', seen: true, motionOff: false }),
    'full',
  );
  assert.equal(
    resolvePlazaBootMode({ pathname: '/companion', search: '?boot', seen: false, motionOff: false }),
    'none',
  );
  assert.equal(
    resolvePlazaBootMode({ pathname: '/companion/', search: '', seen: false, motionOff: false }),
    'none',
  );
});

test('computeBootGridCounts：按视口自适应间距并在超宽 4K 屏下安全封顶', () => {
  const desktop = computeBootGridCounts(1440, 900);
  assert.equal(desktop.pitch, 40);
  assert.equal(desktop.cols, 37);
  assert.equal(desktop.rows, 24);

  const mobile = computeBootGridCounts(390, 844);
  assert.equal(mobile.pitch, 36);
  assert.equal(mobile.cols, 12);
  assert.equal(mobile.rows, 25);

  const ultrawide = computeBootGridCounts(3840, 2160);
  assert.equal(ultrawide.cols, 54);
  assert.equal(ultrawide.rows, 34);

  const fallback = computeBootGridCounts(0, Number.NaN);
  assert.equal(fallback.pitch, 40);
  assert.ok(fallback.cols >= 12 && fallback.rows >= 10);
});

test('computeBootLineDelayMs：网格线错峰延迟稳定分布在合理节奏区间', () => {
  const delays = Array.from({ length: 40 }, (_, i) => computeBootLineDelayMs(i, 0));
  for (const d of delays) {
    assert.ok(d >= 140 && d <= 404, `意外延迟值: ${d}`);
  }
  assert.notEqual(computeBootLineDelayMs(0, 0), computeBootLineDelayMs(0, 5));
});

test('signalPlazaAppReady / waitForPlazaAppReady：支持先等待后触发与先触发后读取', async () => {
  resetPlazaBootReadyForTest();
  let resolved = false;
  const pending = waitForPlazaAppReady().then(() => {
    resolved = true;
  });
  await Promise.resolve();
  assert.equal(resolved, false);

  signalPlazaAppReady();
  await pending;
  assert.equal(resolved, true);

  let immediate = false;
  await waitForPlazaAppReady().then(() => {
    immediate = true;
  });
  assert.equal(immediate, true);
});

test('静态源码门禁：plaza.html 四主题零闪内联与 CSS 网格/扫屏关键帧完整且无旧快门残留', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'plaza.html'), 'utf8');
  const plazaCss = fs.readFileSync(path.join(ROOT_DIR, 'src/plaza/plaza.css'), 'utf8');
  const termCss = fs.readFileSync(path.join(ROOT_DIR, 'src/plaza/plazaTerminalThemes.css'), 'utf8');

  for (const theme of ['endfield', 'protocol', 'ursus', 'closure']) {
    assert.ok(html.includes(`html[data-theme="${theme}"]`), `plaza.html 缺少主题 ${theme} 内联色板`);
  }
  assert.ok(html.includes('wp-boot-shell') && html.includes('wp-boot-mark') && html.includes('wp-boot-cursor'));
  assert.ok(html.includes("path==='/companion'"), 'plaza.html 必须显式排除 /companion');

  assert.ok(plazaCss.includes('@keyframes wpBootCurtainWipe'));
  assert.ok(plazaCss.includes('clip-path: inset(100% 0 0 0)'));
  assert.ok(plazaCss.includes('@keyframes wpBootScanSweep'));
  assert.ok(plazaCss.includes('@keyframes wpBootLineDraw'));
  assert.ok(plazaCss.includes('html[data-boot-shown="true"]'));
  assert.ok(plazaCss.includes('html[data-theme="closure"] .wp-boot-overlay'));
  assert.ok(termCss.includes('html[data-theme="protocol"] .wp-boot-overlay'));
  assert.ok(termCss.includes('html[data-theme="ursus"] .wp-boot-overlay'));

  assert.equal(plazaCss.includes('.wp-boot-shutter'), false, 'plaza.css 不应残留旧 .wp-boot-shutter');
  assert.equal(termCss.includes('.wp-boot-shutter'), false, 'plazaTerminalThemes.css 不应残留旧 .wp-boot-shutter');
});
