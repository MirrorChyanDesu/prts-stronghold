import assert from 'node:assert/strict';
import test from 'node:test';
import { getTerminalThemeMeta, nextTerminalTheme, normalizeTerminalTheme } from './terminalThemes';

test('normalizeTerminalTheme preserves all four IDs and falls back to closure', () => {
  for (const id of ['protocol', 'ursus', 'closure', 'endfield']) {
    assert.equal(normalizeTerminalTheme(id), id);
  }
  assert.equal(normalizeTerminalTheme(null), 'closure');
  assert.equal(normalizeTerminalTheme('unknown-skin'), 'closure');
});

test('nextTerminalTheme cycles through all four themes in display order', () => {
  assert.equal(nextTerminalTheme('protocol'), 'ursus');
  assert.equal(nextTerminalTheme('ursus'), 'closure');
  assert.equal(nextTerminalTheme('closure'), 'endfield');
  assert.equal(nextTerminalTheme('endfield'), 'protocol');
});

test('terminal theme metadata preserves the Ursus subtitle and protocol color', () => {
  assert.equal(getTerminalThemeMeta('ursus').subtitle, '卫戍协议模拟中的乌萨斯工人团体，每个人都是大嗓门。');
  assert.equal(getTerminalThemeMeta('protocol').metaThemeColor, '#091214');
});
