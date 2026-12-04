import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  applyFontScale, applyFontScaleKeyboardEvent, FONT_SCALE_CHANGE_EVENT, FONT_SCALE_STORAGE_KEY, FONT_SCALES,
  getFontScaleMeta, initFontScale, isFontScaleId, nextFontScale, normalizeFontScale, readFontScale,
  resolveFontScaleShortcut, stepFontScale, subscribeFontScale, type FontScaleId,
} from './fontScale';

test('字号元数据、循环与有界步进', () => {
  for (const value of [null, undefined, 1, '', 'large']) {
    assert.equal(isFontScaleId(value), false);
    assert.equal(normalizeFontScale(value), 'std');
  }
  for (const meta of FONT_SCALES) {
    assert.equal(normalizeFontScale(meta.id), meta.id);
    assert.equal(getFontScaleMeta(meta.id), meta);
  }
  assert.deepEqual(FONT_SCALES.map(s => nextFontScale(s.id)), ['lg', 'xl', 'std']);
  assert.deepEqual(FONT_SCALES.map(s => stepFontScale(s.id, 1)), ['lg', 'xl', 'xl']);
  assert.deepEqual(FONT_SCALES.map(s => stepFontScale(s.id, -1)), ['std', 'std', 'lg']);
});

test('快捷键识别主键盘、小键盘与编辑态', () => {
  for (const [action, keys, codes] of [
    ['up', ['=', '+'], ['Equal', 'NumpadAdd']],
    ['down', ['-', '_'], ['Minus', 'NumpadSubtract']],
    ['reset', ['0'], ['Digit0', 'Numpad0']],
  ] as const) {
    for (const key of keys) assert.equal(resolveFontScaleShortcut({ key, ctrlKey: true }), action);
    for (const code of codes) assert.equal(resolveFontScaleShortcut({ key: '', code, metaKey: true }), action);
  }
  assert.equal(resolveFontScaleShortcut({ key: '+' }), null);
  assert.equal(resolveFontScaleShortcut({ key: '+', ctrlKey: true, altKey: true }), null);
  assert.equal(resolveFontScaleShortcut({ key: '-', metaKey: true, isEditableTarget: true }), null);
  assert.equal(resolveFontScaleShortcut({ key: 'a', ctrlKey: true }), null);
});

test('初始化、同窗及跨窗事件同步字号，透明 HUD 始终清除字号属性', t => {
  const dataset: { fontScale?: string } = {};
  const classes = new Set<string>();
  const values = new Map<string, string>([[FONT_SCALE_STORAGE_KEY, 'lg']]);
  const browser = new EventTarget();
  const globals = {
    document: { documentElement: { dataset, classList: { contains: (name: string) => classes.has(name) } } },
    window: browser,
    localStorage: { getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value) },
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const storageChange = (key: string, newValue: string | null) =>
    browser.dispatchEvent(Object.assign(new Event('storage'), { key, newValue }));
  const events: FontScaleId[] = [];
  const unsubscribe = subscribeFontScale(scale => events.push(scale));
  assert.equal(initFontScale(), 'lg');
  assert.equal(dataset.fontScale, 'lg');
  dataset.fontScale = 'std';
  assert.equal(readFontScale(), 'std');
  assert.equal(applyFontScale('xl'), 'xl');
  assert.equal(dataset.fontScale, 'xl');
  storageChange('other', 'lg');
  assert.deepEqual(events, ['xl']);
  storageChange(FONT_SCALE_STORAGE_KEY, 'lg');
  assert.equal(dataset.fontScale, 'lg');

  classes.add('prts-hud-transparent');
  assert.equal(initFontScale(), 'lg');
  assert.equal(Object.hasOwn(dataset, 'fontScale'), false);
  dataset.fontScale = 'lg';
  assert.equal(applyFontScale('std'), 'std');
  assert.equal(values.get(FONT_SCALE_STORAGE_KEY), 'std');
  assert.equal(Object.hasOwn(dataset, 'fontScale'), false);
  dataset.fontScale = 'lg';
  storageChange(FONT_SCALE_STORAGE_KEY, null);
  assert.equal(Object.hasOwn(dataset, 'fontScale'), false);

  classes.delete('prts-hud-transparent');
  classes.add('prts-hud-safe-gpu');
  dataset.fontScale = 'xl';
  assert.equal(initFontScale(), 'xl');
  assert.equal(Object.hasOwn(dataset, 'fontScale'), false);
  assert.equal(applyFontScale('lg'), 'lg');
  assert.equal(values.get(FONT_SCALE_STORAGE_KEY), 'lg');
  assert.equal(Object.hasOwn(dataset, 'fontScale'), false);
  dataset.fontScale = 'lg';
  storageChange(FONT_SCALE_STORAGE_KEY, 'xl');
  assert.equal(Object.hasOwn(dataset, 'fontScale'), false);

  unsubscribe();
  storageChange(FONT_SCALE_STORAGE_KEY, 'xl');
  browser.dispatchEvent(new CustomEvent(FONT_SCALE_CHANGE_EVENT, { detail: 'xl' }));
  assert.deepEqual(events, ['xl', 'lg', 'std', 'std', 'lg', 'xl']);
});

test('快捷键防长按连跳，网页端在极值档位不拦截浏览器原生缩放', t => {
  const dataset: { fontScale?: string } = { fontScale: 'std' };
  const values = new Map<string, string>();
  const browser = new EventTarget();
  const globals = {
    document: { documentElement: { dataset, classList: { contains: () => false } } },
    window: browser,
    localStorage: { getItem: (k: string) => values.get(k), setItem: (k: string, v: string) => values.set(k, v) },
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }

  const makeKeyEvent = (overrides: Record<string, unknown> = {}) => {
    let prevented = false;
    return {
      event: {
        defaultPrevented: false,
        repeat: false,
        target: null,
        key: '=',
        code: 'Equal',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        preventDefault() { prevented = true; },
        ...overrides,
      },
      isPrevented: () => prevented,
    };
  };

  // repeat 长按直接忽略
  const repeated = makeKeyEvent({ repeat: true });
  assert.equal(applyFontScaleKeyboardEvent(repeated.event, { releaseAtBoundary: true }), null);
  assert.equal(repeated.isPrevented(), false);

  // std 态按 Ctrl+- / Ctrl+0 放行浏览器原生缩放（不调用 preventDefault）
  const stdDown = makeKeyEvent({ key: '-', code: 'Minus' });
  assert.equal(applyFontScaleKeyboardEvent(stdDown.event, { releaseAtBoundary: true }), null);
  assert.equal(stdDown.isPrevented(), false);

  const stdReset = makeKeyEvent({ key: '0', code: 'Digit0' });
  assert.equal(applyFontScaleKeyboardEvent(stdReset.event, { releaseAtBoundary: true }), null);
  assert.equal(stdReset.isPrevented(), false);

  // std -> lg -> xl 正常步进并拦截默认缩放
  const stepLg = makeKeyEvent();
  assert.equal(applyFontScaleKeyboardEvent(stepLg.event, { releaseAtBoundary: true }), 'lg');
  assert.equal(stepLg.isPrevented(), true);

  const stepXl = makeKeyEvent();
  assert.equal(applyFontScaleKeyboardEvent(stepXl.event, { releaseAtBoundary: true }), 'xl');
  assert.equal(stepXl.isPrevented(), true);

  // xl 极值继续按 Ctrl+= 放行原生缩放
  const xlUp = makeKeyEvent();
  assert.equal(applyFontScaleKeyboardEvent(xlUp.event, { releaseAtBoundary: true }), null);
  assert.equal(xlUp.isPrevented(), false);

  // 桌面端（releaseAtBoundary: false）在极值也保持拦截应用内缩放
  const desktopXlUp = makeKeyEvent();
  assert.equal(applyFontScaleKeyboardEvent(desktopXlUp.event), 'xl');
  assert.equal(desktopXlUp.isPrevented(), true);
});

function collectFiles(dir: string, predicate: (filePath: string) => boolean): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectFiles(full, predicate));
    else if (predicate(full)) results.push(full);
  }
  return results;
}

function stripAtMediaBlocks(css: string): string {
  let out = '';
  let i = 0;
  while (i < css.length) {
    if (css.startsWith('@media', i)) {
      const brace = css.indexOf('{', i);
      if (brace < 0) break;
      let depth = 1;
      let j = brace + 1;
      while (j < css.length && depth > 0) {
        if (css[j] === '{') depth++;
        else if (css[j] === '}') depth--;
        j++;
      }
      i = j;
      continue;
    }
    out += css[i];
    i++;
  }
  return out;
}

function splitTopLevelCommas(selectorList: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < selectorList.length; i++) {
    const ch = selectorList[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      const part = selectorList.slice(start, i).trim();
      if (part) parts.push(part);
      start = i + 1;
    }
  }
  const tail = selectorList.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function expandIsGroups(selector: string): string[] {
  const match = /:is\(([^()]+)\)/.exec(selector);
  if (!match) return [selector];
  const prefix = selector.slice(0, match.index);
  const suffix = selector.slice(match.index + match[0].length);
  return splitTopLevelCommas(match[1]).flatMap(item => expandIsGroups(`${prefix}${item}${suffix}`));
}

test('fontScale.css 静态扫描门禁：零死类名且全量 lg < xl 且基准字号均严格小于 lg', () => {
  const fontCssRaw = readFileSync('src/shared/fontScale.css', 'utf8');
  const fontCss = stripAtMediaBlocks(fontCssRaw.replace(/\/\*[\s\S]*?\*\//g, ''));

  // 1. 零死选择器门禁：提取出的全部 CSS 类名必须在 src/ 下的 .ts/.tsx 或 HTML 入口中真实存在
  const codeFiles = [
    ...collectFiles('src', p => (p.endsWith('.ts') || p.endsWith('.tsx')) && !p.endsWith('.test.ts')),
    ...['index.html', 'plaza.html'].filter(f => existsSync(f)),
  ];
  const codeCorpus = codeFiles.map(f => readFileSync(f, 'utf8')).join('\n');

  const extractedClasses = new Set<string>();
  for (const match of fontCss.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const sel = match[1].replace(/:not\([^)]*\)/g, '');
    for (const clsMatch of sel.matchAll(/\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) {
      extractedClasses.add(clsMatch[1]);
    }
  }
  assert.ok(extractedClasses.size >= 80, `提取类名数量异常偏少: ${extractedClasses.size}`);
  const deadClasses = [...extractedClasses].filter(cls => {
    const escaped = cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return !new RegExp(`(?<![a-zA-Z0-9_-])${escaped}(?![a-zA-Z0-9_-])`).test(codeCorpus);
  });
  assert.deepEqual(deadClasses, [], `发现未使用的死类名: ${deadClasses.join(', ')}`);

  // 2. 零倒挂门禁：非 @media 块内所有同时存在于 lg 与 xl 的选择器满足 lg < xl，且基准 CSS 字号 < lg
  const lgMap = new Map<string, number>();
  const xlMap = new Map<string, number>();
  for (const match of fontCss.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const fsz = /font-size\s*:\s*([0-9.]+)px/i.exec(match[2]);
    if (!fsz) continue;
    const px = Number(fsz[1]);
    for (const rawSel of splitTopLevelCommas(match[1])) {
      for (const sel of expandIsGroups(rawSel)) {
        const lgMatch = /^html:not\(\.prts-hud-transparent,\s*\.prts-hud-safe-gpu\)\[data-font-scale="lg"\]\s+(.+)$/.exec(sel);
        if (lgMatch) lgMap.set(lgMatch[1].replace(/\s+/g, ' ').trim(), px);
        const xlMatch = /^html:not\(\.prts-hud-transparent,\s*\.prts-hud-safe-gpu\)\[data-font-scale="xl"\]\s+(.+)$/.exec(sel);
        if (xlMatch) xlMap.set(xlMatch[1].replace(/\s+/g, ' ').trim(), px);
      }
    }
  }
  assert.ok(lgMap.size >= 80 && xlMap.size >= 80);
  for (const [sel, lgPx] of lgMap) {
    const xlPx = xlMap.get(sel);
    assert.ok(xlPx !== undefined, `缺少 xl 规则: ${sel}`);
    assert.ok(xlPx > lgPx, `字号未递增 (${sel}): lg=${lgPx}px, xl=${xlPx}px`);
  }

  // 核对基准 CSS 中的同名选择器默认字号严格小于 lg 字号
  const otherCssFiles = collectFiles('src', p => p.endsWith('.css') && !p.endsWith('fontScale.css'));
  const baseRules: { sel: string; px: number; file: string }[] = [];
  for (const file of otherCssFiles) {
    const baseText = stripAtMediaBlocks(readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''));
    for (const match of baseText.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      const fsz = /font-size\s*:\s*([0-9.]+)px/i.exec(match[2])
        || /font\s*:[^;]*?\b([0-9.]+)px/i.exec(match[2]);
      if (!fsz) continue;
      const px = Number(fsz[1]);
      for (const rawSel of splitTopLevelCommas(match[1])) {
        for (const sel of expandIsGroups(rawSel)) {
          baseRules.push({ sel: sel.replace(/\s+/g, ' ').trim(), px, file });
        }
      }
    }
  }

  let matchedBaselineCount = 0;
  for (const [sel, lgPx] of lgMap) {
    const candidates = [sel];
    if (sel.startsWith('.mumu-drawer ')) candidates.push(sel.slice('.mumu-drawer '.length));
    if (sel.startsWith('.d-report-shell ')) candidates.push(sel.slice('.d-report-shell '.length));
    if (sel.startsWith('.lite-app ')) candidates.push(sel.slice('.lite-app '.length));
    if (sel.startsWith('.d-global-header ')) candidates.push(sel.slice('.d-global-header '.length));
    for (const rule of baseRules) {
      if (candidates.some(c => rule.sel === c)) {
        matchedBaselineCount++;
        assert.ok(
          rule.px < lgPx,
          `基准字号倒挂 (${sel} in ${rule.file}): baseline=${rule.px}px >= lg=${lgPx}px`,
        );
      }
    }
  }
  assert.ok(matchedBaselineCount >= 60, `基准 CSS 核对命中数过少: ${matchedBaselineCount}`);
});
