import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchMe,
  loginAccount,
  PlazaApiError,
  resetPreferredPlazaApiBaseForTests,
  resolvePlazaApiCandidates,
  syncPlazaComps,
} from './plazaApi';
import { formatPlazaNetworkError } from './networkErrorFormat';

test('plazaApi falls back from primary prts325.top to ggff.net and caches preferred working host', async (t) => {
  resetPreferredPlazaApiBaseForTests();
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    resetPreferredPlazaApiBaseForTests();
  });

  const seen: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    seen.push(url);
    if (url.startsWith('https://api.prts325.top/')) {
      throw new TypeError('Failed to fetch');
    }
    return new Response(JSON.stringify({
      ok: true,
      serverTime: '2026-12-02T15:00:00.000Z',
      items: [],
      deletedIds: [],
      viewerVotes: { likedIds: [], favoritedIds: [] },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  const synced = await syncPlazaComps();
  assert.equal(synced.ok, true);
  assert.deepEqual(seen, [
    'https://api.prts325.top/v1/comps/sync',
    'https://api.arknightsprts.ggff.net/v1/comps/sync',
  ]);
  assert.deepEqual(resolvePlazaApiCandidates(), [
    'https://api.arknightsprts.ggff.net',
    'https://api.prts325.top',
  ]);

  // Subsequent request hits sticky working host first
  await syncPlazaComps();
  assert.equal(seen[2], 'https://api.arknightsprts.ggff.net/v1/comps/sync');
});

test('plazaApi falls back to Electron plazaNet IPC when Chromium fetch fails due to proxy/network', async (t) => {
  resetPreferredPlazaApiBaseForTests();
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as { window?: unknown }).window;
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = originalWindow;
    resetPreferredPlazaApiBaseForTests();
  });

  const directCalls: string[] = [];
  (globalThis as { window?: unknown }).window = {
    electronAPI: {
      plazaNet: {
        async request(payload: { url: string }) {
          directCalls.push(payload.url);
          return {
            ok: true,
            status: 200,
            bodyText: JSON.stringify({
              ok: true,
              token: 'tok_1',
              expiresAt: '2027-01-01T00:00:00.000Z',
              user: { id: 'u1', nickname: '博士', email: 'doc@example.com' },
            }),
          };
        },
      },
    },
  };

  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;

  const session = await loginAccount({ email: 'doc@example.com', password: 'password123' });
  assert.equal(session.user.nickname, '博士');
  assert.deepEqual(directCalls, ['https://api.prts325.top/v1/auth/login']);
});

test('plazaApi surfaces diagnostic message when both direct IPC and fallback host fail', async (t) => {
  resetPreferredPlazaApiBaseForTests();
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as { window?: unknown }).window;
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = originalWindow;
    resetPreferredPlazaApiBaseForTests();
  });

  (globalThis as { window?: unknown }).window = {
    electronAPI: {
      plazaNet: {
        async request() {
          return { ok: false, status: 0, errorCode: 'ECONNRESET', errorMessage: 'ECONNRESET: socket hang up' };
        },
      },
    },
  };
  globalThis.fetch = (async () => {
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;

  await assert.rejects(
    () => fetchMe('tok_test'),
    (err: unknown) => err instanceof PlazaApiError
      && err.status === 0
      && err.code === 'network_error'
      && /连接被中途重置.*ECONNRESET/.test(err.message),
  );
});

test('plazaApi keeps legacy app.prts.local shell on ggff.net and promotes prts325.top when supported', (t) => {
  resetPreferredPlazaApiBaseForTests();
  const originalWindow = (globalThis as { window?: unknown }).window;
  t.after(() => {
    if (originalWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = originalWindow;
    resetPreferredPlazaApiBaseForTests();
  });

  (globalThis as { window?: unknown }).window = { location: { hostname: 'app.prts.local' }, PRTSUpdate: {} };
  assert.deepEqual(resolvePlazaApiCandidates(), ['https://api.arknightsprts.ggff.net']);

  (globalThis as { window?: unknown }).window = {
    location: { hostname: 'app.prts.local' },
    PRTSUpdate: { supportsHost: (host: string) => host === 'api.prts325.top' },
  };
  assert.deepEqual(resolvePlazaApiCandidates(), ['https://api.prts325.top', 'https://api.arknightsprts.ggff.net']);
});

test('formatPlazaNetworkError categorizes reset, timeout, refused, dns, and generic errors cleanly', () => {
  assert.match(formatPlazaNetworkError('ECONNRESET: socket hang up'), /连接被中途重置.*ECONNRESET/);
  assert.match(formatPlazaNetworkError('The operation was aborted due to timeout'), /连接超时/);
  assert.match(formatPlazaNetworkError('net::ERR_CONNECTION_REFUSED'), /连接被拒绝.*系统代理/);
  assert.match(formatPlazaNetworkError('ENOTFOUND api.arknightsprts.ggff.net'), /域名解析失败/);
  assert.equal(
    formatPlazaNetworkError('Failed to fetch'),
    '无法连接社区服务器，请检查网络连接、确认未残留系统代理后重试',
  );
});
