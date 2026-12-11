import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSponsorWallEntries,
  fetchLiveSponsors,
  formatSponsorAmount,
  parseSponsorApiResponse,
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

test('buildSponsorWallEntries: 支持 manual 渠道与自定义 badge 文案', () => {
  const entries = buildSponsorWallEntries([
    { name: '特别支持博士', amount: 25, source: 'manual', badge: '服务器赞助' },
    { name: '普通公益博士', amount: 12, source: 'manual' },
  ]);
  assert.equal(entries.length, 2);
  assert.match(entries[0].tooltip, /服务器赞助/);
  assert.match(entries[1].tooltip, /公益赞助/);
});

test('parseSponsorApiResponse & fetchLiveSponsors: 云端拉取成功、主域失败自动回退备域、空表静默返回 null', async () => {
  const parsed = parseSponsorApiResponse({
    ok: true,
    updatedAt: '2026-12-11T04:00:00.000Z',
    items: [
      { name: '新赞助博士', amount: 50, source: 'afdian' },
      { name: '无效零元', amount: 0, source: 'afdian' },
      { name: '', amount: 10, source: 'early' },
    ],
  });
  assert.equal(parsed.updatedAt, '2026-12-11T04:00:00.000Z');
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0].name, '新赞助博士');

  // 主域失败时自动回退备域
  const visited: string[] = [];
  const live = await fetchLiveSponsors({
    timeoutMs: 1200,
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      visited.push(url);
      if (visited.length === 1) {
        return new Response('unavailable', { status: 503 });
      }
      return Response.json({
        ok: true,
        updatedAt: '2026-12-11T05:00:00.000Z',
        items: [
          { name: '新赞助博士', amount: 50, source: 'afdian' },
          { name: '鱿鱼丝', amount: 20, source: 'early' },
        ],
      });
    }) as typeof fetch,
  });
  assert.equal(visited.length, 2);
  assert.ok(live);
  assert.equal(live.entries.length, 2);
  assert.equal(live.entries[0].name, '新赞助博士');
  assert.equal(live.entries[0].tier, 'originium');

  // 云端空表时静默返回 null，由本地静态基线兜底
  const emptyRes = await fetchLiveSponsors({
    baseUrl: 'https://api.prts325.top',
    fetchImpl: (async () => Response.json({ ok: true, updatedAt: null, count: 0, items: [] })) as typeof fetch,
  });
  assert.equal(emptyRes, null);
});
