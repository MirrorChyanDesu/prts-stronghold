// 青逝痕 Tenkinoko 制作
const https = require('node:https');
const { Readable } = require('node:stream');
const zlib = require('node:zlib');

const ALLOWED_PLAZA_API_HOSTS = new Set([
  'api.arknightsprts.ggff.net',
  'api.prts325.top',
]);

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_REQUEST_HEADERS = new Set(['authorization', 'content-type', 'accept', 'content-encoding',
  'x-prts-trace-schema', 'x-prts-trace-count', 'x-prts-catalog']);
const ALLOWED_HOT_UPDATE_HEADERS = new Set(['range', 'accept-encoding']);
const MAX_REQUEST_BODY_BYTES = 22 * 1024 * 1024;
const MAX_RESPONSE_BODY_BYTES = 16 * 1024 * 1024;

function isAllowedHttpsUrl(rawUrl, allowedHosts, { allowLocalhost = false } = {}) {
  try {
    const parsed = rawUrl instanceof URL ? rawUrl : new URL(String(rawUrl));
    if (parsed.username || parsed.password) return false;
    return (parsed.protocol === 'https:' && allowedHosts.has(parsed.hostname))
      || (allowLocalhost && parsed.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(parsed.hostname));
  } catch {
    return false;
  }
}

function extractNetworkErrorInfo(error) {
  const code = String(error?.code || error?.cause?.code || '').trim();
  const name = String(error?.name || '').trim();
  const message = String(error?.message || error || '').trim();
  const detail = code && message && !message.includes(code)
    ? `${code}: ${message}`
    : (message || code || name || 'network_error');
  return { code, name, message, detail };
}

function isProxyOrRefusedError(error) {
  const { code, message } = extractNetworkErrorInfo(error);
  return /ERR_CONNECTION_REFUSED|ERR_PROXY_CONNECTION_FAILED|ERR_TUNNEL_CONNECTION_FAILED|ERR_SOCKS_CONNECTION_FAILED/i.test(message)
    || code === 'ECONNREFUSED';
}

function isRetryableNetworkError(error) {
  if (!error) return false;
  if (error.userAborted === true) return false;
  const { code, name, message } = extractNetworkErrorInfo(error);
  const causeMessage = String(error?.cause?.message || '').trim();
  const detail = causeMessage ? `${message} ${causeMessage}` : message;
  if (error.retryable === true || name === 'TimeoutError' || isProxyOrRefusedError(error)) return true;
  if (['UND_ERR_ABORT', 'ABORT_ERR'].includes(code)
    || /The operation was aborted|Download stalled|\bterminated\b/i.test(detail)) {
    return true;
  }
  if (name === 'AbortError' && !/timeout/i.test(detail)) return false;
  return /ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ERR_TIMED_OUT|ERR_NAME_NOT_RESOLVED|ERR_EMPTY_RESPONSE|ERR_NETWORK_CHANGED|ERR_INTERNET_DISCONNECTED|aborted due to timeout|timed out|timeout|socket hang up|fetch failed|network/i.test(detail)
    || ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'EPIPE', 'ENOTFOUND', 'ENETUNREACH', 'EHOSTUNREACH', 'ECONNABORTED'].includes(code);
}

function openNodeHttpsRequest(parsed, {
  method = 'GET',
  headers = {},
  bodyBuffer = null,
  timeoutMs = 15000,
  acceptEncoding = 'identity',
  signal,
  family,
  httpsModule = https,
} = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason || Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      return;
    }

    let settled = false;
    let socketConnected = false;
    let req;
    const cleanup = () => {
      signal?.removeEventListener?.('abort', onAbort);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err && typeof err === 'object' && typeof err.beforeSend !== 'boolean') {
        err.beforeSend = !socketConnected;
      }
      reject(err);
    };
    const onAbort = () => {
      const err = signal?.reason || Object.assign(new Error('Aborted'), { name: 'AbortError' });
      try { req?.destroy(err); } catch {}
      fail(err);
    };

    const reqHeaders = {
      'Accept-Encoding': acceptEncoding,
      ...headers,
    };
    if (bodyBuffer !== null && reqHeaders['Content-Length'] === undefined && reqHeaders['content-length'] === undefined) {
      reqHeaders['Content-Length'] = String(bodyBuffer.byteLength);
    }

    const requestOptions = {
      method,
      headers: reqHeaders,
      ...(family ? { family } : {}),
    };

    try {
      req = httpsModule.request(parsed.href, requestOptions, (res) => {
        if (settled) {
          res.resume();
          return;
        }
        settled = true;
        socketConnected = true;
        cleanup();
        try { req?.setTimeout?.(0); } catch {}
        if (signal) {
          const abortStream = () => {
            try { res.destroy(signal.reason || Object.assign(new Error('Aborted'), { name: 'AbortError' })); } catch {}
          };
          if (signal.aborted) abortStream();
          else {
            signal.addEventListener('abort', abortStream, { once: true });
            res.once('close', () => signal.removeEventListener('abort', abortStream));
          }
        }
        resolve(res);
      });
    } catch (err) {
      fail(err);
      return;
    }

    req.on?.('socket', (socket) => {
      if (!socket) return;
      if (
        !socket.connecting
        && !socket.destroyed
        && (socket.authorized || socket.readyState === 'open' || socket.readyState === 'readOnly' || socket.readyState === 'writeOnly')
      ) {
        socketConnected = true;
      }
      if (typeof socket.once !== 'function') return;
      socket.once('secureConnect', () => {
        socketConnected = true;
      });
      socket.once('connect', () => {
        if (!socket.encrypted) socketConnected = true;
      });
    });
    req.on?.('finish', () => {
      socketConnected = true;
    });

    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      req.setTimeout(timeoutMs, () => {
        const err = Object.assign(new Error(`Request timed out after ${timeoutMs}ms`), {
          name: 'TimeoutError',
          code: 'ETIMEDOUT',
          beforeSend: !socketConnected,
        });
        req.destroy(err);
      });
    }

    req.on('error', fail);
    signal?.addEventListener?.('abort', onAbort, { once: true });

    if (bodyBuffer !== null && bodyBuffer.byteLength > 0) {
      req.write(bodyBuffer);
    }
    req.end();
  });
}

async function openNodeHttpsWithIpv4Fallback(parsed, options) {
  const totalTimeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 15000;
  const startedAt = Date.now();
  // 双栈环境下缩短首跳超时，避免 IPv6 黑洞拖死整个外层 AbortSignal 导致 IPv4 回退永远不触发
  const firstAttemptTimeoutMs = options.family
    ? totalTimeoutMs
    : Math.min(
      options.firstAttemptTimeoutMs ?? 4500,
      totalTimeoutMs <= 1800 ? totalTimeoutMs : Math.max(1500, Math.floor(totalTimeoutMs * 0.45)),
    );

  try {
    return await openNodeHttpsRequest(parsed, { ...options, timeoutMs: firstAttemptTimeoutMs });
  } catch (err) {
    if (options.signal?.aborted || options.family === 4 || !isRetryableNetworkError(err)) {
      throw err;
    }
    // 非幂等写请求一旦已完成 TLS 握手并发出请求体，禁止超时后再次重放
    if (options.allowRetryOnTimeout === false && err?.beforeSend === false) {
      throw err;
    }
    const elapsed = Date.now() - startedAt;
    const remainingTimeoutMs = Math.max(1500, totalTimeoutMs - elapsed);
    return await openNodeHttpsRequest(parsed, {
      ...options,
      family: 4,
      timeoutMs: remainingTimeoutMs,
    });
  }
}

function createDirectHotUpdateFetch({
  allowedHosts,
  allowLocalhost = false,
  httpsModule = https,
  firstAttemptTimeoutMs = 4500,
  timeoutMs = 12000,
} = {}) {
  return async (rawUrl, { signal, headers } = {}) => {
    const parsed = new URL(String(rawUrl));
    if (parsed.protocol !== 'https:' || (allowedHosts && !isAllowedHttpsUrl(parsed, allowedHosts, { allowLocalhost }))) {
      throw new Error('Unsupported or disallowed URL for direct fetch');
    }
    const sanitizedHeaders = {};
    let acceptEncoding = 'identity';
    if (headers && typeof headers === 'object') {
      const entries = typeof headers.entries === 'function' ? headers.entries() : Object.entries(headers);
      for (const [k, v] of entries) {
        const lower = String(k).toLowerCase();
        if (!ALLOWED_HOT_UPDATE_HEADERS.has(lower) || typeof v !== 'string' || /[\r\n]/.test(v)) continue;
        if (lower === 'accept-encoding') {
          acceptEncoding = v;
        } else {
          sanitizedHeaders[lower] = v;
        }
      }
    }
    const res = await openNodeHttpsWithIpv4Fallback(parsed, {
      method: 'GET',
      headers: sanitizedHeaders,
      acceptEncoding,
      firstAttemptTimeoutMs,
      timeoutMs,
      signal,
      httpsModule,
    });
    const status = res.statusCode || 0;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers(res.headers),
      body: Readable.toWeb(res),
    };
  };
}

function createDecompressor(contentEncoding) {
  const normalized = String(contentEncoding || '').trim().toLowerCase();
  if (normalized === 'br') return zlib.createBrotliDecompress();
  if (normalized === 'gzip' || normalized === 'x-gzip') return zlib.createGunzip();
  if (normalized === 'deflate') return zlib.createInflate();
  return null;
}

function readNodeResponseBody(res, maxBytes, timeoutMs, signal, { decompress = false } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    let timer = null;
    const decompressor = decompress ? createDecompressor(res.headers?.['content-encoding']) : null;
    const source = decompressor ? res.pipe(decompressor) : res;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err && typeof err === 'object' && typeof err.beforeSend !== 'boolean') {
        err.beforeSend = false;
      }
      try { decompressor?.destroy(); } catch {}
      try { res.destroy(); } catch {}
      reject(err);
    };
    const onAbort = () => {
      fail(signal?.reason || Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    };

    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timer = setTimeout(() => {
        fail(Object.assign(new Error(`Response body timed out after ${timeoutMs}ms`), {
          name: 'TimeoutError',
          code: 'ETIMEDOUT',
          beforeSend: false,
        }));
      }, timeoutMs);
    }

    signal?.addEventListener?.('abort', onAbort, { once: true });

    if (decompressor) {
      res.on('error', fail);
    }

    source.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.byteLength;
      if (total > maxBytes) {
        fail(new Error('Response body exceeds size limit'));
        return;
      }
      chunks.push(buf);
    });
    source.on('end', () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks, total));
    });
    source.on('error', fail);
  });
}

async function performDirectPlazaRequest(payload, {
  allowedHosts = ALLOWED_PLAZA_API_HOSTS,
  httpsModule = https,
  signal,
} = {}) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid plaza request payload');
  }
  const parsed = new URL(String(payload.url || ''));
  if (!isAllowedHttpsUrl(parsed, allowedHosts)) {
    throw new Error('Disallowed plaza API URL');
  }
  const method = String(payload.method || 'GET').toUpperCase();
  if (!ALLOWED_METHODS.has(method)) {
    throw new Error('Unsupported HTTP method');
  }

  const sanitizedHeaders = {};
  if (payload.headers && typeof payload.headers === 'object') {
    for (const [k, v] of Object.entries(payload.headers)) {
      const lower = String(k).toLowerCase();
      if (!ALLOWED_REQUEST_HEADERS.has(lower) || typeof v !== 'string') continue;
      if (/[\r\n]/.test(v)) continue;
      sanitizedHeaders[lower] = v;
    }
  }

  let bodyBuffer = null;
  if (payload.body !== undefined && payload.body !== null && method !== 'GET') {
    if (typeof payload.body === 'string') {
      bodyBuffer = Buffer.from(payload.body, 'utf8');
    } else if (payload.body instanceof Uint8Array || Buffer.isBuffer(payload.body)) {
      bodyBuffer = Buffer.from(payload.body);
    } else {
      throw new Error('Unsupported request body type');
    }
    if (bodyBuffer.byteLength > MAX_REQUEST_BODY_BYTES) {
      throw new Error('Request body exceeds size limit');
    }
  }

  const rawTimeout = Number(payload.timeoutMs);
  const timeoutMs = Number.isFinite(rawTimeout)
    ? Math.max(1500, Math.min(45000, Math.trunc(rawTimeout)))
    : 15000;
  const startedAt = Date.now();

  const res = await openNodeHttpsWithIpv4Fallback(parsed, {
    method,
    headers: sanitizedHeaders,
    bodyBuffer,
    timeoutMs,
    acceptEncoding: 'gzip, br',
    allowRetryOnTimeout: payload.allowRetryOnTimeout !== false,
    signal,
    httpsModule,
  });

  const remainingForBody = Math.max(2000, timeoutMs - (Date.now() - startedAt));
  const bodyBuf = await readNodeResponseBody(res, MAX_RESPONSE_BODY_BYTES, remainingForBody, signal, {
    decompress: true,
  });
  const status = res.statusCode || 0;
  const responseHeaders = {};
  for (const [key, value] of Object.entries(res.headers || {})) {
    if (typeof value === 'string') responseHeaders[key.toLowerCase()] = value;
    else if (Array.isArray(value)) responseHeaders[key.toLowerCase()] = value.join(', ');
  }

  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: res.statusMessage || '',
    headers: responseHeaders,
    bodyText: bodyBuf.toString('utf8'),
  };
}

function installPlazaNetIpc({
  ipcMain,
  isTrustedMainSender,
  logStartup = () => {},
  httpsModule = https,
} = {}) {
  const activeControllers = new Map();

  ipcMain.handle('plaza-net-abort', async (event, requestId) => {
    if (!isTrustedMainSender(event)) return false;
    if (typeof requestId !== 'string' || !requestId) return false;
    const controller = activeControllers.get(requestId);
    if (!controller) return false;
    activeControllers.delete(requestId);
    controller.abort(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    return true;
  });

  ipcMain.handle('plaza-net-request', async (event, payload) => {
    if (!isTrustedMainSender(event)) {
      return { ok: false, status: 0, errorCode: 'FORBIDDEN', errorMessage: 'Untrusted IPC sender' };
    }
    const requestId = typeof payload?.requestId === 'string' && payload.requestId.length <= 64
      ? payload.requestId
      : '';
    const controller = requestId ? new AbortController() : null;
    if (controller && requestId) {
      const prevController = activeControllers.get(requestId);
      if (prevController) {
        try { prevController.abort(Object.assign(new Error('Superseded'), { name: 'AbortError' })); } catch {}
      }
      activeControllers.set(requestId, controller);
    }
    try {
      return await performDirectPlazaRequest(payload, {
        httpsModule,
        signal: controller?.signal,
      });
    } catch (error) {
      const info = extractNetworkErrorInfo(error);
      logStartup('plaza-net-direct-failed', {
        url: typeof payload?.url === 'string' ? payload.url : '',
        code: info.code,
        message: info.detail,
      });
      return {
        ok: false,
        status: 0,
        errorCode: info.code || info.name || 'NETWORK_ERROR',
        errorMessage: info.detail,
        beforeSend: Boolean(error?.beforeSend),
      };
    } finally {
      if (requestId && activeControllers.get(requestId) === controller) {
        activeControllers.delete(requestId);
      }
    }
  });

  return {
    dispose() {
      for (const controller of activeControllers.values()) {
        try { controller.abort(Object.assign(new Error('Disposed'), { name: 'AbortError' })); } catch {}
      }
      activeControllers.clear();
      try { ipcMain?.removeHandler?.('plaza-net-abort'); } catch {}
      try { ipcMain?.removeHandler?.('plaza-net-request'); } catch {}
    },
  };
}

module.exports = {
  ALLOWED_PLAZA_API_HOSTS,
  extractNetworkErrorInfo,
  isAllowedHttpsUrl,
  isProxyOrRefusedError,
  isRetryableNetworkError,
  createDirectHotUpdateFetch,
  performDirectPlazaRequest,
  installPlazaNetIpc,
};
