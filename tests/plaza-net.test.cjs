const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { test } = require('node:test');
const {
  installPlazaNetIpc,
  isAllowedHttpsUrl,
  ALLOWED_PLAZA_API_HOSTS,
  performDirectPlazaRequest,
} = require('../electron/plaza-net.cjs');

function makeMockHttps(handler) {
  return {
    request(url, options, onResponse) {
      const req = new EventEmitter();
      req.destroyed = false;
      req.setTimeout = () => {};
      const chunks = [];
      req.write = (buf) => chunks.push(Buffer.from(buf));
      req.destroy = (err) => {
        req.destroyed = true;
        if (err) queueMicrotask(() => req.emit('error', err));
      };
      req.end = () => {
        const body = Buffer.concat(chunks);
        queueMicrotask(() => {
          try {
            const outcome = handler(url, options, body);
            if (outcome instanceof Error) {
              req.emit('error', outcome);
              return;
            }
            const res = new PassThrough();
            res.statusCode = outcome.status ?? 200;
            res.statusMessage = outcome.statusMessage ?? 'OK';
            res.headers = outcome.headers ?? { 'content-type': 'application/json' };
            onResponse(res);
            if (outcome.body !== undefined) res.write(outcome.body);
            res.end();
          } catch (err) {
            req.emit('error', err);
          }
        });
      };
      return req;
    },
  };
}

test('plaza-net allowlist rejects non-https, userinfo, and unknown hosts', () => {
  assert.equal(isAllowedHttpsUrl('https://api.prts325.top/v1/comps/sync', ALLOWED_PLAZA_API_HOSTS), true);
  assert.equal(isAllowedHttpsUrl('https://api.arknightsprts.ggff.net/v1/auth/login', ALLOWED_PLAZA_API_HOSTS), true);
  assert.equal(isAllowedHttpsUrl('http://api.prts325.top/health', ALLOWED_PLAZA_API_HOSTS), false);
  assert.equal(isAllowedHttpsUrl('https://user@api.prts325.top/health', ALLOWED_PLAZA_API_HOSTS), false);
  assert.equal(isAllowedHttpsUrl('https://evil.example.com/v1/auth/login', ALLOWED_PLAZA_API_HOSTS), false);
});

test('performDirectPlazaRequest retries with IPv4 family=4 after transient network error and strips disallowed headers', async () => {
  const attempts = [];
  const mockHttps = makeMockHttps((url, options, body) => {
    attempts.push({ url, family: options.family ?? null, headers: options.headers, body: body.toString('utf8') });
    if (!options.family) {
      return Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' });
    }
    return {
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ok: true, via: 'ipv4' }),
    };
  });

  const res = await performDirectPlazaRequest({
    url: 'https://api.prts325.top/v1/auth/login',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer tok_1',
      Cookie: 'evil=1',
      Host: 'spoof.example.com',
    },
    body: JSON.stringify({ email: 'a@b.com' }),
  }, { httpsModule: mockHttps });

  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.bodyText), { ok: true, via: 'ipv4' });
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].family, null);
  assert.equal(attempts[1].family, 4);
  assert.equal(attempts[1].headers['content-type'], 'application/json');
  assert.equal(attempts[1].headers.authorization, 'Bearer tok_1');
  assert.equal(attempts[1].headers.cookie, undefined);
  assert.equal(attempts[1].headers.host, undefined);
});

test('installPlazaNetIpc rejects untrusted senders and surfaces errorCode on total network failure', async () => {
  const handlers = new Map();
  const mockHttps = makeMockHttps(() => Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
  installPlazaNetIpc({
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    isTrustedMainSender: (event) => Boolean(event?.trusted),
    httpsModule: mockHttps,
  });
  const handle = handlers.get('plaza-net-request');
  assert.equal(typeof handle, 'function');

  const untrusted = await handle({ trusted: false }, { url: 'https://api.prts325.top/health' });
  assert.equal(untrusted.ok, false);
  assert.equal(untrusted.errorCode, 'FORBIDDEN');

  const failed = await handle({ trusted: true }, { url: 'https://api.prts325.top/v1/comps/sync', method: 'GET' });
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 0);
  assert.equal(failed.errorCode, 'ECONNRESET');
  assert.match(failed.errorMessage, /ECONNRESET/);
});
