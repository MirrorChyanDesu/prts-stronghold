import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  BOOT_MIN_WEAVE_MS,
  computeBootGridCounts,
  computeBootLineDelayMs,
  resetPlazaBootReadyForTest,
  resolvePlazaBootMode,
  signalPlazaAppReady,
  waitForPlazaAppReady,
} from './PlazaBootOverlay';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');

test('resolvePlazaBootMode：广场任意页面开启动效时必播完整动画，动效关闭走细条，副屏彻底跳过', () => {
  assert.equal(resolvePlazaBootMode({ pathname: '/', search: '', motionOff: false }), 'full');
  assert.equal(resolvePlazaBootMode({ pathname: '/index.html', search: '', motionOff: false }), 'full');
  assert.equal(resolvePlazaBootMode({ pathname: '/plaza', search: '', motionOff: false }), 'full');
  assert.equal(resolvePlazaBootMode({ pathname: '/meta', search: '', motionOff: false }), 'full');
  assert.equal(resolvePlazaBootMode({ pathname: '/comp/yan-1', search: '', motionOff: false }), 'full');
  assert.equal(resolvePlazaBootMode({ pathname: '/wiki', search: '?tab=boss', motionOff: false }), 'full');
  assert.equal(resolvePlazaBootMode({ pathname: '/', search: '', motionOff: true }), 'bar');
  assert.equal(resolvePlazaBootMode({ pathname: '/plaza', search: '', motionOff: true }), 'bar');
  assert.equal(resolvePlazaBootMode({ pathname: '/comp/yan-1', search: '?boot', motionOff: true }), 'full');
  assert.equal(resolvePlazaBootMode({ pathname: '/companion', search: '?boot', motionOff: false }), 'none');
  assert.equal(resolvePlazaBootMode({ pathname: '/companion/', search: '', motionOff: false }), 'none');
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

test('computeBootLineDelayMs 与 BOOT_MIN_WEAVE_MS：确保网格完整织完后再扫屏掀幕', () => {
  assert.ok(BOOT_MIN_WEAVE_MS >= 1200, `最低编织节拍过短: ${BOOT_MIN_WEAVE_MS}`);
  const delays = Array.from({ length: 40 }, (_, i) => computeBootLineDelayMs(i, 0));
  for (const d of delays) {
    assert.ok(d >= 180 && d <= 420, `意外延迟值: ${d}`);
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

test('静态源码门禁：无 sessionStorage 跳过拦截、无提前跳过提示，四主题与扫屏关键帧完整', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'plaza.html'), 'utf8');
  const overlaySrc = fs.readFileSync(path.join(ROOT_DIR, 'src/plaza/PlazaBootOverlay.tsx'), 'utf8');
  const plazaCss = fs.readFileSync(path.join(ROOT_DIR, 'src/plaza/plaza.css'), 'utf8');
  const termCss = fs.readFileSync(path.join(ROOT_DIR, 'src/plaza/plazaTerminalThemes.css'), 'utf8');

  for (const theme of ['endfield', 'protocol', 'ursus', 'closure']) {
    assert.ok(html.includes(`html[data-theme="${theme}"]`), `plaza.html 缺少主题 ${theme} 内联色板`);
  }
  assert.ok(html.includes('wp-boot-shell') && html.includes('wp-boot-mark') && html.includes('wp-boot-cursor'));
  assert.ok(html.includes("path==='/companion'"), 'plaza.html 必须显式排除 /companion');
  assert.equal(html.includes('prts-plaza-boot'), false, 'plaza.html 不应再用 sessionStorage 跳过刷新重播');
  assert.equal(overlaySrc.includes('prts-plaza-boot'), false, 'PlazaBootOverlay 不应再写 sessionStorage 拦截');
  assert.equal(overlaySrc.includes('点击任意位置跳过'), false, '不应提供提前跳过提示');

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

test('入口脚本断链自愈看门狗：防部署交替期旧 HTML 卡死在开屏遮罩', () => {
  const viteCfg = fs.readFileSync(path.join(ROOT_DIR, 'vite.plaza.config.ts'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/plaza/main.tsx'), 'utf8');
  const lazySrc = fs.readFileSync(path.join(ROOT_DIR, 'src/plaza/lazyWithRetry.tsx'), 'utf8');

  assert.ok(viteCfg.includes('__prtsEntryFail'), 'vite.plaza.config.ts 需注入入口脚本加载失败自愈钩子');
  assert.ok(viteCfg.includes('onerror="window.__prtsEntryFail&&window.__prtsEntryFail()"'));
  assert.ok(mainSrc.includes('__PRTS_PLAZA_ENTRY_OK__ = true'), 'main.tsx 需在入口执行时解除看门狗');
  assert.ok(mainSrc.includes("cleaned.searchParams.delete('_r')"), 'main.tsx 需清理一次性 _r 刷新参数');
  assert.ok(lazySrc.includes('tryAutoReloadForStaleChunk'), 'lazyWithRetry.tsx 需支持懒加载分块失效自动刷新');
});

test('首页切页首帧挂载与滚动显影防黑屏门禁', () => {
  const appSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/plaza/PlazaApp.tsx'), 'utf8');
  const plazaCss = fs.readFileSync(path.join(ROOT_DIR, 'src/plaza/plaza.css'), 'utf8');

  assert.ok(
    appSrc.includes("const isViewMounted = (view: PlazaRoute['view']) => route.view === view || visitedViews.has(view);"),
    'PlazaApp 必须在首帧同步挂载目标视图，防止 visitedViews 晚一拍导致 .wp-reveal 永久停留在 opacity: 0',
  );
  assert.equal(appSrc.includes("{visitedViews.has('home') && ("), false, '首页挂载不得仅依赖延迟更新的 visitedViews');
  assert.ok(appSrc.includes('threshold: 0'), '.wp-reveal IntersectionObserver 必须使用 threshold: 0 避免长区块漏触发');
  assert.ok(appSrc.includes('[motionEnabled, route.view, visitedViews]'), '.wp-reveal effect 必须追踪 visitedViews');
  assert.equal(
    /\.wp-features-sec[\s\S]{0,120}content-visibility:\s*auto/.test(plazaCss),
    false,
    '首页 .wp-features-sec 不得与 .wp-reveal 叠加 content-visibility: auto 导致滚动黑屏',
  );
});

test('周报榜单行默认正常高亮且悬停选中仅走边框特效', () => {
  const plazaCss = fs.readFileSync(path.join(ROOT_DIR, 'src/plaza/plaza.css'), 'utf8');
  const termCss = fs.readFileSync(path.join(ROOT_DIR, 'src/plaza/plazaTerminalThemes.css'), 'utf8');

  assert.equal(plazaCss.includes('.wm-row.is-low-sample'), false, 'plaza.css 不得对低样本行加灰蒙蒙半透明蒙层');
  assert.equal(termCss.includes('.wm-row.is-low-sample'), false, 'plazaTerminalThemes.css 不得对低样本行加深色暗底');
  assert.ok(plazaCss.includes('.wm-row::after'), 'plaza.css 应通过 ::after 提供零抖动内嵌边框特效');
  assert.ok(plazaCss.includes('.wm-row.is-selected::after'), 'plaza.css 应支持点击选中行的边框特效');
});
