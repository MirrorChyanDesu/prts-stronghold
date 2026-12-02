// 青逝痕 Tenkinoko 制作
const https = require('node:https');
const { Readable } = require('node:stream');

const ALLOWED_PLAZA_API_HOSTS = new Set([
  'api.arknightsprts.ggff.net',
  'api.prts325.top',
]);

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_REQUEST_HEADERS = new Set(['authorization', 'content-type', 'accept']);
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
  const { code, name, message } = extractNetworkErrorInfo(error);
  if (name === 'AbortError' && !/timeout/i.test(message)) return false;
  if (error.retryable === true || name === 'TimeoutError' || isProxyOrRefusedError(error)) return true;
  return /ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ERR_TIMED_OUT|ERR_NAME_NOT_RESOLVED|ERR_EMPTY_RESPONSE|ERR_NETWORK_CHANGED|ERR_INTERNET_DISCONNECTED|aborted due to timeout|timed out|timeout|socket hang up|fetch failed|network/i.test(message)
    || ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'EPIPE', 'ENOTFOUND', 'ENETUNREACH', 'EHOSTUNREACH', 'ECONNABORTED'].includes(code);
}

function openNodeHttpsRequest(parsed, {
  method = 'GET',
  headers = {},
  bodyBuffer = null,
  timeoutMs = 15000,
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
    let req;
    const cleanup = () => {
      signal?.removeEventListener?.('abort', onAbort);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const onAbort = () => {
      const err = signal?.reason || Object.assign(new Error('Aborted'), { name: 'AbortError' });
      try { req?.destroy(err); } catch {}
      fail(err);
    };

    const reqHeaders = {
      'Accept-Encoding': 'identity',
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
        cleanup();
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

    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      req.setTimeout(timeoutMs, () => {
        const err = Object.assign(new Error(`Request timed out after ${timeoutMs}ms`), {
          name: 'TimeoutError',
          code: 'ETIMEDOUT',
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
  try {
    return await openNodeHttpsRequest(parsed, options);
  } catch (err) {
    if (options.signal?.aborted || options.family === 4 || !isRetryableNetworkError(err)) {
      throw err;
    }
    return await openNodeHttpsRequest(parsed, { ...options, family: 4 });
  }
}

function createDirectHotUpdateFetch({
  allowedHosts,
  allowLocalhost = false,
  httpsModule = https,
} = {}) {
  return async (rawUrl, { signal } = {}) => {
    const parsed = new URL(String(rawUrl));
    if (parsed.protocol !== 'https:' || (allowedHosts && !isAllowedHttpsUrl(parsed, allowedHosts, { allowLocalhost }))) {
      throw new Error('Unsupported or disallowed URL for direct fetch');
    }
    const res = await openNodeHttpsWithIpv4Fallback(parsed, {
      method: 'GET',
      timeoutMs: 30000,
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

function readNodeResponseBody(res, maxBytes, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    let timer = null;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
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
        }));
      }, timeoutMs);
    }

    signal?.addEventListener?.('abort', onAbort, { once: true });

    res.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.byteLength;
      if (total > maxBytes) {
        fail(new Error('Response body exceeds size limit'));
        return;
      }
      chunks.push(buf);
    });
    res.on('end', () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks, total));
    });
    res.on('error', fail);
  });
}

async function performDirectPlazaRequest(payload, {
  allowedHosts = ALLOWED_PLAZA_API_HOSTS,
  httpsModule = https,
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
    ? Math.max(2000, Math.min(45000, Math.trunc(rawTimeout)))
    : 15000;

  const res = await openNodeHttpsWithIpv4Fallback(parsed, {
    method,
    headers: sanitizedHeaders,
    bodyBuffer,
    timeoutMs,
    httpsModule,
  });

  const bodyBuf = await readNodeResponseBody(res, MAX_RESPONSE_BODY_BYTES, timeoutMs);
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
  ipcMain.handle('plaza-net-request', async (event, payload) => {
    if (!isTrustedMainSender(event)) {
      return { ok: false, status: 0, errorCode: 'FORBIDDEN', errorMessage: 'Untrusted IPC sender' };
    }
    try {
      return await performDirectPlazaRequest(payload, { httpsModule });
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
      };
    }
  });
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
