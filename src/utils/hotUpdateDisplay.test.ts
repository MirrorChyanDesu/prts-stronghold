import assert from 'node:assert/strict';
import { register } from 'node:module';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { HotUpdateState } from '../desktop/battleReports';
import { META_COMPS } from '../data/strongholdData';
import { MOBILE_SESSION_KEY } from '../mobile/mobileSession';
import {
  formatHotPatchLabel,
  formatHotUpdateError,
  formatTriggerVersionLabel,
  formatUiVersionLabel,
  parseHotUpdateChangelog,
} from './hotUpdateDisplay';

const assetHook = `
const ASSET_EXTS = ['.css', '.webp', '.png', '.jpg', '.jpeg', '.svg', '.woff2'];
export async function load(url, context, nextLoad) {
  const cleanUrl = url.split('?')[0];
  if (cleanUrl.endsWith('.css')) {
    return { format: 'module', shortCircuit: true, source: 'export default {};' };
  }
  if (ASSET_EXTS.some(ext => cleanUrl.endsWith(ext))) {
    return { format: 'module', shortCircuit: true, source: 'export default ' + JSON.stringify(cleanUrl) + ';' };
  }
  return nextLoad(url, context);
}
`;
register(`data:text/javascript;base64,${Buffer.from(assetHook, 'utf8').toString('base64')}`, import.meta.url);

const { MobileHotUpdateControl } = await import('../mobile/MobileHotUpdateControl');
const { default: MobileApp } = await import('../mobile/MobileApp');
const { default: TelemetryMobileApp } = await import('../mobile/TelemetryMobileApp');

function createAvailableUpdateState(): HotUpdateState {
  return {
    nativeVersion: '3.0.0',
    uiVersion: '3.0.0',
    activeKind: 'builtin',
    status: 'available',
    downloadProgress: 0,
    error: null,
    lastCheckedAt: null,
    lastRollbackReason: null,
    availableUi: {
      version: '3.0.0-p2',
      product: 'stronghold',
      minNativeVersion: '3.0.0',
      url: 'https://cdn.arknightsprts.ggff.net/releases/v3.0.0-p2/ui.zip',
      size: 1024,
      sha256: 'a'.repeat(64),
      signature: 'sig',
      notes: '3.0.0-p2：1. 支持悬浮窗抽屉热更新；2. 优化弱网重试',
    },
    stagedUiVersion: null,
    previousUiVersion: null,
    nativeUpdate: null,
    activeData: null,
    announcement: null,
  };
}

function withMockMobileUpdateBrowser<T>(
  options: { search?: string; sessionJson?: string | null; updateState?: HotUpdateState },
  fn: () => T,
): T {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevStorage = (globalThis as Record<string, unknown>).localStorage;
  const updateState = options.updateState ?? createAvailableUpdateState();
  (globalThis as Record<string, unknown>).window = {
    location: { search: options.search ?? '' },
    PRTSUpdate: {
      getState: () => JSON.stringify(updateState),
      check: () => {},
      downloadUi: () => {},
      applyRestart: () => {},
      confirmHealthy: () => {},
      rollback: () => {},
      openNativeUpdate: () => {},
    },
  };
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (key: string) => (key === MOBILE_SESSION_KEY ? (options.sessionJson ?? null) : null),
    setItem: () => {},
    removeItem: () => {},
  };
  try {
    return fn();
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
    if (prevStorage === undefined) delete (globalThis as Record<string, unknown>).localStorage;
    else (globalThis as Record<string, unknown>).localStorage = prevStorage;
  }
}

test('parseHotUpdateChangelog strips version prefix and splits structured bullets cleanly', () => {
  assert.deepEqual(parseHotUpdateChangelog(''), []);
  assert.deepEqual(parseHotUpdateChangelog(null), []);
  assert.deepEqual(
    parseHotUpdateChangelog('2.4.0-p35：\n1. 移除冗余技术标签\n2. 聚焦本次热更修改内容\n3. 支持回退上一版本'),
    ['移除冗余技术标签', '聚焦本次热更修改内容', '支持回退上一版本'],
  );
  assert.deepEqual(
    parseHotUpdateChangelog('2.4.0-p35：优化热更新弹窗；移除技术标签；支持回退上一版本'),
    ['优化热更新弹窗', '移除技术标签', '支持回退上一版本'],
  );
  assert.deepEqual(
    parseHotUpdateChangelog('① 移除底层校验标签 ② 聚焦更新内容 ③ 回退改为上一版本'),
    ['移除底层校验标签', '聚焦更新内容', '回退改为上一版本'],
  );
  assert.deepEqual(
    parseHotUpdateChangelog('2.4.0-p34：补齐战术资料主题覆盖'),
    ['补齐战术资料主题覆盖'],
  );
});

test('version display labels format builtin and hot patches consistently', () => {
  assert.equal(formatHotPatchLabel('2.4.0-p35'), '补丁 P35');
  assert.equal(formatUiVersionLabel('2.4.0-p35', '2.4.0', 'stable'), 'v2.4.0 · 补丁 P35');
  assert.equal(formatTriggerVersionLabel('2.4.0-p35', '2.4.0', 'stable'), 'v2.4.0·P35');
});

test('version display labels safely guard missing or undefined nativeVersion/uiVersion without emitting vundefined', () => {
  assert.equal(formatTriggerVersionLabel(undefined, undefined, 'builtin'), '');
  assert.equal(formatTriggerVersionLabel('', '', 'builtin'), '');
  assert.equal(formatTriggerVersionLabel(null, null, 'stable'), '');
  assert.equal(formatTriggerVersionLabel('   ', '   ', 'builtin'), '');
  assert.equal(formatTriggerVersionLabel('3.1.2-p4', undefined, 'stable'), 'v3.1.2·P4');
  assert.equal(formatTriggerVersionLabel('3.1.2-p4', '', 'stable'), 'v3.1.2·P4');
  assert.equal(formatTriggerVersionLabel('3.1.2', undefined, 'builtin'), 'v3.1.2');
  assert.equal(formatTriggerVersionLabel(undefined, '3.1.2', 'builtin'), 'v3.1.2');
  assert.equal(formatTriggerVersionLabel('custom-hotfix', undefined, 'stable'), 'vcustom-hotfix');

  assert.equal(formatUiVersionLabel(undefined, undefined, 'builtin'), '');
  assert.equal(formatUiVersionLabel('', '', 'stable'), '');
  assert.equal(formatUiVersionLabel('3.1.2-p4', undefined, 'stable'), 'v3.1.2 · 补丁 P4');
  assert.equal(formatUiVersionLabel(undefined, '3.1.2', 'builtin'), 'v3.1.2');

  for (const out of [
    formatTriggerVersionLabel(undefined, undefined, 'builtin'),
    formatTriggerVersionLabel('3.1.2-p4', undefined, 'stable'),
    formatUiVersionLabel(undefined, undefined, 'builtin'),
    formatUiVersionLabel('3.1.2-p4', undefined, 'stable'),
  ]) {
    assert.doesNotMatch(out, /undefined|null/i);
    assert.notEqual(out, 'v');
  }
});

test('MobileHotUpdateControl enables overlay dialog with is-overlay class unless silent is true', () => {
  withMockMobileUpdateBrowser({ search: '?overlay=1' }, () => {
    const overlayHtml = renderToStaticMarkup(
      createElement(MobileHotUpdateControl, { variant: 'full', overlay: true, headless: true }),
    );
    assert.match(overlayHtml, /<dialog class="m-update-dialog is-overlay"/);
    assert.match(overlayHtml, /版本与热更新/);
    assert.match(overlayHtml, /立即下载更新 \(补丁 P2\)/);
    assert.match(overlayHtml, /支持悬浮窗抽屉热更新/);

    const standardHtml = renderToStaticMarkup(
      createElement(MobileHotUpdateControl, { variant: 'full', overlay: false, headless: true }),
    );
    assert.match(standardHtml, /<dialog class="m-update-dialog"/);
    assert.doesNotMatch(standardHtml, /is-overlay/);

    const silentHtml = renderToStaticMarkup(
      createElement(MobileHotUpdateControl, { variant: 'full', overlay: true, silent: true }),
    );
    assert.equal(silentHtml, '');
  });
});

test('MobileApp mounts MobileHotUpdateControl outside topbar in guiding overlay mode and TelemetryMobileApp keeps overlay dialog', () => {
  const guidingSession = JSON.stringify({
    step: 'guide',
    compId: META_COMPS[0]?.id ?? null,
    bans: { bannedCovenants: [], bannedOperators: [] },
    rounds: {},
  });
  const fullHtml = withMockMobileUpdateBrowser(
    { search: '?overlay=1', sessionJson: guidingSession },
    () => renderToStaticMarkup(createElement(MobileApp)),
  );
  assert.match(fullHtml, /class="mobile-app is-overlay is-overlay-hud-v2"/);
  assert.match(fullHtml, /<dialog class="m-update-dialog is-overlay"/);
  const topbarMatch = fullHtml.match(/<header class="m-ov-topbar"[^>]*>[\s\S]*?<\/header>/);
  assert.ok(topbarMatch, 'expected m-ov-topbar header in MobileApp overlay markup');
  assert.doesNotMatch(topbarMatch[0], /m-update-dialog/);
  assert.ok(
    fullHtml.indexOf('m-update-dialog is-overlay') < fullHtml.indexOf('<header class="m-ov-topbar"'),
    'expected MobileHotUpdateControl dialog to mount directly under .mobile-app before m-ov-topbar',
  );

  const liteHtml = withMockMobileUpdateBrowser(
    { search: '?overlay=1' },
    () => renderToStaticMarkup(createElement(TelemetryMobileApp)),
  );
  assert.match(liteHtml, /class="mlite-root"/);
  assert.match(liteHtml, /<dialog class="m-update-dialog is-overlay"/);
});

test('formatHotUpdateError maps network and integrity failures to actionable hints', () => {
  assert.equal(formatHotUpdateError(null), null);
  assert.equal(formatHotUpdateError('   '), null);
  assert.match(formatHotUpdateError('net::ERR_CONNECTION_REFUSED') ?? '', /连接被拒绝.*系统代理.*net::ERR_CONNECTION_REFUSED/);
  assert.match(formatHotUpdateError('net::ERR_TIMED_OUT') ?? '', /超时.*net::ERR_TIMED_OUT/);
  assert.match(formatHotUpdateError('The operation was aborted due to timeout') ?? '', /超时.*aborted due to timeout/);
  assert.match(formatHotUpdateError('Download stalled') ?? '', /超时.*Download stalled/);
  assert.match(formatHotUpdateError('The operation was aborted') ?? '', /重置.*The operation was aborted/);
  assert.match(formatHotUpdateError('net::ERR_CONNECTION_RESET') ?? '', /重置.*ERR_CONNECTION_RESET/);
  assert.match(formatHotUpdateError('net::ERR_NAME_NOT_RESOLVED') ?? '', /域名解析失败.*net::ERR_NAME_NOT_RESOLVED/);
  assert.match(formatHotUpdateError('Hot update size or SHA-256 mismatch') ?? '', /校验未通过.*SHA-256 mismatch/);
  assert.match(formatHotUpdateError('HTTP 500') ?? '', /更新服务器暂时异常.*HTTP 500/);
  assert.match(formatHotUpdateError('HTTP 429') ?? '', /过于频繁.*HTTP 429/);
  assert.match(formatHotUpdateError('HTTP 404') ?? '', /更新请求异常.*HTTP 404/);
  assert.equal(formatHotUpdateError('custom unhandled error'), 'custom unhandled error');
});
