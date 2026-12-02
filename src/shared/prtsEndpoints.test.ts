import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractOfficialMediaKey,
  isOfficialMediaUrl,
  nextFallbackMediaUrl,
  resolveMediaUrlCandidates,
  resolvePreferredMediaUrl,
} from './prtsEndpoints';
import { decodeLineupShareCode, encodeLineupShareCode } from './lineupShareCode';
import { getActiveSeasonCatalog } from '../data/seasonCatalog';
import { createDefaultWorkshopLineup } from '../desktop/lineupWorkshopModel';

test('prtsEndpoints rewrites official media URLs to cdn.prts325.top first and provides fallback chain', (t) => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  t.after(() => {
    if (originalWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = originalWindow;
  });

  const legacyUrl = 'https://cdn.arknightsprts.ggff.net/media/abc123.webp';
  assert.equal(isOfficialMediaUrl(legacyUrl), true);
  assert.equal(isOfficialMediaUrl('https://cdn.prts325.top/media/abc123.webp'), true);
  assert.equal(isOfficialMediaUrl('https://api.prts325.top/media/abc123.webp'), true);
  assert.equal(isOfficialMediaUrl('https://evil.example.com/media/abc123.webp'), false);
  assert.equal(extractOfficialMediaKey(legacyUrl), 'abc123.webp');

  assert.deepEqual(resolveMediaUrlCandidates(legacyUrl), [
    'https://cdn.prts325.top/media/abc123.webp',
    'https://api.prts325.top/media/abc123.webp',
    'https://cdn.arknightsprts.ggff.net/media/abc123.webp',
  ]);
  assert.equal(resolvePreferredMediaUrl(legacyUrl), 'https://cdn.prts325.top/media/abc123.webp');
  assert.equal(
    nextFallbackMediaUrl('https://cdn.prts325.top/media/abc123.webp', legacyUrl),
    'https://api.prts325.top/media/abc123.webp',
  );
  assert.equal(
    nextFallbackMediaUrl('https://api.prts325.top/media/abc123.webp', legacyUrl),
    'https://cdn.arknightsprts.ggff.net/media/abc123.webp',
  );
  assert.equal(
    nextFallbackMediaUrl('https://cdn.arknightsprts.ggff.net/media/abc123.webp', legacyUrl),
    null,
  );

  // Legacy v3.0.0 Android WebView CSP stays strictly on ggff.net
  (globalThis as { window?: unknown }).window = { location: { hostname: 'app.prts.local' }, PRTSUpdate: {} };
  assert.deepEqual(resolveMediaUrlCandidates(legacyUrl), [
    'https://cdn.arknightsprts.ggff.net/media/abc123.webp',
    'https://api.arknightsprts.ggff.net/media/abc123.webp',
  ]);
});

test('lineupShareCode preserves cdn.prts325.top media URLs cleanly across encode/decode round-trip', async () => {
  const catalog = getActiveSeasonCatalog();
  const base = createDefaultWorkshopLineup(catalog);
  const hash = 'a'.repeat(64);
  const lineup = {
    ...base,
    title: '图床双域名分享测试',
    summary: {
      ...base.summary,
      referenceImageUrl: `https://cdn.prts325.top/media/${hash}.webp`,
      referenceImageSource: 'custom' as const,
    },
  };
  const code = await encodeLineupShareCode(lineup);
  const decoded = await decodeLineupShareCode(code);
  assert.equal(decoded.summary.referenceImageUrl, `https://cdn.arknightsprts.ggff.net/media/${hash}.webp`);
  assert.equal(decoded.summary.referenceImageSource, 'custom');
});
