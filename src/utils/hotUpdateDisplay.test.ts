import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatHotPatchLabel,
  formatTriggerVersionLabel,
  formatUiVersionLabel,
  parseHotUpdateChangelog,
} from './hotUpdateDisplay';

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
