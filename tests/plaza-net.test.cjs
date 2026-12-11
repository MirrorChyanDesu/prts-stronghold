const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { test } = require('node:test');
const zlib = require('node:zlib');
const {
  createDirectHotUpdateFetch,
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

test('gzip trace bytes and trace headers reach the HTTPS request', async () => {
  const body = new Uint8Array(zlib.gzipSync('{"v":1}\n'));
  const headers = { 'content-encoding': 'gzip', 'x-prts-trace-schema': '1',
    'x-prts-trace-count': '1', 'x-prts-catalog': 'seq1' };
  const res = await performDirectPlazaRequest({
    url: 'https://api.prts325.top/v1/ai-traces/submit', method: 'POST', body,
    headers: { ...headers, Cookie: 'drop' },
  }, { httpsModule: makeMockHttps((_url, options, bytes) => {
    assert.deepEqual(bytes, Buffer.from(body));
    for (const [key, value] of Object.entries(headers)) assert.equal(options.headers[key], value);
    assert.equal(options.headers.cookie, undefined);
    return { status: 202 };
  }) });
  assert.equal(res.status, 202);
});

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

test('performDirectPlazaRequest advertises gzip/br and transparently decompresses Brotli and gzip payloads', async () => {
  const sample = JSON.stringify({ ok: true, items: Array.from({ length: 40 }, (_, i) => ({ id: `comp-${i}`, title: '测试阵容' })) });
  for (const [encoding, compressed] of [
    ['br', zlib.brotliCompressSync(Buffer.from(sample, 'utf8'))],
    ['gzip', zlib.gzipSync(Buffer.from(sample, 'utf8'))],
  ]) {
    let seenAcceptEncoding = '';
    const mockHttps = makeMockHttps((_url, options) => {
      seenAcceptEncoding = options.headers['Accept-Encoding'];
      return {
        status: 200,
        headers: { 'content-type': 'application/json', 'content-encoding': encoding },
        body: compressed,
      };
    });
    const res = await performDirectPlazaRequest({
      url: 'https://api.prts325.top/v1/comps/sync',
      method: 'GET',
    }, { httpsModule: mockHttps });
    assert.equal(seenAcceptEncoding, 'gzip, br');
    assert.equal(res.ok, true);
    assert.equal(res.bodyText, sample);
  }
});

test('createDirectHotUpdateFetch triggers IPv4 fallback before outer AbortSignal fires', async () => {
  const attempts = [];
  const mockHttps = {
    request(_url, options, onResponse) {
      const req = new EventEmitter();
      attempts.push({ family: options.family ?? null });
      let timeoutHandler = null;
      req.setTimeout = (ms, cb) => {
        if (ms > 0) timeoutHandler = setTimeout(cb, Math.min(ms, 40));
        else if (timeoutHandler) clearTimeout(timeoutHandler);
      };
      req.destroy = (err) => {
        if (timeoutHandler) clearTimeout(timeoutHandler);
        if (err) queueMicrotask(() => req.emit('error', err));
      };
      req.end = () => {
        if (options.family === 4) {
          queueMicrotask(() => {
            if (timeoutHandler) clearTimeout(timeoutHandler);
            const res = new PassThrough();
            res.statusCode = 200;
            res.headers = { 'content-type': 'application/json' };
            onResponse(res);
            res.end('{"ok":true}');
          });
        }
      };
      return req;
    },
  };

  const directFetch = createDirectHotUpdateFetch({
    allowedHosts: ALLOWED_PLAZA_API_HOSTS,
    httpsModule: mockHttps,
    firstAttemptTimeoutMs: 30,
    timeoutMs: 200,
  });
  const resp = await directFetch('https://api.prts325.top/v1/manifest.json', {
    signal: AbortSignal.timeout(500),
  });
  assert.equal(resp.ok, true);
  assert.deepEqual(attempts, [{ family: null }, { family: 4 }]);
});

test('performDirectPlazaRequest does not replay non-idempotent POST on post-connect timeout and supports IPC abort', async () => {
  const attempts = [];
  const mockHttps = makeMockHttps((_url, options) => {
    attempts.push(options.family ?? null);
    return Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT', beforeSend: false });
  });
  await assert.rejects(
    () => performDirectPlazaRequest({
      url: 'https://api.prts325.top/v1/auth/email/send-code',
      method: 'POST',
      body: JSON.stringify({ email: 'a@b.com', purpose: 'register' }),
      allowRetryOnTimeout: false,
    }, { httpsModule: mockHttps }),
    /ETIMEDOUT/,
  );
  assert.deepEqual(attempts, [null]);

  const handlers = new Map();
  let destroyed = false;
  const hangingHttps = {
    request() {
      const req = new EventEmitter();
      req.setTimeout = () => {};
      req.destroy = (err) => {
        destroyed = true;
        if (err) queueMicrotask(() => req.emit('error', err));
      };
      req.end = () => {};
      return req;
    },
  };
  installPlazaNetIpc({
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    isTrustedMainSender: () => true,
    httpsModule: hangingHttps,
  });
  const pending = handlers.get('plaza-net-request')({ trusted: true }, {
    url: 'https://api.prts325.top/v1/comps/sync',
    method: 'GET',
    requestId: 'req-abort-1',
  });
  const aborted = await handlers.get('plaza-net-abort')({ trusted: true }, 'req-abort-1');
  assert.equal(aborted, true);
  const result = await pending;
  assert.equal(destroyed, true);
  assert.equal(result.ok, false);
  assert.equal(result.errorCode, 'AbortError');
});

test('keep-alive reused socket marks beforeSend=false on timeout/ECONNRESET and never retries non-idempotent POST', async () => {
  for (const mode of ['timeout', 'econnreset']) {
    let requestCalls = 0;
    const reusedSocket = Object.assign(new EventEmitter(), {
      connecting: false,
      destroyed: false,
      authorized: true,
      readyState: 'open',
      encrypted: true,
    });
    const mockHttps = {
      request(_url, _options, onResponse) {
        requestCalls += 1;
        const req = new EventEmitter();
        let timeoutCb = null;
        req.setTimeout = (ms, cb) => {
          timeoutCb = ms > 0 ? cb : null;
        };
        req.write = () => {};
        req.destroy = (err) => {
          if (err) queueMicrotask(() => req.emit('error', err));
        };
        req.end = () => {
          // Simulate Keep-Alive pooled socket: 'socket' fires with already-open socket; NO 'connect'/'secureConnect' event!
          queueMicrotask(() => {
            req.emit('socket', reusedSocket);
            if (mode === 'timeout' && timeoutCb) {
              timeoutCb();
            } else {
              req.emit('error', Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }));
            }
          });
        };
        void onResponse;
        return req;
      },
    };

    const handlers = new Map();
    installPlazaNetIpc({
      ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
      isTrustedMainSender: () => true,
      httpsModule: mockHttps,
    });

    const res = await handlers.get('plaza-net-request')({ trusted: true }, {
      url: 'https://api.prts325.top/v1/auth/register',
      method: 'POST',
      body: JSON.stringify({ email: 'a@b.com' }),
      allowRetryOnTimeout: false,
      timeoutMs: 2000,
    });

    assert.equal(requestCalls, 1, `${mode}: must NOT retry non-idempotent POST on reused keep-alive socket`);
    assert.equal(res.ok, false);
    assert.equal(res.beforeSend, false, `${mode}: reused keep-alive failure must mark beforeSend=false`);
  }
});
