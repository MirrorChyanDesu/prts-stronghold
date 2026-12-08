import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSponsorWallEntries,
  formatSponsorAmount,
  RESOLVED_SPONSOR_ENTRIES,
  resolveSponsorTier,
  SPONSOR_RECORDS,
} from './plazaSponsors';

test('resolveSponsorTier: 按赞助金额划分 4 个视觉档位', () => {
  assert.equal(resolveSponsorTier(5), 'spark');
  assert.equal(resolveSponsorTier(9.99), 'spark');
  assert.equal(resolveSponsorTier(10), 'surge');
  assert.equal(resolveSponsorTier(15), 'surge');
  assert.equal(resolveSponsorTier(20), 'amber');
  assert.equal(resolveSponsorTier(29.5), 'amber');
  assert.equal(resolveSponsorTier(30), 'originium');
  assert.equal(resolveSponsorTier(100), 'originium');
});

test('formatSponsorAmount: 整数去零，小数保留有效位', () => {
  assert.equal(formatSponsorAmount(5), '¥5');
  assert.equal(formatSponsorAmount(30.0), '¥30');
  assert.equal(formatSponsorAmount(12.5), '¥12.5');
  assert.equal(formatSponsorAmount(12.34), '¥12.34');
});

test('RESOLVED_SPONSOR_ENTRIES: 完整收录 6 位爱发电与 2 位早期赞助并按金额降序排列', () => {
  assert.equal(SPONSOR_RECORDS.length, 8);
  assert.equal(RESOLVED_SPONSOR_ENTRIES.length, 8);

  const byName = new Map(RESOLVED_SPONSOR_ENTRIES.map(e => [e.name, e]));
  assert.equal(byName.get('浅巷墨漓乀')?.amount, 30);
  assert.equal(byName.get('浅巷墨漓乀')?.tier, 'originium');
  assert.equal(byName.get('鱿鱼丝')?.amount, 20);
  assert.equal(byName.get('鱿鱼丝')?.tier, 'amber');
  assert.equal(byName.get('鱿鱼丝')?.isEarly, true);
  assert.equal(byName.get('雪芙不吃泡芙')?.amount, 10);
  assert.equal(byName.get('雪芙不吃泡芙')?.tier, 'surge');
  assert.equal(byName.get('不理我，行！')?.amount, 10);
  assert.equal(byName.get('不理我，行！')?.tier, 'surge');
  assert.equal(byName.get('不理我，行！')?.isEarly, true);
  assert.equal(byName.get('爱发电用户_6f7d3')?.amount, 5);
  assert.equal(byName.get('爱发电用户_6f7d3')?.tier, 'spark');
  assert.equal(byName.get('爱发电用户_NCud')?.amount, 5);
  assert.equal(byName.get('11awa')?.amount, 5);
  assert.equal(byName.get('Kira')?.amount, 5);

  // 确认降序：最高金额置前
  assert.equal(RESOLVED_SPONSOR_ENTRIES[0].name, '浅巷墨漓乀');
  assert.equal(RESOLVED_SPONSOR_ENTRIES[1].name, '鱿鱼丝');
  for (let i = 1; i < RESOLVED_SPONSOR_ENTRIES.length; i += 1) {
    assert.ok(RESOLVED_SPONSOR_ENTRIES[i - 1].amount >= RESOLVED_SPONSOR_ENTRIES[i].amount);
  }
});

test('buildSponsorWallEntries: 同名多次赞助自动累加金额并升级档位', () => {
  const entries = buildSponsorWallEntries([
    { name: '测试博士', amount: 10, source: 'early' },
    { name: '测试博士', amount: 20, source: 'afdian' },
    { name: '新人博士', amount: 5, source: 'afdian' },
  ]);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].name, '测试博士');
  assert.equal(entries[0].amount, 30);
  assert.equal(entries[0].tier, 'originium');
  assert.equal(entries[0].isEarly, true);
  assert.equal(entries[1].name, '新人博士');
  assert.equal(entries[1].tier, 'spark');
});
