import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyFontScale, FONT_SCALE_CHANGE_EVENT, FONT_SCALE_STORAGE_KEY, FONT_SCALES, getFontScaleMeta,
  initFontScale, isFontScaleId, nextFontScale, normalizeFontScale, readFontScale, resolveFontScaleShortcut,
  stepFontScale, subscribeFontScale, type FontScaleId,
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
  unsubscribe();
  storageChange(FONT_SCALE_STORAGE_KEY, 'xl');
  browser.dispatchEvent(new CustomEvent(FONT_SCALE_CHANGE_EVENT, { detail: 'xl' }));
  assert.deepEqual(events, ['xl', 'lg', 'std', 'std']);
});
